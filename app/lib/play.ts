import { cacheCover } from "./cover"
import { playStep, playSteps, startsMusic, withMedia } from "./steps"
import { errorMessage, logger } from "./log"
import * as sonos from "./sonos"
import * as spotify from "./spotify"
import { findScenario, getState, saveMedia, setLastCoordinator, setLastPaused, setSpeakers, speakerName, updateSettings } from "./store"
import { GroupTarget, MediaRef, NowPlaying, PlayStep, PlayStrategy, Scenario, SonosSpeaker, SpeakerVolume, SpotifyOnSonos, Step } from "./types"

const log = logger("play")

export const VOLUME_STEP = 5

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
  /** Continue what the speakers have; `media` is only played when there is nothing to continue. */
  keepCurrent?: boolean
  /** Debug override. Normally the local Sonos queue is used, with Spotify Connect as optional fallback. */
  strategy?: PlayStrategy
  allowScan?: boolean
  onStatus?: (text: string) => void
}

/** Pauses a group's leader. Radio streams cannot pause, they are stopped. */
async function halt(ip: string) {
  try {
    await sonos.pause(ip)
  } catch (e) {
    if ((e as sonos.SonosError).code !== "701") throw e
    await sonos.stop(ip)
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
  const uuids = speakers.map((m) => m.uuid)

  opts.onStatus?.("Grouping speakers…")
  // Continuing on speakers that already belong to one group leaves that group as it is, whoever leads it.
  const exclusive = pauseOthers || !!opts.exact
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
    await startMedia(coordinator, media, shuffle, loop, opts)
    if (!getState().library.some((m) => m.uri === media.uri)) saveMedia(media)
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

async function startMedia(coordinator: SonosSpeaker, media: MediaRef, shuffle: boolean, loop: boolean, opts: PlayOptions) {
  if (opts.strategy === "spotify-connect") return playViaConnect(coordinator, media, shuffle, loop)
  try {
    await playViaQueue(coordinator, media, shuffle, loop)
  } catch (e) {
    if (opts.strategy || !getState().settings.spotifyConnectFallback || !spotify.isConnected()) throw e
    log.warn("Local queue failed, falling back to Spotify Connect", errorMessage(e))
    opts.onStatus?.("Trying Spotify Connect…")
    await playViaConnect(coordinator, media, shuffle, loop)
  }
}

/** Runs the steps of a scenario in order and returns what happened. Stops at the first step that fails. */
export async function playScenario(scenario: Scenario, opts: PlayOptions = {}): Promise<string> {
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

/**
 * The groups a step acts on. `playing` scans the speakers for what is playing right now, whoever started it
 * (this app, the Sonos app, Spotify); with several playing groups the first one found is used. `allPlaying`
 * returns every playing group, possibly none.
 */
async function resolveGroups(target: GroupTarget, topology: SonosSpeaker[]): Promise<Group[]> {
  if (target.kind === "allPlaying") return playingGroups(topology)
  if (target.kind === "playing") {
    const np = await getNowPlaying(undefined, false)
    const group = np ? groupOf(topology, np.coordinatorUuid) : null
    if (!group) throw new Error("Nothing is playing")
    return [group]
  }
  if (!target.uuid) throw new Error("No speaker selected")
  const group = groupOf(topology, target.uuid)
  if (!group) throw new Error(`${speakerName(target.uuid)} was not found. Scan for speakers again.`)
  return [group]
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

async function runPlayStep(step: PlayStep, opts: PlayOptions): Promise<string> {
  const topology = await refreshTopology(opts.allowScan ?? true, opts.onStatus)
  const running = await runningTargets(step, topology)

  if (step.action === "pause" || (step.action === "toggle" && running.length > 0)) {
    if (running.length === 0) return "Nothing was playing"
    for (const g of running) await halt(g.coordinator.ip)
    setLastPaused(running.map((g) => g.coordinator.uuid))
    setLastCoordinator(running[0].coordinator.uuid)
    return `Paused ${running.map(groupLabel).join(", ")}`
  }

  const options: PlayOptions = { shuffle: step.shuffle, loop: step.loop, keepCurrent: step.keepCurrent, ...opts }
  if (step.where === "speakers") return playOnSpeakers(step.speakers, step.media, { pauseOthers: step.pauseOthers, ...options })

  const targets = running.length ? running : await pausedTargets(step.where, topology)
  if (targets.length === 0) throw new Error("Nothing is playing or paused")
  const messages: string[] = []
  for (const g of targets) messages.push(await playOnSpeakers(leaderFirst(g), step.media, options))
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
      if (step.target.kind === "allPlaying") throw new Error("Adding a speaker needs one group, not all playing speakers")
      const group = (await resolveGroups(step.target, topology))[0]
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
    case "volume": {
      const targets =
        step.speaker === "all" ? (await resolveGroups(step.target, topology)).flatMap((g) => g.members) : [speakerByUuid(topology, step.speaker)]
      if (targets.length === 0) return "Nothing is playing"
      for (const sp of targets) {
        if (step.mode === "set") await sonos.setVolume(sp.ip, Math.max(0, Math.min(100, Math.round(step.value))))
        else await sonos.changeVolume(sp.ip, step.value)
      }
      return `${step.mode === "set" ? "Set" : "Changed"} volume on ${targets.map((t) => t.name).join(", ")}`
    }
  }
}

/** The uuid of the speaker a command names (by uuid or name). */
function bySpeaker(name: unknown): string {
  const speakers = getState().speakers.filter((x) => !x.invisible)
  const key = String(name ?? "").trim().toLowerCase()
  const sp = speakers.find((x) => x.uuid.toLowerCase() === key) ?? speakers.find((x) => x.name.toLowerCase() === key)
  if (!sp) throw new Error(`No speaker named “${name}”. Available: ${speakers.map((x) => x.name).join(", ") || "none"}`)
  return sp.uuid
}

/** An entry of `speakers`: a name, or {"name" or "uuid", "volume"}. The uuid wins, the name is the fallback. */
function speakerFromCommand(entry: any): SpeakerVolume {
  if (typeof entry === "string") return { uuid: bySpeaker(entry), volume: null }
  const known = getState().speakers.some((x) => x.uuid === entry?.uuid)
  const volume = typeof entry?.volume === "number" ? Math.max(0, Math.min(100, Math.round(entry.volume))) : null
  return { uuid: bySpeaker(known ? entry.uuid : entry?.name ?? entry?.uuid), volume }
}

async function mediaFromCommand(link: unknown): Promise<MediaRef> {
  const uri = await spotify.resolveMediaInput(String(link))
  const media = uri ? getState().library.find((m) => m.uri === uri) ?? (await spotify.mediaFromInput(uri)) : null
  if (!media) throw new Error(`“${link}” is not a Spotify playlist, album or song link`)
  return media
}

/** Play, pause or toggle described entirely by the command: {"speakers":[…]} or {"on":"playing"|"all"}, optionally with "media". */
async function playStepFromCommand(cmd: Record<string, any>, action: PlayStep["action"]): Promise<PlayStep> {
  const on = String(cmd.on ?? "").toLowerCase()
  if (on && on !== "playing" && on !== "all") throw new Error('"on" is "playing" or "all"')
  const where: PlayStep["where"] = on === "all" ? "allPlaying" : on ? "playing" : "speakers"
  const speakers: SpeakerVolume[] = where === "speakers" ? [cmd.speakers ?? []].flat().map(speakerFromCommand) : []
  if (where === "speakers" && speakers.length === 0) throw new Error('Name the speakers ("speakers") or use "on":"playing"')
  if (action === "play" && where === "allPlaying") throw new Error('"on":"all" only works with pause and toggle')
  const media = cmd.media === undefined || action === "pause" ? undefined : await mediaFromCommand(cmd.media)
  return playStep({
    action,
    where,
    speakers,
    media,
    keepCurrent: !media || cmd.keepCurrent === true,
    shuffle: cmd.shuffle === true,
    loop: cmd.loop === true,
    pauseOthers: cmd.pauseOthers === true,
  })
}

/** Reads a Shortcut JSON command (names instead of ids) as a step. */
export function stepFromCommand(cmd: Record<string, any>): Step {
  const target = (value: unknown): GroupTarget => {
    const key = String(value ?? "playing").trim().toLowerCase()
    if (key === "playing") return { kind: "playing" }
    if (key === "all") return { kind: "allPlaying" }
    return { kind: "speaker", uuid: bySpeaker(value) }
  }
  switch (String(cmd.action)) {
    case "join":
      return { type: "join", speaker: bySpeaker(cmd.speaker), target: target(cmd.to), volume: typeof cmd.volume === "number" ? cmd.volume : null }
    case "leave":
      return { type: "leave", speaker: bySpeaker(cmd.speaker) }
    default: {
      const all = cmd.speaker === undefined || String(cmd.speaker).toLowerCase() === "all"
      const set = typeof cmd.set === "number"
      if (!set && typeof cmd.change !== "number") throw new Error('Volume needs "set" or "change", e.g. {"action":"volume","speaker":"all","change":-10}')
      return {
        type: "volume",
        target: target(cmd.target ?? cmd.to),
        speaker: all ? "all" : bySpeaker(cmd.speaker),
        mode: set ? "set" : "change",
        value: set ? cmd.set : cmd.change,
      }
    }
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
async function playViaQueue(coordinator: SonosSpeaker, media: MediaRef, shuffle: boolean, loop: boolean) {
  const candidates = await accountCandidates(coordinator, media)
  let firstError: unknown
  for (const acc of candidates) {
    try {
      const item = sonos.spotifyQueueItem(media.uri, media.name, acc)
      log.debug(`Queue item (account ${acc.sn})`, item)
      await sonos.playContainerViaQueue(coordinator, item.uri, item.metadata, shuffle, loop)
      const saved = getState().library.find((m) => m.uri === media.uri)
      if (saved && saved.account !== acc.sn) saveMedia({ ...saved, account: acc.sn })
      return
    } catch (e) {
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

/**
 * The group Now Playing shows: the one that is playing (preferring the one the app last used), or, with
 * `uuid`, exactly the group that speaker belongs to, whatever its state. Controls act on this group only.
 */
export async function getNowPlaying(uuid?: string, withCover = true): Promise<NowPlaying | null> {
  const s = getState()
  const quick = await sonos.topologyFromAny([...new Set(knownIps())])
  const topology = quick?.speakers ?? s.speakers
  const coordinators = topology.filter((t) => t.coordinator === t.uuid || !t.coordinator).filter((t) => !t.invisible)
  if (coordinators.length === 0) return null

  let pick: { c: SonosSpeaker; state: string } | undefined
  const wanted = uuid ? topology.find((t) => t.uuid === uuid) : undefined
  if (uuid) {
    const c = wanted ? topology.find((t) => t.uuid === (wanted.coordinator ?? wanted.uuid)) ?? wanted : undefined
    if (!c) return null
    pick = { c, state: await sonos.getTransportState(c.ip).catch(() => "UNKNOWN") }
  } else {
    const states = await Promise.all(
      coordinators.map(async (c) => ({ c, state: await sonos.getTransportState(c.ip).catch(() => "UNKNOWN") })),
    )
    const playing = states.filter((x) => x.state === "PLAYING" || x.state === "TRANSITIONING")
    const preferred = (list: typeof states) => list.find((x) => x.c.uuid === s.lastCoordinator) ?? list[0]
    pick = preferred(playing) ?? preferred(states.filter((x) => x.c.uuid === s.lastCoordinator && x.state === "PAUSED_PLAYBACK"))
  }
  if (!pick) return null
  const track = await sonos.getTrackInfo(pick.c.ip).catch(() => ({ title: "", artist: "", album: "", imageUrl: undefined }))
  const group = topology.filter((t) => !t.invisible && (t.coordinator ?? t.uuid) === pick!.c.uuid)
  const members = await Promise.all(
    group.map(async (m) => ({ uuid: m.uuid, name: m.name, ip: m.ip, volume: await sonos.getVolume(m.ip).catch(() => 0) })),
  )
  return {
    coordinatorUuid: pick.c.uuid,
    coordinatorName: pick.c.name,
    state: pick.state,
    title: track.title,
    artist: track.artist,
    album: track.album,
    imageUrl: track.imageUrl,
    coverPath: withCover ? await cacheCover(track.imageUrl) : undefined,
    members,
  }
}

/** Raises or lowers every speaker of the playing group individually by `delta` (clamped to 0–100). */
export async function adjustVolume(np: NowPlaying, delta: number): Promise<NowPlaying> {
  const members = await Promise.all(
    np.members.map(async (m) => ({ ...m, volume: await sonos.changeVolume(m.ip, delta).catch(() => m.volume) })),
  )
  return { ...np, members }
}

export async function togglePlayPause(np: NowPlaying): Promise<void> {
  const ip = np.members.find((m) => m.uuid === np.coordinatorUuid)?.ip ?? np.members[0]?.ip
  if (!ip) return
  if (np.state === "PLAYING" || np.state === "TRANSITIONING") {
    await halt(ip)
    setLastPaused([np.coordinatorUuid])
  } else await sonos.play(ip)
}

export async function skipPrevious(np: NowPlaying): Promise<void> {
  const ip = np.members.find((m) => m.uuid === np.coordinatorUuid)?.ip ?? np.members[0]?.ip
  if (ip) await sonos.previous(ip)
}

export async function skipNext(np: NowPlaying): Promise<void> {
  const ip = np.members.find((m) => m.uuid === np.coordinatorUuid)?.ip ?? np.members[0]?.ip
  if (ip) await sonos.next(ip)
}

// ---------------------------------------------------------------- Shortcuts

/** Finds a scenario by its id (`id`, or `scenario` holding an id). */
function lookupScenario(cmd: Record<string, any>) {
  const id = String(cmd.id ?? cmd.scenario ?? "").trim()
  return id ? findScenario(id) : undefined
}

/** Handles the input a Shortcut passes: a scenario id, "list", or a JSON command. */
export async function handleCommand(input: unknown): Promise<{ ok: boolean; message: string; data?: unknown; played?: boolean }> {
  const s = getState()
  let cmd: Record<string, any>
  if (typeof input === "string") {
    const text = input.trim()
    if (text.startsWith("{")) {
      try {
        cmd = JSON.parse(text)
      } catch {
        return { ok: false, message: "Input looks like JSON but cannot be parsed" }
      }
    } else if (text === "" || text.toLowerCase() === "list") {
      cmd = { action: "list" }
    } else if (["pause", "stop", "next", "previous", "toggle", "volume_up", "volume_down"].includes(text.toLowerCase())) {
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

  const action = String(cmd.action ?? (cmd.id || cmd.scenario || cmd.media ? "play" : "list")).toLowerCase()
  if (action === "list") {
    const list = s.scenarios.map((sc) => ({ id: sc.id, name: sc.name }))
    return { ok: true, message: JSON.stringify(list), data: list }
  }
  const adHoc = !cmd.id && !cmd.scenario && (cmd.speakers !== undefined || cmd.on !== undefined || cmd.media !== undefined)
  if (adHoc && ["play", "pause", "stop", "toggle"].includes(action)) {
    const step = await playStepFromCommand(cmd, action === "stop" ? "pause" : (action as PlayStep["action"]))
    const message = await runStep(step, { allowScan: cmd.allowScan !== false, exact: step.where === "speakers" && !step.keepCurrent })
    return { ok: true, message, played: startsMusic(step) }
  }
  if (action === "play") {
    const scenario = lookupScenario(cmd)
    if (!scenario) return { ok: false, message: `No scenario with id “${cmd.id ?? cmd.scenario}”. Available: ${s.scenarios.map((sc) => `${sc.name} (${sc.id})`).join(", ") || "none"}` }
    let chosen = scenario
    if (cmd.media !== undefined) {
      if (!playSteps(scenario).some(startsMusic)) return { ok: false, message: `Scenario “${scenario.name}” has no step that plays` }
      chosen = withMedia(scenario, await mediaFromCommand(cmd.media))
    }
    const steps = chosen.steps.map((st) =>
      st.type === "play"
        ? { ...st, shuffle: typeof cmd.shuffle === "boolean" ? cmd.shuffle : st.shuffle, loop: typeof cmd.loop === "boolean" ? cmd.loop : st.loop }
        : st,
    )
    const message = await playScenario({ ...chosen, steps }, { allowScan: cmd.allowScan !== false })
    return { ok: true, message, played: steps.some((st) => st.type === "play" && startsMusic(st)) }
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
  return { ok: false, message: `Unknown action “${action}”. Use play, list, pause, toggle, next, previous, volume_up, volume_down, join, leave or volume.` }
}
