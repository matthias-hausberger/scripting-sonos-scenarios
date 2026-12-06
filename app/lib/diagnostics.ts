// Builds one text file with everything needed to find out remotely why something does not work.
// Every check runs on its own, so a failure never stops the rest of the report.

import { Script } from "scripting"
import { errorMessage, formatEntry, getLog, logger, setVerbose } from "./log"
import { loadCover } from "./cover"
import { accountCandidates, getNowPlaying, knownIps, refreshTopology } from "./play"
import * as sonos from "./sonos"
import * as spotify from "./spotify"
import { getState } from "./store"
import { SonosSpeaker } from "./types"

const log = logger("diag")

interface Finding {
  ok: boolean
  title: string
  hint?: string
}

export interface ReportOptions {
  /** Starts a library item on one speaker for a few seconds (replaces that speaker's queue). */
  playbackTest: boolean
  onStatus?: (text: string) => void
}

function redact(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/g, "Bearer ***")
    .replace(/("?(?:access_token|refresh_token|code_verifier|client_secret)"?\s*[:=]\s*"?)[^"&\s,}]+/gi, "$1***")
    .replace(/([?&]code=)[^&\s]+/g, "$1***")
}

function indent(text: string, by = "    "): string {
  return text
    .split("\n")
    .map((l) => by + l)
    .join("\n")
}

