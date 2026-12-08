import { Widget, useEffect, useState } from "scripting"
import { updateLiveActivity } from "./liveactivity"
import { errorMessage, logger } from "./log"
import { listNowPlaying, togglePlayPause } from "./play"
import * as sonos from "./sonos"
import { getState } from "./store"
import { NowPlaying } from "./types"

const log = logger("nowplaying")

const CACHE_KEY = "v2.nowplaying"

/** Last known state, for widgets that cannot wait for the network. */
export function cacheNowPlaying(np: NowPlaying | null) {
  Storage.set(CACHE_KEY, { np, at: Date.now() })
}

export function readCachedNowPlaying(): { np: NowPlaying | null; at: number } | null {
  return Storage.get<{ np: NowPlaying | null; at: number }>(CACHE_KEY)
}

const EXPANDED_KEY = "v2.expandedGroup"

/** Includes the speakers, so a changed group is shown collapsed again. */
const groupKey = (np: NowPlaying) => `${np.coordinatorUuid}|${np.members.map((m) => m.uuid).sort().join(",")}`

/** Whether the widget lists the speakers of this group one by one. */
export function isExpanded(np: NowPlaying): boolean {
  return Storage.get<string>(EXPANDED_KEY) === groupKey(np)
}

export function toggleExpanded(np: NowPlaying) {
  Storage.set(EXPANDED_KEY, isExpanded(np) ? "" : groupKey(np))
}

const LAST_RUN_KEY = "v2.lastWidgetRun"

/** The widget highlights the scenario button pressed last, as long as this is recent. */
export function saveWidgetRun(id: string, ok: boolean) {
  Storage.set(LAST_RUN_KEY, { id, ok, at: Date.now() })
}

export function recentWidgetRun(): { id: string; ok: boolean; until: number } | null {
  const run = Storage.get<{ id: string; ok: boolean; at: number }>(LAST_RUN_KEY)
  return run && Date.now() - run.at < 30_000 ? { id: run.id, ok: run.ok, until: run.at + 30_000 } : null
}

// ---------------------------------------------------------------- optimistic updates

/** What the buttons of one group have asked for and Sonos has not confirmed yet. */
interface Pending {
  id: string
  /** State before the first of these presses. */
  base: NowPlaying
  volumes: Record<string, number>
  playing?: boolean
  /** The play state last sent to Sonos. */
  sent?: boolean
  inflight: number
  seq: number
  at: number
}

export type Change = { toggle: true } | { volume: number; member?: string }

/** In storage, because the app, the widget and the Live Activity may each run their own script. */
const PENDING_KEY = "v2.pending"
/** A script that was killed mid-way must not leave its guess on screen. */
const PENDING_MS = 15000
const CONTROL_TIMEOUT = 2

/** Grows with every press and result; a poll that overlaps one is outdated. */
let revision = 0
const transportQueue: Record<string, Promise<void>> = {}
const volumeQueue = new Map<string, Promise<number>>()

function allPending(): Record<string, Pending> {
  const all = Storage.get<Record<string, Pending>>(PENDING_KEY) ?? {}
  return Object.fromEntries(Object.entries(all).filter(([, p]) => Date.now() - p.at < PENDING_MS))
}

function writePending(uuid: string, entry: Pending | null) {
  const all = allPending()
  if (entry) all[uuid] = entry
  else delete all[uuid]
  Storage.set(PENDING_KEY, all)
}

/** The state to show: what was asked for wins over what Sonos last reported. */
export function optimistic(np: NowPlaying): NowPlaying {
  const p = allPending()[np.coordinatorUuid]
  if (!p) return np
  return {
    ...np,
    state: p.playing === undefined ? np.state : p.playing ? "PLAYING" : "PAUSED_PLAYBACK",
    members: np.members.map((m) => ({ ...m, volume: p.volumes[m.uuid] ?? m.volume })),
  }
}

/** The group pressed last, while its result is still open. */
export function pendingNowPlaying(): NowPlaying | null {
  const latest = Object.values(allPending()).sort((a, b) => b.at - a.at)[0]
  return latest ? optimistic(latest.base) : null
}

/** The last confirmed state of a group a button was pressed for, without asking Sonos. */
export function knownNowPlaying(uuid: string): NowPlaying | null {
  const cached = readCachedNowPlaying()?.np
  return allPending()[uuid]?.base ?? (cached?.coordinatorUuid === uuid ? cached : null)
}

