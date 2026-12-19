// Local Sonos control over UPnP/SOAP (port 1400). Unofficial, but it is what the
// Sonos apps, SoCo and node-sonos-http-api use. No account or key is needed.

import { errorMessage, logger } from "./log"
import { SonosFavorite, SonosSpeaker, SpotifyAccountInfo, SpotifyOnSonos } from "./types"
import { allTags, escapeXml, parseAttrs, tagText } from "./xml"

const log = logger("sonos")

export const SERVICES = {
  AVTransport: { path: "/MediaRenderer/AVTransport/Control", urn: "urn:schemas-upnp-org:service:AVTransport:1" },
  RenderingControl: { path: "/MediaRenderer/RenderingControl/Control", urn: "urn:schemas-upnp-org:service:RenderingControl:1" },
  GroupRenderingControl: { path: "/MediaRenderer/GroupRenderingControl/Control", urn: "urn:schemas-upnp-org:service:GroupRenderingControl:1" },
  ContentDirectory: { path: "/MediaServer/ContentDirectory/Control", urn: "urn:schemas-upnp-org:service:ContentDirectory:1" },
  ZoneGroupTopology: { path: "/ZoneGroupTopology/Control", urn: "urn:schemas-upnp-org:service:ZoneGroupTopology:1" },
  MusicServices: { path: "/MusicServices/Control", urn: "urn:schemas-upnp-org:service:MusicServices:1" },
  DeviceProperties: { path: "/DeviceProperties/Control", urn: "urn:schemas-upnp-org:service:DeviceProperties:1" },
} as const

export type ServiceName = keyof typeof SERVICES

const UPNP_ERRORS: Record<string, string> = {
  "401": "Invalid action",
  "402": "Invalid arguments",
  "701": "Transition not available (nothing to play, or the speaker is grouped under another coordinator)",
  "711": "Illegal seek target",
  "712": "Play mode not supported",
  "714": "Illegal MIME type (Sonos cannot play this URI)",
  "718": "Invalid InstanceID",
  "800": "Command failed (often: wrong Spotify sid/sn, Spotify not linked in Sonos, or playlist not accessible)",
  "804": "Item not found",
}

/** `code` of a request the speaker did not answer. */
export const NETWORK_ERROR = "network"

export class SonosError extends Error {
  constructor(message: string, public code?: string, public body?: string) {
    super(message)
    this.name = "SonosError"
  }
}

// ---------------------------------------------------------------- SOAP

export async function soap(
  ip: string,
  service: ServiceName,
  action: string,
  args: [string, string | number][] = [],
  timeout = 8,
): Promise<string> {
  const { path, urn } = SERVICES[service]
  const argXml = args.map(([k, v]) => `<${k}>${escapeXml(String(v))}</${k}>`).join("")
  const body =
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">` +
    `<s:Body><u:${action} xmlns:u="${urn}">${argXml}</u:${action}></s:Body></s:Envelope>`
  const url = `http://${ip}:1400${path}`
  log.debug(`→ ${ip} ${service}#${action}`, args.length ? Object.fromEntries(args) : undefined)
  const started = Date.now()
  let res: Response
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": 'text/xml; charset="utf-8"', SOAPACTION: `"${urn}#${action}"` },
      body,
      timeout,
      allowInsecureRequest: true,
    })
  } catch (e) {
    log.warn(`✕ ${ip} ${service}#${action} network error after ${Date.now() - started} ms`, errorMessage(e))
    throw new SonosError(`${action} on ${ip}: ${errorMessage(e)}`, NETWORK_ERROR)
  }
  const text = await res.text()
  if (!res.ok) {
    const code = tagText(text, "errorCode") ?? undefined
    const meaning = code ? UPNP_ERRORS[code] ?? "unknown UPnP error" : `HTTP ${res.status}`
    log.warn(`✕ ${ip} ${service}#${action} HTTP ${res.status} UPnP ${code ?? "-"}: ${meaning}`, text)
    throw new SonosError(`${action} failed on ${ip}: ${code ? `UPnP ${code} – ` : ""}${meaning}`, code, text)
  }
  log.debug(`← ${ip} ${service}#${action} ${res.status} in ${Date.now() - started} ms`, text)
  return text
}

