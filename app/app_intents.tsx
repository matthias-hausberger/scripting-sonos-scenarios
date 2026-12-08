import { AppIntentManager, AppIntentProtocol, Widget } from "scripting"
import { updateLiveActivity } from "./lib/liveactivity"
import { Change, cacheNowPlaying, knownNowPlaying, press, saveWidgetRun } from "./lib/nowplaying"
import { VOLUME_STEP, getNowPlaying, handleCommand } from "./lib/play"
import * as spotify from "./lib/spotify"
import { init } from "./lib/store"

type Target = { uuid?: string }

/** `uuid` is the group the button was drawn for, so a press never touches another group. */
async function command(action: string, uuid?: string) {
  init(spotify.isConnected())
  await handleCommand({ action, coordinator: uuid })
  const np = await getNowPlaying(undefined, false).catch(() => null)
  cacheNowPlaying(np)
  await updateLiveActivity(np)
}

/** Volume and play/pause: the widget and the Live Activity show the result before Sonos has answered. */
async function pressButton(change: Change, uuid?: string) {
  init(spotify.isConnected())
  const np = (uuid ? knownNowPlaying(uuid) : null) ?? (await getNowPlaying(uuid, false).catch(() => null))
  if (!np) return
  const confirmed = await press(np, change, (next) => {
    Widget.reloadAll()
    return updateLiveActivity(next)
  })
  if (!confirmed) return
  cacheNowPlaying(confirmed)
  Widget.reloadAll()
  await updateLiveActivity(confirmed)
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
  try {
    ok = (await handleCommand(input)).ok
  } finally {
    if (input.action === "play") saveWidgetRun(String(input.id), ok)
    const np = await getNowPlaying(undefined, false).catch(() => null)
    cacheNowPlaying(np)
    Widget.reloadAll()
    await updateLiveActivity(np)
  }
}

export const WidgetToggleIntent = AppIntentManager.register({
  name: "SonosWidgetToggleIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async ({ uuid }: Target) => pressButton({ toggle: true }, uuid),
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
  perform: async ({ uuid }: Target) => pressButton({ volume: VOLUME_STEP }, uuid),
})

export const WidgetVolumeDownIntent = AppIntentManager.register({
  name: "SonosWidgetVolumeDownIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async ({ uuid }: Target) => pressButton({ volume: -VOLUME_STEP }, uuid),
})

export const WidgetPlayScenarioIntent = AppIntentManager.register({
  name: "SonosWidgetPlayScenarioIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async ({ id }: { id: string }) => widgetCommand({ action: "play", id }),
})
