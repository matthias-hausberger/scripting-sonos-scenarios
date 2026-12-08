import { LogEntry, LogLevel } from "./types"

const KEY = "debugLog"
const MAX_ENTRIES = 600
const MAX_DATA = 6000

let entries: LogEntry[] = Storage.get<LogEntry[]>(KEY) ?? []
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
  entries.push(entry)
  if (entries.length > MAX_ENTRIES) entries = entries.slice(entries.length - MAX_ENTRIES)
  Storage.set(KEY, entries)
  listeners.forEach((l) => l())
}

export const logger = (cat: string) => ({
  debug: (msg: string, data?: unknown) => log("debug", cat, msg, data),
  info: (msg: string, data?: unknown) => log("info", cat, msg, data),
  warn: (msg: string, data?: unknown) => log("warn", cat, msg, data),
  error: (msg: string, data?: unknown) => log("error", cat, msg, data),
})

export function getLog(): LogEntry[] {
  return entries
}

export function clearLog() {
  entries = []
  Storage.set(KEY, entries)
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
  return entries.map(formatEntry).join("\n\n")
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
