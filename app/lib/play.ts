import { cacheCover } from "./cover"
import { entryAt, magicStep, musicAt, pickRandom, playStep, playSteps, startsMusic, startingMedia } from "./steps"
import { errorMessage, logger } from "./log"
import { enqueue } from "./queue"
import * as sonos from "./sonos"
import * as spotify from "./spotify"
import { findScenario, getState, markPlayed, markScheduleUse, saveMedia, setLastCoordinator, setLastPaused, setSpeakers, speakerName, updateSettings } from "./store"
import { GroupTarget, MediaRef, NowPlaying, PlayStep, PlayStrategy, Scenario, SonosSpeaker, SpeakerVolume, SpotifyOnSonos, Step, VolumeStep } from "./types"

const log = logger("play")

export const VOLUME_STEP = 1
export const WIDGET_VOLUME_STEP = 2

export function knownIps(): string[] {
  const s = getState()
  return [...s.settings.sonosManualIps, ...s.speakers.filter((sp) => !sp.invisible).map((sp) => sp.ip)]
}

/** Fresh topology from any known speaker; falls back to full discovery. */
export async function refreshTopology(allowScan: boolean, onStatus?: (text: string) => void): Promise<SonosSpeaker[]> {
  const quick = await sonos.topologyFromAny([...new Set(knownIps())])
  if (quick) {
    setSpeakers(quick.speakers)
    return quick.speakers
  }
  if (!allowScan) throw new Error("No known Sonos speaker answered. Open the app and scan for speakers.")
  const found = await sonos.discover([], onStatus)
  if (!found) throw new Error("No Sonos speaker found on this network")
  setSpeakers(found.speakers)
  return found.speakers
}

/** Looks for speakers (known IPs first, then Bonjour, then a subnet scan). Returns the visible ones, or null when none answered. */
export async function scanSpeakers(full: boolean, onStatus?: (text: string) => void): Promise<SonosSpeaker[] | null> {
  const result = await sonos.discover(full ? [] : knownIps(), onStatus)
  if (!result) return null
  setSpeakers(result.speakers)
  return result.speakers.filter((x) => !x.invisible)
}

export const NO_SPEAKERS_HELP =
  "Make sure the phone is on the same Wi-Fi as Sonos and that Scripting has Local Network access (iOS Settings → Privacy → Local Network). You can also add a speaker by IP under Settings → Speakers."

export interface PlayOptions {
  shuffle?: boolean
  loop?: boolean
  pauseOthers?: boolean
  /** Take speakers that were not chosen out of the group. */
  exact?: boolean
  /** Something picked for this run: a playing group of a chosen speaker gets it as a whole, otherwise exactly the chosen speakers. */
  requested?: boolean
  /** Continue what the speakers have; `media` is only played when there is nothing to continue. */
  keepCurrent?: boolean
  /** Debug override. Normally the local Sonos queue is used, with Spotify Connect as optional fallback. */
  strategy?: PlayStrategy
  allowScan?: boolean
  onStatus?: (text: string) => void
}

/** Pauses a group's leader. Radio streams cannot pause, they are stopped. */
async function halt(ip: string, timeout?: number) {
  try {
    await sonos.pause(ip, timeout)
  } catch (e) {
    if ((e as sonos.SonosError).code !== "701") throw e
    await sonos.stop(ip, timeout)
  }
}

/** Continues what the group leader has; false when there is nothing to continue. */
async function resume(coordinator: SonosSpeaker): Promise<boolean> {
  try {
    await sonos.play(coordinator.ip)
    return true
  } catch (e) {
    if ((e as sonos.SonosError).code !== "701") throw e
    return false
  }
}

/**
 * Whose music continues when the speakers get grouped: one that was paused last, else the first speaker.
 * A speaker that follows another chosen speaker hands over to that leader.
 */
function continueLeaderFirst(speakers: SpeakerVolume[], topology: SonosSpeaker[]): SpeakerVolume[] {
  const leaderOf = (uuid: string) => groupOf(topology, uuid)?.coordinator.uuid
  const chosen = (uuid?: string) => speakers.find((m) => m.uuid === uuid)
  const lead =
    getState().lastPaused.map(chosen).find((m) => !!m) ?? chosen(leaderOf(speakers[0].uuid)) ?? speakers[0]
  return [lead, ...speakers.filter((m) => m !== lead)]
}

/**
 * The playing group that new music goes to, preferring the one used last. With `requested` any group with a chosen
 * speaker, otherwise only one a chosen speaker leads.
 */
async function liveGroup(speakers: SpeakerVolume[], topology: SonosSpeaker[], requested: boolean): Promise<Group | undefined> {
  const chosen = (uuid: string) => speakers.some((m) => m.uuid === uuid)
  const live = (await playingGroups(topology)).filter((g) => (requested ? g.members.some((m) => chosen(m.uuid)) : chosen(g.coordinator.uuid)))
  return live.find((g) => g.coordinator.uuid === getState().lastCoordinator) ?? live[0]
}

