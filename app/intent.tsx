import { Intent, Script } from "scripting"
import { afterPlay } from "./lib/liveactivityStart"
import { handleCommand } from "./lib/play"
import { errorMessage, logger } from "./lib/log"
import * as spotify from "./lib/spotify"
import { init, saveMedia } from "./lib/store"
import { parseBundle } from "./lib/share"
import { importFromText } from "./ui/ImportScreen"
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
    // A shared scenario or setup (AirDrop file, link or text): show the import screen.
    const fileTexts: string[] = []
    for (const path of Intent.fileURLsParameter ?? []) {
      try {
        fileTexts.push(await FileManager.readAsString(path))
      } catch (e) {
        log.warn(`Could not read shared file ${path}`, errorMessage(e))
      }
    }
    const paramText = param?.type === "text" ? param.value : ""
    for (const text of [shared, paramText, ...fileTexts]) {
      if (text && parseBundle(text)) {
        await importFromText(text)
        Script.exit(Intent.text("Import finished"))
        return
      }
    }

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
    // Try to start the Live Activity too. iOS may refuse when the app is not in the foreground; that is fine.
    if (result.played) await Promise.race([afterPlay(), new Promise<void>((r) => setTimeout(() => r(), 6000))])
    Script.exit(Intent.text(result.ok ? result.message : `Error: ${result.message}`))
  } catch (e) {
    log.error("Intent failed", e)
    Script.exit(Intent.text(`Error: ${errorMessage(e)}`))
  }
}

run()
