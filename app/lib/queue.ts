// One scenario at a time, across the app, widget, Live Activity and Shortcuts. Each of them may run its own
// script, so the queue lives in storage.

import { logger } from "./log"

const log = logger("queue")

const QUEUE_KEY = "v2.scenarioQueue"
const DONE_KEY = "v2.scenarioDone"
/** The same scenario is ignored for this long after it has finished. */
const COOLDOWN_MS = 5000
const POLL_MS = 500
/** An entry whose script was killed stops beating and is dropped after this. */
const STALE_MS = 10_000
/** A run that hangs must not block the others forever. */
const MAX_RUN_MS = 90_000

interface Entry {
  ticket: string
  key: string
  beat: number
  started?: number
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(() => resolve(), ms))

function queue(): Entry[] {
  const now = Date.now()
  return (Storage.get<Entry[]>(QUEUE_KEY) ?? []).filter((e) => now - e.beat < STALE_MS && now - (e.started ?? now) < MAX_RUN_MS)
}

function finished(): Record<string, number> {
  const all = Storage.get<Record<string, number>>(DONE_KEY) ?? {}
  return Object.fromEntries(Object.entries(all).filter(([, at]) => Date.now() - at < COOLDOWN_MS))
}

/** Writes the entry in place, or at the end if it is not queued. */
function save(entry: Entry) {
  const list = queue()
  const i = list.findIndex((e) => e.ticket === entry.ticket)
  if (i < 0) list.push(entry)
  else list[i] = entry
  Storage.set(QUEUE_KEY, list)
}

/**
 * Runs `task` once everything queued before it is done. Returns null without running it when the same `key` is
 * queued, running or has just finished.
 */
export async function enqueue<T>(key: string, task: () => Promise<T>, onWait?: () => void): Promise<{ result: T } | null> {
  if (queue().some((e) => e.key === key) || finished()[key]) {
    log.info("Ignored: already running or just finished")
    return null
  }
  const entry: Entry = { ticket: String(Math.random()), key, beat: Date.now() }
  save(entry)
  const heartbeat = setInterval(() => {
    entry.beat = Date.now()
    save(entry)
  }, 1000)
  try {
    if (queue()[0]?.ticket !== entry.ticket) {
      log.info("Waiting for the scenario before")
      onWait?.()
      while (queue()[0]?.ticket !== entry.ticket) await sleep(POLL_MS)
    }
    entry.started = Date.now()
    save(entry)
    return { result: await task() }
  } finally {
    clearInterval(heartbeat)
    Storage.set(QUEUE_KEY, queue().filter((e) => e.ticket !== entry.ticket))
    if (entry.started) Storage.set(DONE_KEY, { ...finished(), [key]: Date.now() })
  }
}
