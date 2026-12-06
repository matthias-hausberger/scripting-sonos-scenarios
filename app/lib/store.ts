import { useEffect, useState } from "scripting"
import { setVerbose } from "./log"
import { mediaUrisOf, normalizeScenario, presetIdsOf } from "./steps"
import { MediaRef, Preset, Scenario, Settings, SonosFavorite, SonosSpeaker } from "./types"

export const DEFAULT_REDIRECT_URI = "http://127.0.0.1:8888/callback"

export function defaultSettings(): Settings {
  return {
    debug: true,
    onboarded: false,
    spotifyRedirectUri: DEFAULT_REDIRECT_URI,
    sonosManualIps: [],
    spotifyOnSonos: null,
    spotifyAccounts: [],
    spotifyConnectFallback: false,
    shortcutTemplateUrl: "",
    liveActivityOnPlay: true,
  }
}

export interface State {
  settings: Settings
  presets: Preset[]
  scenarios: Scenario[]
  /** Saved Spotify playlists, albums and songs. */
  library: MediaRef[]
  speakers: SonosSpeaker[]
  speakersScannedAt: number | null
  /** Only used to detect the Spotify account values; not a playback method. */
  favorites: SonosFavorite[]
  /** Coordinator the app last started playback on; the Now Playing bar prefers it. */
  lastCoordinator: string | null
  spotifyConnected: boolean
}

const K = {
  settings: "v2.settings",
  presets: "v2.presets",
  scenarios: "v2.scenarios",
  library: "v2.library",
  speakers: "v2.speakers",
  speakersScannedAt: "v2.speakersScannedAt",
  favorites: "v2.favorites",
  lastCoordinator: "v2.lastCoordinator",
}

function emptyState(): State {
  return {
    settings: defaultSettings(),
    presets: [],
    scenarios: [],
    library: [],
    speakers: [],
    speakersScannedAt: null,
    favorites: [],
    lastCoordinator: null,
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
  state = {
    settings: { ...defaultSettings(), ...(stored ?? {}) },
    presets: Storage.get<Preset[]>(K.presets) ?? [],
    // Fields added later get defaults, so older saved scenarios keep working.
    // Older scenarios (one item on one preset) become a scenario with a single play step.
    scenarios: (Storage.get<any[]>(K.scenarios) ?? []).map(normalizeScenario),
    library: Storage.get<MediaRef[]>(K.library) ?? [],
    speakers: Storage.get<SonosSpeaker[]>(K.speakers) ?? [],
    speakersScannedAt: Storage.get<number>(K.speakersScannedAt),
    favorites: Storage.get<SonosFavorite[]>(K.favorites) ?? [],
    lastCoordinator: Storage.get<string>(K.lastCoordinator),
    spotifyConnected,
  }
  setVerbose(state.settings.debug)
  backfillStamps()
  if ((Storage.get<any[]>(K.scenarios) ?? []).some((sc) => !Array.isArray(sc.steps))) Storage.set(K.scenarios, state.scenarios)
}

/** Items saved before sharing existed get a timestamp once, so they can be compared when imported elsewhere. */
function backfillStamps() {
  const now = Date.now()
  if (state.presets.some((p) => p.updatedAt == null)) {
    state = { ...state, presets: state.presets.map((p) => ({ ...p, updatedAt: p.updatedAt ?? now })) }
    Storage.set(K.presets, state.presets)
  }
  if (state.scenarios.some((sc) => sc.updatedAt == null)) {
    state = { ...state, scenarios: state.scenarios.map((sc) => ({ ...sc, updatedAt: sc.updatedAt ?? now })) }
    Storage.set(K.scenarios, state.scenarios)
  }
}

/** Deletes everything this script stored (settings, library, presets, scenarios, speakers). Spotify tokens are cleared by the caller. */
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

export function setSpotifyConnected(connected: boolean) {
  state = { ...state, spotifyConnected: connected }
  emit()
}

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  return list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item]
}

/** Saves a preset. `stamp: false` keeps the given `updatedAt` (used when importing shared items). */
export function savePreset(preset: Preset, stamp = true) {
  const next = { ...preset, updatedAt: stamp ? Date.now() : preset.updatedAt ?? Date.now() }
  state = { ...state, presets: upsert(state.presets, next) }
  persist(K.presets, state.presets)
  emit()
}

/** Deletes a preset together with the scenarios that use it. */
export function deletePreset(id: string) {
  state = { ...state, presets: state.presets.filter((p) => p.id !== id), scenarios: state.scenarios.filter((sc) => !presetIdsOf(sc).includes(id)) }
  persist(K.presets, state.presets)
  persist(K.scenarios, state.scenarios)
  emit()
}

export function saveScenario(scenario: Scenario, stamp = true) {
  const next = { ...scenario, updatedAt: stamp ? Date.now() : scenario.updatedAt ?? Date.now() }
  state = { ...state, scenarios: upsert(state.scenarios, next) }
  persist(K.scenarios, state.scenarios)
  emit()
}

export function deleteScenario(id: string) {
  state = { ...state, scenarios: state.scenarios.filter((sc) => sc.id !== id) }
  persist(K.scenarios, state.scenarios)
  emit()
}

/** Adds or updates a library item (matched by URI); newest first. */
export function saveMedia(media: MediaRef) {
  state = { ...state, library: [media, ...state.library.filter((m) => m.uri !== media.uri)] }
  persist(K.library, state.library)
  emit()
}

/** Removes a library item and the scenarios that play it. */
export function removeMedia(uri: string) {
  state = { ...state, library: state.library.filter((m) => m.uri !== uri), scenarios: state.scenarios.filter((sc) => !mediaUrisOf(sc).includes(uri)) }
  persist(K.library, state.library)
  persist(K.scenarios, state.scenarios)
  emit()
}

/** Finds a scenario by id or (case-insensitive) name, for Shortcuts. */
export function findScenario(key: string): Scenario | undefined {
  const k = key.trim().toLowerCase()
  return state.scenarios.find((sc) => sc.id === key.trim()) ?? state.scenarios.find((sc) => sc.name.trim().toLowerCase() === k)
}

export function findPreset(id: string): Preset | undefined {
  return state.presets.find((p) => p.id === id)
}

export function speakerName(uuid: string): string {
  return state.speakers.find((s) => s.uuid === uuid)?.name ?? uuid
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
