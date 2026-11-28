// pnpm dev: mirror app/ into the dev workspace, keep it in sync, and run the Scripting dev server.
// pnpm sync (--sync-only): mirror once and exit.
import { spawn } from "node:child_process"
import { watch } from "node:fs"
import { join } from "node:path"
import { CLI, PORT, ROOT, SCRIPT_NAME, WORKSPACE, copyDts, lanAddresses, syncApp } from "./workspace.mjs"

const time = () => new Date().toLocaleTimeString()

syncApp()
console.log(`[dev ${time()}] app/ mirrored to ${join(WORKSPACE, "scripts", SCRIPT_NAME)}`)
if (process.argv.includes("--sync-only")) process.exit(0)

let timer = null
watch(join(ROOT, "app"), { recursive: true }, (_event, file) => {
  if (file && file.endsWith(".DS_Store")) return
  clearTimeout(timer)
  timer = setTimeout(() => {
    try {
      syncApp()
      console.log(`[dev ${time()}] synced (${file ?? "app/"})`)
    } catch (e) {
      console.error(`[dev ${time()}] sync failed:`, e.message)
    }
  }, 150)
})
setTimeout(copyDts, 8000)

console.log(`
Scripting dev server for “${SCRIPT_NAME}”
  Port:      ${PORT}  (Bonjour enabled)
  Addresses: ${lanAddresses().map((a) => `http://${a.split(" ")[0]}:${PORT}  ${a.split(" ")[1]}`).join("\n             ") || "none"}

  Phone: Scripting → Dev server / Connect → pick this Mac (or enter an address above).
  First time only:  pnpm phone:create   (creates the script on the phone from this repo)
  Later:            pnpm phone:attach   (select it as the debug script)
`)

const child = spawn(CLI, ["start", "--port", PORT, "--editor=none", "--bonjour", "--no-auto-open"], { cwd: WORKSPACE, stdio: "inherit" })
const stop = () => child.kill("SIGINT")
process.on("SIGINT", stop)
process.on("SIGTERM", stop)
child.on("exit", (code) => process.exit(code ?? 0))