/** Groups the speakers, sets their volumes and starts playing. The first speaker leads the group. Throws with a readable message on failure. */
export async function playOnSpeakers(speakers: SpeakerVolume[], media: MediaRef | undefined, opts: PlayOptions = {}): Promise<string> {
  const started = Date.now()
  const shuffle = opts.shuffle ?? false
  const loop = opts.loop ?? false
  const pauseOthers = opts.pauseOthers ?? false
  log.info(`▶ ${opts.keepCurrent ? "Continue" : `“${media?.name}”`}`, { speakers, media, shuffle, loop, pauseOthers, keepCurrent: opts.keepCurrent, strategy: opts.strategy })
  if (speakers.length === 0) throw new Error("No speakers selected")

  opts.onStatus?.("Reading Sonos topology…")
  const topology = await refreshTopology(opts.allowScan ?? true, opts.onStatus)

  if (opts.keepCurrent) speakers = continueLeaderFirst(speakers, topology)
  const song = media?.kind === "track" && !opts.strategy
  const live = !opts.keepCurrent && (opts.requested || song) ? await liveGroup(speakers, topology, !!opts.requested) : undefined
  if (live) {
    // Its leader stays in front, which keeps the group's queue.
    const members = opts.requested ? leaderFirst(live) : [{ uuid: live.coordinator.uuid, volume: null }]
    const picked = (uuid: string) => speakers.find((m) => m.uuid === uuid)
    speakers = [...members.map((m) => picked(m.uuid) ?? m), ...speakers.filter((m) => !members.some((x) => x.uuid === m.uuid))]
  }
  // Radio, TV and Spotify Connect have no queue a song could be put into.
  const intoQueue = !!live && song && (await sonos.getMediaInfo(live.coordinator.ip)).uri.startsWith("x-rincon-queue:")
  const uuids = speakers.map((m) => m.uuid)

  opts.onStatus?.("Grouping speakers…")
  // Continuing on speakers that already belong to one group leaves that group as it is, whoever leads it.
  const exclusive = pauseOthers || !!opts.exact || !!opts.requested
  const groups = uniqueGroups(topology, uuids)
  const asIs = opts.keepCurrent && !exclusive && groups.length === 1 && uuids.every((u) => groups[0].members.some((m) => m.uuid === u))
  const coordinator = asIs ? groups[0].coordinator : await sonos.prepareGroup(topology, uuids, exclusive)
  setLastCoordinator(coordinator.uuid)

  if (pauseOthers) {
    opts.onStatus?.("Pausing other speakers…")
    for (const sp of topology.filter((t) => !t.invisible && !uuids.includes(t.uuid))) {
      try {
        await halt(sp.ip)
      } catch (e) {
        log.debug(`Pause on ${sp.name} skipped`, errorMessage(e))
      }
    }
  }

  opts.onStatus?.("Setting volume…")
  for (const m of speakers) {
    const sp = topology.find((t) => t.uuid === m.uuid)
    if (!sp || m.volume === null) continue
    try {
      await sonos.setVolume(sp.ip, m.volume)
    } catch (e) {
      log.warn(`Volume on ${sp.name} failed`, errorMessage(e))
    }
  }

  opts.onStatus?.("Starting playback…")
  const continued = !!opts.keepCurrent && (await resume(coordinator))
  if (!continued) {
    if (!media) throw new Error(`Nothing to continue on ${coordinator.name}. Choose something to play.`)
    await startMedia(coordinator, media, shuffle, loop, opts, intoQueue)
    markPlayed(media)
  }
  setLastPaused([])

  let state = "?"
  try {
    state = await sonos.getTransportState(coordinator.ip)
  } catch {
    // informational only
  }
  const msg = `${continued ? "Continued" : `“${media!.name}”`} on ${coordinator.name}${uuids.length > 1 ? ` +${uuids.length - 1}` : ""} (${state}, ${Date.now() - started} ms)`
  log.info(`✓ ${msg}`)
  return msg
}

async function startMedia(coordinator: SonosSpeaker, media: MediaRef, shuffle: boolean, loop: boolean, opts: PlayOptions, intoQueue: boolean) {
  if (opts.strategy === "spotify-connect") return playViaConnect(coordinator, media, shuffle, loop)
  try {
    await playViaQueue(coordinator, media, shuffle, loop, intoQueue)
  } catch (e) {
    if (opts.strategy || !getState().settings.spotifyConnectFallback || !spotify.isConnected()) throw e
    log.warn("Local queue failed, falling back to Spotify Connect", errorMessage(e))
    opts.onStatus?.("Trying Spotify Connect…")
    await playViaConnect(coordinator, media, shuffle, loop)
  }
}

/**
 * Queues the scenario behind running ones and returns what happened, or null when it was ignored because the same
 * one is already queued, running or just finished.
 */
export async function playScenario(scenario: Scenario, opts: PlayOptions = {}): Promise<string | null> {
  // The steps are part of the key: the same scenario with other music or speakers is a different request.
  const key = `${scenario.id}|${JSON.stringify(scenario.steps)}`
  const run = await enqueue(scenario.id, key, () => runScenarioSteps(scenario, opts), () => opts.onStatus?.("Waiting for another scenario…"))
  return run ? run.result : null
}

/** Runs the steps of a scenario in order. Stops at the first step that fails. */
async function runScenarioSteps(scenario: Scenario, opts: PlayOptions): Promise<string> {
  if (scenario.steps.length === 0) throw new Error(`Scenario “${scenario.name}” has no steps`)
  const messages: string[] = []
  for (const [i, step] of scenario.steps.entries()) {
    try {
      messages.push(await runStep(step, opts))
    } catch (e) {
      throw new Error(`Step ${i + 1} of ${scenario.steps.length} (${step.type}): ${errorMessage(e)}`)
    }
  }
  return messages.join("; ")
}

// ---------------------------------------------------------------- steps

interface Group {
  coordinator: SonosSpeaker
  members: SonosSpeaker[]
}

function groupOf(topology: SonosSpeaker[], uuid: string): Group | null {
  const sp = topology.find((t) => t.uuid === uuid)
  if (!sp) return null
  const coordinator = topology.find((t) => t.uuid === (sp.coordinator ?? sp.uuid)) ?? sp
  return { coordinator, members: topology.filter((t) => !t.invisible && (t.coordinator ?? t.uuid) === coordinator.uuid) }
}

/** Every group that is playing right now, found by asking each group's leader. */
async function playingGroups(topology: SonosSpeaker[]): Promise<Group[]> {
  const leaders = topology.filter((t) => !t.invisible && (t.coordinator === t.uuid || !t.coordinator))
  const states = await Promise.all(leaders.map(async (c) => ({ c, state: await sonos.getTransportState(c.ip).catch(() => "UNKNOWN") })))
  return states
    .filter((x) => x.state === "PLAYING" || x.state === "TRANSITIONING")
    .map((x) => groupOf(topology, x.c.uuid))
    .filter((g): g is Group => !!g)
}

export interface PlayingGroup {
  /** The leader first. */
  members: SonosSpeaker[]
  /** Current track. */
  title: string
}

/** Every speaker or group that is playing right now, with its track. */
export async function currentlyPlaying(): Promise<PlayingGroup[]> {
  const groups = await playingGroups(await refreshTopology(false))
  return Promise.all(
    groups.map(async ({ coordinator, members }) => ({
      members: [coordinator, ...members.filter((m) => m.uuid !== coordinator.uuid)],
      title: (await sonos.getTrackInfo(coordinator.ip).catch(() => null))?.title ?? "",
    })),
  )
}

/** The group of whatever is playing (or the last used one, if paused), whoever started the music. */
async function playingNow(topology: SonosSpeaker[]): Promise<Group> {
  const np = await getNowPlaying(undefined, false)
  const group = np ? groupOf(topology, np.coordinatorUuid) : null
  if (!group) throw new Error("Nothing is playing")
  return group
}

