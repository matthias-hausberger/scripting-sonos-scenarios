import { Script } from "scripting"
import { LogEntry, LogLevel } from "./types"

const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000
const MAX_BYTES = 20 * 1024 * 1024
// Trimming goes below the limit so the file is not rewritten on every entry.
const TRIM_TO_BYTES = 16 * 1024 * 1024
const MAX_DATA = 6000

// One JSON entry per line. The app, widget and intents run side by side and append to the same file.
const logPath = () => `${FileManager.appGroupDocumentsDirectory}/logs/log.jsonl`

let cache: { entries: LogEntry[]; size: number } | null = null
let trimmedOnce = false
// Widgets and Live Activities have too little memory to read the whole file; they only append.
const canTrim = () => Script.env === "index" || Script.env === "intent"

let verbose = false
const listeners = new Set<() => void>()

/** In debug mode, `debug` entries (raw requests and responses) are kept too. */
export function setVerbose(on: boolean) {
  verbose = on
}

function stringify(data: unknown): string | undefined {
  if (data === undefined) return undefined
  let text: string
  if (typeof data === "string") text = data
  else if (data instanceof Error) text = `${data.name}: ${data.message}${data.stack ? `\n${data.stack}` : ""}`
  else {
    try {
      text = JSON.stringify(data, null, 2)
    } catch {
      text = String(data)
    }
  }
  return text.length > MAX_DATA ? `${text.slice(0, MAX_DATA)}\n… (${text.length - MAX_DATA} more chars)` : text
}

export function log(level: LogLevel, cat: string, msg: string, data?: unknown) {
  if (level === "debug" && !verbose) return
  const entry: LogEntry = { t: Date.now(), level, cat, msg, data: stringify(data) }
  console.log(`[${level}] ${cat}: ${msg}${entry.data ? `\n${entry.data}` : ""}`)
  try {
    const before = fileSize()
    FileManager.appendTextSync(logPath(), `${JSON.stringify(entry)}\n`)
    const after = fileSize()
    if (cache && cache.size === before) {
      cache.entries.push(entry)
      cache.size = after
    }
    if (canTrim() && (after > MAX_BYTES || !trimmedOnce)) trim()
  } catch (e) {
    console.log(`Writing the log failed: ${errorMessage(e)}`)
  }
  listeners.forEach((l) => l())
}

function fileSize(): number {
  return FileManager.existsSync(logPath()) ? FileManager.statSync(logPath()).size : 0
}

function readEntries(): LogEntry[] {
  if (!FileManager.existsSync(logPath())) return []
  const entries: LogEntry[] = []
  for (const line of FileManager.readAsStringSync(logPath()).split("\n")) {
    if (!line) continue
    try {
      entries.push(JSON.parse(line))
    } catch {
      // a line cut off by a concurrent write
    }
  }
  return entries
}

/** Drops entries older than 3 days and, above 20 MB, the oldest ones. */
function trim() {
  trimmedOnce = true
  // The log used to live in Storage, which is loaded on every start.
  Storage.remove("debugLog")
  const lines = readEntries()
    .filter((e) => e.t >= Date.now() - MAX_AGE_MS)
    .map((e) => JSON.stringify(e))
  let bytes = lines.reduce((sum, l) => sum + l.length + 1, 0)
  let start = 0
  if (bytes > MAX_BYTES) while (start < lines.length && bytes > TRIM_TO_BYTES) bytes -= lines[start++].length + 1
  const kept = lines.slice(start)
  FileManager.writeAsStringSync(logPath(), kept.length ? `${kept.join("\n")}\n` : "")
  cache = null
}

export const logger = (cat: string) => ({
  debug: (msg: string, data?: unknown) => log("debug", cat, msg, data),
  info: (msg: string, data?: unknown) => log("info", cat, msg, data),
  warn: (msg: string, data?: unknown) => log("warn", cat, msg, data),
  error: (msg: string, data?: unknown) => log("error", cat, msg, data),
})

export function getLog(): LogEntry[] {
  const size = fileSize()
  if (cache?.size !== size) cache = { entries: readEntries(), size }
  const since = Date.now() - MAX_AGE_MS
  return cache.entries.filter((e) => e.t >= since)
}

export function clearLog() {
  if (FileManager.existsSync(logPath())) FileManager.writeAsStringSync(logPath(), "")
  cache = null
  listeners.forEach((l) => l())
}

export function subscribeLog(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function time(t: number): string {
  const d = new Date(t)
  const pad = (n: number, w = 2) => String(n).padStart(w, "0")
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`
}

export function formatEntry(e: LogEntry): string {
  return `${time(e.t)} [${e.level.toUpperCase()}] ${e.cat}: ${e.msg}${e.data ? `\n${e.data}` : ""}`
}

export function exportLog(): string {
  return getLog().map(formatEntry).join("\n\n")
}

/** Writes the log as a text file in the temp directory and returns its path. */
export async function saveLogFile(): Promise<string> {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
  const path = `${FileManager.temporaryDirectory}/Sonos-Scenarios-Log-${stamp}.txt`
  await FileManager.writeAsString(path, exportLog())
  return path
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === "string") return error
  try {
    return JSON.stringify(error)
  } catch {
    return String(error)
  }
}
