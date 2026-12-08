// One scenario at a time, across the app, widget, Live Activity and Shortcuts. Each of them may run its own
// script, so the queue lives in storage.

import { Widget } from "scripting"
import { logger } from "./log"

const log = logger("queue")

const QUEUE_KEY = "v2.scenarioQueue"
const DONE_KEY = "v2.scenarioDone"
/** The same scenario is ignored for this long after it has finished. */
const COOLDOWN_MS = 5000
/** How long the widget shows whether a run worked. */
const RESULT_MS = 30_000
const POLL_MS = 500
/** An entry whose script was killed stops beating and is dropped after this. */
const STALE_MS = 10_000
/** A run that hangs must not block the others forever. */
const MAX_RUN_MS = 180_000

interface Entry {
  ticket: string
  /** The scenario. */
  id: string
  /** What exactly was asked for; the same key is not queued twice. */
  key: string
  beat: number
  started?: number
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(() => resolve(), ms))

function queue(): Entry[] {
  const now = Date.now()
  return (Storage.get<Entry[]>(QUEUE_KEY) ?? []).filter((e) => now - e.beat < STALE_MS && now - (e.started ?? now) < MAX_RUN_MS)
}

interface Done {
  id: string
  ok: boolean
  at: number
}

function finished(): Record<string, Done> {
  const all = Storage.get<Record<string, Done>>(DONE_KEY) ?? {}
  return Object.fromEntries(Object.entries(all).filter(([, d]) => Date.now() - d.at < RESULT_MS))
}

export type RunState = "waiting" | "running" | "ok" | "failed"

/** What the widget shows on a scenario button; `until` is when a result goes away. */
export function runState(id: string): { state: RunState; until?: number } | null {
  const entries = queue().filter((e) => e.id === id)
  if (entries.length) return { state: entries.some((e) => e.started) ? "running" : "waiting" }
  const done = Object.values(finished()).filter((d) => d.id === id).sort((a, b) => b.at - a.at)[0]
  return done ? { state: done.ok ? "ok" : "failed", until: done.at + RESULT_MS } : null
}

export const queueBusy = () => queue().length > 0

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
export async function enqueue<T>(id: string, key: string, task: () => Promise<T>, onWait?: () => void): Promise<{ result: T } | null> {
  if (queue().some((e) => e.key === key) || Date.now() - (finished()[key]?.at ?? 0) < COOLDOWN_MS) {
    log.info("Ignored: already running or just finished")
    return null
  }
  const entry: Entry = { ticket: String(Math.random()), id, key, beat: Date.now() }
  save(entry)
  const heartbeat = setInterval(() => {
    entry.beat = Date.now()
    save(entry)
  }, 1000)
  let ok = false
  try {
    if (queue()[0]?.ticket !== entry.ticket) {
      log.info("Waiting for the scenario before")
      onWait?.()
      Widget.reloadAll()
      while (queue()[0]?.ticket !== entry.ticket) await sleep(POLL_MS)
    }
    entry.started = Date.now()
    save(entry)
    Widget.reloadAll()
    const result = await task()
    ok = true
    return { result }
  } finally {
    clearInterval(heartbeat)
    Storage.set(QUEUE_KEY, queue().filter((e) => e.ticket !== entry.ticket))
    if (entry.started) Storage.set(DONE_KEY, { ...finished(), [key]: { id, ok, at: Date.now() } })
    Widget.reloadAll()
  }
}