function groupLabel(g: Group): string {
  return `${g.coordinator.name}${g.members.length > 1 ? ` +${g.members.length - 1}` : ""}`
}

function leaderFirst({ coordinator, members }: Group): SpeakerVolume[] {
  return [coordinator, ...members.filter((m) => m.uuid !== coordinator.uuid)].map((m) => ({ uuid: m.uuid, volume: null }))
}

function uniqueGroups(topology: SonosSpeaker[], uuids: string[]): Group[] {
  const groups = uuids.map((u) => groupOf(topology, u)).filter((g): g is Group => !!g)
  return groups.filter((g, i) => groups.findIndex((x) => x.coordinator.uuid === g.coordinator.uuid) === i)
}

/** The groups a play step would pause: those of its target that are playing right now. */
async function runningTargets(step: PlayStep, topology: SonosSpeaker[]): Promise<Group[]> {
  const playing = await playingGroups(topology)
  if (step.where === "allPlaying") return playing
  if (step.where === "playing") {
    const preferred = playing.find((g) => g.coordinator.uuid === getState().lastCoordinator) ?? playing[0]
    return preferred ? [preferred] : []
  }
  const wanted = uniqueGroups(topology, step.speakers.map((m) => speakerByUuid(topology, m.uuid).uuid))
  return playing.filter((g) => wanted.some((w) => w.coordinator.uuid === g.coordinator.uuid))
}

/** Where to start again when nothing plays: what was paused last, else the last used group if it is paused. */
async function pausedTargets(where: PlayStep["where"], topology: SonosSpeaker[]): Promise<Group[]> {
  const { lastPaused, lastCoordinator } = getState()
  let groups = uniqueGroups(topology, lastPaused)
  if (groups.length === 0 && lastCoordinator) {
    const last = uniqueGroups(topology, [lastCoordinator])
    if (last.length && (await sonos.getTransportState(last[0].coordinator.ip)) === "PAUSED_PLAYBACK") groups = last
  }
  return where === "playing" ? groups.slice(0, 1) : groups
}

async function pauseGroups(step: PlayStep, groups: Group[]): Promise<string> {
  const only = step.where === "speakers" && step.wholeGroup === false ? step.speakers.map((m) => m.uuid) : null
  const paused: Group[] = []
  const removed: SonosSpeaker[] = []
  for (const g of groups) {
    const leaving = only ? g.members.filter((m) => only.includes(m.uuid)) : []
    if (leaving.length === 0 || leaving.length === g.members.length) {
      await halt(g.coordinator.ip)
      paused.push(g)
      continue
    }
    // The leader goes last, so the music is handed to a speaker that stays.
    leaving.sort((a, b) => Number(a.uuid === g.coordinator.uuid) - Number(b.uuid === g.coordinator.uuid))
    for (const sp of leaving) {
      await sonos.leaveGroup(sp.ip)
      await halt(sp.ip).catch((e) => log.debug(`${sp.name} had nothing to pause after leaving`, errorMessage(e)))
      removed.push(sp)
    }
  }
  if (paused.length) {
    setLastPaused(paused.map((g) => g.coordinator.uuid))
    setLastCoordinator(paused[0].coordinator.uuid)
  }
  return [
    paused.length ? `Paused ${paused.map(groupLabel).join(", ")}` : "",
    removed.length ? `Removed ${removed.map((sp) => sp.name).join(", ")} from the group, the others keep playing` : "",
  ].filter(Boolean).join("; ")
}

/**
 * When every chosen speaker plays, they fall silent. Otherwise all of them end up playing: the silent ones join
 * the music of a chosen speaker (or, unless `join` is off, any music), and without such music the item starts.
 */
async function runMagicStep(step: PlayStep, topology: SonosSpeaker[], opts: PlayOptions): Promise<string> {
  const chosen = step.speakers.map((m) => ({ sp: speakerByUuid(topology, m.uuid), volume: m.volume }))
  if (chosen.length === 0) throw new Error("No speakers selected")
  const playing = await playingGroups(topology)
  const has = (g: Group, uuid: string) => g.members.some((m) => m.uuid === uuid)
  const silent = chosen.filter(({ sp }) => !playing.some((g) => has(g, sp.uuid)))

  const own = playing.filter((g) => chosen.some(({ sp }) => has(g, sp.uuid)))
  if (silent.length === 0) return pauseGroups(step, own)

  const joinable = own.length ? own : step.join !== false ? playing : []
  const target = joinable.find((g) => g.coordinator.uuid === getState().lastCoordinator) ?? joinable[0]
  if (!target) {
    const { media, shuffle, loop } = musicAt(step, new Date().getHours())
    if (!media) throw new Error("Nothing chosen to play")
    return playOnSpeakers(step.speakers, media, { shuffle, loop, exact: true, ...opts })
  }

  opts.onStatus?.("Grouping speakers…")
  for (const { sp, volume } of silent) {
    // Leaving first keeps the rest of a silent group together instead of dragging it along.
    if (groupOf(topology, sp.uuid)!.members.length > 1) await sonos.leaveGroup(sp.ip)
    if (volume !== null) await sonos.setVolume(sp.ip, volume)
    await sonos.joinGroup(sp.ip, target.coordinator.uuid)
  }
  setLastCoordinator(target.coordinator.uuid)
  return `Added ${silent.map(({ sp }) => sp.name).join(", ")} to ${groupLabel(target)}`
}

async function runPlayStep(step: PlayStep, opts: PlayOptions): Promise<string> {
  const topology = await refreshTopology(opts.allowScan ?? true, opts.onStatus)
  if (step.action === "magic") return runMagicStep(step, topology, opts)
  const running = await runningTargets(step, topology)

  if (step.action === "pause" || (step.action === "toggle" && running.length > 0)) {
    if (running.length === 0) return "Nothing was playing"
    return pauseGroups(step, running)
  }

  const { media, shuffle, loop } = musicAt(step, new Date().getHours())
  const options: PlayOptions = { shuffle, loop, keepCurrent: step.keepCurrent, ...opts }
  if (step.where === "speakers") return playOnSpeakers(step.speakers, media, { pauseOthers: step.pauseOthers, ...options })

  const targets = running.length ? running : await pausedTargets(step.where, topology)
  if (targets.length === 0) throw new Error("Nothing is playing or paused")
  const messages: string[] = []
  for (const g of targets) messages.push(await playOnSpeakers(leaderFirst(g), media, options))
  return messages.join("; ")
}