// ---------------------------------------------------------------- discovery

/** Reads a speaker's device description; null if nothing answers on port 1400. */
export async function probeSpeaker(ip: string, timeout = 2): Promise<{ uuid: string; name: string; model: string } | null> {
  try {
    const res = await fetch(`http://${ip}:1400/xml/device_description.xml`, { timeout, allowInsecureRequest: true })
    if (!res.ok) return null
    const xml = await res.text()
    const udn = tagText(xml, "UDN")
    if (!udn || !udn.includes("RINCON_")) return null
    return {
      uuid: udn.replace(/^uuid:/, ""),
      name: tagText(xml, "roomName") ?? tagText(xml, "friendlyName") ?? ip,
      model: tagText(xml, "modelName") ?? tagText(xml, "displayName") ?? "",
    }
  } catch {
    return null
  }
}

export async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

export function localIPv4(): { address: string; netmask: string | null; iface: string } | null {
  const all = Device.networkInterfaces()
  const preferred = ["en0", "en1", "en2"]
  const names = [...preferred.filter((n) => all[n]), ...Object.keys(all).filter((n) => !preferred.includes(n))]
  for (const name of names) {
    const v4 = (all[name] ?? []).find((i) => i.family === "IPv4" && !i.isInternal && !i.address.startsWith("169.254."))
    if (v4) return { address: v4.address, netmask: v4.netmask, iface: name }
  }
  return null
}

/** Scans the phone's /24 subnet for anything answering on port 1400. */
export async function scanSubnet(onProgress?: (done: number, total: number) => void): Promise<string[]> {
  const local = localIPv4()
  if (!local) {
    log.warn("Subnet scan: no IPv4 Wi-Fi address found", Device.networkInterfaces())
    return []
  }
  const base = local.address.split(".").slice(0, 3).join(".")
  log.info(`Subnet scan of ${base}.1-254 (phone ${local.address} on ${local.iface}, netmask ${local.netmask ?? "?"})`)
  const ips = Array.from({ length: 254 }, (_, i) => `${base}.${i + 1}`).filter((ip) => ip !== local.address)
  let done = 0
  const started = Date.now()
  const found: string[] = []
  await mapWithConcurrency(ips, 32, async (ip) => {
    const info = await probeSpeaker(ip, 1.5)
    if (info) {
      found.push(ip)
      log.info(`Found ${info.name} (${info.model}) at ${ip}`, info)
    }
    done++
    onProgress?.(done, ips.length)
  })
  log.info(`Subnet scan finished in ${Math.round((Date.now() - started) / 1000)} s: ${found.length} responder(s)`, found)
  return found
}

/** Browses Bonjour for `_sonos._tcp` if this Scripting version allows that service type. */
export async function bonjourDiscover(seconds = 4): Promise<string[]> {
  if (typeof Bonjour === "undefined") {
    log.info("Bonjour API not available in this Scripting version")
    return []
  }
  const supported = Bonjour.supportedServiceTypes
  const type = supported.find((t) => t.startsWith("_sonos._tcp"))
  if (!type) {
    log.info("Bonjour: _sonos._tcp is not among the supported service types", supported)
    return []
  }
  const services: BonjourService[] = []
  const browser = Bonjour.browse({
    type,
    onFound: (s) => {
      log.debug("Bonjour found", { name: s.name, type: s.type, domain: s.domain })
      services.push(s)
    },
    onError: (e) => log.warn("Bonjour browse error", errorMessage(e)),
  })
  await new Promise<void>((r) => setTimeout(() => r(), seconds * 1000))
  browser.stop()
  const ips = new Set<string>()
  for (const s of services) {
    try {
      const resolved = await Bonjour.resolve(s, { timeout: 3000 })
      resolved.addresses.filter((a) => a.family === "IPv4").forEach((a) => ips.add(a.address))
    } catch (e) {
      log.warn(`Bonjour resolve failed for ${s.name}`, errorMessage(e))
    }
  }
  log.info(`Bonjour: ${ips.size} address(es)`, [...ips])
  return [...ips]
}