/** A slider sets the volume itself, so earlier button presses no longer count. */
export function forgetPendingVolumes(uuid: string) {
  const p = allPending()[uuid]
  if (p) writePending(uuid, { ...p, volumes: {} })
}

/** Sends play or pause until Sonos has what was asked for last, so quick presses cannot overtake each other. */
async function sendTransport(uuid: string, id: string) {
  for (;;) {
    const p = allPending()[uuid]
    if (!p || p.id !== id || p.playing === undefined || p.playing === p.sent) return
    const want = p.playing
    await togglePlayPause({ ...p.base, state: want ? "PAUSED_PLAYBACK" : "PLAYING" }, CONTROL_TIMEOUT)
    const now = allPending()[uuid]
    if (!now || now.id !== id) return
    writePending(uuid, { ...now, sent: want })
  }
}

/** Send every delta, in order when presses overlap in the same script runtime. */
async function sendVolume(member: NowPlaying["members"][number], delta: number): Promise<number> {
  async function send() {
    try {
      return await sonos.changeVolume(member.ip, delta, CONTROL_TIMEOUT)
    } catch (e) {
      log.warn("Volume change failed", errorMessage(e))
      return sonos.getVolume(member.ip, CONTROL_TIMEOUT).catch(() => member.volume)
    }
  }
  const previous = volumeQueue.get(member.uuid)
  const result = previous ? previous.then(send) : send()
  volumeQueue.set(member.uuid, result)
  try {
    return await result
  } finally {
    if (volumeQueue.get(member.uuid) === result) volumeQueue.delete(member.uuid)
  }
}

/** The real state; what cannot be read stays as it was before the presses. */
async function readConfirmed(base: NowPlaying, done: Pending): Promise<NowPlaying> {
  const ip = base.members.find((m) => m.uuid === base.coordinatorUuid)?.ip ?? base.members[0]?.ip
  const [state, members] = await Promise.all([
    ip && done.playing !== undefined ? sonos.getTransportState(ip, CONTROL_TIMEOUT).catch(() => base.state) : base.state,
    Promise.all(base.members.map(async (m) => done.seq > 1 && m.uuid in done.volumes
      ? { ...m, volume: await sonos.getVolume(m.ip, CONTROL_TIMEOUT).catch(() => m.volume) }
      : m)),
  ])
  return { ...base, state, members }
}

/**
 * Shows the result of a button right away through `show`, then sends it. Failures are only logged. Returns the
 * confirmed state once no other press is open, otherwise null.
 */
export async function press(np: NowPlaying, change: Change, show: (np: NowPlaying) => unknown): Promise<NowPlaying | null> {
  const uuid = np.coordinatorUuid
  const entry: Pending = allPending()[uuid] ?? { id: String(Math.random()), base: np, volumes: {}, inflight: 0, seq: 0, at: 0 }
  const { base } = entry
  const targets = (m: NowPlaying["members"][number]) => "volume" in change && (!change.member || change.member === m.uuid)
  if ("toggle" in change) {
    const playing = entry.playing ?? (base.state === "PLAYING" || base.state === "TRANSITIONING")
    entry.playing = !playing
  } else {
    const volumes = { ...entry.volumes }
    for (const m of base.members.filter(targets)) volumes[m.uuid] = Math.max(0, Math.min(100, (volumes[m.uuid] ?? m.volume) + change.volume))
    entry.volumes = volumes
  }
  writePending(uuid, { ...entry, inflight: entry.inflight + 1, seq: entry.seq + 1, at: Date.now() })
  revision++

  const shown = Promise.resolve(show(optimistic(base))).catch((e) => log.debug("Showing a press failed", errorMessage(e)))
  let acknowledged = base
  try {
    if ("toggle" in change) {
      transportQueue[uuid] = (transportQueue[uuid] ?? Promise.resolve()).catch(() => {}).then(() => sendTransport(uuid, entry.id))
      await transportQueue[uuid]
    } else {
      const members = await Promise.all(base.members.map(async (m) => targets(m)
        ? { ...m, volume: await sendVolume(m, change.volume) }
        : m))
      acknowledged = { ...base, members }
    }
  } catch (e) {
    log.warn("Control failed", errorMessage(e))
  }
  await shown

  const done = allPending()[uuid]
  if (!done || done.id !== entry.id) return null
  writePending(uuid, { ...done, inflight: done.inflight - 1 })
  if (done.inflight > 1) return null
  const confirmed = done.seq === 1 && "volume" in change ? acknowledged : await readConfirmed(acknowledged, done)
  const latest = allPending()[uuid]
  if (!latest || latest.id !== done.id || latest.seq !== done.seq) {
    return null
  }
  writePending(uuid, null)
  revision++
  return confirmed
}

