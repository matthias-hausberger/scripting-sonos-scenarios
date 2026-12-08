import { LiveActivity, Script } from "scripting"
import { errorMessage, logger } from "./log"
import { getNowPlaying } from "./play"
import { NowPlaying } from "./types"

const log = logger("liveactivity")

export const ACTIVITY_NAME = "SonosNowPlaying"

/** Must stay JSON serializable. No track info: the activity cannot follow tracks in the background. */
export interface ActivityState {
  room: string
  playing: boolean
  /** As of the last update, so a press on a volume button shows its result. */
  volume?: string
  /** Group the buttons act on; empty when nothing was playing. */
  coordinatorUuid: string
}

/** Run URL for taps outside the buttons: opens the app on Now Playing of this group. */
export function nowPlayingURL(uuid?: string): string {
  return Script.createRunSingleURLScheme(Script.name, { open: "nowplaying", group: uuid ?? "" })
}

/** The average of the group's speakers. */
export function volumeSummary(np: NowPlaying): string {
  return String(Math.round(np.members.reduce((sum, m) => sum + m.volume, 0) / Math.max(1, np.members.length)))
}

export function toActivityState(np: NowPlaying | null): ActivityState {
  if (!np) return { room: "Sonos", playing: false, coordinatorUuid: "" }
  return {
    room: np.members.length > 1 ? `${np.coordinatorName} +${np.members.length - 1}` : np.coordinatorName,
    playing: np.state === "PLAYING" || np.state === "TRANSITIONING",
    volume: volumeSummary(np),
    coordinatorUuid: np.coordinatorUuid,
  }
}

const IDLE_KEY = "v2.liveActivityIdleSince"
const IDLE_MS = 5 * 60 * 1000

/** When a running activity will be due to end, if nothing is seen playing until then. */
export function idleDeadline(): number | null {
  const since = Storage.get<number>(IDLE_KEY)
  return since == null ? null : since + IDLE_MS
}

export function resetIdleTime() {
  Storage.remove(IDLE_KEY)
}

/**
 * Ends the activity when nothing has played for 5 minutes; `np` is null when nothing plays or Sonos does not answer.
 * No code runs on its own, so this happens at the first call after that time. Returns true if it ended.
 */
export async function expireLiveActivity(np: NowPlaying | null): Promise<boolean> {
  try {
    if (np && (np.state === "PLAYING" || np.state === "TRANSITIONING")) {
      resetIdleTime()
      return false
    }
    const ids = await LiveActivity.getAllActivitiesIds()
    const deadline = idleDeadline()
    if (ids.length === 0) resetIdleTime()
    else if (deadline === null) Storage.set(IDLE_KEY, Date.now())
    else if (Date.now() >= deadline) {
      for (const id of ids) {
        const activity = await LiveActivity.from<ActivityState>(id, ACTIVITY_NAME)
        await activity?.end(toActivityState(np), { dismissTimeInterval: 0 })
      }
      resetIdleTime()
      log.info("Live Activity ended: nothing played for 5 minutes")
      return true
    }
  } catch (e) {
    log.debug("Ending the idle Live Activity failed", errorMessage(e))
  }
  return false
}

/** Pushes the current state to every running Now Playing activity. Safe to call when none runs. */
export async function updateLiveActivity(np?: NowPlaying | null) {
  try {
    const ids = await LiveActivity.getAllActivitiesIds()
    if (ids.length === 0) return
    const current = np === undefined ? await getNowPlaying(undefined, false) : np
    if (await expireLiveActivity(current)) return
    const state = toActivityState(current)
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