function speakerByUuid(topology: SonosSpeaker[], uuid: string): SonosSpeaker {
  const sp = topology.find((t) => t.uuid === uuid)
  if (!sp) throw new Error(`${speakerName(uuid)} was not found. Scan for speakers again.`)
  return sp
}

/** Runs one step and returns a short description of what it did. */
export async function runStep(step: Step, opts: PlayOptions = {}): Promise<string> {
  log.info(`Step ${step.type}`, step)
  if (step.type === "play") return runPlayStep(step, opts)
  const topology = await refreshTopology(opts.allowScan ?? true, opts.onStatus)
  switch (step.type) {
    case "join": {
      const sp = speakerByUuid(topology, step.speaker)
      const group = step.target.kind === "playing" ? await playingNow(topology) : groupOf(topology, speakerByUuid(topology, step.target.uuid).uuid)!
      if (group.members.some((m) => m.uuid === sp.uuid)) {
        if (step.volume !== null) await sonos.setVolume(sp.ip, step.volume)
        return `${sp.name} is already in the group of ${group.coordinator.name}`
      }
      await sonos.joinGroup(sp.ip, group.coordinator.uuid)
      if (step.volume !== null) await sonos.setVolume(sp.ip, step.volume)
      setLastCoordinator(group.coordinator.uuid)
      return `Added ${sp.name} to ${group.coordinator.name}`
    }
    case "leave": {
      const sp = speakerByUuid(topology, step.speaker)
      await sonos.leaveGroup(sp.ip)
      return `Removed ${sp.name} from its group`
    }
    case "volume":
      return runVolumeStep(step, topology)
  }
}

async function runVolumeStep(step: VolumeStep, topology: SonosSpeaker[]): Promise<string> {
  let targets: { sp: SonosSpeaker; value: number }[]
  if (step.where === "speakers" && !step.wholeGroup) {
    targets = step.speakers.map((m) => ({ sp: speakerByUuid(topology, m.uuid), value: m.value }))
    if (targets.length === 0) throw new Error("No speaker selected")
  } else {
    const groups =
      step.where === "allPlaying"
        ? await playingGroups(topology)
        : step.where === "playing"
          ? [await playingNow(topology)]
          : uniqueGroups(topology, step.speakers.map((m) => speakerByUuid(topology, m.uuid).uuid))
    targets = groups.flatMap((g) => g.members).map((sp) => ({ sp, value: step.value }))
  }
  if (targets.length === 0) return "Nothing is playing"
  for (const { sp, value } of targets) {
    if (step.mode === "set") await sonos.setVolume(sp.ip, Math.max(0, Math.min(100, Math.round(value))))
    else await sonos.changeVolume(sp.ip, value)
  }
  return `${step.mode === "set" ? "Set" : "Changed"} volume on ${targets.map((t) => t.sp.name).join(", ")}`
}

/** The uuid of the speaker a command names (by uuid or name). */
function bySpeaker(name: unknown): string {
  const speakers = getState().speakers.filter((x) => !x.invisible)
  const key = String(name ?? "").trim().toLowerCase()
  const sp = speakers.find((x) => x.uuid.toLowerCase() === key) ?? speakers.find((x) => x.name.toLowerCase() === key)
  if (!sp) throw new Error(`No speaker named “${name}”. Available: ${speakers.map((x) => x.name).join(", ") || "none"}`)
  return sp.uuid
}

/** The speaker of an entry of `speakers`: a name, or {"name" or "uuid", …}. The uuid wins, the name is the fallback. */
function speakerOfEntry(entry: any): string {
  if (typeof entry === "string") return bySpeaker(entry)
  const known = getState().speakers.some((x) => x.uuid === entry?.uuid)
  return bySpeaker(known ? entry.uuid : entry?.name ?? entry?.uuid)
}

function speakerFromCommand(entry: any): SpeakerVolume {
  const volume = typeof entry?.volume === "number" ? Math.max(0, Math.min(100, Math.round(entry.volume))) : null
  return { uuid: speakerOfEntry(entry), volume }
}

/**
 * {"on":"playing"|"all"} or {"speakers":[…]}, with "set" or "change" for all or per speaker. The older
 * {"speaker": name or "all", "target": …} still works; a speaker as target means its whole group.
 */
function volumeStepFromCommand(cmd: Record<string, any>): VolumeStep {
  const entries: any[] = [cmd.speakers ?? []].flat()
  const mode = typeof cmd.set === "number" || entries.some((e) => typeof e?.set === "number") ? "set" : "change"
  const amount = (value: unknown): number => {
    if (typeof value !== "number") throw new Error('Volume needs "set" or "change", e.g. {"action":"volume","on":"playing","change":-10}')
    return value
  }
  const step = (where: VolumeStep["where"], speakers: VolumeStep["speakers"] = [], wholeGroup?: boolean): VolumeStep => ({
    type: "volume",
    where,
    mode,
    value: where !== "speakers" || wholeGroup ? amount(cmd[mode]) : cmd[mode] ?? speakers[0]?.value ?? 0,
    speakers,
    wholeGroup,
  })
  if (entries.length) return step("speakers", entries.map((e) => ({ uuid: speakerOfEntry(e), value: amount(e?.[mode] ?? cmd[mode]) })))
  if (cmd.speaker !== undefined && String(cmd.speaker).toLowerCase() !== "all") {
    return step("speakers", [{ uuid: bySpeaker(cmd.speaker), value: amount(cmd[mode]) }])
  }
  const target = String(cmd.on ?? cmd.target ?? cmd.to ?? "playing").trim()
  if (target.toLowerCase() === "playing") return step("playing")
  if (target.toLowerCase() === "all") return step("allPlaying")
  return step("speakers", [{ uuid: bySpeaker(target), value: amount(cmd[mode]) }], true)
}

async function mediaFromCommand(link: unknown): Promise<MediaRef> {
  const uri = await spotify.resolveMediaInput(String(link))
  const media = uri ? getState().library.find((m) => m.uri === uri) ?? (await spotify.mediaFromInput(uri)) : null
  if (!media) throw new Error(`“${link}” is not a Spotify playlist, album or song link`)
  return media
}

/** An empty link counts as not given, so a Shortcut can pass a variable that may be empty. */
const hasLink = (value: unknown) => value !== undefined && value !== null && String(value).trim() !== ""
const hasMedia = (cmd: Record<string, any>) => (Array.isArray(cmd.media) ? cmd.media.some(hasLink) : hasLink(cmd.media))

