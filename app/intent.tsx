import { Intent, Script } from "scripting"
import { afterPlay } from "./lib/liveactivityStart"
import { handleCommand, stripComments } from "./lib/play"
import { errorMessage, logger } from "./lib/log"
import * as spotify from "./lib/spotify"
import { getState, init, saveMedia } from "./lib/store"
import { parseBundle } from "./lib/share"
import { importFromText } from "./ui/ImportScreen"
import { openMedia } from "./ui/MediaSheet"

const log = logger("intent")

/** A shared Spotify link (share sheet, or a Shortcut passing a link) opens the play screen. */
async function openShared(text: string): Promise<string | null> {
  if (!/spotify(\.link|:|\.com)|spoti\.fi/i.test(text)) return null
  const ref = await spotify.mediaFromInput(text)
  if (!ref) return null
  log.info(`Shared item “${ref.name}”`, ref)
  try {
    await openMedia(ref)
  } catch (e) {
    log.warn("Could not show the play screen, saving instead", errorMessage(e))
    saveMedia(ref)
  }
  return getState().library.some((m) => m.uri === ref.uri) ? `“${ref.name}” is in your library` : `“${ref.name}” was not saved`
}

// Shortcuts / share sheet entry. Input is a scenario id, "list", JSON like {"action":"play","speakers":["Kids"]}
// (optionally after a /* comment */), or a shared Spotify link.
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

    // A JSON command may contain a Spotify link, so it is checked before shared links.
    const command = [paramText, shared].map(stripComments).find((t) => t.startsWith("{"))
    if (!command) {
      for (const text of [shared, paramText]) {
        const opened = text ? await openShared(text) : null
        if (opened) {
          Script.exit(Intent.text(opened))
          return
        }
      }
    }
    // Typed into “Texts” (or passed as Parameter): a scenario name, "list" or a JSON command.
    const input = command ?? param?.value ?? shared.trim()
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
