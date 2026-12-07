// Pure helpers on scenario data (no dependency on the store).

import { MediaRef, PlayStep, Scenario } from "./types"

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

export function playSteps(sc: Scenario): PlayStep[] {
  return sc.steps.filter((s): s is PlayStep => s.type === "play")
}

/** True for a step that can start music; a scenario has at most one. */
export function startsMusic(step: PlayStep): boolean {
  return step.action !== "pause"
}

export function mediaOf(sc: Scenario): MediaRef[] {
  return playSteps(sc).filter(startsMusic).flatMap((s) => (s.media ? [s.media] : []))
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
  return { ...chosen, steps: chosen.steps.map((s) => (s.type === "play" && s.action === "toggle" ? { ...s, action: "play" as const } : s)) }
}

/** The scenario playing `media` instead of its own item. Meant for a single run, not for saving. */
export function withMedia(sc: Scenario, media: MediaRef): Scenario {
  return { ...sc, steps: sc.steps.map((s) => (s.type === "play" && startsMusic(s) ? { ...s, media, keepCurrent: false } : s)) }
}
