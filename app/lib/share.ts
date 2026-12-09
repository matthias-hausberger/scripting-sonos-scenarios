// Sharing scenarios and library items between devices: as a link (AirDrop, Messages) or a JSON file.
// Items keep their id, so importing a newer version later updates instead of duplicating.

import { Script } from "scripting"
import { errorMessage, logger } from "./log"
import { getState, saveMedia, saveScenario, saveSchedule } from "./store"
import { mediaOf } from "./steps"
import { publicInfo } from "./spotify"
import { MediaRef, Scenario, Schedule } from "./types"

const log = logger("share")

export interface Bundle {
  format: "sonos-scenarios"
  version: 1
  created: number
  scenarios: Scenario[]
  library: MediaRef[]
  /** Global schedules the scenarios use. */
  schedules?: Schedule[]
}

export function bundleForScenario(sc: Scenario): Bundle {
  const library = mediaOf(sc)
  const schedules = getState().schedules.filter((x) => sc.steps.some((s) => s.type === "play" && s.scheduleId === x.id))
  return { format: "sonos-scenarios", version: 1, created: Date.now(), scenarios: [sc], library, schedules }
}

export function bundleAll(): Bundle {
  const s = getState()
  return { format: "sonos-scenarios", version: 1, created: Date.now(), scenarios: s.scenarios, library: s.library, schedules: s.schedules }
}

function toBase64Url(text: string): string {
  const b64 = Data.fromString(text)?.toBase64String() ?? ""
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function fromBase64Url(text: string): string | null {
  let b64 = text.replace(/-/g, "+").replace(/_/g, "/")
  while (b64.length % 4) b64 += "="
  return Data.fromBase64String(b64)?.toDecodedString("utf8") ?? null
}

/** Link that opens this script on another phone and shows the import screen. Covers are left out (they are fetched again). */
export function shareLink(bundle: Bundle): string {
  const slim: Bundle = { ...bundle, library: bundle.library.map((m) => ({ ...m, imageUrl: undefined })) }
  return Script.createRunSingleURLScheme(Script.name, { import: toBase64Url(JSON.stringify(slim)) })
}

/** Accepts the JSON itself, a share link, or just the encoded payload. */
export function parseBundle(input: string): Bundle | null {
  const text = input.trim()
  try {
    let json = text
    if (!text.startsWith("{")) {
      const encoded = /[?&]import=([A-Za-z0-9_\-%]+)/.exec(text)?.[1] ?? (/^[A-Za-z0-9_-]{40,}$/.test(text) ? text : null)
      if (!encoded) return null
      json = fromBase64Url(decodeURIComponent(encoded)) ?? ""
    }
    const b = JSON.parse(json) as Bundle
    if (b.format !== "sonos-scenarios" || !Array.isArray(b.scenarios) || !Array.isArray(b.library)) return null
    return b
  } catch (e) {
    log.debug("Not a bundle", errorMessage(e))
    return null
  }
}

export type PlanStatus = "new" | "update" | "same" | "older"

export interface PlanItem {
  kind: "scenario" | "media" | "schedule"
  name: string
  status: PlanStatus
}

export interface ImportPlan {
  items: PlanItem[]
  changes: number
}

function compare(incoming: number | undefined, local: number | undefined): PlanStatus {
  const a = incoming ?? 0
  const b = local ?? 0
  return a > b ? "update" : a < b ? "older" : "same"
}

export function planImport(b: Bundle): ImportPlan {
  const s = getState()
  const items: PlanItem[] = []
  for (const schedule of b.schedules ?? []) {
    const local = s.schedules.find((x) => x.id === schedule.id)
    items.push({ kind: "schedule", name: schedule.name, status: local ? compare(schedule.updatedAt, local.updatedAt) : "new" })
  }
  for (const sc of b.scenarios) {
    const local = s.scenarios.find((x) => x.id === sc.id)
    items.push({ kind: "scenario", name: sc.name, status: local ? compare(sc.updatedAt, local.updatedAt) : "new" })
  }
  for (const m of b.library) {
    items.push({ kind: "media", name: m.name, status: s.library.some((x) => x.uri === m.uri) ? "same" : "new" })
  }
  return { items, changes: items.filter((i) => i.status === "new" || i.status === "update").length }
}

/** Saves new and newer items; items you changed more recently stay as they are. */
export async function applyImport(b: Bundle): Promise<number> {
  const s = getState()
  let applied = 0
  for (const m of b.library) {
    if (s.library.some((x) => x.uri === m.uri)) continue
    let item = m
    if (!item.imageUrl) item = { ...item, imageUrl: (await publicInfo(item.uri))?.imageUrl }
    saveMedia(item)
    applied++
  }
  // Before the scenarios, which copy their entries.
  for (const schedule of b.schedules ?? []) {
    const local = getState().schedules.find((x) => x.id === schedule.id)
    if (local && compare(schedule.updatedAt, local.updatedAt) !== "update") continue
    let name = schedule.name
    const clash = (n: string) => getState().schedules.some((x) => x.id !== schedule.id && x.name.trim().toLowerCase() === n.trim().toLowerCase())
    for (let i = 2; clash(name); i++) name = `${schedule.name} (${i})`
    saveSchedule({ ...schedule, name }, false)
    applied++
  }
  for (const sc of b.scenarios) {
    const local = getState().scenarios.find((x) => x.id === sc.id)
    if (local && compare(sc.updatedAt, local.updatedAt) !== "update") continue
    let name = sc.name
    const clash = (n: string) => getState().scenarios.some((x) => x.id !== sc.id && x.name.trim().toLowerCase() === n.trim().toLowerCase())
    for (let i = 2; clash(name); i++) name = `${sc.name} (${i})`
    saveScenario({ ...sc, name }, false)
    applied++
  }
  log.info(`Imported ${applied} item(s)`)
  return applied
}

/** Writes the bundle as a JSON file in the temp directory and returns its path. */
export async function saveBundleFile(bundle: Bundle, title: string): Promise<string> {
  const safe = title.replace(/[^\w\- ]+/g, "").trim() || "Sonos Scenarios"
  const path = `${FileManager.temporaryDirectory}/${safe}.sonosscenarios.json`
  await FileManager.writeAsString(path, JSON.stringify(bundle, null, 2))
  return path
}
