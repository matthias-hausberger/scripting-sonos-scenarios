// Spotify Web API with Authorization Code + PKCE (no client secret on the phone).
// The redirect URI must be HTTPS or a loopback IP (Spotify rules since 2025), so the
// default is http://127.0.0.1:8888/callback. Nothing listens there: the login web view
// intercepts the redirect before it loads. If that fails, the user can paste the URL.

import { errorMessage, logger } from "./log"
import { MediaKind, MediaRef, SpotifyDevice, SpotifyPlaylist } from "./types"

const log = logger("spotify")

const KC = {
  clientId: "spotify.clientId",
  accessToken: "spotify.accessToken",
  refreshToken: "spotify.refreshToken",
  expiresAt: "spotify.expiresAt",
}
const PENDING_KEY = "spotify.pendingAuth"

export const SCOPES = [
  "playlist-read-private",
  "playlist-read-collaborative",
  "user-read-playback-state",
  "user-modify-playback-state",
  "user-read-currently-playing",
]

export function getClientId(): string | null {
  return Keychain.get(KC.clientId)
}

export function setClientId(id: string) {
  Keychain.set(KC.clientId, id.trim())
}

export function isConnected(): boolean {
  return !!Keychain.get(KC.refreshToken)
}

export function disconnect() {
  Keychain.remove(KC.accessToken)
  Keychain.remove(KC.refreshToken)
  Keychain.remove(KC.expiresAt)
  log.info("Disconnected (tokens removed)")
}

export function forgetClientId() {
  Keychain.remove(KC.clientId)
  disconnect()
}

export class SpotifyError extends Error {
  constructor(message: string, public status?: number, public body?: string) {
    super(message)
    this.name = "SpotifyError"
  }
}

// ---------------------------------------------------------------- PKCE

function randomString(length: number): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
  const bytes = Crypto.generateSymmetricKey(length * 8).toUint8Array() ?? new Uint8Array(0)
  let out = ""
  for (let i = 0; i < length; i++) {
    const b = bytes[i] ?? Math.floor(Math.random() * 256)
    out += chars[b % chars.length]
  }
  return out
}

function codeChallenge(verifier: string): string {
  const data = Data.fromRawString(verifier, "utf-8")
  if (!data) throw new SpotifyError("Could not encode the PKCE verifier")
  return Crypto.sha256(data).toBase64String().replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

interface PendingAuth {
  verifier: string
  state: string
  redirectUri: string
}

/** Creates the authorize URL and remembers verifier + state for the callback. */
export function startAuth(redirectUri: string): string {
  const clientId = getClientId()
  if (!clientId) throw new SpotifyError("Enter your Spotify Client ID first")
  const pending: PendingAuth = { verifier: randomString(64), state: randomString(16), redirectUri }
  Storage.set(PENDING_KEY, pending)
  const params: Record<string, string> = {
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    code_challenge_method: "S256",
    code_challenge: codeChallenge(pending.verifier),
    scope: SCOPES.join(" "),
    state: pending.state,
  }
  const url = `https://accounts.spotify.com/authorize?${encodeQuery(params)}`
  log.info("Authorize URL created", { redirectUri, scopes: SCOPES, url })
  return url
}

function encodeQuery(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&")
}

function parseQuery(url: string): Record<string, string> {
  const out: Record<string, string> = {}
  const query = url.split("?")[1]?.split("#")[0] ?? ""
  for (const part of query.split("&")) {
    if (!part) continue
    const [k, v = ""] = part.split("=")
    out[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, " "))
  }
  return out
}

/** Finishes login from the redirect URL (`…/callback?code=…&state=…`). */
export async function completeAuth(callbackUrl: string): Promise<void> {
  const pending = Storage.get<PendingAuth>(PENDING_KEY)
  if (!pending) throw new SpotifyError("No login in progress. Start the login again.")
  const q = parseQuery(callbackUrl.trim())
  log.info("Callback received", { url: callbackUrl.replace(/code=[^&]+/, "code=…"), keys: Object.keys(q) })
  if (q.error) throw new SpotifyError(`Spotify returned an error: ${q.error}`)
  if (!q.code) throw new SpotifyError("The URL does not contain a code parameter")
  if (q.state !== pending.state) throw new SpotifyError("State mismatch. Start the login again.")
  await tokenRequest({
    grant_type: "authorization_code",
    code: q.code,
    redirect_uri: pending.redirectUri,
    client_id: getClientId() ?? "",
    code_verifier: pending.verifier,
  })
  Storage.remove(PENDING_KEY)
}

/**
 * Opens the Spotify login in an in-app web view and catches the redirect.
 * Resolves true when tokens were stored, false when the user closed the sheet.
 */