function pickLink(value: unknown): unknown {
  if (Array.isArray(value)) return pickRandom(value.filter(hasLink))
  return hasLink(value) ? value : undefined
}

/** The entry of the command's "schedule" for the current hour, and the link to play: "media" wins. */
function scheduledNow(cmd: Record<string, any>) {
  const entry = entryAt<{ from: number; media?: unknown; shuffle?: unknown; loop?: unknown }>([cmd.schedule ?? []].flat(), new Date().getHours())
  return { entry, link: hasMedia(cmd) ? pickLink(cmd.media) : pickLink(entry?.media) }
}

/** A schedule by id or name. */
function findSchedule(idOrName: unknown) {
  const key = String(idOrName).trim().toLowerCase()
  const all = getState().schedules
  return all.find((x) => x.id.toLowerCase() === key) ?? all.find((x) => x.name.toLowerCase() === key)
}

/** The shortcut that sent `cmd`: its "shortcut" id, or for configs made before ids existed a fingerprint of the config. */
function shortcutKey(cmd: Record<string, any>): string {
  if (typeof cmd.shortcut === "string" && cmd.shortcut.trim()) return cmd.shortcut.trim()
  const { playNow, ...config } = cmd
  const text = JSON.stringify(config)
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  return `config-${(h >>> 0).toString(36)}`
}

/** Counts the run for the schedules the command plays, so the app can show how many shortcuts use a schedule. */
function noteScheduleUse(cmd: Record<string, any>, action: string) {
  if (!["play", "toggle", "magic"].includes(action) || hasMedia(cmd)) return
  const scenario = hasLink(cmd.globalSchedule) ? undefined : lookupScenario(cmd)
  const ids = hasLink(cmd.globalSchedule) ? [findSchedule(cmd.globalSchedule)?.id] : scenario ? playSteps(scenario).filter(startsMusic).map((s) => s.scheduleId) : []
  markScheduleUse([...new Set(ids.filter((id): id is string => !!id))], shortcutKey(cmd))
}

/** The fields of a step that uses the global schedule a command names (id or name) as "globalSchedule". */
function globalScheduleFromCommand(cmd: Record<string, any>): Partial<PlayStep> {
  if (!hasLink(cmd.globalSchedule) || hasMedia(cmd)) return {}
  const all = getState().schedules
  const found = findSchedule(cmd.globalSchedule)
  if (!found) throw new Error(`No schedule “${cmd.globalSchedule}”. Available: ${all.map((x) => x.name).join(", ") || "none"}`)
  return { scheduleId: found.id, bySchedule: true, schedule: found.entries }
}

/**
 * {"speakers":[…]} with "media", "globalSchedule", or "schedule":[{"from":6,"media":…,"shuffle":…,"loop":…}] by hour; "media" wins. "join" is on and
 * "wholeGroup" off unless the command says otherwise.
 */
async function magicStepFromCommand(cmd: Record<string, any>): Promise<PlayStep> {
  const speakers: SpeakerVolume[] = [cmd.speakers ?? []].flat().map(speakerFromCommand)
  if (speakers.length === 0) throw new Error('Name the speakers ("speakers")')
  const { entry, link } = scheduledNow(cmd)
  return {
    ...magicStep(playStep({ speakers, shuffle: (entry?.shuffle ?? cmd.shuffle) === true, loop: (entry?.loop ?? cmd.loop) === true })),
    media: link === undefined ? undefined : await mediaFromCommand(link),
    join: cmd.join !== false,
    wholeGroup: cmd.wholeGroup === true ? undefined : false,
    ...globalScheduleFromCommand(cmd),
  }
}

/**
 * What a command may change about a scenario's play step, for this run only. "shuffle" and "loop" apply to every
 * item; inside "schedule":[{"from":18,…}] only to the entry starting at that hour, which wins.
 */
function overridden(step: PlayStep, cmd: Record<string, any>): PlayStep {
  const next = {
    ...step,
    shuffle: typeof cmd.shuffle === "boolean" ? cmd.shuffle : step.shuffle,
    loop: typeof cmd.loop === "boolean" ? cmd.loop : step.loop,
  }
  const magic = step.action === "magic"
  if (!magic && !step.bySchedule) return next
  const patches: any[] = [cmd.schedule ?? []].flat()
  const unknown = patches.find((p) => !step.schedule?.some((e) => e.from === p?.from))
  if (unknown) throw new Error(`No schedule entry from ${unknown.from}. Times: ${step.schedule?.map((e) => e.from).join(", ") || "none"}`)
  const flag = (key: "shuffle" | "loop", from: number) => {
    const value = patches.find((p) => p.from === from)?.[key] ?? cmd[key]
    return typeof value === "boolean" ? value : undefined
  }
  const schedule = step.schedule?.map((e) => ({ ...e, shuffle: flag("shuffle", e.from) ?? e.shuffle, loop: flag("loop", e.from) ?? e.loop }))
  if (!magic) return { ...next, schedule }
  return {
    ...next,
    schedule,
    speakers: cmd.speakers === undefined ? step.speakers : [cmd.speakers].flat().map(speakerFromCommand),
    join: typeof cmd.join === "boolean" ? cmd.join : step.join,
    wholeGroup: typeof cmd.wholeGroup === "boolean" ? (cmd.wholeGroup ? undefined : false) : step.wholeGroup,
  }
}

/** Play, pause or toggle described entirely by the command: {"speakers":[…]} or {"on":"playing"|"all"}, optionally with "media". */
async function playStepFromCommand(cmd: Record<string, any>, action: PlayStep["action"]): Promise<PlayStep> {
  const on = String(cmd.on ?? "").toLowerCase()
  if (on && on !== "playing" && on !== "all") throw new Error('"on" is "playing" or "all"')
  const where: PlayStep["where"] = on === "all" ? "allPlaying" : on ? "playing" : "speakers"
  const speakers: SpeakerVolume[] = where === "speakers" ? [cmd.speakers ?? []].flat().map(speakerFromCommand) : []
  if (where === "speakers" && speakers.length === 0) throw new Error('Name the speakers ("speakers") or use "on":"playing"')
  if (action === "play" && where === "allPlaying") throw new Error('"on":"all" only works with pause and toggle')
  // Only the link for the current hour is looked up.
  const { entry, link } = scheduledNow(cmd)
  const media = !hasLink(link) || action === "pause" ? undefined : await mediaFromCommand(link)
  const shared = action === "pause" ? {} : globalScheduleFromCommand(cmd)
  return playStep({
    ...shared,
    action,
    where,
    speakers,
    media,
    keepCurrent: (!media && !shared.scheduleId) || cmd.keepCurrent === true,
    shuffle: (entry?.shuffle ?? cmd.shuffle) === true,
    loop: (entry?.loop ?? cmd.loop) === true,
    pauseOthers: cmd.pauseOthers === true,
    wholeGroup: cmd.wholeGroup === false ? false : undefined,
  })
}

