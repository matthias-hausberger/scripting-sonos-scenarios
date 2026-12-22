import { useEffect, useState } from "scripting"
import { setVerbose } from "./log"
import { entryMedia, linkSchedules, upgradeScenario, withoutMediaInEntries } from "./steps"
import { MediaRef, Scenario, Schedule, Settings, SonosFavorite, SonosSpeaker } from "./types"

export const DEFAULT_REDIRECT_URI = "http://127.0.0.1:8888/callback"

export function defaultSettings(): Settings {
  return {
    debug: false,
    onboarded: false,
    spotifyRedirectUri: DEFAULT_REDIRECT_URI,
    sonosManualIps: [],
    spotifyOnSonos: null,
    quickSpeakers: [],
    spotifyAccounts: [],
    spotifyConnectFallback: false,
    liveActivityOnPlay: false,
  }
}

export interface State {
  settings: Settings
  scenarios: Scenario[]
  schedules: Schedule[]
  /** Saved Spotify playlists, albums and songs. */
  library: MediaRef[]
  speakers: SonosSpeaker[]
  speakersScannedAt: number | null
  /** Only used to detect the Spotify account values; not a playback method. */
  favorites: SonosFavorite[]
  /** Coordinator the app last started playback on; the Now Playing bar prefers it. */
  lastCoordinator: string | null
  /** Leaders of the groups paused last; a toggle starts these again. */
  lastPaused: string[]
  spotifyConnected: boolean
}

const K = {
  settings: "v2.settings",
  scenarios: "v3.scenarios",
  library: "v2.library",
  schedules: "v1.schedules",
  speakers: "v2.speakers",
  speakersScannedAt: "v2.speakersScannedAt",
  favorites: "v2.favorites",
  lastCoordinator: "v2.lastCoordinator",
  lastPaused: "v2.lastPaused",
  scheduleRuns: "v1.scheduleRuns",
  scheduleRunsSince: "v1.scheduleRunsSince",
}

function emptyState(): State {
  return {
    settings: defaultSettings(),
    scenarios: [],
    schedules: [],
    library: [],
    speakers: [],
    speakersScannedAt: null,
    favorites: [],
    lastCoordinator: null,
    lastPaused: [],
    spotifyConnected: false,
  }
}

let state: State = emptyState()

const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((l) => l())
}

export function init(spotifyConnected: boolean) {
  const stored = Storage.get<Partial<Settings>>(K.settings)
  const schedules = Storage.get<Schedule[]>(K.schedules) ?? []
  state = {
    settings: { ...defaultSettings(), ...(stored ?? {}) },
    schedules,
    // Fields added later get defaults, so older saved scenarios keep working.
    scenarios: (Storage.get<Scenario[]>(K.scenarios) ?? []).map((sc) => linkSchedules(upgradeScenario(sc), schedules)),
    library: Storage.get<MediaRef[]>(K.library) ?? [],
    speakers: Storage.get<SonosSpeaker[]>(K.speakers) ?? [],
    speakersScannedAt: Storage.get<number>(K.speakersScannedAt),
    favorites: Storage.get<SonosFavorite[]>(K.favorites) ?? [],
    lastCoordinator: Storage.get<string>(K.lastCoordinator),
    lastPaused: Storage.get<string[]>(K.lastPaused) ?? [],
    spotifyConnected,
  }
  setVerbose(state.settings.debug)
}

/** Deletes everything this script stored (settings, library, scenarios, speakers). Spotify tokens are cleared by the caller. */
export function resetAll() {
  Storage.clear()
  state = emptyState()
  setVerbose(state.settings.debug)
  emit()
}

export function getState(): State {
  return state
}

export function useStore(): State {
  const [, setTick] = useState(0)
  useEffect(() => {
    const listener = () => setTick((t) => t + 1)
    listeners.add(listener)
    listener()
    return () => {
      listeners.delete(listener)
    }
  }, [])
  return state
}

function persist<T>(key: string, value: T) {
  Storage.set(key, value)
}

export function updateSettings(patch: Partial<Settings>) {
  state = { ...state, settings: { ...state.settings, ...patch } }
  persist(K.settings, state.settings)
  setVerbose(state.settings.debug)
  emit()
}

export function setSpeakers(speakers: SonosSpeaker[]) {
  state = { ...state, speakers, speakersScannedAt: Date.now() }
  persist(K.speakers, speakers)
  persist(K.speakersScannedAt, state.speakersScannedAt)
  emit()
}

export function setFavorites(favorites: SonosFavorite[]) {
  state = { ...state, favorites }
  persist(K.favorites, favorites)
  emit()
}

export function setLastCoordinator(uuid: string) {
  state = { ...state, lastCoordinator: uuid }
  persist(K.lastCoordinator, uuid)
}

export function setLastPaused(uuids: string[]) {
  state = { ...state, lastPaused: uuids }
  persist(K.lastPaused, uuids)
}

export function setSpotifyConnected(connected: boolean) {
  state = { ...state, spotifyConnected: connected }
  emit()
}

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  return list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item]
}

