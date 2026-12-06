import { Intent, Script } from "scripting"
import { handleCommand } from "./lib/play"
import { errorMessage, logger } from "./lib/log"
import * as spotify from "./lib/spotify"
import { init, saveMedia } from "./lib/store"
import { presentShareScreen } from "./ui/ShareScreen"

const log = logger("intent")

/** A shared Spotify link (share sheet, or a Shortcut passing a link) gets saved to the library. */
async function saveShared(text: string): Promise<string | null> {
  if (!/spotify(\.link|:|\.com)|spoti\.fi/i.test(text)) return null
  const ref = await spotify.mediaFromInput(text)
  if (!ref) return null
  saveMedia(ref)
  log.info(`Saved shared item “${ref.name}”`, ref)
  try {
    await presentShareScreen(ref)
  } catch (e) {
    log.warn("Could not show the share screen (saved anyway)", errorMessage(e))
  }
  return `Saved “${ref.name}”`
}

// Shortcuts / share sheet entry. Input is a scenario name, "list", JSON like
// {"action":"play","scenario":"Kids"}, or a shared Spotify link.
async function run() {
  init(spotify.isConnected())
  const shared = [...(Intent.urlsParameter ?? []), ...(Intent.textsParameter ?? [])].join("\n")
  const param = Intent.shortcutParameter
  log.info("Intent run", { env: Script.env, paramType: param?.type, param: param?.value, shared })
  try {
    const saved = shared ? await saveShared(shared) : null
    if (saved) {
      Script.exit(Intent.text(saved))
      return
    }
    if (param?.type === "text") {
      const savedFromParam = await saveShared(param.value)
      if (savedFromParam) {
        Script.exit(Intent.text(savedFromParam))
        return
      }
    }
    // Typed into “Texts” (or passed as Parameter): a scenario name, "list" or a JSON command.
    const input = param?.value ?? shared.trim()
    const result = await handleCommand(input)
    Script.exit(Intent.text(result.ok ? result.message : `Error: ${result.message}`))
  } catch (e) {
    log.error("Intent failed", e)
    Script.exit(Intent.text(`Error: ${errorMessage(e)}`))
  }
}

run()