export async function loginWithWebView(redirectUri: string): Promise<boolean> {
  const url = startAuth(redirectUri)
  const wv = new WebViewController()
  let callback: string | null = null
  const catchRedirect = (target: string | null | undefined) => {
    if (target && target.startsWith(redirectUri)) {
      callback = target
      log.info("Redirect intercepted in web view")
      wv.dismiss()
      return true
    }
    return false
  }
  wv.onNavigationAction = (action) => {
    log.debug("Web view navigation", action.url)
    return catchRedirect(action.url) ? "cancel" : "allow"
  }
  wv.loadURL(url).catch((e) => log.warn("Loading the login page failed", errorMessage(e)))
  await wv.present({ fullscreen: false, navigationTitle: "Spotify Login" })
  wv.dispose()
  if (!callback) {
    log.warn("Login sheet closed without a redirect")
    return false
  }
  await completeAuth(callback)
  return true
}

// ---------------------------------------------------------------- tokens

async function tokenRequest(form: Record<string, string>) {
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: encodeQuery(form),
    timeout: 15,
  })
  const text = await res.text()
  if (!res.ok) {
    log.error(`Token request (${form.grant_type}) failed: HTTP ${res.status}`, text)
    throw new SpotifyError(`Token request failed (HTTP ${res.status}): ${text.slice(0, 200)}`, res.status, text)
  }
  const json = JSON.parse(text) as { access_token: string; refresh_token?: string; expires_in: number; scope?: string }
  Keychain.set(KC.accessToken, json.access_token)
  if (json.refresh_token) Keychain.set(KC.refreshToken, json.refresh_token)
  Keychain.set(KC.expiresAt, String(Date.now() + (json.expires_in - 60) * 1000))
  log.info(`Token stored (${form.grant_type}), expires in ${json.expires_in} s`, { scope: json.scope, rotatedRefresh: !!json.refresh_token })
}

async function accessToken(): Promise<string> {
  const token = Keychain.get(KC.accessToken)
  const expiresAt = Number(Keychain.get(KC.expiresAt) ?? 0)
  if (token && Date.now() < expiresAt) return token
  const refresh = Keychain.get(KC.refreshToken)
  if (!refresh) throw new SpotifyError("Not connected to Spotify")
  log.debug("Refreshing access token")
  await tokenRequest({ grant_type: "refresh_token", refresh_token: refresh, client_id: getClientId() ?? "" })
  return Keychain.get(KC.accessToken)!
}

// ---------------------------------------------------------------- API

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const url = path.startsWith("http") ? path : `https://api.spotify.com/v1${path}`
  const token = await accessToken()
  log.debug(`→ ${method} ${url}`, body)
  const started = Date.now()
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    timeout: 15,
  })
  const text = await res.text()
  if (!res.ok) {
    let message = text
    try {
      message = JSON.parse(text)?.error?.message ?? text
    } catch {
      // not JSON
    }
    log.warn(`✕ ${method} ${path} HTTP ${res.status}: ${message}`, text)
    throw new SpotifyError(`Spotify ${res.status}: ${message}`, res.status, text)
  }
  log.debug(`← ${method} ${path} ${res.status} in ${Date.now() - started} ms`, text)
  return (text ? JSON.parse(text) : null) as T
}

function toPlaylist(p: any): SpotifyPlaylist {
  return {
    id: p.id,
    uri: p.uri,
    name: p.name ?? "(untitled)",
    owner: p.owner?.display_name ?? p.owner?.id ?? "",
    imageUrl: p.images?.[0]?.url,
    // Feb 2026 renamed `tracks` to `items`; accept both.
    total: p.items?.total ?? p.tracks?.total,
    description: p.description || undefined,
  }
}

export async function getMe(): Promise<{ id: string; display_name: string }> {
  return api("GET", "/me")
}

export async function myPlaylists(): Promise<SpotifyPlaylist[]> {
  const out: SpotifyPlaylist[] = []
  let next: string | null = "/me/playlists?limit=50"
  while (next) {
    const page: { items: any[]; next: string | null; total: number } = await api("GET", next)
    out.push(...page.items.filter(Boolean).map(toPlaylist))
    next = page.next
    if (out.length >= 500) break
  }
  log.info(`Loaded ${out.length} own/followed playlists`)
  return out
}

/** Development Mode apps get at most 10 results per page, so this pages up to `max`. */
export async function searchPlaylists(query: string, max = 30): Promise<SpotifyPlaylist[]> {
  const out: SpotifyPlaylist[] = []
  for (let offset = 0; offset < max; offset += 10) {
    const page: any = await api("GET", `/search?${encodeQuery({ q: query, type: "playlist", limit: "10", offset: String(offset) })}`)
    const items: any[] = (page?.playlists?.items ?? []).filter(Boolean)
    out.push(...items.map(toPlaylist))
    if (items.length < 10 || !page?.playlists?.next) break
  }
  log.info(`Search “${query}”: ${out.length} playlist(s)`)
  return out
}

export async function getPlaylist(id: string): Promise<SpotifyPlaylist> {
  return toPlaylist(await api("GET", `/playlists/${id}`))
}

export async function devices(): Promise<SpotifyDevice[]> {
  const res = await api<{ devices: SpotifyDevice[] }>("GET", "/me/player/devices")
  log.info(`Spotify Connect devices: ${res.devices.length}`, res.devices)
  return res.devices
}

