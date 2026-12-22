// Helpers around scenarios and their steps: migration of the old single-play format, lookups and descriptions.

import { getState, speakerName } from "./store"
import { webUrl } from "./spotify"
import { entryMedia, playStep, startsMusic } from "./steps"
import { MediaRef, PlayStep, PlayWhere, Schedule, ScheduleEntry, SpeakerVolume, Step, VolumeStep } from "./types"

export const hourLabel = (hour: number) => `${String(hour).padStart(2, "0")}:00`

function describeMediaList(source: { media?: MediaRef; items?: MediaRef[] }): string {
  const items = entryMedia(source)
  if (items.length === 0) return "nothing chosen"
  if (items.length === 1) return `“${items[0].name}”`
  return `random (${items.map((m) => `“${m.name}”`).join(", ")})`
}

/** When an entry of a schedule applies. `entries` must be sorted by `from`. */
export function entryLabel(entries: ScheduleEntry[], i: number): string {
  if (entries.length <= 1) return "Always"
  const start = entries[0].from
  const from = hourLabel(entries[i].from)
  if (i === entries.length - 1) return start === 0 ? `From ${from}` : `From ${from} until ${hourLabel(start)}`
  const until = hourLabel(entries[i + 1].from)
  return i === 0 && start === 0 ? `Before ${until}` : `${from} – ${until}`
}

export const sortedEntries = (entries: ScheduleEntry[]) => [...entries].sort((a, b) => a.from - b.from)

function entryLines(entries: ScheduleEntry[], defaults: { shuffle?: boolean; loop?: boolean } = {}): string[] {
  const how = (e: ScheduleEntry) => `${e.shuffle ?? defaults.shuffle ? " (shuffle)" : ""}${e.loop ?? defaults.loop ? " (loop)" : ""}`
  const sorted = sortedEntries(entries)
  return sorted.map((e, i) => `${entryLabel(sorted, i)}: ${entryMedia(e).length ? `${describeMediaList(e)}${how(e)}` : "nothing chosen"}`)
}

function describeEntries(entries: ScheduleEntry[], defaults: { shuffle?: boolean; loop?: boolean } = {}): string {
  return entryLines(entries, defaults).join(" · ") || "nothing chosen"
}

export const describeSchedule = (schedule: Schedule) => describeEntries(schedule.entries)

function describeItem(step: PlayStep): string {
  if (step.scheduleId !== undefined) {
    const shared = getState().schedules.find((x) => x.id === step.scheduleId)
    return shared ? `schedule “${shared.name}”` : step.schedule?.length ? describeEntries(step.schedule, step) : "no schedule chosen"
  }
  if (!step.bySchedule) return describeMediaList(step)
  return describeEntries(step.schedule ?? [], step)
}

/** What a magic step does with its current options, one case per entry. */
export function magicRules(step: PlayStep): { when: string; then: string }[] {
  const start = step.bySchedule
    ? "the music for the current time of day starts"
    : entryMedia(step).length > 1
      ? "one of the chosen items starts at random"
      : "the chosen item starts from the beginning"
  return [
    {
      when: "If all chosen speakers are playing",
      then: step.wholeGroup === false
        ? "All chosen speakers stop. If one of them is grouped with speakers you did not choose, it leaves that group and those speakers keep playing."
        : "All chosen speakers stop. Their whole groups are paused, including speakers you did not choose.",
    },
    {
      when: "If some chosen speakers are playing and others are not",
      then: "The silent chosen speakers join the group of a playing one, so all chosen speakers play the same music. Nothing is restarted and the music under Music is not used.",
    },
    {
      when: "If no chosen speaker is playing, but another speaker is",
      then: step.join !== false
        ? "All chosen speakers join the group that is already playing. The music under Music is not used."
        : `The other speakers are left alone. The chosen speakers form their own group and ${start}.`,
    },
    {
      when: "If nothing is playing anywhere",
      then: `The chosen speakers are grouped and ${start}, even if you paused just before.`,
    },
  ]
}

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
  if (step.action === "magic") {
    const flags = `${step.join === false ? ", own music" : ""}${step.wholeGroup === false ? "" : ", pausing whole groups"}${step.shuffle && !step.bySchedule ? ", shuffle" : ""}${step.loop && !step.bySchedule ? ", loop" : ""}`
    return `Magic on ${where}: ${describeItem(step)}${flags}`
  }
  if (step.action === "pause") return `Pause ${only ? "only " : ""}${where}`
  const item = describeItem(step)
  const hasItems = entryMedia(step).length > 0
  const content = !step.keepCurrent ? item : hasItems || step.bySchedule ? `current music, or ${item}` : "current music"
  const flags = `${step.shuffle && hasItems && !step.bySchedule ? ", shuffle" : ""}${step.loop && hasItems && !step.bySchedule ? ", loop" : ""}${step.pauseOthers && step.where === "speakers" ? ", pause others" : ""}${step.action === "toggle" && only ? ", pausing only these" : ""}`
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

