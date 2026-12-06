// Sharing scenarios, presets and library items between devices: as a link (AirDrop, Messages) or a JSON file.
// Items keep their id, so importing a newer version later updates instead of duplicating.

import { Script } from "scripting"
import { errorMessage, logger } from "./log"
import { findPreset, getState, saveMedia, savePreset, saveScenario } from "./store"
import { normalizeScenario, playSteps, presetIdsOf } from "./steps"
import { publicInfo } from "./spotify"
import { MediaRef, Preset, Scenario } from "./types"

const log = logger("share")

export interface Bundle {
  format: "sonos-spotify"
  version: 1
  created: number
  presets: Preset[]
  scenarios: Scenario[]
  library: MediaRef[]
}

export function bundleForScenario(sc: Scenario): Bundle {
  const presets = presetIdsOf(sc).map((id) => findPreset(id)).filter((p): p is Preset => !!p)
  const library = playSteps(sc).map((s) => s.media)
  return { format: "sonos-spotify", version: 1, created: Date.now(), presets, scenarios: [sc], library }
}

export function bundleAll(): Bundle {
  const s = getState()
  return { format: "sonos-spotify", version: 1, created: Date.now(), presets: s.presets, scenarios: s.scenarios, library: s.library }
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
    if (b.format !== "sonos-spotify" || !Array.isArray(b.scenarios) || !Array.isArray(b.presets) || !Array.isArray(b.library)) return null
    return b
  } catch (e) {
    log.debug("Not a bundle", errorMessage(e))
    return null
  }
}

export type PlanStatus = "new" | "update" | "same" | "older"

export interface PlanItem {
  kind: "scenario" | "preset" | "media"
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
  for (const raw of b.scenarios) {
    const sc = normalizeScenario(raw)
    const local = s.scenarios.find((x) => x.id === sc.id)
    items.push({ kind: "scenario", name: sc.name, status: local ? compare(sc.updatedAt, local.updatedAt) : "new" })
  }
  for (const p of b.presets) {
    const local = s.presets.find((x) => x.id === p.id)
    items.push({ kind: "preset", name: p.name, status: local ? compare(p.updatedAt, local.updatedAt) : "new" })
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
  for (const p of b.presets) {
    const local = getState().presets.find((x) => x.id === p.id)
    if (local && compare(p.updatedAt, local.updatedAt) !== "update") continue
    savePreset(p, false)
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
  const safe = title.replace(/[^\w\- ]+/g, "").trim() || "Sonos Spotify"
  const path = `${FileManager.temporaryDirectory}/${safe}.sonosspotify.json`
  await FileManager.writeAsString(path, JSON.stringify(bundle, null, 2))
  return path
}