// ---------------------------------------------------------------- polling

/** One entry per group shown on Home. */
let current: NowPlaying[] = []
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | null = null
let inflightSince = 0
let failures = 0
let holdUntil = 0
let lastKey = ""
let lastWidgetReload = 0

const POLL_MS = 4000

/** Pauses polling for a moment, e.g. while a volume slider is being dragged, so values do not jump back. */
export function holdPolling(ms: number) {
  holdUntil = Math.max(holdUntil, Date.now() + ms)
}

/** Redraws the views, e.g. after a button press. */
export function emit() {
  listeners.forEach((l) => l())
}

let loaded = false

/** Whether the speakers have answered at least once, so an empty list means that nothing plays. */
export const hasLoaded = () => loaded

function setList(list: NowPlaying[]) {
  loaded = true
  current = list
  emit()
}

/** Replaces the entry of the same group, e.g. right after a button press. */
export function setNowPlaying(np: NowPlaying) {
  setList(current.map((x) => (x.coordinatorUuid === np.coordinatorUuid ? np : x)))
}

/** The one group the widget and Live Activity show: playing before paused, the last used one first. */
function primary(list: NowPlaying[]): NowPlaying | null {
  const last = (x: NowPlaying) => x.coordinatorUuid === getState().lastCoordinator
  const playing = list.filter((x) => x.state === "PLAYING" || x.state === "TRANSITIONING")
  return playing.find(last) ?? playing[0] ?? list.find(last) ?? list[0] ?? null
}

/** Pushes changes to the Live Activity and the widgets (widgets at most every 15 s). */
function pushOutputs(np: NowPlaying | null) {
  const key = np ? `${np.coordinatorUuid}|${np.state}|${np.title}|${np.members.map((m) => m.volume).join(",")}` : "none"
  if (key === lastKey) return
  lastKey = key
  updateLiveActivity(np)
  const now = Date.now()
  if (now - lastWidgetReload > 15000) {
    lastWidgetReload = now
    Widget.reloadAll()
  }
}

/** Reloads all groups and returns the primary one. */
export async function refreshNowPlaying(): Promise<NowPlaying | null> {
  const now = Date.now()
  // A request that hangs must not block polling forever.
  if ((inflightSince && now - inflightSince < 12000) || now < holdUntil) return primary(current)
  inflightSince = now
  const startedAt = revision
  try {
    const list = await listNowPlaying(current.map((x) => x.coordinatorUuid))
    if (revision !== startedAt) return primary(current)
    const np = primary(list)
    cacheNowPlaying(np)
    setList(list)
    failures = 0
    pushOutputs(np && optimistic(np))
  } catch (e) {
    if (failures++ === 0) log.debug("Now playing refresh failed", errorMessage(e))
    // After two failures in a row the old state is no longer trustworthy.
    if (failures >= 2 && current.length) {
      cacheNowPlaying(null)
      setList([])
      pushOutputs(null)
    }
  } finally {
    inflightSince = 0
  }
  return primary(current)
}

function ensurePolling() {
  if (timer) return
  refreshNowPlaying()
  timer = setInterval(refreshNowPlaying, POLL_MS)
}

function maybeStopPolling() {
  if (listeners.size === 0 && timer) {
    clearInterval(timer)
    timer = null
  }
}

/** Polls the playing groups every few seconds while at least one view uses it. */
export function useNowPlaying(): NowPlaying[] {
  const [, setTick] = useState(0)
  useEffect(() => {
    const listener = () => setTick((t) => t + 1)
    listeners.add(listener)
    ensurePolling()
    return () => {
      listeners.delete(listener)
      maybeStopPolling()
    }
  }, [])
  return current.map(optimistic)
}