/** Saves a global schedule and updates the scenarios that use it. */
export function saveSchedule(schedule: Schedule, stamp = true): Schedule {
  const next = { ...schedule, updatedAt: stamp ? Date.now() : schedule.updatedAt ?? Date.now() }
  const schedules = upsert(state.schedules, next)
  state = { ...state, schedules, scenarios: state.scenarios.map((sc) => linkSchedules(sc, schedules)) }
  persist(K.schedules, schedules)
  persist(K.scenarios, state.scenarios)
  emit()
  return next
}

export function deleteSchedule(id: string) {
  state = { ...state, schedules: state.schedules.filter((x) => x.id !== id) }
  persist(K.schedules, state.schedules)
  emit()
}

/** Adds or updates a library item (matched by URI). */
export function saveMedia(media: MediaRef) {
  const old = state.library.find((m) => m.uri === media.uri)
  const item = { ...old, ...media, usedAt: old ? media.usedAt ?? old.usedAt : Date.now() }
  state = { ...state, library: [item, ...state.library.filter((m) => m.uri !== media.uri)] }
  persist(K.library, state.library)
  emit()
}

/** Moves an item to the top of the lists, saving it first if needed. */
export function markPlayed(media: MediaRef) {
  saveMedia({ ...(state.library.find((m) => m.uri === media.uri) ?? media), usedAt: Date.now() })
}

export function byLastPlayed(list: MediaRef[]): MediaRef[] {
  return [...list].sort((a, b) => (b.usedAt ?? 0) - (a.usedAt ?? 0))
}

/**
 * Removes a library item, also from the schedules (an entry left without music goes). Scenarios keep their own copy
 * of the item and still play it.
 */
export function removeMedia(uri: string) {
  const schedules = state.schedules.map((x) => (x.entries.some((e) => entryMedia(e).some((m) => m.uri === uri)) ? { ...x, entries: withoutMediaInEntries(x.entries, uri) } : x))
  state = {
    ...state,
    library: state.library.filter((m) => m.uri !== uri),
    schedules,
    scenarios: state.scenarios.map((sc) => linkSchedules(sc, schedules)),
  }
  persist(K.schedules, state.schedules)
  persist(K.library, state.library)
  persist(K.scenarios, state.scenarios)
  emit()
}

/** Finds a scenario by its id. */
export function findScenario(id: string): Scenario | undefined {
  return state.scenarios.find((sc) => sc.id === id.trim())
}

export function speakerName(uuid: string): string {
  return state.speakers.find((s) => s.uuid === uuid)?.name ?? uuid
}

/** Shortcuts that used a schedule are forgotten after this long without running. */
const DAY_MS = 24 * 60 * 60 * 1000
const USE_KEEP_DAYS = 30

/** Per schedule id: when each shortcut (by its id or config fingerprint) played it, within the last 30 days. */
function recentScheduleRuns(): Record<string, Record<string, number[]>> {
  const cutoff = Date.now() - USE_KEEP_DAYS * DAY_MS
  const all = Storage.get<Record<string, Record<string, number[]>>>(K.scheduleRuns) ?? {}
  return Object.fromEntries(
    Object.entries(all)
      .map(([id, shortcuts]) => [id, Object.fromEntries(Object.entries(shortcuts).map(([key, times]) => [key, times.filter((at) => at > cutoff)] as const).filter(([, times]) => times.length > 0))] as const)
      .filter(([, shortcuts]) => Object.keys(shortcuts).length > 0),
  )
}

/** When counting started, so a fresh install says “in the last 2 days” and not 30. */
function countingSince(): number {
  const since = Storage.get<number>(K.scheduleRunsSince)
  if (since) return since
  persist(K.scheduleRunsSince, Date.now())
  return Date.now()
}

/** Remembers that the shortcut `shortcut` just played these schedules. Runs in the Shortcuts process, so nothing is emitted. */
export function markScheduleUse(ids: string[], shortcut: string) {
  if (!ids.length) return
  countingSince()
  const runs = recentScheduleRuns()
  for (const id of ids) runs[id] = { ...runs[id], [shortcut]: [...(runs[id]?.[shortcut] ?? []), Date.now()] }
  persist(K.scheduleRuns, runs)
}

/** How many different shortcuts played the schedule how often, over how many days (at most 30), and when last. */
export function scheduleUse(id: string): { shortcuts: number; runs: number; days: number; last: number | null } {
  const times = Object.values(recentScheduleRuns()[id] ?? {})
  const all = times.flat()
  const days = Math.min(USE_KEEP_DAYS, Math.max(1, Math.ceil((Date.now() - countingSince()) / DAY_MS)))
  return { shortcuts: times.length, runs: all.length, days, last: all.length ? Math.max(...all) : null }
}

/** A short random id for a shortcut config; unique enough to tell one person's shortcuts apart. */
export function shortId(): string {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789"
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("")
}

/** A globally unique id (UUID), so items can be shared between devices without clashes. */
export function newId(prefix: string): string {
  return `${prefix}-${UUID.string().toLowerCase()}`
}

const BOOT_FLAG = "boot.pending"

/** True when the previous start never reached its first render (crash or blank screen). */
export function startedBadlyLastTime(): boolean {
  return Storage.get<number>(BOOT_FLAG) != null
}

export function markBootStarted() {
  Storage.set(BOOT_FLAG, Date.now())
}

/** Call once the UI has rendered; clears the crash marker. */
export function markBootFinished() {
  Storage.remove(BOOT_FLAG)
}