// ---------------------------------------------------------------- topology

export async function getTopology(ip: string): Promise<SonosSpeaker[]> {
  const xml = await soap(ip, "ZoneGroupTopology", "GetZoneGroupState")
  const state = tagText(xml, "ZoneGroupState")
  if (!state) throw new SonosError("GetZoneGroupState returned no ZoneGroupState", undefined, xml)
  const speakers: SonosSpeaker[] = []
  for (const group of allTags(state, "ZoneGroup")) {
    for (const m of allTags(group.inner, "ZoneGroupMember")) {
      const location = m.attrs.Location ?? ""
      const ip = /\/\/([\d.]+):/.exec(location)?.[1] ?? ""
      speakers.push({
        uuid: m.attrs.UUID,
        name: m.attrs.ZoneName ?? m.attrs.UUID,
        ip,
        coordinator: group.attrs.Coordinator,
        groupId: group.attrs.ID,
        invisible: m.attrs.Invisible === "1",
      })
    }
  }
  return speakers.sort((a, b) => a.name.localeCompare(b.name))
}

/** Tries each IP until one returns the household topology. */
export async function topologyFromAny(ips: string[]): Promise<{ via: string; speakers: SonosSpeaker[] } | null> {
  for (const ip of ips) {
    try {
      const speakers = await getTopology(ip)
      log.info(`Topology via ${ip}: ${speakers.length} speaker(s)`, speakers)
      return { via: ip, speakers }
    } catch (e) {
      log.debug(`Topology via ${ip} failed`, errorMessage(e))
    }
  }
  return null
}

export interface DiscoveryResult {
  via: string
  method: string
  speakers: SonosSpeaker[]
}

/** Known IPs first, then Bonjour, then a subnet scan. */
export async function discover(
  knownIps: string[],
  onStatus?: (text: string) => void,
): Promise<DiscoveryResult | null> {
  const unique = (ips: string[]) => [...new Set(ips.filter(Boolean))]
  if (knownIps.length) {
    onStatus?.("Trying known speakers…")
    const r = await topologyFromAny(unique(knownIps))
    if (r) return { ...r, method: "known IP" }
  }
  onStatus?.("Browsing Bonjour…")
  const bonjour = await bonjourDiscover()
  if (bonjour.length) {
    const r = await topologyFromAny(bonjour)
    if (r) return { ...r, method: "Bonjour" }
  }
  onStatus?.("Scanning the local network…")
  const scanned = await scanSubnet((done, total) => {
    if (done % 16 === 0 || done === total) onStatus?.(`Scanning the local network… ${done}/${total}`)
  })
  if (scanned.length) {
    const r = await topologyFromAny(scanned)
    if (r) return { ...r, method: "subnet scan" }
  }
  log.warn("Discovery found no Sonos speaker")
  return null
}

// ---------------------------------------------------------------- transport & rendering

export const play = (ip: string, timeout?: number) => soap(ip, "AVTransport", "Play", [["InstanceID", 0], ["Speed", 1]], timeout)
export const pause = (ip: string, timeout?: number) => soap(ip, "AVTransport", "Pause", [["InstanceID", 0]], timeout)
export const stop = (ip: string, timeout?: number) => soap(ip, "AVTransport", "Stop", [["InstanceID", 0]], timeout)
export const next = (ip: string) => soap(ip, "AVTransport", "Next", [["InstanceID", 0]])
export const previous = (ip: string) => soap(ip, "AVTransport", "Previous", [["InstanceID", 0]])

