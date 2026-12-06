// Pure helpers on scenario data (no dependency on the store).

import { GroupTarget, MediaRef, PlayStep, Scenario, Step } from "./types"

/** Turns stored or imported data (including the old format with presetId/media on the scenario) into a Scenario. */
export function normalizeScenario(raw: any): Scenario {
  const steps: Step[] = Array.isArray(raw.steps)
    ? raw.steps
    : [
        {
          type: "play",
          presetId: raw.presetId,
          media: raw.media,
          shuffle: !!raw.shuffle,
          loop: !!raw.loop,
          pauseOthers: !!raw.pauseOthers,
        } as PlayStep,
      ]
  return { id: raw.id, updatedAt: raw.updatedAt, name: raw.name, steps: steps.filter((s) => s && s.type) }
}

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

function targetPresetId(t: GroupTarget): string[] {
  return t.kind === "preset" ? [t.presetId] : []
}

export function presetIdsOf(sc: Scenario): string[] {
  const ids = new Set<string>()
  for (const s of sc.steps) {
    if (s.type === "play") ids.add(s.presetId)
    else if (s.type === "join" || s.type === "volume" || s.type === "pause") targetPresetId(s.target).forEach((id) => ids.add(id))
  }
  return [...ids]
}

