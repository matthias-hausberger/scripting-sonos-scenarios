import { LiveActivity } from "scripting"
import { errorMessage, logger } from "./log"
import { getNowPlaying } from "./play"
import { NowPlaying } from "./types"

const log = logger("liveactivity")

export const ACTIVITY_NAME = "SonosNowPlaying"

/** Must stay JSON serializable. Only where it plays and whether it plays: the activity cannot follow tracks in the background. */
export interface ActivityState {
  room: string
  playing: boolean
  /** Group the buttons act on; empty when nothing was playing. */
  coordinatorUuid: string
}

export function toActivityState(np: NowPlaying | null): ActivityState {
  if (!np) return { room: "Sonos", playing: false, coordinatorUuid: "" }
  return {
    room: np.members.length > 1 ? `${np.coordinatorName} +${np.members.length - 1}` : np.coordinatorName,
    playing: np.state === "PLAYING" || np.state === "TRANSITIONING",
    coordinatorUuid: np.coordinatorUuid,
  }
}

/** Pushes the current state to every running Now Playing activity. Safe to call when none runs. */
export async function updateLiveActivity(np?: NowPlaying | null) {
  try {
    const ids = await LiveActivity.getAllActivitiesIds()
    if (ids.length === 0) return
    const state = toActivityState(np === undefined ? await getNowPlaying(undefined, false) : np)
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
