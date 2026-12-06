import { cacheCover } from "./cover"
import { errorMessage, logger } from "./log"
import * as sonos from "./sonos"
import * as spotify from "./spotify"
import { findPreset, findScenario, getState, saveMedia, setLastCoordinator, setSpeakers, updateSettings } from "./store"
import { MediaRef, NowPlaying, PlayStrategy, Preset, Scenario, SonosSpeaker, SpotifyOnSonos } from "./types"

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
  /** Debug override. Normally the local Sonos queue is used, with Spotify Connect as optional fallback. */
  strategy?: PlayStrategy
  allowScan?: boolean
  onStatus?: (text: string) => void
}

/** Groups the preset's speakers, sets their volumes and starts `media`. Throws with a readable message on failure. */
export async function playOnPreset(preset: Preset, media: MediaRef, opts: PlayOptions = {}): Promise<string> {
  const started = Date.now()
  const shuffle = opts.shuffle ?? false
  const loop = opts.loop ?? false
  const pauseOthers = opts.pauseOthers ?? false
  log.info(`▶ “${media.name}” on preset “${preset.name}”`, { preset, media, shuffle, loop, pauseOthers, strategy: opts.strategy })
  if (preset.members.length === 0) throw new Error(`Preset “${preset.name}” has no speakers`)
  const uuids = preset.members.map((m) => m.uuid)

  opts.onStatus?.("Reading Sonos topology…")
  const topology = await refreshTopology(opts.allowScan ?? true, opts.onStatus)

  opts.onStatus?.("Grouping speakers…")
  const coordinator = await sonos.prepareGroup(topology, uuids, pauseOthers)
  setLastCoordinator(coordinator.uuid)

  if (pauseOthers) {
    opts.onStatus?.("Pausing other speakers…")
    for (const sp of topology.filter((t) => !t.invisible && !uuids.includes(t.uuid))) {
      try {
        await sonos.pause(sp.ip)
      } catch (e) {
        log.debug(`Pause on ${sp.name} skipped`, errorMessage(e))
      }
    }
  }

  opts.onStatus?.("Setting volume…")
  for (const m of preset.members) {
    const sp = topology.find((t) => t.uuid === m.uuid)
    if (!sp || m.volume === null) continue
    try {
      await sonos.setVolume(sp.ip, m.volume)
    } catch (e) {
      log.warn(`Volume on ${sp.name} failed`, errorMessage(e))
    }
  }

  opts.onStatus?.("Starting playback…")
  const settings = getState().settings
  if (opts.strategy === "spotify-connect") {
    await playViaConnect(coordinator, media, shuffle, loop)
  } else {
    try {
      await playViaQueue(coordinator, preset, media, shuffle, loop)
    } catch (e) {
      if (opts.strategy || !settings.spotifyConnectFallback || !spotify.isConnected()) throw e
      log.warn("Local queue failed, falling back to Spotify Connect", errorMessage(e))
      opts.onStatus?.("Trying Spotify Connect…")
      await playViaConnect(coordinator, media, shuffle, loop)
    }
  }

  let state = "?"
  try {
    state = await sonos.getTransportState(coordinator.ip)
  } catch {
    // informational only
  }
  const msg = `“${media.name}” on ${coordinator.name}${uuids.length > 1 ? ` +${uuids.length - 1}` : ""} (${state}, ${Date.now() - started} ms)`
  log.info(`✓ ${msg}`)
  return msg
}

export function playScenario(scenario: Scenario, opts: PlayOptions = {}): Promise<string> {
  const preset = findPreset(scenario.presetId)
  if (!preset) throw new Error(`Scenario “${scenario.name}” refers to a preset that no longer exists`)
  return playOnPreset(preset, scenario.media, { shuffle: scenario.shuffle, loop: scenario.loop, pauseOthers: scenario.pauseOthers, ...opts })
}

/** Base account values plus every account linked in Sonos, ordered by preference (preset choice, last working, first). */
export async function accountCandidates(coordinator: SonosSpeaker, preset: Preset | null, media: MediaRef): Promise<SpotifyOnSonos[]> {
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
  const order = [preset?.spotifyAccount, media.account, base.sn, ...accounts.map((a) => a.sn)].filter((x): x is string => !!x)
  return [...new Set(order)].map((sn) => ({ ...base!, sn }))
}

/** Plays via the Sonos queue; when an account cannot play the item, the next linked account is tried. */
async function playViaQueue(coordinator: SonosSpeaker, preset: Preset, media: MediaRef, shuffle: boolean, loop: boolean) {
  const candidates = await accountCandidates(coordinator, preset, media)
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
  if (np.state === "PLAYING" || np.state === "TRANSITIONING") await sonos.pause(ip)
  else await sonos.play(ip)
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

/** Handles the input a Shortcut passes: a scenario name, "list", or a JSON command. */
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

  const action = String(cmd.action ?? (cmd.scenario ? "play" : "list")).toLowerCase()
  if (action === "list") {
    const names = s.scenarios.map((sc) => sc.name)
    return { ok: true, message: names.join("\n"), data: names }
  }
  if (action === "play") {
    const scenario = findScenario(String(cmd.scenario ?? ""))
    if (!scenario) return { ok: false, message: `No scenario named “${cmd.scenario}”. Available: ${s.scenarios.map((sc) => sc.name).join(", ") || "none"}` }
    const shuffle = typeof cmd.shuffle === "boolean" ? cmd.shuffle : scenario.shuffle
    const loop = typeof cmd.loop === "boolean" ? cmd.loop : scenario.loop
    const message = await playScenario({ ...scenario, shuffle, loop }, { allowScan: cmd.allowScan !== false })
    return { ok: true, message, played: true }
  }
  // Controls act on one group only; other groups that are playing keep playing.
  const target = typeof cmd.coordinator === "string" ? cmd.coordinator : undefined
  if (action === "pause" || action === "stop") {
    if (cmd.all === true) {
      const topology = await refreshTopology(false)
      for (const c of topology.filter((t) => !t.invisible && (t.coordinator === t.uuid || !t.coordinator))) {
        try {
          await sonos.pause(c.ip)
        } catch (e) {
          log.debug(`Pause on ${c.name} failed`, errorMessage(e))
        }
      }
      return { ok: true, message: "Paused all speakers" }
    }
    let uuid = target
    if (cmd.scenario) {
      const sc = findScenario(String(cmd.scenario))
      uuid = sc ? findPreset(sc.presetId)?.members[0]?.uuid : undefined
      if (!uuid) return { ok: false, message: `No scenario named “${cmd.scenario}”` }
    }
    const np = await getNowPlaying(uuid, false)
    if (!np) return { ok: true, message: "Nothing is playing" }
    await sonos.pause(np.members.find((m) => m.uuid === np.coordinatorUuid)?.ip ?? np.members[0].ip)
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
  return { ok: false, message: `Unknown action “${action}”. Use play, list, pause, toggle, next, previous, volume_up or volume_down.` }
}
