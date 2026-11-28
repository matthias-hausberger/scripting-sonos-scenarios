import { errorMessage, logger } from "./log"
import * as sonos from "./sonos"
import * as spotify from "./spotify"
import { findPreset, getState, setSpeakers } from "./store"
import { PlayStrategy, Preset, SonosSpeaker } from "./types"

const log = logger("play")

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
  if (!allowScan) throw new Error("No known Sonos speaker answered. Open the app and run speaker discovery.")
  const found = await sonos.discover([], onStatus)
  if (!found) throw new Error("No Sonos speaker found on this network")
  setSpeakers(found.speakers)
  return found.speakers
}

export const STRATEGY_LABELS: Record<PlayStrategy, string> = {
  "sonos-queue": "Sonos queue (local UPnP)",
  "sonos-favorite": "Sonos favorite (local UPnP)",
  "spotify-connect": "Spotify Connect (Web API)",
}

export interface PlayOptions {
  strategy?: PlayStrategy
  allowScan?: boolean
  onStatus?: (text: string) => void
}

/** Groups the preset's speakers and starts its playlist. Throws with a readable message on failure. */
export async function playPreset(preset: Preset, opts: PlayOptions = {}): Promise<string> {
  const strategy = opts.strategy ?? preset.strategy
  const started = Date.now()
  log.info(`▶ Preset “${preset.name}” via ${strategy}`, preset)
  opts.onStatus?.("Reading Sonos topology…")
  const topology = await refreshTopology(opts.allowScan ?? true, opts.onStatus)

  opts.onStatus?.("Grouping speakers…")
  const coordinator = await sonos.prepareGroup(topology, preset.speakers, preset.exclusive)

  if (preset.volume !== null) {
    opts.onStatus?.("Setting volume…")
    for (const uuid of preset.speakers) {
      const sp = topology.find((s) => s.uuid === uuid)
      if (!sp) continue
      try {
        await sonos.setVolume(sp.ip, preset.volume)
      } catch (e) {
        log.warn(`Volume on ${sp.name} failed`, errorMessage(e))
      }
    }
  }

  opts.onStatus?.("Starting playback…")
  switch (strategy) {
    case "sonos-queue":
      await playViaQueue(coordinator, preset)
      break
    case "sonos-favorite":
      await playViaFavorite(coordinator, preset)
      break
    case "spotify-connect":
      await playViaConnect(coordinator, preset)
      break
  }

  let state = "?"
  try {
    state = await sonos.getTransportState(coordinator.ip)
  } catch {
    // informational only
  }
  const msg = `“${preset.playlist.name}” on ${coordinator.name}${preset.speakers.length > 1 ? ` +${preset.speakers.length - 1}` : ""} (${state}, ${Date.now() - started} ms)`
  log.info(`✓ ${msg}`)
  return msg
}

async function playViaQueue(coordinator: SonosSpeaker, preset: Preset) {
  const acc = getState().settings.spotifyOnSonos ?? sonos.DEFAULT_SPOTIFY
  if (!getState().settings.spotifyOnSonos) log.warn("Spotify account values not detected yet; using defaults", acc)
  const item = sonos.spotifyQueueItem(preset.playlist.uri, preset.playlist.name, acc)
  log.debug("Queue item", item)
  await sonos.playContainerViaQueue(coordinator, item.uri, item.metadata, preset.shuffle)
}

async function playViaFavorite(coordinator: SonosSpeaker, preset: Preset) {
  let favorites = getState().favorites
  let fav = favorites.find((f) => f.spotifyUri === preset.playlist.uri)
  if (!fav) {
    favorites = await sonos.getFavorites(coordinator.ip)
    fav = favorites.find((f) => f.spotifyUri === preset.playlist.uri)
  }
  if (!fav) throw new Error(`“${preset.playlist.name}” is not a Sonos favorite. Add it to My Sonos in the Sonos app, or use the queue strategy.`)
  await sonos.playFavorite(coordinator, fav, preset.shuffle)
}

async function playViaConnect(coordinator: SonosSpeaker, preset: Preset) {
  const devices = await spotify.devices()
  const name = coordinator.name.toLowerCase()
  const device = devices.find((d) => d.name.toLowerCase() === name) ?? devices.find((d) => d.name.toLowerCase().includes(name))
  if (!device?.id) {
    throw new Error(
      `Spotify does not list “${coordinator.name}” as a Connect device (found: ${devices.map((d) => d.name).join(", ") || "none"}). Sonos speakers often only appear after they were used with Spotify recently.`,
    )
  }
  if (device.is_restricted) log.warn(`${device.name} is marked restricted; Web API control may be rejected`)
  await spotify.playOnDevice(device.id, preset.playlist.uri, preset.shuffle)
}

/** Handles the input a Shortcut passes: a preset name/id, or a JSON command. */
export async function handleCommand(input: unknown): Promise<{ ok: boolean; message: string; data?: unknown }> {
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
    } else {
      cmd = { action: "play", preset: text }
    }
  } else if (input && typeof input === "object") {
    cmd = input as Record<string, any>
  } else {
    cmd = { action: "list" }
  }
  log.info("Command", cmd)

  const action = String(cmd.action ?? (cmd.preset ? "play" : "list")).toLowerCase()
  if (action === "list") {
    const names = s.presets.map((p) => p.name)
    return { ok: true, message: names.join("\n"), data: names }
  }
  if (action === "play") {
    const preset = findPreset(String(cmd.preset ?? ""))
    if (!preset) return { ok: false, message: `No preset named “${cmd.preset}”. Available: ${s.presets.map((p) => p.name).join(", ")}` }
    const overridden: Preset = {
      ...preset,
      volume: typeof cmd.volume === "number" ? cmd.volume : preset.volume,
      shuffle: typeof cmd.shuffle === "boolean" ? cmd.shuffle : preset.shuffle,
    }
    const strategy = cmd.strategy in STRATEGY_LABELS ? (cmd.strategy as PlayStrategy) : undefined
    const message = await playPreset(overridden, { strategy, allowScan: cmd.allowScan !== false })
    return { ok: true, message }
  }
  if (action === "pause" || action === "stop") {
    const preset = cmd.preset ? findPreset(String(cmd.preset)) : undefined
    const topology = await refreshTopology(false)
    const target = preset ? topology.find((t) => t.uuid === preset.speakers[0]) : undefined
    const coordinators = target
      ? [topology.find((t) => t.uuid === (target.coordinator ?? target.uuid)) ?? target]
      : topology.filter((t) => t.coordinator === t.uuid)
    for (const c of coordinators) {
      try {
        await sonos.pause(c.ip)
      } catch (e) {
        log.debug(`Pause on ${c.name} failed`, errorMessage(e))
      }
    }
    return { ok: true, message: `Paused ${coordinators.map((c) => c.name).join(", ")}` }
  }
  return { ok: false, message: `Unknown action “${action}”. Use play, list or pause.` }
}
