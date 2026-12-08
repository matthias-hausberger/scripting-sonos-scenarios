// Shared helpers for the Scripting dev workspace (.scripting-dev/, git-ignored).
// The repo's app/ folder is the source of truth; it is mirrored one way into
// .scripting-dev/scripts/<name>/, which scripting-cli syncs with the phone.
import { execFileSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import os from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
export const WORKSPACE = process.env.SCRIPTING_WORKSPACE ?? join(ROOT, ".scripting-dev")
/** Its own name on the phone, so it sits next to an installed release. */
export const SCRIPT_NAME = "[DEV] Sonos Scenarios"
export const PORT = process.env.SCRIPTING_PORT ?? "4400"
export const CLI = join(ROOT, "node_modules", ".bin", "scripting-cli")

const target = join(WORKSPACE, "scripts", SCRIPT_NAME)

/** Mirrors app/ into the workspace. */
export function syncApp() {
  mkdirSync(target, { recursive: true })
  const config = join(WORKSPACE, "scripting.config.json")
  if (!existsSync(config)) writeFileSync(config, JSON.stringify({ editor: "none" }, null, 2))
  execFileSync("rsync", ["-a", "--delete", "--exclude", "script.json", "--exclude", ".DS_Store", `${join(ROOT, "app")}/`, `${target}/`])
  syncManifest()
  copyDts()
}

/** script.json is App-managed: after the first write (under the dev name), only the share sheet input types follow the repo. */
function syncManifest() {
  const source = join(ROOT, "app", "script.json")
  const dest = join(target, "script.json")
  if (!existsSync(dest)) {
    const manifest = JSON.parse(readFileSync(source, "utf8"))
    return writeFileSync(dest, `${JSON.stringify({ ...manifest, name: SCRIPT_NAME }, null, 2)}\n`)
  }
  const { intentInputTypes } = JSON.parse(readFileSync(source, "utf8"))
  const current = JSON.parse(readFileSync(dest, "utf8"))
  if (JSON.stringify(current.intentInputTypes) === JSON.stringify(intentInputTypes)) return
  writeFileSync(dest, `${JSON.stringify({ ...current, intentInputTypes }, null, 2)}\n`)
}

/** Copies the App's current type declarations into dts/ for `pnpm typecheck`. */
export function copyDts() {
  const src = join(WORKSPACE, "dts")
  if (!existsSync(src)) return
  mkdirSync(join(ROOT, "dts"), { recursive: true })
  for (const f of readdirSync(src).filter((f) => f.endsWith(".d.ts"))) copyFileSync(join(src, f), join(ROOT, "dts", f))
}

export function lanAddresses() {
  return Object.entries(os.networkInterfaces())
    .flatMap(([name, list]) => (list ?? []).filter((i) => i.family === "IPv4" && !i.internal).map((i) => `${i.address} (${name})`))
}
