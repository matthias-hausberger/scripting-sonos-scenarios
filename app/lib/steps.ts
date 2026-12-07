// Pure helpers on scenario data (no dependency on the store).

import { MediaRef, PlayStep, Scenario } from "./types"

export function playSteps(sc: Scenario): PlayStep[] {
  return sc.steps.filter((s): s is PlayStep => s.type === "play")
}

/** The first thing the scenario plays, used for its cover. */
export function coverOf(sc: Scenario): MediaRef | undefined {
  return playSteps(sc)[0]?.media
}

export function mediaUrisOf(sc: Scenario): string[] {
  return playSteps(sc).map((s) => s.media.uri)
}
