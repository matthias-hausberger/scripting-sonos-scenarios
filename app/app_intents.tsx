import { AppIntentManager, AppIntentProtocol, Widget } from "scripting"
import { updateLiveActivity } from "./lib/liveactivity"
import { errorMessage, logger } from "./lib/log"
import { Change, cacheNowPlaying, knownNowPlaying, optimistic, pendingNowPlaying, press, saveWidgetRun, toggleExpanded } from "./lib/nowplaying"
import { VOLUME_STEP, getNowPlaying, handleCommand } from "./lib/play"
import * as spotify from "./lib/spotify"
import { init } from "./lib/store"

type Target = { uuid?: string }
const widgetLog = logger("widget")

/** `uuid` is the group the button was drawn for, so a press never touches another group. */
async function command(action: string, uuid?: string) {
  init(spotify.isConnected())
  await handleCommand({ action, coordinator: uuid })
  const np = await getNowPlaying(undefined, false).catch(() => null)
  cacheNowPlaying(np)
  await updateLiveActivity(np)
}

/** Handles relative volume and playback changes from the widget or Live Activity. */
async function pressButton(change: Change, uuid?: string, fromWidget = false) {
  const started = Date.now()
  init(spotify.isConnected())
  if (fromWidget) widgetLog.debug("Button received", { uuid, ...change })
  const np = (uuid ? knownNowPlaying(uuid) : null) ?? (await getNowPlaying(uuid, false).catch(() => null))
  if (!np || (uuid && np.coordinatorUuid !== uuid)) {
    if (fromWidget) widgetLog.debug("Button group unavailable", { uuid, elapsedMs: Date.now() - started })
    return
  }
  const confirmed = await press(np, change, (next) => {
    if (fromWidget) return
    Widget.reloadAll()
    return updateLiveActivity(next)
  })
  if (!confirmed) return
  cacheNowPlaying(confirmed)
  // Refresh the Scripting widget after the confirmed snapshot is available.
  Widget.reloadAll()
  if (fromWidget) widgetLog.debug("Refresh requested", { uuid, elapsedMs: Date.now() - started })
  await updateLiveActivity(confirmed)
  // The press worked on the speakers known before; the group may have changed since.
  const fresh = await getNowPlaying(uuid, false).catch(() => null)
  if (!fresh || pendingNowPlaying()) return
  cacheNowPlaying(fresh)
  Widget.reloadAll()
  await updateLiveActivity(fresh)
}

// Buttons of the Now Playing Live Activity. They talk to Sonos directly over the local network.
export const TogglePlayIntent = AppIntentManager.register({
  name: "SonosTogglePlayIntent",
  protocol: AppIntentProtocol.LiveActivityIntent,
  perform: async ({ uuid }: Target) => pressButton({ toggle: true }, uuid),
})

export const PreviousTrackIntent = AppIntentManager.register({
  name: "SonosPreviousTrackIntent",
  protocol: AppIntentProtocol.LiveActivityIntent,
  perform: async ({ uuid }: Target) => command("previous", uuid),
})

export const NextTrackIntent = AppIntentManager.register({
  name: "SonosNextTrackIntent",
  protocol: AppIntentProtocol.LiveActivityIntent,
  perform: async ({ uuid }: Target) => command("next", uuid),
})

export const VolumeUpIntent = AppIntentManager.register({
  name: "SonosVolumeUpIntent",
  protocol: AppIntentProtocol.LiveActivityIntent,
  perform: async ({ uuid }: Target) => pressButton({ volume: VOLUME_STEP }, uuid),
})

export const VolumeDownIntent = AppIntentManager.register({
  name: "SonosVolumeDownIntent",
  protocol: AppIntentProtocol.LiveActivityIntent,
  perform: async ({ uuid }: Target) => pressButton({ volume: -VOLUME_STEP }, uuid),
})

// Buttons of the Home Screen widget. After the action the widget is told to redraw from the fresh state.
async function widgetCommand(input: Record<string, unknown>) {
  init(spotify.isConnected())
  let ok = false
  let skipped = false
  try {
    const result = await handleCommand(input)
    ok = result.ok
    skipped = !!result.skipped
    if (!ok) widgetLog.warn("Command failed", result.message)
  } catch (e) {
    widgetLog.error("Command failed", errorMessage(e))
  } finally {
    // An ignored press leaves the running scenario alone and only redraws the button.
    if (skipped) Widget.reloadAll()
    else await showResult(input, ok)
  }
}

async function showResult(input: Record<string, unknown>, ok: boolean) {
  if (input.action === "play") {
    saveWidgetRun(String(input.id), ok)
    Widget.reloadAll()
  }
  const np = await getNowPlaying(undefined, false).catch(() => null)
  cacheNowPlaying(np)
  Widget.reloadAll()
  await updateLiveActivity(np)
}

export const WidgetToggleIntent = AppIntentManager.register({
  name: "SonosWidgetToggleIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async ({ uuid }: Target) => pressButton({ toggle: true }, uuid, true),
})

export const WidgetPreviousIntent = AppIntentManager.register({
  name: "SonosWidgetPreviousIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async ({ uuid }: Target) => widgetCommand({ action: "previous", coordinator: uuid }),
})

export const WidgetNextIntent = AppIntentManager.register({
  name: "SonosWidgetNextIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async ({ uuid }: Target) => widgetCommand({ action: "next", coordinator: uuid }),
})

export const WidgetVolumeUpIntent = AppIntentManager.register({
  name: "SonosWidgetVolumeUpIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async ({ uuid }: Target) => pressButton({ volume: VOLUME_STEP }, uuid, true),
})

export const WidgetVolumeDownIntent = AppIntentManager.register({
  name: "SonosWidgetVolumeDownIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async ({ uuid }: Target) => pressButton({ volume: -VOLUME_STEP }, uuid, true),
})

export const WidgetExpandIntent = AppIntentManager.register({
  name: "SonosWidgetExpandIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async ({ uuid }: { uuid: string }) => {
    init(spotify.isConnected())
    // Ask Sonos first: speakers may have joined or left since the widget was drawn.
    const fresh = await getNowPlaying(uuid, false).catch(() => null)
    const np = fresh ? optimistic(fresh) : knownNowPlaying(uuid)
    if (!np) return
    // A different leader means the old group is gone: show the new one instead of toggling.
    if (np.coordinatorUuid === uuid) toggleExpanded(np)
    cacheNowPlaying(np)
    Widget.reloadAll()
  },
})

export const WidgetSpeakerVolumeIntent = AppIntentManager.register({
  name: "SonosWidgetSpeakerVolumeIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async ({ uuid, member, delta }: { uuid: string; member: string; delta: number }) => pressButton({ volume: delta, member }, uuid, true),
})

export const WidgetPlayScenarioIntent = AppIntentManager.register({
  name: "SonosWidgetPlayScenarioIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async ({ id }: { id: string }) => widgetCommand({ action: "play", id }),
})