/** Reads a Shortcut JSON command (names instead of ids) as a step. */
export function stepFromCommand(cmd: Record<string, any>): Step {
  switch (String(cmd.action)) {
    case "join": {
      const to = String(cmd.to ?? "playing").trim()
      const target: GroupTarget = to.toLowerCase() === "playing" ? { kind: "playing" } : { kind: "speaker", uuid: bySpeaker(to) }
      return { type: "join", speaker: bySpeaker(cmd.speaker), target, volume: typeof cmd.volume === "number" ? cmd.volume : null }
    }
    case "leave":
      return { type: "leave", speaker: bySpeaker(cmd.speaker) }
    default:
      return volumeStepFromCommand(cmd)
  }
}

/** Base account values plus every account linked in Sonos, ordered by preference (last working for this item, first). */
export async function accountCandidates(coordinator: SonosSpeaker, media: MediaRef): Promise<SpotifyOnSonos[]> {
  let base = getState().settings.spotifyOnSonos
  if (!base) {
    base = await sonos.resolveSpotifyAccount(coordinator.ip)
    log.info(`Spotify account values for Sonos: sid ${base.sid} · sn ${base.sn} (${base.source})`)
    if (!base.source.startsWith("default")) updateSettings({ spotifyOnSonos: base })
  }
  let accounts = getState().settings.spotifyAccounts
  try {
    const found = await sonos.listSpotifyAccounts(coordinator.ip, base.serviceType)
    if (found.length) {
      accounts = found
      updateSettings({ spotifyAccounts: found })
    }
  } catch (e) {
    log.debug("Listing Spotify accounts failed", errorMessage(e))
  }
  const order = [media.account, base.sn, ...accounts.map((a) => a.sn)].filter((x): x is string => !!x)
  return [...new Set(order)].map((sn) => ({ ...base!, sn }))
}

/** Plays via the Sonos queue; when an account cannot play the item, the next linked account is tried. */
async function playViaQueue(coordinator: SonosSpeaker, media: MediaRef, shuffle: boolean, loop: boolean, intoQueue: boolean) {
  const candidates = await accountCandidates(coordinator, media)
  let firstError: unknown
  for (const acc of candidates) {
    try {
      const item = sonos.spotifyQueueItem(media.uri, media.name, acc)
      log.debug(`Queue item (account ${acc.sn})`, item)
      if (intoQueue) await sonos.playNextInQueue(coordinator, item.uri, item.metadata)
      else await sonos.playContainerViaQueue(coordinator, item.uri, item.metadata, shuffle, loop)
      const saved = getState().library.find((m) => m.uri === media.uri)
      if (saved && saved.account !== acc.sn) saveMedia({ ...saved, account: acc.sn })
      return
    } catch (e) {
      // Another account does not help when the speaker does not answer.
      if ((e as sonos.SonosError).code === sonos.NETWORK_ERROR) throw e
      firstError ??= e
      log.warn(`Spotify account ${acc.sn} could not play “${media.name}”`, errorMessage(e))
    }
  }
  const tried = candidates.length > 1 ? ` (tried ${candidates.length} Spotify accounts)` : ""
  throw new Error(`${errorMessage(firstError)}${tried}`)
}

async function playViaConnect(coordinator: SonosSpeaker, media: MediaRef, shuffle: boolean, loop: boolean) {
  const devices = await spotify.devices()
  const name = coordinator.name.toLowerCase()
  const device = devices.find((d) => d.name.toLowerCase() === name) ?? devices.find((d) => d.name.toLowerCase().includes(name))
  if (!device?.id) {
    throw new Error(
      `Spotify does not list “${coordinator.name}” as a Connect device (found: ${devices.map((d) => d.name).join(", ") || "none"}). Sonos speakers often only appear after they were used with Spotify recently.`,
    )
  }
  if (device.is_restricted) log.warn(`${device.name} is marked restricted; Web API control may be rejected`)
  await spotify.playOnDevice(device.id, media.uri, shuffle, loop)
}

// ---------------------------------------------------------------- now playing and transport

const isPlayingState = (state: string) => state === "PLAYING" || state === "TRANSITIONING"

/** Every visible group leader of the household, from a fresh topology if any speaker answers. */
async function household(): Promise<{ topology: SonosSpeaker[]; coordinators: SonosSpeaker[] }> {
  const quick = await sonos.topologyFromAny([...new Set(knownIps())])
  const topology = quick?.speakers ?? getState().speakers
  return { topology, coordinators: topology.filter((t) => !t.invisible && (t.coordinator === t.uuid || !t.coordinator)) }
}

function transportStates(coordinators: SonosSpeaker[]) {
  return Promise.all(coordinators.map(async (c) => ({ c, state: await sonos.getTransportState(c.ip).catch(() => "UNKNOWN") })))
}

async function nowPlayingOf(topology: SonosSpeaker[], c: SonosSpeaker, state: string, withCover: boolean): Promise<NowPlaying> {
  const track = await sonos.getTrackInfo(c.ip).catch(() => ({ title: "", artist: "", album: "", imageUrl: undefined }))
  const group = topology.filter((t) => !t.invisible && (t.coordinator ?? t.uuid) === c.uuid)
  const members = await Promise.all(
    group.map(async (m) => ({ uuid: m.uuid, name: m.name, ip: m.ip, volume: await sonos.getVolume(m.ip).catch(() => 0) })),
  )
  return {
    coordinatorUuid: c.uuid,
    coordinatorName: c.name,
    state,
    title: track.title,
    artist: track.artist,
    album: track.album,
    imageUrl: track.imageUrl,
    coverPath: withCover ? await cacheCover(track.imageUrl) : undefined,
    members,
  }
}

/**
 * The group the widget, Live Activity and commands act on: the one that is playing (preferring the one the app
 * last used), or, with `uuid`, exactly the group that speaker belongs to, whatever its state.
 */