export async function playOnDevice(deviceId: string, uri: string, shuffle: boolean, loop = false) {
  const body = uri.startsWith("spotify:track:") ? { uris: [uri] } : { context_uri: uri }
  await api("PUT", `/me/player/play?device_id=${encodeURIComponent(deviceId)}`, body)
  try {
    await api("PUT", `/me/player/shuffle?state=${shuffle}&device_id=${encodeURIComponent(deviceId)}`)
  } catch (e) {
    log.warn("Setting shuffle via Spotify failed", errorMessage(e))
  }
  try {
    const repeat = loop ? (uri.startsWith("spotify:track:") ? "track" : "context") : "off"
    await api("PUT", `/me/player/repeat?state=${repeat}&device_id=${encodeURIComponent(deviceId)}`)
  } catch (e) {
    log.warn("Setting repeat via Spotify failed", errorMessage(e))
  }
}

export function kindOf(uri: string): MediaKind {
  const k = uri.split(":")[1]
  return k === "album" || k === "track" ? k : "playlist"
}

/** Finds spotify:playlist:/album:/track: URIs or open.spotify.com links anywhere in the text, or a bare playlist ID. */
export function parseMediaInput(input: string): string | null {
  const text = input.trim()
  const uri = /spotify:(playlist|album|track):([A-Za-z0-9]{10,})/.exec(text)
  if (uri) return `spotify:${uri[1]}:${uri[2]}`
  const link = /open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?(playlist|album|track)\/([A-Za-z0-9]{10,})/.exec(text)
  if (link) return `spotify:${link[1]}:${link[2]}`
  if (/^[A-Za-z0-9]{22}$/.test(text)) return `spotify:playlist:${text}`
  return null
}

const SHORT_LINK = /https?:\/\/(?:spotify\.link|spoti\.fi)\/[A-Za-z0-9]+/

/** True when the text holds a whole Spotify link or URI (not a bare ID or a half-typed one), so it can be used right away. */
export function looksLikeMediaLink(input: string): boolean {
  const uri = parseMediaInput(input)
  if (uri) return uri.split(":")[2].length === 22 && !/^[A-Za-z0-9]{22}$/.test(input.trim())
  return /https?:\/\/(?:spotify\.link|spoti\.fi)\/[A-Za-z0-9]{8,}/.test(input)
}

/** Like parseMediaInput, but also follows spotify.link / spoti.fi short links. */
export async function resolveMediaInput(input: string): Promise<string | null> {
  const direct = parseMediaInput(input)
  if (direct) return direct
  const short = SHORT_LINK.exec(input)?.[0]
  if (!short) return null
  try {
    const res = await fetch(short, { timeout: 10 })
    const found = parseMediaInput(res.url) ?? parseMediaInput(await res.text())
    log.info(`Short link ${short} → ${found ?? "nothing"}`, { finalUrl: res.url })
    return found
  } catch (e) {
    log.warn(`Resolving ${short} failed`, errorMessage(e))
    return null
  }
}

export function webUrl(uri: string): string {
  const [, kind, id] = uri.split(":")
  return `https://open.spotify.com/${kind}/${id}`
}

/** Name and cover from Spotify's public oEmbed endpoint; works without login or developer app. */
export async function publicInfo(uri: string): Promise<{ name: string; imageUrl?: string } | null> {
  try {
    const res = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(webUrl(uri))}`, { timeout: 10 })
    const text = await res.text()
    if (!res.ok) {
      log.warn(`oEmbed HTTP ${res.status} for ${uri}`, text.slice(0, 500))
      return null
    }
    const json = JSON.parse(text) as { title?: string; thumbnail_url?: string }
    log.debug(`oEmbed for ${uri}`, json)
    return json.title ? { name: json.title, imageUrl: json.thumbnail_url } : null
  } catch (e) {
    log.warn(`oEmbed failed for ${uri}`, errorMessage(e))
    return null
  }
}

const FALLBACK_NAMES: Record<MediaKind, string> = { playlist: "Spotify playlist", album: "Spotify album", track: "Spotify song" }

/** Turns any shared text/link into a media reference with the best available name and cover. */
export async function mediaFromInput(input: string): Promise<MediaRef | null> {
  const uri = await resolveMediaInput(input)
  if (!uri) return null
  const kind = kindOf(uri)
  const id = uri.split(":")[2]
  if (isConnected()) {
    try {
      if (kind === "playlist") {
        const p = await getPlaylist(id)
        return { uri, kind, name: p.name, owner: p.owner, imageUrl: p.imageUrl }
      }
      const res = await api<any>("GET", `/${kind}s/${id}`)
      const artists = (res.artists ?? []).map((a: any) => a.name).join(", ")
      const images = res.images ?? res.album?.images ?? []
      return { uri, kind, name: res.name, owner: artists || undefined, imageUrl: images[0]?.url }
    } catch (e) {
      log.debug("Web API lookup failed, trying oEmbed", errorMessage(e))
    }
  }
  const info = await publicInfo(uri)
  return { uri, kind, name: info?.name ?? FALLBACK_NAMES[kind], imageUrl: info?.imageUrl }
}
