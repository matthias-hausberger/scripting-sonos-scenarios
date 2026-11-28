import { Button, HStack, List, NavigationLink, Picker, Script, Section, Spacer, Text, TextField, Toggle, VStack, useState } from "scripting"
import { clearLog, errorMessage, exportLog, formatEntry, getLog, logger } from "../lib/log"
import { knownIps } from "../lib/play"
import * as sonos from "../lib/sonos"
import * as spotify from "../lib/spotify"
import { setFavorites, setSpeakers, updateSettings, useStore } from "../lib/store"
import { LogLevel } from "../lib/types"
import { BusyRow, KeyValue, copy, useBusy, useLogVersion, useToast } from "./common"

const log = logger("diag")

const LEVEL_COLOR: Record<LogLevel, string> = {
  debug: "secondaryLabel",
  info: "label",
  warn: "systemOrange",
  error: "systemRed",
}

export function DebugScreen() {
  const s = useStore()
  const { busy, run } = useBusy()
  const { toast, show } = useToast()
  const [summary, setSummary] = useState<string[]>([])

  async function diagnose() {
    await run("Diagnostics", async (status) => {
      const lines: string[] = []
      const step = async (name: string, fn: () => Promise<string>) => {
        status(name)
        try {
          const r = await fn()
          lines.push(`✓ ${name}: ${r}`)
          log.info(`✓ ${name}: ${r}`)
        } catch (e) {
          lines.push(`✕ ${name}: ${errorMessage(e)}`)
          log.error(`✕ ${name}`, e)
        }
        setSummary([...lines])
      }

      await step("Environment", async () => {
        log.info("Environment", { script: Script.name, env: Script.env, device: Device.model, system: `${Device.systemName} ${Device.systemVersion}`, interfaces: Device.networkInterfaces() })
        const ip = sonos.localIPv4()
        return ip ? `${ip.address} on ${ip.iface}` : "no Wi-Fi IPv4 address"
      })
      await step("Bonjour", async () => {
        if (typeof Bonjour === "undefined") return "API not available"
        const types = Bonjour.supportedServiceTypes
        log.info("Bonjour supported service types", types)
        return types.some((t) => t.startsWith("_sonos._tcp")) ? "_sonos._tcp supported" : `_sonos._tcp not supported (${types.length} types)`
      })
      let speakerIp: string | null = null
      await step("Sonos topology", async () => {
        const r = await sonos.discover(knownIps(), status)
        if (!r) throw new Error("no speaker found")
        setSpeakers(r.speakers)
        speakerIp = r.via
        return `${r.speakers.filter((x) => !x.invisible).length} speakers via ${r.method} (${r.via})`
      })
      if (speakerIp) {
        const ip: string = speakerIp
        await step("Spotify service id", async () => (await sonos.spotifyServiceId(ip)) ?? "not found")
        await step("Spotify account on Sonos", async () => {
          const { found, favorites } = await sonos.detectSpotifyAccount(ip)
          setFavorites(favorites)
          if (found.length && (!s.settings.spotifyOnSonos || s.settings.spotifyOnSonos.source.startsWith("default"))) updateSettings({ spotifyOnSonos: found[0] })
          return found.length ? found.map((f) => `sid ${f.sid} sn ${f.sn} ${f.serviceType} (${f.source})`).join("; ") : `none in ${favorites.length} favorites / now playing`
        })
      }
      await step("Spotify login", async () => {
        if (!spotify.getClientId()) return "no Client ID"
        if (!spotify.isConnected()) return "not logged in"
        const me = await spotify.getMe()
        return `${me.display_name ?? ""} (${me.id})`
      })
      if (spotify.isConnected()) {
        await step("Spotify Connect devices", async () => {
          const d = await spotify.devices()
          return d.length ? d.map((x) => `${x.name}${x.is_restricted ? " (restricted)" : ""}`).join(", ") : "none visible"
        })
      }
    })
  }

  return (
    <List navigationTitle="Debug" navigationBarTitleDisplayMode="inline" toast={toast}>
      <Section footer={<Text>Debug mode also logs every raw SOAP and Spotify request and response.</Text>}>
        <Toggle title="Debug mode (verbose log)" value={s.settings.debug} onChanged={(v: boolean) => updateSettings({ debug: v })} />
      </Section>

      <Section header={<Text>Diagnostics</Text>} footer={<Text>Runs every check in order and logs the details. Share the log afterwards.</Text>}>
        <BusyRow text={busy} />
        <Button title="Run full diagnostics" systemImage="stethoscope" action={diagnose} />
        {summary.map((line, i) => (
          <Text key={String(i)} font="caption" foregroundStyle={line.startsWith("✓") ? "systemGreen" : "systemRed"}>{line}</Text>
        ))}
      </Section>

      <Section header={<Text>Tools</Text>}>
        <NavigationLink destination={<LogScreen />}>
          <HStack><Text>Log</Text><Spacer /><Text foregroundStyle="secondaryLabel">{`${getLog().length} entries`}</Text></HStack>
        </NavigationLink>
        <NavigationLink destination={<SoapConsole />}><Text>Sonos SOAP console</Text></NavigationLink>
        <NavigationLink destination={<SpotifyConsole />}><Text>Spotify API console</Text></NavigationLink>
        <Button title="Copy log" systemImage="doc.on.doc" action={async () => { await copy(exportLog()); show("Log copied") }} />
        <Button title="Share log" systemImage="square.and.arrow.up" action={() => ShareSheet.present([exportLog()])} />
      </Section>
    </List>
  )
}