function mediaCommand(source: { media?: MediaRef; items?: MediaRef[] }): string | string[] | undefined {
  const items = entryMedia(source)
  if (!items.length) return undefined
  return items.length === 1 ? webUrl(items[0].uri) : items.map((m) => webUrl(m.uri))
}

function scheduleCommand(step: PlayStep) {
  return (step.schedule ?? []).flatMap((e) => {
    const media = mediaCommand(e)
    return media ? [{ from: e.from, media, shuffle: e.shuffle ?? step.shuffle, loop: e.loop ?? step.loop }] : []
  })
}

/** The step as the config a Shortcut passes in; `handleCommand` reads it back. */
export function commandFor(step: Step): Record<string, unknown> {
  switch (step.type) {
    case "play": {
      if (step.action === "magic") {
        // A schedule says itself whether its music shuffles and loops.
        const music = step.scheduleId !== undefined
          ? { globalSchedule: step.scheduleId }
          : step.bySchedule
          ? { schedule: scheduleCommand(step) }
          : { media: mediaCommand(step), shuffle: step.shuffle, loop: step.loop }
        const speakers = step.speakers.map((m) => ({ uuid: m.uuid, name: speakerName(m.uuid), volume: m.volume ?? undefined }))
        return { action: "magic", speakers, ...music, join: step.join !== false, wholeGroup: step.wholeGroup !== false }
      }
      const starts = startsMusic(step)
      const where =
        step.where === "speakers"
          ? { speakers: step.speakers.map((m) => ({ uuid: m.uuid, name: speakerName(m.uuid), volume: starts ? m.volume ?? undefined : undefined })) }
          : { on: ON_WORDS[step.where] }
      const media = mediaCommand(step)
      const what = starts && step.scheduleId !== undefined
        ? { globalSchedule: step.scheduleId, keepCurrent: step.keepCurrent || undefined }
        : starts && step.bySchedule
        ? { schedule: scheduleCommand(step), keepCurrent: step.keepCurrent || undefined }
        : starts && media
          ? { media, keepCurrent: step.keepCurrent || undefined, shuffle: step.shuffle, loop: step.loop }
          : {}
      return { action: step.action, ...where, ...what, pauseOthers: (starts && step.where === "speakers" && step.pauseOthers) || undefined, wholeGroup: step.action !== "play" && step.where === "speakers" && step.wholeGroup === false ? false : undefined }
    }
    case "join":
      return { action: "join", speaker: step.speaker, to: step.target.kind === "playing" ? "playing" : step.target.uuid, volume: step.volume ?? undefined }
    case "leave":
      return { action: "leave", speaker: step.speaker }
    case "volume":
      if (step.where !== "speakers") return { action: "volume", on: ON_WORDS[step.where], [step.mode]: step.value }
      if (step.wholeGroup) return { action: "volume", speaker: "all", target: step.speakers[0]?.uuid, [step.mode]: step.value }
      return { action: "volume", speakers: step.speakers.map((m) => ({ uuid: m.uuid, name: speakerName(m.uuid), [step.mode]: m.value })) }
  }
}

export type ShortcutTrigger = "nfc" | "time" | "custom"

const TRIGGER_WORDS: Record<ShortcutTrigger, string> = { nfc: "NFC tag", time: "time of day", custom: "run by you" }

/**
 * The config to paste into a Shortcut: a two-line comment that says what it does, then the JSON command. The music is
 * named by its schedule only, since what the schedule plays can change later. Without `trigger` the shortcut keeps its own.
 */
export function shortcutConfig(step: Step, shortcut: string, trigger?: ShortcutTrigger): string {
  const comment = [`Sonos Scenarios${trigger ? ` – ${TRIGGER_WORDS[trigger]}` : ""}`, describeStep(step)]
  return `/*\n${comment.join("\n").replace(/\*\//g, "* /")}\n*/\n${JSON.stringify({ shortcut, ...commandFor(step) }, null, 2)}`
}

export function newStep(type: Step["type"]): Step {
  switch (type) {
    case "play":
      return playStep()
    case "join":
      return { type, speaker: "", target: { kind: "playing" }, volume: null }
    case "leave":
      return { type, speaker: "" }
    case "volume":
      return { type, where: "playing", speakers: [], mode: "change", value: 5 }
  }
}
