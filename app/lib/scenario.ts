// Helpers around scenarios and their steps: migration of the old single-play format, lookups and descriptions.

import { getState, speakerName } from "./store"
import { webUrl } from "./spotify"
import { playStep, startsMusic } from "./steps"
import { PlayStep, PlayWhere, Scenario, SpeakerVolume, Step, VolumeStep } from "./types"

export { coverOf, mediaUrisOf, playSteps } from "./steps"

const WHERE_WORDS: Record<Exclude<PlayWhere, "speakers">, string> = { playing: "whatever is playing", allPlaying: "all playing speakers" }
const ON_WORDS: Record<Exclude<PlayWhere, "speakers">, string> = { playing: "playing", allPlaying: "all" }

export function describeSpeakers(speakers: SpeakerVolume[]): string {
  if (speakers.length === 0) return "no speakers"
  return speakers.map((m) => `${speakerName(m.uuid)}${m.volume === null ? "" : ` ${m.volume}`}`).join(", ")
}

export function describeWhere(step: PlayStep): string {
  if (step.where !== "speakers") return WHERE_WORDS[step.where]
  return describeSpeakers(startsMusic(step) ? step.speakers : step.speakers.map((m) => ({ ...m, volume: null })))
}

function describePlay(step: PlayStep): string {
  const where = describeWhere(step)
  const only = step.where === "speakers" && step.wholeGroup === false
  if (step.action === "pause") return `Pause ${only ? "only " : ""}${where}`
  const item = step.media ? `“${step.media.name}”` : "nothing chosen"
  const content = !step.keepCurrent ? item : step.media ? `current music, or ${item}` : "current music"
  const flags = `${step.shuffle && step.media ? ", shuffle" : ""}${step.loop && step.media ? ", loop" : ""}${step.pauseOthers && step.where === "speakers" ? ", pause others" : ""}${step.action === "toggle" && only ? ", pausing only these" : ""}`
  return `${step.action === "toggle" ? "Toggle" : "Play"} ${content} on ${where}${flags}`
}

function describeVolume(step: VolumeStep): string {
  const amount = (v: number) => (step.mode === "set" ? String(v) : `${v > 0 ? "+" : ""}${v}`)
  const verb = step.mode === "set" ? "Set volume" : "Change volume"
  if (step.where === "speakers" && !step.wholeGroup) return `${verb}: ${step.speakers.map((m) => `${speakerName(m.uuid)} ${amount(m.value)}`).join(", ") || "no speakers"}`
  const who = step.where === "speakers" ? `the group of ${speakerName(step.speakers[0]?.uuid ?? "")}` : WHERE_WORDS[step.where]
  return `${verb} of ${who} ${step.mode === "set" ? "to" : "by"} ${amount(step.value)}`
}

export function describeStep(step: Step): string {
  switch (step.type) {
    case "play":
      return describePlay(step)
    case "join":
      return `Add ${speakerName(step.speaker)} to ${step.target.kind === "playing" ? WHERE_WORDS.playing : speakerName(step.target.uuid)}${step.volume === null ? "" : ` at volume ${step.volume}`}`
    case "leave":
      return `Remove ${speakerName(step.speaker)} from its group`
    case "volume":
      return describeVolume(step)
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
  switch (step.type) {
    case "play": {
      const starts = startsMusic(step)
      const where =
        step.where === "speakers"
          ? { speakers: step.speakers.map((m) => ({ uuid: m.uuid, name: speakerName(m.uuid), volume: starts ? m.volume ?? undefined : undefined })) }
          : { on: ON_WORDS[step.where] }
      const what =
        starts && step.media
          ? { media: webUrl(step.media.uri), keepCurrent: step.keepCurrent || undefined, shuffle: step.shuffle, loop: step.loop }
          : {}
      return JSON.stringify({ action: step.action, ...where, ...what, pauseOthers: (starts && step.where === "speakers" && step.pauseOthers) || undefined, wholeGroup: step.action !== "play" && step.where === "speakers" && step.wholeGroup === false ? false : undefined })
    }
    case "join":
      return JSON.stringify({ action: "join", speaker: step.speaker, to: step.target.kind === "playing" ? "playing" : step.target.uuid, volume: step.volume ?? undefined })
    case "leave":
      return JSON.stringify({ action: "leave", speaker: step.speaker })
    case "volume":
      if (step.where !== "speakers") return JSON.stringify({ action: "volume", on: ON_WORDS[step.where], [step.mode]: step.value })
      if (step.wholeGroup) return JSON.stringify({ action: "volume", speaker: "all", target: step.speakers[0]?.uuid, [step.mode]: step.value })
      return JSON.stringify({ action: "volume", speakers: step.speakers.map((m) => ({ uuid: m.uuid, name: speakerName(m.uuid), [step.mode]: m.value })) })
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
      return { type, where: "playing", speakers: [], mode: "change", value: 5 }
  }
}
