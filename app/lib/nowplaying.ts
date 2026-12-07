import { Widget, useEffect, useState } from "scripting"
import { updateLiveActivity } from "./liveactivity"
import { errorMessage, logger } from "./log"
import { listNowPlaying } from "./play"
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

const LAST_RUN_KEY = "v2.lastWidgetRun"

/** The widget marks the scenario button pressed last, as long as this is recent. */
export function saveWidgetRun(id: string, ok: boolean) {
  Storage.set(LAST_RUN_KEY, { id, ok, at: Date.now() })
}

export function recentWidgetRun(): { id: string; ok: boolean } | null {
  const run = Storage.get<{ id: string; ok: boolean; at: number }>(LAST_RUN_KEY)
  return run && Date.now() - run.at < 60_000 ? run : null
}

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

function emit() {
  listeners.forEach((l) => l())
}

function setList(list: NowPlaying[]) {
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
  try {
    const list = await listNowPlaying(current.map((x) => x.coordinatorUuid))
    const np = primary(list)
    cacheNowPlaying(np)
    setList(list)
    failures = 0
    pushOutputs(np)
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
  return current
}
