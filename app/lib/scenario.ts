// Helpers around scenarios and their steps: migration of the old single-play format, lookups and descriptions.

import { findPreset, getState, speakerName } from "./store"
import { GroupTarget, Scenario, Step } from "./types"

export { coverOf, mediaUrisOf, normalizeScenario, playSteps, presetIdsOf } from "./steps"

export function describeTarget(t: GroupTarget): string {
  if (t.kind === "playing") return "the playing group"
  if (t.kind === "preset") return `the group of “${findPreset(t.presetId)?.name ?? "missing preset"}”`
  return `the group of ${speakerName(t.uuid)}`
}

export function describeStep(step: Step): string {
  switch (step.type) {
    case "play":
      return `Play “${step.media.name}” on ${findPreset(step.presetId)?.name ?? "missing preset"}${step.shuffle ? ", shuffle" : ""}${step.loop ? ", loop" : ""}${step.pauseOthers ? ", pause others" : ""}`
    case "join":
      return `Add ${speakerName(step.speaker)} to ${describeTarget(step.target)}${step.volume === null ? "" : ` at volume ${step.volume}`}`
    case "leave":
      return `Remove ${speakerName(step.speaker)} from its group`
    case "volume": {
      const who = step.speaker === "all" ? `all speakers in ${describeTarget(step.target)}` : speakerName(step.speaker)
      return step.mode === "set" ? `Set volume of ${who} to ${step.value}` : `Change volume of ${who} by ${step.value > 0 ? "+" : ""}${step.value}`
    }
    case "pause":
      return `Pause ${describeTarget(step.target)}`
  }
}

/** One line for lists. */
export function describeScenario(sc: Scenario): string {
  if (sc.steps.length === 0) return "No steps"
  if (sc.steps.length === 1) return describeStep(sc.steps[0])
  return `${sc.steps.length} steps · ${describeStep(sc.steps[0])}`
}

export function newStep(type: Step["type"]): Step {
  const s = getState()
  const first = s.speakers.find((x) => !x.invisible)?.uuid ?? ""
  switch (type) {
    case "play":
      return { type, presetId: s.presets[0]?.id ?? "", media: s.library[0] ?? { uri: "", name: "", kind: "playlist" }, shuffle: false, loop: false, pauseOthers: false }
    case "join":
      return { type, speaker: first, target: { kind: "playing" }, volume: null }
    case "leave":
      return { type, speaker: first }
    case "volume":
      return { type, target: { kind: "playing" }, speaker: "all", mode: "change", value: 5 }
    case "pause":
      return { type, target: { kind: "playing" } }
  }
}
