import { AppIntentManager, AppIntentProtocol, Widget } from "scripting"
import { expireLiveActivity, updateLiveActivity } from "./lib/liveactivity"
import { errorMessage, logger } from "./lib/log"
import { Change, cacheNowPlaying, knownNowPlaying, optimistic, pendingNowPlaying, press, toggleExpanded } from "./lib/nowplaying"
import { WIDGET_VOLUME_STEP, getNowPlaying, handleCommand } from "./lib/play"
import * as spotify from "./lib/spotify"
import { init } from "./lib/store"
import { NowPlaying } from "./lib/types"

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
  if (pendingNowPlaying()) return
  if (!fresh) return void (await expireLiveActivity(null))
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
  perform: async ({ uuid }: Target) => pressButton({ volume: WIDGET_VOLUME_STEP }, uuid),
})

export const VolumeDownIntent = AppIntentManager.register({
  name: "SonosVolumeDownIntent",
  protocol: AppIntentProtocol.LiveActivityIntent,
  perform: async ({ uuid }: Target) => pressButton({ volume: -WIDGET_VOLUME_STEP }, uuid),
})

// Buttons of the Home Screen widget. After the action the widget is told to redraw from the fresh state.
async function widgetCommand(input: Record<string, unknown>) {
  init(spotify.isConnected())
  try {
    const result = await handleCommand(input)
    if (!result.ok) widgetLog.warn("Command failed", result.message)
    // An ignored press leaves the running scenario alone and only shows its state again.
    if (result.skipped) return Widget.reloadAll()
  } catch (e) {
    widgetLog.error("Command failed", errorMessage(e))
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
  perform: async ({ uuid }: Target) => pressButton({ volume: WIDGET_VOLUME_STEP }, uuid, true),
})

export const WidgetVolumeDownIntent = AppIntentManager.register({
  name: "SonosWidgetVolumeDownIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async ({ uuid }: Target) => pressButton({ volume: -WIDGET_VOLUME_STEP }, uuid, true),
})

export const WidgetExpandIntent = AppIntentManager.register({
  name: "SonosWidgetExpandIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async ({ uuid }: { uuid: string }) => {
    init(spotify.isConnected())
    // Open or close right away with what is known, and ask Sonos meanwhile: speakers may have joined or left.
    const request = getNowPlaying(uuid, false).catch(() => null)
    const known = knownNowPlaying(uuid)
    const show = (np: NowPlaying) => {
      cacheNowPlaying(np)
      Widget.reloadAll()
    }
    if (known) {
      toggleExpanded(known)
      show(optimistic(known))
    }
    const fresh = await request
    if (!fresh || pendingNowPlaying()) return
    if (!known && fresh.coordinatorUuid === uuid) toggleExpanded(fresh)
    show(fresh)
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
