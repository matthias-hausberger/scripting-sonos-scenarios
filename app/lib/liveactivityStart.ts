import { LiveActivity, Widget } from "scripting"
import NowPlayingActivity from "../live_activity"
import { resetIdleTime, toActivityState } from "./liveactivity"
import { errorMessage, logger } from "./log"
import { refreshNowPlaying } from "./nowplaying"
import { getNowPlaying } from "./play"
import { getState } from "./store"

const log = logger("liveactivity")

/** Starts a Now Playing Live Activity. Throws a readable error if iOS refuses. */
export async function startNowPlayingActivity() {
  if (!(await LiveActivity.areActivitiesEnabled())) {
    throw new Error("Live Activities are turned off for Scripting (iOS Settings → Scripting → Live Activities).")
  }
  const np = await getNowPlaying(undefined, false).catch(() => null)
  resetIdleTime()
  const started = await NowPlayingActivity().start(toActivityState(np))
  if (!started) throw new Error("iOS did not start the Live Activity.")
}

/** After something started playing from the app: refresh Now Playing, widgets, and start the Live Activity if wanted. */
export async function afterPlay() {
  const np = await refreshNowPlaying()
  try {
    Widget.reloadAll()
    if (!np || !getState().settings.liveActivityOnPlay) return
    if ((await LiveActivity.getAllActivitiesIds()).length > 0) return
    await startNowPlayingActivity()
  } catch (e) {
    log.debug("Auto-start of the Live Activity skipped", errorMessage(e))
  }
}
