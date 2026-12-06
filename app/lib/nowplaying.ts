import { useEffect, useState } from "scripting"
import { updateLiveActivity } from "./liveactivity"
import { errorMessage, logger } from "./log"
import { getNowPlaying } from "./play"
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

let current: NowPlaying | null = null
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | null = null
let inflight = false
let failures = 0
let holdUntil = 0

/** Pauses polling for a moment, e.g. while a volume slider is being dragged, so values do not jump back. */
export function holdPolling(ms: number) {
  holdUntil = Math.max(holdUntil, Date.now() + ms)
}

function emit() {
  listeners.forEach((l) => l())
}

export function setNowPlaying(np: NowPlaying | null) {
  current = np
  emit()
}

export async function refreshNowPlaying() {
  if (inflight || Date.now() < holdUntil) return
  inflight = true
  try {
    const np = await getNowPlaying()
    cacheNowPlaying(np)
    setNowPlaying(np)
    failures = 0
    updateLiveActivity(np)
  } catch (e) {
    if (failures++ === 0) log.debug("Now playing refresh failed", errorMessage(e))
  } finally {
    inflight = false
  }
}

/** Polls the playing group every few seconds while at least one view uses it. */
export function useNowPlaying(): NowPlaying | null {
  const [, setTick] = useState(0)
  useEffect(() => {
    const listener = () => setTick((t) => t + 1)
    listeners.add(listener)
    if (listeners.size === 1) {
      refreshNowPlaying()
      timer = setInterval(refreshNowPlaying, 4000)
    }
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0 && timer) {
        clearInterval(timer)
        timer = null
      }
    }
  }, [])
  return current
}
