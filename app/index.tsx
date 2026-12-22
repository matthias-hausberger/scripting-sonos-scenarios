import { Button, List, Navigation, Script, Section, Text } from "scripting"
import { handleCommand } from "./lib/play"
import { errorMessage, exportLog, logger } from "./lib/log"
import * as spotify from "./lib/spotify"
import { init, markBootStarted, resetAll, startedBadlyLastTime } from "./lib/store"
import { Home } from "./ui/Home"
import { importFromText } from "./ui/ImportScreen"

const log = logger("app")

/** Minimal screen with no data dependencies, so it can always be shown, even after a crash on start. */
function SafeMode() {
  const dismiss = Navigation.useDismiss()
  return (
    <List navigationTitle="Safe mode" navigationBarTitleDisplayMode="inline">
      <Section footer={<Text>The last start did not finish. Start normally, or reset the stored data if it keeps happening.</Text>}>
        <Text>The app did not start correctly last time.</Text>
      </Section>
      <Section>
        <Button title="Start normally" systemImage="play.fill" action={() => dismiss()} />
        <Button
          title="Reset all data and start"
          systemImage="trash"
          role="destructive"
          action={() => {
            spotify.forgetClientId()
            resetAll()
            dismiss()
          }}
        />
        <Button title="Copy log" systemImage="doc.on.doc" action={() => Pasteboard.setString(exportLog())} />
        <Button title="Close" systemImage="xmark" action={() => Script.exit()} />
      </Section>
    </List>
  )
}

async function present(element: any, fullScreen = false) {
  await Navigation.present({ element, modalPresentationStyle: fullScreen ? "fullScreen" : "pageSheet" })
}

const INSTANCE_KEY = "v2.appInstance"

/**
 * Only one copy of the app stays open: the newest one wins, as with a `run_single` URL. This also covers starts
 * that do not use such a URL.
 */
function closeOlderInstances() {
  const id = String(Math.random())
  Storage.set(INSTANCE_KEY, id)
  setInterval(() => {
    const newest = Storage.get<string>(INSTANCE_KEY)
    if (newest && newest !== id) Script.exit()
  }, 500)
}

async function run() {
  const params = Script.queryParameters ?? {}
  if (params.scenario || params.action) {
    // Started from a run URL (scripting://run/…?scenario=…): play and leave.
    init(spotify.isConnected())
    log.info("Started with query parameters", params)
    try {
      const result = await handleCommand(params)
      if (!result.ok) await Dialog.alert({ title: "Sonos Scenarios", message: result.message })
    } catch (e) {
      log.error("Run URL command failed", e)
      await Dialog.alert({ title: "Playback failed", message: errorMessage(e) })
    }
    Script.exit()
    return
  }

  closeOlderInstances()
  log.info("Started", { queryParameters: params, source: Script.invocation.source })

  if (typeof params.import === "string") {
    // Opened from a share link (AirDrop, Messages, QR): show what it contains, then continue to the app.
    init(spotify.isConnected())
    try {
      if (!(await importFromText(params.import))) await Dialog.alert({ title: "Cannot import", message: "This link does not contain a Sonos Scenarios share." })
    } catch (e) {
      log.error("Import link failed", e)
      await Dialog.alert({ title: "Import failed", message: errorMessage(e) })
    }
  }

  try {
    const crashedLastTime = startedBadlyLastTime()
    markBootStarted()
    if (crashedLastTime) await present(<SafeMode />)
    init(spotify.isConnected())
    // Full screen has no swipe-down escape. If the first render never happens (blank screen), quit
    // after a few seconds; the next start then opens the safe mode.
    setTimeout(() => {
      if (startedBadlyLastTime()) {
        log.error("Home did not render within 6 s; quitting")
        Script.exit()
      }
    }, 6000)
    await present(<Home params={params} />, true)
  } catch (e) {
    log.error("Start failed", e)
    await Dialog.alert({ title: "Could not start", message: errorMessage(e) })
  }
  Script.exit()
}

run()