export async function getNowPlaying(uuid?: string, withCover = true): Promise<NowPlaying | null> {
  const { topology, coordinators } = await household()
  if (coordinators.length === 0) return null

  let pick: { c: SonosSpeaker; state: string } | undefined
  const wanted = uuid ? topology.find((t) => t.uuid === uuid) : undefined
  if (uuid) {
    const c = wanted ? topology.find((t) => t.uuid === (wanted.coordinator ?? wanted.uuid)) ?? wanted : undefined
    if (!c) return null
    pick = (await transportStates([c]))[0]
  } else {
    const states = await transportStates(coordinators)
    const last = getState().lastCoordinator
    const playing = states.filter((x) => isPlayingState(x.state))
    const preferred = (list: typeof states) => list.find((x) => x.c.uuid === last) ?? list[0]
    pick = preferred(playing) ?? preferred(states.filter((x) => x.c.uuid === last && x.state === "PAUSED_PLAYBACK"))
  }
  return pick ? nowPlayingOf(topology, pick.c, pick.state, withCover) : null
}

/**
 * Every playing group, plus those in `keep` (shown before) that are now paused, in the order of `keep`.
 * With none of these, the last used group if it is paused.
 */
export async function listNowPlaying(keep: string[] = [], withCover = true): Promise<NowPlaying[]> {
  const { topology, coordinators } = await household()
  const states = await transportStates(coordinators)
  const last = getState().lastCoordinator
  let shown = states.filter((x) => isPlayingState(x.state) || (x.state === "PAUSED_PLAYBACK" && keep.includes(x.c.uuid)))
  if (shown.length === 0) shown = states.filter((x) => x.c.uuid === last && x.state === "PAUSED_PLAYBACK")
  const rank = (uuid: string) => (keep.includes(uuid) ? keep.indexOf(uuid) : uuid === last ? -1 : keep.length)
  shown.sort((a, b) => rank(a.c.uuid) - rank(b.c.uuid))
  return Promise.all(shown.map((x) => nowPlayingOf(topology, x.c, x.state, withCover)))
}

/** Raises or lowers every speaker of the playing group individually by `delta` (clamped to 0–100). */
export async function adjustVolume(np: NowPlaying, delta: number): Promise<NowPlaying> {
  const members = await Promise.all(
    np.members.map(async (m) => ({ ...m, volume: await sonos.changeVolume(m.ip, delta).catch(() => m.volume) })),
  )
  return { ...np, members }
}

export async function togglePlayPause(np: NowPlaying, timeout?: number): Promise<void> {
  const ip = np.members.find((m) => m.uuid === np.coordinatorUuid)?.ip ?? np.members[0]?.ip
  if (!ip) return
  if (np.state === "PLAYING" || np.state === "TRANSITIONING") {
    await halt(ip, timeout)
    setLastPaused([np.coordinatorUuid])
  } else await sonos.play(ip, timeout)
}

export async function skipPrevious(np: NowPlaying): Promise<void> {
  const ip = np.members.find((m) => m.uuid === np.coordinatorUuid)?.ip ?? np.members[0]?.ip
  if (ip) await sonos.previous(ip)
}

export async function skipNext(np: NowPlaying): Promise<void> {
  const ip = np.members.find((m) => m.uuid === np.coordinatorUuid)?.ip ?? np.members[0]?.ip
  if (ip) await sonos.next(ip)
}

// ---------------------------------------------------------------- status

const stateWord = (state: string) =>
  isPlayingState(state) ? "playing" : state === "PAUSED_PLAYBACK" ? "paused" : state === "STOPPED" ? "stopped" : "unknown"

/**
 * What Shortcuts can branch on, read live from the speakers. Without `uuid` the whole household, with it one
 * speaker, where `situation` says whether it plays, only others play, or nothing does.
 */
export async function getStatus(uuid?: string, allowScan = true) {
  const topology = await refreshTopology(allowScan)
  const visible = topology.filter((t) => !t.invisible)
  const leaders = visible.filter((t) => t.coordinator === t.uuid || !t.coordinator)
  const groups = await Promise.all(
    (await transportStates(leaders)).map(async ({ c, state }) => {
      const { title, artist, album } = await sonos.getTrackInfo(c.ip).catch(() => ({ title: "", artist: "", album: "" }))
      const members = groupOf(topology, c.uuid)!.members
      return { coordinator: c, members, state: stateWord(state), title, artist, album }
    }),
  )
  const playing = groups.filter((g) => g.state === "playing")
  const overall = { anythingPlaying: playing.length > 0, playingSpeakers: playing.flatMap((g) => g.members.map((m) => m.name)) }

  const speakerStatus = async (sp: SonosSpeaker) => {
    const g = groups.find((x) => x.members.some((m) => m.uuid === sp.uuid))
    if (!g || g.state === "unknown") throw new Error(`${sp.name} did not answer`)
    const grouped = g.members.length > 1
    return {
      name: sp.name,
      uuid: sp.uuid,
      situation: g.state === "playing" ? "playing" : playing.length ? "elsewhere" : "idle",
      state: g.state,
      volume: await sonos.getVolume(sp.ip).catch(() => null),
      grouped,
      role: !grouped ? "alone" : g.coordinator.uuid === sp.uuid ? "leader" : "member",
      coordinator: g.coordinator.name,
      members: g.members.map((m) => m.name),
      title: g.title,
      artist: g.artist,
      album: g.album,
    }
  }

  if (uuid) return { ...(await speakerStatus(speakerByUuid(topology, uuid))), ...overall }
  const speakers = await Promise.all(visible.map((sp) => speakerStatus(sp).catch(() => null)))
  return {
    ...overall,
    groups: groups.map((g) => ({ ...g, coordinator: g.coordinator.name, members: g.members.map((m) => m.name) })),
    speakers: Object.fromEntries(speakers.flatMap((x) => (x ? [[x.name, x]] : []))),
  }
}

// ---------------------------------------------------------------- Shortcuts

/** Finds a scenario by its id (`id`, or `scenario` holding an id). */
function lookupScenario(cmd: Record<string, any>) {
  const id = String(cmd.id ?? cmd.scenario ?? "").trim()
  return id ? findScenario(id) : undefined
}

