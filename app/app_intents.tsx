import { AppIntentManager, AppIntentProtocol, Widget } from "scripting"
import { updateLiveActivity } from "./lib/liveactivity"
import { cacheNowPlaying, saveWidgetRun } from "./lib/nowplaying"
import { getNowPlaying, handleCommand } from "./lib/play"
import * as spotify from "./lib/spotify"
import { init } from "./lib/store"

type Target = { uuid?: string }

/** `uuid` is the group the button was drawn for, so a press never touches another group. */
async function command(action: string, uuid?: string) {
  init(spotify.isConnected())
  await handleCommand({ action, coordinator: uuid })
  await updateLiveActivity()
}

// Buttons of the Now Playing Live Activity. They talk to Sonos directly over the local network.
export const TogglePlayIntent = AppIntentManager.register({
  name: "SonosTogglePlayIntent",
  protocol: AppIntentProtocol.LiveActivityIntent,
  perform: async ({ uuid }: Target) => command("toggle", uuid),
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
  perform: async ({ uuid }: Target) => command("volume_up", uuid),
})

export const VolumeDownIntent = AppIntentManager.register({
  name: "SonosVolumeDownIntent",
  protocol: AppIntentProtocol.LiveActivityIntent,
  perform: async ({ uuid }: Target) => command("volume_down", uuid),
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
  perform: async ({ uuid }: Target) => widgetCommand({ action: "toggle", coordinator: uuid }),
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
  perform: async ({ uuid }: Target) => widgetCommand({ action: "volume_up", coordinator: uuid }),
})

export const WidgetVolumeDownIntent = AppIntentManager.register({
  name: "SonosWidgetVolumeDownIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async ({ uuid }: Target) => widgetCommand({ action: "volume_down", coordinator: uuid }),
})

export const WidgetPlayScenarioIntent = AppIntentManager.register({
  name: "SonosWidgetPlayScenarioIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async ({ id }: { id: string }) => widgetCommand({ action: "play", id }),
})
