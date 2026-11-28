// pnpm cli <args>: runs scripting-cli inside the dev workspace (after mirroring app/).
// Example: pnpm cli status --json · pnpm cli docs search "Keychain" --json
import { spawnSync } from "node:child_process"
import { CLI, WORKSPACE, syncApp } from "./workspace.mjs"

syncApp()
const r = spawnSync(CLI, process.argv.slice(2), { cwd: WORKSPACE, stdio: "inherit" })
process.exit(r.status ?? 1)