function LogScreen() {
  useLogVersion()
  const [filter, setFilter] = useState("")
  const [minLevel, setMinLevel] = useState<LogLevel>("debug")
  const order: LogLevel[] = ["debug", "info", "warn", "error"]
  const entries = getLog()
    .filter((e) => order.indexOf(e.level) >= order.indexOf(minLevel))
    .filter((e) => !filter || `${e.cat} ${e.msg} ${e.data ?? ""}`.toLowerCase().includes(filter.toLowerCase()))
    .slice(-300)
    .reverse()

  return (
    <List
      navigationTitle="Log"
      navigationBarTitleDisplayMode="inline"
      searchable={{ value: filter, onChanged: setFilter, prompt: "Filter" }}
      toolbar={{
        topBarTrailing: (
          <Button
            title="Clear"
            systemImage="trash"
            action={async () => {
              if (await Dialog.confirm({ title: "Clear log?", message: "Deletes all log entries." })) clearLog()
            }}
          />
        ),
      }}
    >
      <Picker title="Level" pickerStyle="segmented" value={minLevel} onChanged={(v: string) => setMinLevel(v as LogLevel)}>
        {order.map((l) => (
          <Text key={l} tag={l}>{l}</Text>
        ))}
      </Picker>
      {entries.map((e, i) => (
        <Button key={`${e.t}-${i}`} action={() => QuickLook.previewText(formatEntry(e))}>
          <VStack alignment="leading">
            <Text font="caption2" foregroundStyle="secondaryLabel">{`${new Date(e.t).toLocaleTimeString()} · ${e.cat}`}</Text>
            <Text font="footnote" foregroundStyle={LEVEL_COLOR[e.level] as any} lineLimit={3}>{e.msg}</Text>
            {e.data ? <Text font="caption2" foregroundStyle="tertiaryLabel" lineLimit={2} monospaced>{e.data}</Text> : null}
          </VStack>
        </Button>
      ))}
    </List>
  )
}