export async function buildReport(opts: ReportOptions): Promise<string> {
  const status = opts.onStatus ?? (() => {})
  const started = Date.now()
  const findings: Finding[] = []
  const body: string[] = []
  const wasVerbose = getState().settings.debug
  setVerbose(true)
  log.info("Diagnostic report started", { playbackTest: opts.playbackTest })

  const section = (title: string) => body.push(`\n===== ${title} =====`)
  const line = (text: string) => body.push(text)
  async function step<T>(title: string, fn: () => Promise<T>, format?: (r: T) => string): Promise<T | undefined> {
    status(title)
    const t0 = Date.now()
    try {
      const r = await fn()
      const detail = format ? format(r) : r === undefined ? "" : typeof r === "string" ? r : JSON.stringify(r, null, 2)
      line(`[ok]   ${title} (${Date.now() - t0} ms)${detail ? `\n${indent(detail)}` : ""}`)
      return r
    } catch (e) {
      line(`[FAIL] ${title} (${Date.now() - t0} ms)\n${indent(errorMessage(e))}`)
      log.warn(`Diagnostic step failed: ${title}`, errorMessage(e))
      return undefined
    }
  }

  const state = getState()

  // ---- device
  section("Device and app")
  line(`Report time: ${new Date().toISOString()}`)
  line(`Device: ${Device.model}, ${Device.systemName} ${Device.systemVersion}, locale ${Device.systemLocale}`)
  line(`Scripting ${Device.appVersion}, script “${Script.name}”, environment ${Script.env}`)

  // ---- network
  section("Network")
  const local = sonos.localIPv4()
  line(local ? `Phone Wi-Fi address: ${local.address} on ${local.iface} (netmask ${local.netmask ?? "?"})` : "Phone has NO usable Wi-Fi IPv4 address")
  try {
    const all = Device.networkInterfaces()
    for (const [name, list] of Object.entries(all)) {
      const v4 = (list ?? []).filter((i) => i.family === "IPv4" && !i.isInternal).map((i) => i.address)
      if (v4.length) line(`  ${name}: ${v4.join(", ")}`)
    }
  } catch (e) {
    line(`  interfaces unavailable: ${errorMessage(e)}`)
  }
  findings.push(
    local
      ? { ok: true, title: `iPhone is on a network (${local.address})` }
      : { ok: false, title: "The iPhone has no Wi-Fi address", hint: "Connect to the same Wi-Fi as the Sonos speakers. Mobile data cannot reach them, and a VPN can block the local network." },
  )

  // ---- internet
  section("Internet and Spotify (public)")
  const info = await step("Spotify oEmbed (internet access)", () => spotify.publicInfo("spotify:playlist:37i9dQZF1DXcBWIGoYBM5M"), (r) => (r ? `reachable, “${r.name}”` : "no answer"))
  findings.push(
    info
      ? { ok: true, title: "Internet and Spotify are reachable" }
      : { ok: false, title: "Spotify did not answer", hint: "Check the internet connection. Adding items by link needs it." },
  )

  // ---- discovery
  section("Finding Sonos speakers")
  const known = [...new Set(knownIps())]
  line(`Known IPs (saved): ${known.join(", ") || "none"}`)
  const reachable: string[] = []
  for (const ip of known) {
    const r = await step(`Probe ${ip}`, () => sonos.probeSpeaker(ip, 3), (x) => (x ? `${x.name} (${x.model}), ${x.uuid}` : "no answer"))
    if (r) reachable.push(ip)
  }
  const bonjour = await step("Bonjour (_sonos._tcp)", () => sonos.bonjourDiscover(4), (r) => (r.length ? r.join(", ") : "nothing found (or Bonjour not allowed)"))
  for (const ip of bonjour ?? []) if (!reachable.includes(ip)) reachable.push(ip)
  const scanned = await step("Subnet scan on port 1400", () => sonos.scanSubnet((d, t) => status(`Scanning network ${d}/${t}`)), (r) => (r.length ? r.join(", ") : "nothing answered"))
  for (const ip of scanned ?? []) if (!reachable.includes(ip)) reachable.push(ip)
  findings.push(
    reachable.length
      ? { ok: true, title: `Found ${reachable.length} Sonos device(s) on the network` }
      : {
          ok: false,
          title: "No Sonos speaker answered",
          hint: "1) Same Wi-Fi as the speakers? 2) iOS Settings → Privacy & Security → Local Network → turn on Scripting. 3) Turn VPN off. 4) Guest or isolated Wi-Fi networks block this.",
        },
  )

  // ---- topology
  section("Speakers and groups")
  let topology: SonosSpeaker[] = []
  const topo = reachable.length ? await step("Zone topology", () => sonos.topologyFromAny(reachable), (r) => (r ? `via ${r.via}` : "no answer")) : undefined
  if (topo) topology = topo.speakers
  else if (state.speakers.length) {
    line("Using the speakers saved in the app (live topology unavailable):")
    topology = state.speakers
  }
  for (const sp of topology) {
    line(`  ${sp.invisible ? "(hidden) " : ""}${sp.name}  ip ${sp.ip}  ${sp.model ?? ""}  uuid ${sp.uuid}  ${sp.coordinator === sp.uuid ? "coordinator" : `member of ${sp.coordinator ?? "?"}`}`)
  }
  const visible = topology.filter((s) => !s.invisible)
  for (const sp of visible) {
    await step(`${sp.name}: playback state`, async () => {
      const [tstate, volume, track] = await Promise.all([
        sonos.getTransportState(sp.ip),
        sonos.getVolume(sp.ip),
        sonos.getTrackInfo(sp.ip).catch(() => null),
      ])
      return `${tstate}, volume ${volume}${track?.title ? `, track “${track.title}” by ${track.artist}` : ""}`
    })
  }
  await step("Cover of the current song", async () => {
    const np = await getNowPlaying()
    if (!np) return "nothing is playing"
    const img = loadCover(np.coverPath)
    return `cover url: ${np.imageUrl ?? "none"}\nlocal file: ${np.coverPath ?? "none"}\ndecodes as image: ${img ? `yes (${img.width}x${img.height})` : "no"}\nshared folder: ${FileManager.appGroupDocumentsDirectory}`
  })
  for (const preset of state.presets) {
    const missing = preset.members.filter((m) => !topology.some((t) => t.uuid === m.uuid))
    if (missing.length) {
      findings.push({
        ok: false,
        title: `Preset “${preset.name}” uses a speaker that was not found`,
        hint: "Open the preset and select the speakers again. A speaker that was reset gets a new identity.",
      })
    }
  }

  // ---- spotify on sonos
  section("Spotify on Sonos")
  const ip = (topology.find((t) => !t.invisible)?.ip ?? reachable[0]) || ""
  let serviceType = state.settings.spotifyOnSonos?.serviceType ?? sonos.DEFAULT_SPOTIFY.serviceType
  if (ip) {
    const sid = await step("Spotify service id (Sonos music services)", () => sonos.spotifyServiceId(ip), (r) => r ?? "Spotify is NOT in the list of services")
    if (sid) serviceType = String(Number(sid) * 256 + 7)
    findings.push(
      sid
        ? { ok: true, title: "Spotify is available in Sonos" }
        : { ok: false, title: "Spotify is not set up in Sonos", hint: "In the Sonos app: Settings → Services & Voice → Add a service → Spotify." },
    )
    const accounts = await step("Spotify accounts in Sonos", () => sonos.listSpotifyAccounts(ip, serviceType), (r) => (r.length ? r.map((a) => a.label).join("\n") : "none listed"))
    findings.push(
      accounts?.length
        ? { ok: true, title: `${accounts.length} Spotify account(s) linked in Sonos` }
        : { ok: false, title: "No Spotify account found in Sonos", hint: "Log in to Spotify in the Sonos app (Settings → Services & Voice → Spotify)." },
    )
    await step(
      "Detected account values",
      () => sonos.detectSpotifyAccount(ip),
      (r) => `${r.found.length ? r.found.map((f) => `sid ${f.sid} sn ${f.sn} type ${f.serviceType} (${f.source})`).join("\n") : "none"}\nSonos favorites: ${r.favorites.length}`,
    )
  } else {
    line("Skipped: no speaker reachable.")
  }
  line(`Saved in the app: ${JSON.stringify(state.settings.spotifyOnSonos)}`)
  line(`Accounts saved in the app: ${JSON.stringify(state.settings.spotifyAccounts)}`)

  // ---- spotify web api
  section("Spotify login (optional)")
  line(`Client ID set: ${spotify.getClientId() ? "yes" : "no"}, logged in: ${spotify.isConnected() ? "yes" : "no"}, Connect fallback: ${state.settings.spotifyConnectFallback ? "on" : "off"}`)
  if (spotify.isConnected()) {
    await step("Spotify account", () => spotify.getMe(), (r) => `${r.display_name ?? ""} (${r.id})`)
    await step("Spotify Connect devices", () => spotify.devices(), (r) => (r.length ? r.map((d) => `${d.name}${d.is_restricted ? " (restricted)" : ""}${d.is_active ? " (active)" : ""}`).join("\n") : "none visible"))
  }

  // ---- playback test
  section("Playback test")
  if (!opts.playbackTest) {
    line("Not requested.")
  } else {
    const media = state.library.find((m) => m.kind === "playlist") ?? state.library[0]
    const preset = state.presets[0] ?? null
    const target = visible.find((v) => v.uuid === preset?.members[0]?.uuid) ?? visible[0]
    if (!media) line("Skipped: the library is empty.")
    else if (!target) line("Skipped: no speaker available.")
    else {
      const coordinator = topology.find((t) => t.uuid === (target.coordinator ?? target.uuid)) ?? target
      line(`Test item: ${media.kind} “${media.name}” (${media.uri}) on ${coordinator.name}`)
      let worked = false
      try {
        const candidates = await accountCandidates(coordinator, preset, media)
        line(`Accounts to try, in order: ${candidates.map((c) => `sn ${c.sn}`).join(", ")}`)
        for (const acc of candidates) {
          const ok = await step(
            `Queue with account sn ${acc.sn} (sid ${acc.sid})`,
            async () => {
              const item = sonos.spotifyQueueItem(media.uri, media.name, acc)
              await sonos.playContainerViaQueue(coordinator, item.uri, item.metadata, false, false)
              await new Promise<void>((r) => setTimeout(() => r(), 2500))
              const st = await sonos.getTransportState(coordinator.ip)
              const tr = await sonos.getTrackInfo(coordinator.ip).catch(() => null)
              return `state ${st}${tr?.title ? `, track “${tr.title}”` : ""}`
            },
          )
          if (ok !== undefined) {
            worked = true
            break
          }
        }
        await sonos.pause(coordinator.ip).catch(() => {})
      } catch (e) {
        line(`[FAIL] ${errorMessage(e)}`)
      }
      findings.push(
        worked
          ? { ok: true, title: "Playing via the Sonos queue works" }
          : {
              ok: false,
              title: "Playing via the Sonos queue failed",
              hint: "See the playback test and the log below. Typical causes: wrong Spotify account values, an item the linked account cannot open (private playlist), or Spotify not linked in Sonos.",
            },
      )
    }
  }

  // ---- app data
  section("App data")
  line(`Library: ${state.library.length}, presets: ${state.presets.length}, scenarios: ${state.scenarios.length}`)
  line(`Settings: ${JSON.stringify({ ...state.settings, shortcutTemplateUrl: state.settings.shortcutTemplateUrl ? "(set)" : "" })}`)
  for (const m of state.library) line(`  library: ${m.kind} “${m.name}” ${m.uri}${m.account ? ` (account ${m.account})` : ""}`)
  for (const p of state.presets) {
    line(`  preset “${p.name}”${p.spotifyAccount ? ` (account ${p.spotifyAccount})` : ""}: ${p.members.map((m) => `${topology.find((t) => t.uuid === m.uuid)?.name ?? m.uuid} @ ${m.volume ?? "unchanged"}`).join(", ")}`)
  }
  for (const sc of state.scenarios) {
    line(`  scenario “${sc.name}”: ${sc.media.kind} “${sc.media.name}” on preset ${state.presets.find((p) => p.id === sc.presetId)?.name ?? "MISSING"}${sc.shuffle ? ", shuffle" : ""}${sc.loop ? ", loop" : ""}${sc.pauseOthers ? ", pause others" : ""}`)
  }

  // ---- log
  section("Log (newest last, includes raw requests made during this report)")
  const entries = getLog().slice(-250)
  for (const e of entries) body.push(formatEntry(e))

  setVerbose(wasVerbose)

  const failed = findings.filter((f) => !f.ok)
  const head: string[] = [
    "SONOS SPOTIFY DIAGNOSTIC REPORT",
    `Created ${new Date().toISOString()} in ${Math.round((Date.now() - started) / 1000)} s`,
    "",
    "===== SUMMARY =====",
    failed.length ? `${failed.length} problem(s) found:` : "No problems found by the automatic checks.",
    ...findings.flatMap((f) => [`${f.ok ? "[ok]  " : "[PROBLEM]"} ${f.title}`, ...(f.ok || !f.hint ? [] : [`          → ${f.hint}`])]),
  ]
  const report = redact([...head, ...body].join("\n"))
  log.info(`Diagnostic report finished: ${failed.length} problem(s), ${report.length} chars`)
  return report
}

/** Writes the report to a temporary .txt file and returns its path. */
export async function saveReport(report: string): Promise<string> {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
  const path = `${FileManager.temporaryDirectory}/Sonos-Spotify-Diagnostics-${stamp}.txt`
  await FileManager.writeAsString(path, report)
  return path
}
