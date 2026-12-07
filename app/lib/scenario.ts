// Helpers around scenarios and their steps: migration of the old single-play format, lookups and descriptions.

import { getState, speakerName } from "./store"
import { webUrl } from "./spotify"
import { playStep, startsMusic } from "./steps"
import { GroupTarget, PlayStep, Scenario, SpeakerVolume, Step } from "./types"

export { coverOf, mediaUrisOf, playSteps } from "./steps"

/** A speaker or group in words, without the word “group of”. */
export function describeTarget(t: GroupTarget): string {
  if (t.kind === "playing") return "whatever is playing"
  if (t.kind === "allPlaying") return "all playing speakers"
  if (t.kind === "speaker") return speakerName(t.uuid)
  const speakers = getState().speakers.filter((x) => !x.invisible && (x.coordinator ?? x.uuid) === t.uuid)
  return speakers.length > 1 ? speakers.map((x) => x.name).join(" + ") : speakerName(t.uuid)
}

export function describeSpeakers(speakers: SpeakerVolume[]): string {
  if (speakers.length === 0) return "no speakers"
  return speakers.map((m) => `${speakerName(m.uuid)}${m.volume === null ? "" : ` ${m.volume}`}`).join(", ")
}

export function describeWhere(step: PlayStep): string {
  if (step.where !== "speakers") return describeTarget({ kind: step.where })
  return describeSpeakers(startsMusic(step) ? step.speakers : step.speakers.map((m) => ({ ...m, volume: null })))
}

function describePlay(step: PlayStep): string {
  const where = describeWhere(step)
  if (step.action === "pause") return `Pause ${where}`
  const item = step.media ? `“${step.media.name}”` : "nothing chosen"
  const content = !step.keepCurrent ? item : step.media ? `current music, or ${item}` : "current music"
  const flags = `${step.shuffle && step.media ? ", shuffle" : ""}${step.loop && step.media ? ", loop" : ""}${step.pauseOthers && step.where === "speakers" ? ", pause others" : ""}`
  return `${step.action === "toggle" ? "Toggle" : "Play"} ${content} on ${where}${flags}`
}

export function describeStep(step: Step): string {
  switch (step.type) {
    case "play":
      return describePlay(step)
    case "join":
      return `Add ${speakerName(step.speaker)} to ${describeTarget(step.target)}${step.volume === null ? "" : ` at volume ${step.volume}`}`
    case "leave":
      return `Remove ${speakerName(step.speaker)} from its group`
    case "volume": {
      const who = step.speaker === "all" ? (step.target.kind === "allPlaying" ? "all playing speakers" : `all speakers in ${describeTarget(step.target)}`) : speakerName(step.speaker)
      return step.mode === "set" ? `Set volume of ${who} to ${step.value}` : `Change volume of ${who} by ${step.value > 0 ? "+" : ""}${step.value}`
    }
  }
}

/** One line for lists. */
export function describeScenario(sc: Scenario): string {
  if (sc.steps.length === 0) return "No steps"
  if (sc.steps.length === 1) return describeStep(sc.steps[0])
  return `${sc.steps.length} steps · ${describeStep(sc.steps[0])}`
}

/** The step as the config a Shortcut passes in; `handleCommand` reads it back. */
export function commandFor(step: Step): string {
  const target = (t: GroupTarget) => (t.kind === "playing" ? "playing" : t.kind === "allPlaying" ? "all" : t.uuid)
  switch (step.type) {
    case "play": {
      const starts = startsMusic(step)
      const where =
        step.where === "speakers"
          ? { speakers: step.speakers.map((m) => ({ uuid: m.uuid, name: speakerName(m.uuid), volume: starts ? m.volume ?? undefined : undefined })) }
          : { on: step.where === "playing" ? "playing" : "all" }
      const what =
        starts && step.media
          ? { media: webUrl(step.media.uri), keepCurrent: step.keepCurrent || undefined, shuffle: step.shuffle, loop: step.loop }
          : {}
      return JSON.stringify({ action: step.action, ...where, ...what, pauseOthers: (starts && step.where === "speakers" && step.pauseOthers) || undefined })
    }
    case "join":
      return JSON.stringify({ action: "join", speaker: step.speaker, to: target(step.target), volume: step.volume ?? undefined })
    case "leave":
      return JSON.stringify({ action: "leave", speaker: step.speaker })
    case "volume":
      return JSON.stringify({ action: "volume", speaker: step.speaker, target: step.speaker === "all" ? target(step.target) : undefined, [step.mode]: step.value })
  }
}

/** `canPlay` is false when another step of the scenario already starts music. */
export function newStep(type: Step["type"], canPlay = true): Step {
  const s = getState()
  const first = s.speakers.find((x) => !x.invisible)?.uuid ?? ""
  switch (type) {
    case "play":
      return playStep({ action: canPlay ? "play" : "pause", speakers: s.settings.quickSpeakers })
    case "join":
      return { type, speaker: first, target: { kind: "playing" }, volume: null }
    case "leave":
      return { type, speaker: first }
    case "volume":
      return { type, target: { kind: "playing" }, speaker: "all", mode: "change", value: 5 }
  }
}