export async function getTransportState(ip: string, timeout?: number): Promise<string> {
  const xml = await soap(ip, "AVTransport", "GetTransportInfo", [["InstanceID", 0]], timeout)
  return tagText(xml, "CurrentTransportState") ?? "UNKNOWN"
}

export async function getPositionInfo(ip: string): Promise<{ trackUri: string; metadata: string; track: string }> {
  const xml = await soap(ip, "AVTransport", "GetPositionInfo", [["InstanceID", 0]])
  return { trackUri: tagText(xml, "TrackURI") ?? "", metadata: tagText(xml, "TrackMetaData") ?? "", track: tagText(xml, "Track") ?? "" }
}

export async function getMediaInfo(ip: string): Promise<{ uri: string; metadata: string }> {
  const xml = await soap(ip, "AVTransport", "GetMediaInfo", [["InstanceID", 0]])
  return { uri: tagText(xml, "CurrentURI") ?? "", metadata: tagText(xml, "CurrentURIMetaData") ?? "" }
}

export async function getVolume(ip: string, timeout?: number): Promise<number> {
  const xml = await soap(ip, "RenderingControl", "GetVolume", [["InstanceID", 0], ["Channel", "Master"]], timeout)
  return Number(tagText(xml, "CurrentVolume") ?? 0)
}

export const setVolume = (ip: string, volume: number) =>
  soap(ip, "RenderingControl", "SetVolume", [["InstanceID", 0], ["Channel", "Master"], ["DesiredVolume", Math.round(volume)]])

export const setAVTransportURI = (ip: string, uri: string, metadata = "") =>
  soap(ip, "AVTransport", "SetAVTransportURI", [["InstanceID", 0], ["CurrentURI", uri], ["CurrentURIMetaData", metadata]])

export const removeAllTracksFromQueue = (ip: string) => soap(ip, "AVTransport", "RemoveAllTracksFromQueue", [["InstanceID", 0]])

export const removeTrackRangeFromQueue = (ip: string, start: number, count: number) =>
  soap(ip, "AVTransport", "RemoveTrackRangeFromQueue", [["InstanceID", 0], ["UpdateID", 0], ["StartingIndex", start], ["NumberOfTracks", count]], 20)

/** Appends to the queue, or with `at` inserts before that track number. */
export async function addURIToQueue(ip: string, uri: string, metadata: string, at = 0): Promise<{ first: number; added: number }> {
  const xml = await soap(ip, "AVTransport", "AddURIToQueue", [
    ["InstanceID", 0],
    ["EnqueuedURI", uri],
    ["EnqueuedURIMetaData", metadata],
    ["DesiredFirstTrackNumberEnqueued", at],
    ["EnqueueAsNext", at ? 1 : 0],
  ], 20)
  return { first: Number(tagText(xml, "FirstTrackNumberEnqueued") ?? 0), added: Number(tagText(xml, "NumTracksAdded") ?? 0) }
}

export type PlayMode = "NORMAL" | "SHUFFLE_NOREPEAT" | "SHUFFLE" | "REPEAT_ALL"
export const setPlayMode = (ip: string, mode: PlayMode) =>
  soap(ip, "AVTransport", "SetPlayMode", [["InstanceID", 0], ["NewPlayMode", mode]])

export const seekTrack = (ip: string, track: number) =>
  soap(ip, "AVTransport", "Seek", [["InstanceID", 0], ["Unit", "TRACK_NR"], ["Target", track]])

// ---------------------------------------------------------------- grouping

export const joinGroup = (memberIp: string, coordinatorUuid: string) => setAVTransportURI(memberIp, `x-rincon:${coordinatorUuid}`)

export const leaveGroup = (ip: string) => soap(ip, "AVTransport", "BecomeCoordinatorOfStandaloneGroup", [["InstanceID", 0]])

