import { LiveActivity } from "scripting"
import { errorMessage, logger } from "./log"
import { getNowPlaying } from "./play"
import { NowPlaying } from "./types"

const log = logger("liveactivity")

export const ACTIVITY_NAME = "SonosNowPlaying"

/** Must stay JSON serializable; this is what the Lock Screen / Dynamic Island renders. */
export interface ActivityState {
  title: string
  artist: string
  room: string
  playing: boolean
  volume: string
}

export function toActivityState(np: NowPlaying | null): ActivityState {
  if (!np) return { title: "Nothing playing", artist: "", room: "", playing: false, volume: "" }
  const volumes = np.members.map((m) => m.volume)
  return {
    title: np.title || "Playing",
    artist: np.artist,
    room: np.members.length > 1 ? `${np.coordinatorName} +${np.members.length - 1}` : np.coordinatorName,
    playing: np.state === "PLAYING" || np.state === "TRANSITIONING",
    volume: volumes.length === 1 ? String(volumes[0]) : `${Math.min(...volumes)}–${Math.max(...volumes)}`,
  }
}

/** Pushes the current state to every running Now Playing activity. Safe to call when none runs. */
export async function updateLiveActivity(np?: NowPlaying | null) {
  try {
    const ids = await LiveActivity.getAllActivitiesIds()
    if (ids.length === 0) return
    const state = toActivityState(np === undefined ? await getNowPlaying() : np)
    for (const id of ids) {
      const activity = await LiveActivity.from<ActivityState>(id, ACTIVITY_NAME)
      await activity?.update(state)
    }
  } catch (e) {
    log.debug("Live Activity update failed", errorMessage(e))
  }
}

export async function stopLiveActivities() {
  try {
    await LiveActivity.endAllActivities({ dismissTimeInterval: 0 })
  } catch (e) {
    log.warn("Ending Live Activities failed", errorMessage(e))
  }
}