/** Drops the comment (`/* … */` or `//` lines) a Shortcut config starts with. */
export function stripComments(input: string): string {
  let text = input.trim()
  for (;;) {
    if (text.startsWith("/*")) {
      const end = text.indexOf("*/")
      if (end < 0) return text
      text = text.slice(end + 2).trim()
    } else if (text.startsWith("//")) {
      const end = text.indexOf("\n")
      text = end < 0 ? "" : text.slice(end + 1).trim()
    } else return text
  }
}

/** Handles the input a Shortcut passes: a scenario id, "list", or a JSON command (optionally after a comment). */
export async function handleCommand(input: unknown): Promise<{ ok: boolean; message: string; data?: unknown; played?: boolean; skipped?: boolean }> {
  const s = getState()
  let cmd: Record<string, any>
  if (typeof input === "string") {
    const text = stripComments(input)
    if (text.startsWith("{")) {
      try {
        cmd = JSON.parse(text)
      } catch {
        return { ok: false, message: "Input looks like JSON but cannot be parsed" }
      }
    } else if (text === "" || text.toLowerCase() === "list") {
      cmd = { action: "list" }
    } else if (["status", "pause", "stop", "next", "previous", "toggle", "volume_up", "volume_down"].includes(text.toLowerCase())) {
      cmd = { action: text.toLowerCase() }
    } else {
      cmd = { action: "play", scenario: text }
    }
  } else if (input && typeof input === "object") {
    cmd = input as Record<string, any>
  } else {
    cmd = { action: "list" }
  }
  log.info("Command", cmd)

  // "playNow" is a link (or list of links) that is started in any case: magic and toggle do not pause for it.
  const playNow = Array.isArray(cmd.playNow) ? cmd.playNow.some(hasLink) : hasLink(cmd.playNow)
  if (playNow) cmd = { ...cmd, media: cmd.playNow, keepCurrent: false }
  let action = String(cmd.action ?? (cmd.id || cmd.scenario || cmd.media ? "play" : "list")).toLowerCase()
  noteScheduleUse(cmd, action)
  if (action === "list") {
    const list = s.scenarios.map((sc) => ({ id: sc.id, name: sc.name }))
    return { ok: true, message: JSON.stringify(list), data: list }
  }
  if (action === "status") {
    const status = await getStatus(cmd.speaker === undefined ? undefined : bySpeaker(cmd.speaker), cmd.allowScan !== false)
    return { ok: true, message: JSON.stringify(status), data: status }
  }
  if (action === "magic") {
    if (!cmd.id && !cmd.scenario) {
      const step = await magicStepFromCommand(cmd)
      const message = await runStep(playNow ? { ...step, action: "play" } : step, { allowScan: cmd.allowScan !== false, requested: playNow })
      return { ok: true, message, played: true }
    }
    action = "play"
  }
  const adHoc = !cmd.id && !cmd.scenario && (cmd.speakers !== undefined || cmd.on !== undefined || cmd.media !== undefined)
  if (adHoc && ["play", "pause", "stop", "toggle"].includes(action)) {
    const step = await playStepFromCommand(cmd, action === "stop" ? "pause" : playNow && action === "toggle" ? "play" : (action as PlayStep["action"]))
    const requested = step.action === "play" && hasMedia(cmd) && !step.keepCurrent
    const message = await runStep(step, { allowScan: cmd.allowScan !== false, requested })
    return { ok: true, message, played: startsMusic(step) }
  }
  if (action === "play") {
    const scenario = lookupScenario(cmd)
    if (!scenario) return { ok: false, message: `No scenario with id “${cmd.id ?? cmd.scenario}”. Available: ${s.scenarios.map((sc) => `${sc.name} (${sc.id})`).join(", ") || "none"}` }
    // Overrides first: they depend on the step still being magic.
    let chosen = { ...scenario, steps: scenario.steps.map((st) => (st.type === "play" ? overridden(st, cmd) : st)) }
    if (hasMedia(cmd)) {
      if (!playSteps(scenario).some(startsMusic)) return { ok: false, message: `Scenario “${scenario.name}” has no step that plays` }
      chosen = startingMedia(chosen, await mediaFromCommand(pickLink(cmd.media)))
    }
    const message = await playScenario(chosen, { allowScan: cmd.allowScan !== false, requested: hasMedia(cmd) })
    if (message === null) return { ok: true, message: `“${scenario.name}” is already running`, skipped: true }
    return { ok: true, message, played: chosen.steps.some((st) => st.type === "play" && startsMusic(st)) }
  }
  if (action === "join" || action === "leave" || action === "volume") {
    const message = await runStep(stepFromCommand({ ...cmd, action }), { allowScan: cmd.allowScan !== false })
    return { ok: true, message }
  }
  // Controls act on one group only; other groups that are playing keep playing.
  const target = typeof cmd.coordinator === "string" ? cmd.coordinator : undefined
  if (action === "pause" || action === "stop") {
    if (cmd.all === true) return { ok: true, message: await runStep(playStep({ action: "pause", where: "allPlaying" }), { allowScan: false }) }
    let uuid = target
    if (cmd.id || cmd.scenario) {
      const sc = lookupScenario(cmd)
      const step = sc ? playSteps(sc)[0] : undefined
      uuid = step?.where === "speakers" ? step.speakers[0]?.uuid : undefined
      if (!uuid && (!step || step.where === "speakers")) return { ok: false, message: `No scenario “${cmd.id ?? cmd.scenario}”` }
    }
    const np = await getNowPlaying(uuid, false)
    if (!np) return { ok: true, message: "Nothing is playing" }
    await halt(np.members.find((m) => m.uuid === np.coordinatorUuid)?.ip ?? np.members[0].ip)
    setLastPaused([np.coordinatorUuid])
    return { ok: true, message: `Paused ${np.coordinatorName}${np.members.length > 1 ? ` +${np.members.length - 1}` : ""}` }
  }
  if (action === "next" || action === "previous" || action === "toggle" || action === "volume_up" || action === "volume_down") {
    const np = await getNowPlaying(target, false)
    if (!np) return { ok: false, message: "Nothing is playing" }
    if (action === "next") await skipNext(np)
    else if (action === "previous") await skipPrevious(np)
    else if (action === "toggle") await togglePlayPause(np)
    else await adjustVolume(np, action === "volume_up" ? VOLUME_STEP : -VOLUME_STEP)
    return { ok: true, message: `${action} on ${np.coordinatorName}` }
  }
  return { ok: false, message: `Unknown action “${action}”. Use play, magic, list, status, pause, toggle, next, previous, volume_up, volume_down, join, leave or volume.` }
}