/**
 * Makes `uuids[0]` the coordinator of a group containing all `uuids`.
 * With `exclusive`, other visible speakers are removed from that group.
 */
export async function prepareGroup(topology: SonosSpeaker[], uuids: string[], exclusive: boolean): Promise<SonosSpeaker> {
  const byUuid = new Map(topology.map((s) => [s.uuid, s]))
  const missing = uuids.filter((u) => !byUuid.has(u))
  if (missing.length) throw new SonosError(`Speaker(s) not found in current topology: ${missing.join(", ")}`)
  const coordinator = byUuid.get(uuids[0])!
  if (!coordinator.ip) throw new SonosError(`No IP known for ${coordinator.name}`)

  if (coordinator.coordinator && coordinator.coordinator !== coordinator.uuid) {
    log.info(`${coordinator.name} is grouped under ${byUuid.get(coordinator.coordinator)?.name ?? coordinator.coordinator}; making it standalone`)
    await leaveGroup(coordinator.ip)
  }

  if (exclusive) {
    const extras = topology.filter(
      (s) => s.coordinator === coordinator.uuid && s.uuid !== coordinator.uuid && !s.invisible && !uuids.includes(s.uuid),
    )
    for (const s of extras) {
      log.info(`Removing ${s.name} from ${coordinator.name}'s group`)
      await leaveGroup(s.ip)
    }
  }

  for (const uuid of uuids.slice(1)) {
    const member = byUuid.get(uuid)!
    if (member.coordinator === coordinator.uuid) {
      log.debug(`${member.name} is already in ${coordinator.name}'s group`)
      continue
    }
    log.info(`Joining ${member.name} to ${coordinator.name}`)
    await joinGroup(member.ip, coordinator.uuid)
  }
  return coordinator
}

// ---------------------------------------------------------------- content directory

export async function browse(ip: string, objectId: string, start = 0, count = 100): Promise<{ didl: string; returned: number; total: number }> {
  const xml = await soap(ip, "ContentDirectory", "Browse", [
    ["ObjectID", objectId],
    ["BrowseFlag", "BrowseDirectChildren"],
    ["Filter", "*"],
    ["StartingIndex", start],
    ["RequestedCount", count],
    ["SortCriteria", ""],
  ], 15)
  return {
    didl: tagText(xml, "Result") ?? "",
    returned: Number(tagText(xml, "NumberReturned") ?? 0),
    total: Number(tagText(xml, "TotalMatches") ?? 0),
  }
}

export function spotifyUriFromSonosUri(uri: string): string | undefined {
  const m = /spotify(?:%3a|:)(playlist|album|track|artist|show|episode)(?:%3a|:)([A-Za-z0-9]+)/i.exec(uri)
  return m ? `spotify:${m[1].toLowerCase()}:${m[2]}` : undefined
}

/** Sonos favorites (FV:2). */
export async function getFavorites(ip: string): Promise<SonosFavorite[]> {
  const out: SonosFavorite[] = []
  let start = 0
  for (;;) {
    const page = await browse(ip, "FV:2", start, 100)
    for (const item of allTags(page.didl, "item")) {
      const uri = tagText(item.inner, "res") ?? ""
      const metadata = tagText(item.inner, "resMD") ?? ""
      const cls = tagText(metadata, "class") ?? ""
      out.push({
        title: tagText(item.inner, "title") ?? "(untitled)",
        uri,
        metadata,
        isContainer: uri.startsWith("x-rincon-cpcontainer:") || cls.includes("container"),
        spotifyUri: spotifyUriFromSonosUri(uri),
      })
    }
    start += page.returned
    if (page.returned === 0 || start >= page.total) break
  }
  log.info(`Favorites on ${ip}: ${out.length}`, out.map((f) => ({ title: f.title, uri: f.uri, container: f.isContainer })))
  return out
}

