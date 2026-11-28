import { Intent, Script } from "scripting"
import { handleCommand } from "./lib/play"
import { errorMessage, logger } from "./lib/log"
import * as spotify from "./lib/spotify"
import { init, savePlaylist } from "./lib/store"
import { presentShareScreen } from "./ui/ShareScreen"

const log = logger("intent")

/** A shared Spotify link (share sheet, or a Shortcut passing a link) gets saved to the library. */
async function saveShared(text: string): Promise<string | null> {
  if (!/spotify(\.link|:|\.com)|spoti\.fi/i.test(text)) return null
  const ref = await spotify.playlistFromInput(text)
  if (!ref) return null
  savePlaylist(ref)
  log.info(`Saved shared playlist “${ref.name}”`, ref)
  try {
    await presentShareScreen(ref)
  } catch (e) {
    log.warn("Could not show the share screen (saved anyway)", errorMessage(e))
  }
  return `Saved “${ref.name}”`
}

// Shortcuts / share sheet entry. Input is a preset name, "list", JSON like
// {"action":"play","preset":"Kids"}, or a shared Spotify link.
async function run() {
  init(spotify.isConnected())
  const shared = [...(Intent.urlsParameter ?? []), ...(Intent.textsParameter ?? [])].join("\n")
  const param = Intent.shortcutParameter
  log.info("Intent run", { env: Script.env, paramType: param?.type, param: param?.value, shared })
  try {
    if (shared) {
      const saved = await saveShared(shared)
      Script.exit(Intent.text(saved ?? "Error: no Spotify playlist or album link found"))
      return
    }
    if (param?.type === "text") {
      const saved = await saveShared(param.value)
      if (saved) {
        Script.exit(Intent.text(saved))
        return
      }
    }
    const result = await handleCommand(param?.value ?? "")
    Script.exit(Intent.text(result.ok ? result.message : `Error: ${result.message}`))
  } catch (e) {
    log.error("Intent failed", e)
    Script.exit(Intent.text(`Error: ${errorMessage(e)}`))
  }
}

run()
