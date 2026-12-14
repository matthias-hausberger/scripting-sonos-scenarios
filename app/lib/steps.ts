// Pure helpers on scenario data (no dependency on the store).

import { MediaRef, PlayStep, Scenario, Schedule, ScheduleEntry } from "./types"

export function playStep(patch: Partial<PlayStep> = {}): PlayStep {
  return { type: "play", action: "play", where: "speakers", speakers: [], keepCurrent: false, shuffle: false, loop: false, pauseOthers: false, ...patch }
}

/** Converts steps saved in earlier formats. */
export function upgradeScenario(sc: Scenario): Scenario {
  return {
    ...sc,
    steps: sc.steps.map((s: any) => {
      if (s.type === "pause") {
        const where = s.target.kind === "playing" || s.target.kind === "allPlaying" ? s.target.kind : "speakers"
        return playStep({ action: "pause", where, speakers: s.target.uuid ? [{ uuid: s.target.uuid, volume: null }] : [] })
      }
      if (s.type === "join" && s.target.kind === "group") return { ...s, target: { kind: "speaker", uuid: s.target.uuid } }
      if (s.type === "volume" && !s.where) {
        const { type, mode, value } = s
        if (s.speaker !== "all") return { type, mode, value, where: "speakers", speakers: [{ uuid: s.speaker, value }] }
        if (s.target.kind === "playing" || s.target.kind === "allPlaying") return { type, mode, value, where: s.target.kind, speakers: [] }
        return { type, mode, value, where: "speakers", speakers: [{ uuid: s.target.uuid, value }], wholeGroup: true }
      }
      if (s.type !== "play" || s.action) return s
      const { onPlaying, ...rest } = s
      return playStep({ ...rest, where: onPlaying ? "playing" : "speakers" })
    }),
  }
}

/** Copies the entries of global schedules into the steps that use them. */
export function linkSchedules(sc: Scenario, schedules: Schedule[]): Scenario {
  return {
    ...sc,
    steps: sc.steps.map((s) => {
      if (s.type !== "play" || s.scheduleId === undefined) return s
      const shared = schedules.find((x) => x.id === s.scheduleId)
      return shared ? { ...s, bySchedule: true, schedule: shared.entries } : s
    }),
  }
}

export function playSteps(sc: Scenario): PlayStep[] {
  return sc.steps.filter((s): s is PlayStep => s.type === "play")
}

/** True for a step that can start music; a scenario has at most one. */
export function startsMusic(step: PlayStep): boolean {
  return step.action !== "pause"
}

/** Switches a play step to `magic`, which only works on chosen speakers. */
export function magicStep(step: PlayStep): PlayStep {
  return { ...step, action: "magic", where: "speakers", keepCurrent: false, pauseOthers: false, wholeGroup: false }
}

/** The entry that started last at `hour`. Before the first one, the latest still applies from the day before. */
export function entryAt<T extends { from: number }>(entries: T[], hour: number): T | undefined {
  const sorted = [...entries].sort((a, b) => a.from - b.from)
  return sorted.filter((e) => e.from <= hour).pop() ?? sorted.pop()
}

/** Every item a schedule entry or play step can pick from (supports both `items` and the older single `media`). */
export function entryMedia(source: { media?: MediaRef; items?: MediaRef[] }): MediaRef[] {
  if (source.items?.length) return source.items
  return source.media ? [source.media] : []
}

/** Returns `source` with `items`; keeps `media` set to the first item for compatibility. */
export function withEntryMedia<T extends { media?: MediaRef; items?: MediaRef[] }>(source: T, items: MediaRef[]): T {
  return items.length > 1
    ? { ...source, media: items[0], items }
    : { ...source, media: items[0], items: undefined }
}

/** Picks one item from `list` at random. */
export function pickRandom<T>(list: T[]): T | undefined {
  if (list.length <= 1) return list[0]
  return list[Math.floor(Math.random() * list.length)]
}

/** What the step starts at `hour`, and how. */
export function musicAt(step: PlayStep, hour: number): { media?: MediaRef; shuffle: boolean; loop: boolean } {
  const entry = step.bySchedule ? entryAt(step.schedule ?? [], hour) : undefined
  return {
    media: pickRandom(step.bySchedule ? (entry ? entryMedia(entry) : []) : entryMedia(step)),
    shuffle: entry?.shuffle ?? step.shuffle,
    loop: entry?.loop ?? step.loop,
  }
}

function stepMedia(step: PlayStep): MediaRef[] {
  return step.bySchedule ? (step.schedule ?? []).flatMap(entryMedia) : entryMedia(step)
}

export function mediaOf(sc: Scenario): MediaRef[] {
  const all = playSteps(sc).filter(startsMusic).flatMap(stepMedia)
  return all.filter((m, i) => all.findIndex((x) => x.uri === m.uri) === i)
}

/** Removes `uri` from schedule entries, dropping entries that have nothing left. */
export function withoutMediaInEntries(entries: ScheduleEntry[], uri: string): ScheduleEntry[] {
  return entries
    .map((e) => withEntryMedia(e, entryMedia(e).filter((m) => m.uri !== uri)))
    .filter((e) => entryMedia(e).length > 0)
}

/** The scenario without the item in its schedules or multi-item steps; steps that need it otherwise stay as they are. */
export function withoutMedia(sc: Scenario, uri: string): Scenario {
  return {
    ...sc,
    steps: sc.steps.map((s) => {
      if (s.type !== "play") return s
      let next = s.schedule ? { ...s, schedule: withoutMediaInEntries(s.schedule, uri) } : s
      const items = entryMedia(next)
      const remaining = items.filter((m) => m.uri !== uri)
      if (remaining.length !== items.length) next = withEntryMedia(next, remaining)
      return next
    }),
  }
}

/** True when removing the item leaves a step of the scenario with nothing to play. */
export function dependsOn(sc: Scenario, uri: string): boolean {
  return playSteps(sc).filter((s) => startsMusic(s) && s.scheduleId === undefined).some((s) => {
    const items = stepMedia(s)
    return items.length > 0 && items.every((m) => m.uri === uri)
  })
}

/** The first thing the scenario plays, used for its cover. */
export function coverOf(sc: Scenario): MediaRef | undefined {
  return mediaOf(sc)[0]
}

export function mediaUrisOf(sc: Scenario): string[] {
  return mediaOf(sc).map((m) => m.uri)
}

/** For “Play with scenario” on an item: it is started even where the scenario would toggle. Single run only. */
export function startingMedia(sc: Scenario, media: MediaRef): Scenario {
  const chosen = withMedia(sc, media)
  return { ...chosen, steps: chosen.steps.map((s) => (s.type === "play" && (s.action === "toggle" || s.action === "magic") ? { ...s, action: "play" as const } : s)) }
}

/** The scenario playing `media` instead of its own item. Meant for a single run, not for saving. */
export function withMedia(sc: Scenario, media: MediaRef): Scenario {
  return { ...sc, steps: sc.steps.map((s) => (s.type === "play" && startsMusic(s) ? { ...s, ...musicAt(s, new Date().getHours()), media, items: undefined, keepCurrent: false, bySchedule: false, scheduleId: undefined } : s)) }
}