export async function getQueue(ip: string, count = 20): Promise<{ title: string; artist: string }[]> {
  const page = await browse(ip, "Q:0", 0, count)
  return allTags(page.didl, "item").map((i) => ({ title: tagText(i.inner, "title") ?? "", artist: tagText(i.inner, "creator") ?? "" }))
}

// ---------------------------------------------------------------- Spotify on Sonos

export const DEFAULT_SPOTIFY: SpotifyOnSonos = { sid: "12", sn: "1", serviceType: "3079", source: "default (unverified)" }

/** Extracts sid/sn/serviceType from a Sonos URI and its DIDL metadata, if it is a Spotify item. */
export function spotifyAccountFrom(uri: string, metadata: string, source: string): SpotifyOnSonos | null {
  if (!/spotify/i.test(uri)) return null
  const query = uri.split("?")[1] ?? ""
  const params: Record<string, string> = {}
  for (const part of query.replace(/&amp;/g, "&").split("&")) {
    const [k, v] = part.split("=")
    if (k) params[k] = v ?? ""
  }
  if (!params.sid || !params.sn) return null
  const desc = tagText(metadata, "desc") ?? ""
  const serviceType = /SA_RINCON(\d+)_/.exec(desc)?.[1] ?? String(Number(params.sid) * 256 + 7)
  return { sid: params.sid, sn: params.sn, serviceType, source }
}

/** Looks through favorites and the currently playing item for Spotify account values. */
export async function detectSpotifyAccount(ip: string): Promise<{ found: SpotifyOnSonos[]; favorites: SonosFavorite[] }> {
  const found: SpotifyOnSonos[] = []
  let favorites: SonosFavorite[] = []
  try {
    favorites = await getFavorites(ip)
    for (const f of favorites) {
      const acc = spotifyAccountFrom(f.uri, f.metadata, `favorite “${f.title}”`)
      if (acc) found.push(acc)
    }
  } catch (e) {
    log.warn("Reading favorites failed", errorMessage(e))
  }
  try {
    const pos = await getPositionInfo(ip)
    const acc = spotifyAccountFrom(pos.trackUri, pos.metadata, "now playing track")
    if (acc) found.push(acc)
    const media = await getMediaInfo(ip)
    const accMedia = spotifyAccountFrom(media.uri, media.metadata, "now playing source")
    if (accMedia) found.push(accMedia)
  } catch (e) {
    log.warn("Reading now playing failed", errorMessage(e))
  }
  log.info(`Spotify account candidates: ${found.length}`, found)
  return { found, favorites }
}

/** Spotify accounts linked in the household, from the speaker's /status/accounts page (sorted by serial number). */
export async function listSpotifyAccounts(ip: string, serviceType: string): Promise<SpotifyAccountInfo[]> {
  const res = await fetch(`http://${ip}:1400/status/accounts`, { timeout: 6, allowInsecureRequest: true })
  const xml = await res.text()
  if (!res.ok) throw new SonosError(`/status/accounts on ${ip}: HTTP ${res.status}`)
  const out: SpotifyAccountInfo[] = []
  for (const a of allTags(xml, "Account")) {
    if (a.attrs.Type !== serviceType || a.attrs.Deleted === "1" || !a.attrs.SerialNum) continue
    const name = tagText(a.inner, "UN") ?? ""
    out.push({ sn: a.attrs.SerialNum, label: `Account ${a.attrs.SerialNum}${name && name.length <= 32 ? ` · ${name}` : ""}` })
  }
  out.sort((x, y) => Number(x.sn) - Number(y.sn))
  log.info(`Spotify accounts on Sonos: ${out.length}`, out)
  return out
}

/**
 * Finds the Spotify account values for queueing without user input: any Spotify item in favorites or now
 * playing, otherwise the service id from Sonos itself with serial number 1 (the first linked account).
 */
