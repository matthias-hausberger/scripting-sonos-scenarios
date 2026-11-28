import { Navigation, Script } from "scripting"
import { handleCommand } from "./lib/play"
import { errorMessage, logger } from "./lib/log"
import * as spotify from "./lib/spotify"
import { init } from "./lib/store"
import { Home } from "./ui/Home"

const log = logger("app")

async function run() {
  init(spotify.isConnected())
  const params = Script.queryParameters ?? {}
  if (params.preset || params.action) {
    // Started from a run URL (scripting://run/…?preset=…): play and leave.
    log.info("Started with query parameters", params)
    try {
      const result = await handleCommand(params)
      if (!result.ok) await Dialog.alert({ title: "Sonos Spotify", message: result.message })
    } catch (e) {
      log.error("Run URL command failed", e)
      await Dialog.alert({ title: "Playback failed", message: errorMessage(e) })
    }
    Script.exit()
    return
  }
  await Navigation.present({ element: <Home />, modalPresentationStyle: "fullScreen" })
  Script.exit()
}

run()