function SoapConsole() {
  const s = useStore()
  const { busy, run } = useBusy()
  const speakers = s.speakers.filter((x) => !x.invisible)
  const [ip, setIp] = useState(speakers[0]?.ip ?? s.settings.sonosManualIps[0] ?? "")
  const [service, setService] = useState<sonos.ServiceName>("AVTransport")
  const [action, setAction] = useState("GetTransportInfo")
  const [args, setArgs] = useState('{"InstanceID":0}')

  const examples: [sonos.ServiceName, string, string][] = [
    ["AVTransport", "GetTransportInfo", '{"InstanceID":0}'],
    ["AVTransport", "GetPositionInfo", '{"InstanceID":0}'],
    ["AVTransport", "GetMediaInfo", '{"InstanceID":0}'],
    ["RenderingControl", "GetVolume", '{"InstanceID":0,"Channel":"Master"}'],
    ["ZoneGroupTopology", "GetZoneGroupState", "{}"],
    ["ContentDirectory", "Browse", '{"ObjectID":"FV:2","BrowseFlag":"BrowseDirectChildren","Filter":"*","StartingIndex":0,"RequestedCount":50,"SortCriteria":""}'],
    ["ContentDirectory", "Browse", '{"ObjectID":"Q:0","BrowseFlag":"BrowseDirectChildren","Filter":"*","StartingIndex":0,"RequestedCount":50,"SortCriteria":""}'],
    ["MusicServices", "ListAvailableServices", "{}"],
  ]

  async function send() {
    await run("SOAP", async () => {
      const parsed = args.trim() ? (JSON.parse(args) as Record<string, string | number>) : {}
      const text = await sonos.soap(ip, service, action, Object.entries(parsed))
      log.info(`SOAP ${service}#${action} on ${ip}`, text)
      await QuickLook.previewText(text)
    })
  }

  return (
    <List navigationTitle="SOAP Console" navigationBarTitleDisplayMode="inline">
      <Section header={<Text>Target</Text>}>
        <Picker title="Speaker" pickerStyle="menu" value={ip} onChanged={(v: string) => setIp(v)}>
          {speakers.map((sp) => (
            <Text key={sp.uuid} tag={sp.ip}>{`${sp.name} (${sp.ip})`}</Text>
          ))}
        </Picker>
        <TextField title="IP" value={ip} onChanged={setIp} prompt="192.168.1.23" />
      </Section>
      <Section header={<Text>Request</Text>}>
        <Picker title="Service" pickerStyle="menu" value={service} onChanged={(v: string) => setService(v as sonos.ServiceName)}>
          {(Object.keys(sonos.SERVICES) as sonos.ServiceName[]).map((k) => (
            <Text key={k} tag={k}>{k}</Text>
          ))}
        </Picker>
        <TextField title="Action" value={action} onChanged={setAction} />
        <TextField title="Arguments (JSON)" value={args} onChanged={setArgs} axis="vertical" />
        <BusyRow text={busy} />
        <Button title="Send" systemImage="paperplane" action={send} />
      </Section>
      <Section header={<Text>Examples</Text>}>
        {examples.map(([svc, act, a], i) => (
          <Button key={String(i)} title={`${svc}#${act}${act === "Browse" ? ` ${JSON.parse(a).ObjectID}` : ""}`} action={() => { setService(svc); setAction(act); setArgs(a) }} />
        ))}
      </Section>
    </List>
  )
}

function SpotifyConsole() {
  const { busy, run } = useBusy()
  const [method, setMethod] = useState("GET")
  const [path, setPath] = useState("/me/player/devices")
  const [body, setBody] = useState("")
  const examples = ["/me", "/me/playlists?limit=10", "/me/player", "/me/player/devices", "/search?q=sleep&type=playlist&limit=10"]

  async function send() {
    await run("Spotify request", async () => {
      const res = await spotify.api(method, path, body.trim() ? JSON.parse(body) : undefined)
      const text = JSON.stringify(res, null, 2) ?? "(empty)"
      log.info(`Spotify ${method} ${path}`, text)
      await QuickLook.previewText(text)
    })
  }

  return (
    <List navigationTitle="Spotify Console" navigationBarTitleDisplayMode="inline">
      <Section>
        <Picker title="Method" pickerStyle="segmented" value={method} onChanged={(v: string) => setMethod(v)}>
          {["GET", "PUT", "POST", "DELETE"].map((m) => (
            <Text key={m} tag={m}>{m}</Text>
          ))}
        </Picker>
        <TextField title="Path" value={path} onChanged={setPath} prompt="/me" />
        <TextField title="JSON body" value={body} onChanged={setBody} axis="vertical" prompt='{"context_uri":"spotify:playlist:…"}' />
        <BusyRow text={busy} />
        <Button title="Send" systemImage="paperplane" action={send} />
      </Section>
      <Section header={<Text>Examples</Text>}>
        {examples.map((e) => (
          <Button key={e} title={e} action={() => { setMethod("GET"); setPath(e); setBody("") }} />
        ))}
        <KeyValue label="Scopes" value={spotify.SCOPES.join(" ")} />
      </Section>
    </List>
  )
}