export async function resolveSpotifyAccount(ip: string): Promise<SpotifyOnSonos> {
  const { found } = await detectSpotifyAccount(ip)
  if (found.length) return found[0]
  try {
    const sid = await spotifyServiceId(ip)
    if (sid) return { sid, sn: "1", serviceType: String(Number(sid) * 256 + 7), source: "guessed (sid from Sonos, sn 1)" }
  } catch (e) {
    log.warn("Reading the Spotify service id failed", errorMessage(e))
  }
  return DEFAULT_SPOTIFY
}

/** Service id Sonos assigns to Spotify, from the list of available music services. */
export async function spotifyServiceId(ip: string): Promise<string | null> {
  const xml = await soap(ip, "MusicServices", "ListAvailableServices", [], 15)
  const list = tagText(xml, "AvailableServiceDescriptorList") ?? ""
  const re = /<Service\s([^>]*)>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(list))) {
    const attrs = parseAttrs(m[1])
    if (attrs.Name === "Spotify") {
      log.info(`Spotify service id on Sonos: ${attrs.Id}`, attrs)
      return attrs.Id
    }
  }
  log.warn("Spotify not found in ListAvailableServices")
  return null
}

const SPOTIFY_KINDS: Record<string, { scheme: string; prefix: string; itemPrefix: string; cls: string; parent: string; flags: string }> = {
  playlist: { scheme: "x-rincon-cpcontainer", prefix: "1006206c", itemPrefix: "1006206c", cls: "object.container.playlistContainer", parent: "10fe2664playlists", flags: "8300" },
  album: { scheme: "x-rincon-cpcontainer", prefix: "1004206c", itemPrefix: "0004206c", cls: "object.container.album.musicAlbum", parent: "", flags: "8300" },
  track: { scheme: "x-sonos-spotify", prefix: "", itemPrefix: "00032020", cls: "object.item.audioItem.musicTrack", parent: "", flags: "8224" },
}

/** Builds the queue URI and DIDL metadata Sonos expects for a Spotify playlist, album or song. */
export function spotifyQueueItem(spotifyUri: string, title: string, acc: SpotifyOnSonos): { uri: string; metadata: string } {
  const kind = spotifyUri.split(":")[1]
  const def = SPOTIFY_KINDS[kind]
  if (!def) throw new SonosError(`Unsupported Spotify URI type “${kind}” (use a playlist, album or song)`)
  const enc = spotifyUri.replace(/:/g, "%3a")
  const uri = `${def.scheme}:${def.prefix}${enc}?sid=${acc.sid}&flags=${def.flags}&sn=${acc.sn}`
  const metadata =
    `<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/" ` +
    `xmlns:r="urn:schemas-rinconnetworks-com:metadata-1-0/" xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/">` +
    `<item id="${def.itemPrefix}${enc}" parentID="${def.parent}" restricted="true">` +
    `<dc:title>${escapeXml(title)}</dc:title><upnp:class>${def.cls}</upnp:class>` +
    `<desc id="cdudn" nameSpace="urn:schemas-rinconnetworks-com:metadata-1-0/">SA_RINCON${acc.serviceType}_X_#Svc${acc.serviceType}-0-Token</desc>` +
    `</item></DIDL-Lite>`
  return { uri, metadata }
}

const playModeFor = (shuffle: boolean, loop: boolean): PlayMode => (shuffle ? (loop ? "SHUFFLE" : "SHUFFLE_NOREPEAT") : loop ? "REPEAT_ALL" : "NORMAL")

