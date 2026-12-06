import { AppIntentManager, AppIntentProtocol, Widget } from "scripting"
import { updateLiveActivity } from "./lib/liveactivity"
import { cacheNowPlaying } from "./lib/nowplaying"
import { getNowPlaying, handleCommand } from "./lib/play"
import * as spotify from "./lib/spotify"
import { init } from "./lib/store"

async function command(action: string) {
  init(spotify.isConnected())
  await handleCommand({ action })
  await updateLiveActivity()
}

// Buttons of the Now Playing Live Activity. They talk to Sonos directly over the local network.
export const TogglePlayIntent = AppIntentManager.register({
  name: "SonosTogglePlayIntent",
  protocol: AppIntentProtocol.LiveActivityIntent,
  perform: async () => command("toggle"),
})

export const NextTrackIntent = AppIntentManager.register({
  name: "SonosNextTrackIntent",
  protocol: AppIntentProtocol.LiveActivityIntent,
  perform: async () => command("next"),
})

export const VolumeUpIntent = AppIntentManager.register({
  name: "SonosVolumeUpIntent",
  protocol: AppIntentProtocol.LiveActivityIntent,
  perform: async () => command("volume_up"),
})

export const VolumeDownIntent = AppIntentManager.register({
  name: "SonosVolumeDownIntent",
  protocol: AppIntentProtocol.LiveActivityIntent,
  perform: async () => command("volume_down"),
})

// Buttons of the Home Screen widget. After the action the widget is told to redraw from the fresh state.
async function widgetCommand(input: unknown) {
  init(spotify.isConnected())
  try {
    await handleCommand(input)
  } finally {
    const np = await getNowPlaying().catch(() => null)
    cacheNowPlaying(np)
    Widget.reloadAll()
    await updateLiveActivity(np)
  }
}

export const WidgetToggleIntent = AppIntentManager.register({
  name: "SonosWidgetToggleIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async () => widgetCommand({ action: "toggle" }),
})

export const WidgetNextIntent = AppIntentManager.register({
  name: "SonosWidgetNextIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async () => widgetCommand({ action: "next" }),
})

export const WidgetVolumeUpIntent = AppIntentManager.register({
  name: "SonosWidgetVolumeUpIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async () => widgetCommand({ action: "volume_up" }),
})

export const WidgetVolumeDownIntent = AppIntentManager.register({
  name: "SonosWidgetVolumeDownIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async () => widgetCommand({ action: "volume_down" }),
})

export const WidgetPlayScenarioIntent = AppIntentManager.register({
  name: "SonosWidgetPlayScenarioIntent",
  protocol: AppIntentProtocol.AppIntent,
  perform: async ({ name }: { name: string }) => widgetCommand({ action: "play", scenario: name }),
})