/** Replaces the coordinator's queue with `uri` and starts playing it. */
export async function playContainerViaQueue(coordinator: SonosSpeaker, uri: string, metadata: string, shuffle: boolean, loop = false) {
  const ip = coordinator.ip
  const queueUri = `x-rincon-queue:${coordinator.uuid}#0`
  const [media, state] = await Promise.all([getMediaInfo(ip), getTransportState(ip)])
  if (media.uri === queueUri && state === "PLAYING") {
    try {
      return await replaceQueueWhilePlaying(coordinator, uri, metadata, shuffle, loop)
    } catch (e) {
      const code = (e as SonosError).code
      if (code === NETWORK_ERROR || code === NOTHING_QUEUED) throw e
      log.warn("Seamless queue replace failed, replacing the queue instead", errorMessage(e))
    }
  }
  await removeAllTracksFromQueue(ip)
  const added = await addURIToQueue(ip, uri, metadata)
  log.info(`Queued ${added.added} track(s) on ${coordinator.name}`)
  if (added.added === 0) throw new SonosError("Sonos queued no tracks (this Spotify account cannot access the item)")
  await setAVTransportURI(ip, queueUri)
  await setPlayMode(ip, playModeFor(shuffle, loop))
  if (!shuffle) {
    try {
      await seekTrack(ip, 1)
    } catch (e) {
      log.debug("Seek to track 1 failed (ignored)", errorMessage(e))
    }
  }
  await play(ip)
}

const NOTHING_QUEUED = "nothing-queued"

/**
 * Swaps the queue of a playing group without stopping it, so grouped speakers need not reconnect: appends `uri`,
 * jumps into it (a random track when shuffling), then removes the old tracks in front of it.
 */
async function replaceQueueWhilePlaying(coordinator: SonosSpeaker, uri: string, metadata: string, shuffle: boolean, loop: boolean) {
  const ip = coordinator.ip
  await setPlayMode(ip, "NORMAL")
  const added = await addURIToQueue(ip, uri, metadata)
  log.info(`Queued ${added.added} track(s) on ${coordinator.name} behind the playing queue`)
  if (added.added === 0) throw new SonosError("Sonos queued no tracks (this Spotify account cannot access the item)", NOTHING_QUEUED)
  await seekTrack(ip, added.first + (shuffle ? Math.floor(Math.random() * added.added) : 0))
  await play(ip)
  if (added.first > 1) await removeTrackRangeFromQueue(ip, 1, added.first - 1)
  const mode = playModeFor(shuffle, loop)
  if (mode !== "NORMAL") await setPlayMode(ip, mode)
}

/** Inserts `uri` after the current track and jumps to it; the rest of the queue follows. */
export async function playNextInQueue(coordinator: SonosSpeaker, uri: string, metadata: string) {
  const ip = coordinator.ip
  const current = Number((await getPositionInfo(ip)).track) || 0
  const added = await addURIToQueue(ip, uri, metadata, current + 1)
  if (added.added === 0) throw new SonosError("Sonos queued no tracks (this Spotify account cannot access the item)")
  await seekTrack(ip, added.first)
  await play(ip)
}

// ---------------------------------------------------------------- now playing

export interface TrackInfo {
  title: string
  artist: string
  album: string
  imageUrl?: string
}

/** Current track of a coordinator, parsed from GetPositionInfo. */
export async function getTrackInfo(ip: string): Promise<TrackInfo> {
  const pos = await getPositionInfo(ip)
  const art = tagText(pos.metadata, "albumArtURI")
  const imageUrl = art ? (art.startsWith("http") ? art : `http://${ip}:1400${art}`) : undefined
  return {
    title: tagText(pos.metadata, "title") ?? "",
    artist: tagText(pos.metadata, "creator") ?? "",
    album: tagText(pos.metadata, "album") ?? "",
    imageUrl,
  }
}

/** Adds `delta` to a speaker's volume (the speaker keeps it within 0–100) and returns the new value. */
export async function changeVolume(ip: string, delta: number, timeout?: number): Promise<number> {
  const xml = await soap(ip, "RenderingControl", "SetRelativeVolume", [["InstanceID", 0], ["Channel", "Master"], ["Adjustment", Math.round(delta)]], timeout)
  const volume = tagText(xml, "NewVolume")
  if (volume === null || volume.trim() === "" || !Number.isFinite(Number(volume))) {
    throw new SonosError("SetRelativeVolume returned no valid NewVolume", undefined, xml)
  }
  return Number(volume)
}
