import { Button, HStack, Image, List, Menu, NavigationLink, Section, Text, VStack, useState } from "scripting"
import { logger } from "../lib/log"
import { knownIps } from "../lib/play"
import * as sonos from "../lib/sonos"
import { setSpeakers, updateSettings, useStore } from "../lib/store"
import { SonosSpeaker } from "../lib/types"
import { BusyRow, KeyValue, copy, useBusy, useToast } from "./common"

const log = logger("sonos")

/** Groups speakers by coordinator, coordinators first. */
function groupsOf(speakers: SonosSpeaker[]): { coordinator: SonosSpeaker; members: SonosSpeaker[] }[] {
  const visible = speakers.filter((s) => !s.invisible)
  const coordinators = visible.filter((s) => s.coordinator === s.uuid)
  const groups = coordinators.map((c) => ({
    coordinator: c,
    members: visible.filter((s) => s.coordinator === c.uuid && s.uuid !== c.uuid),
  }))
  const orphans = visible.filter((s) => !coordinators.some((c) => c.uuid === s.coordinator))
  return [...groups, ...orphans.map((o) => ({ coordinator: o, members: [] }))]
}

export function SpeakersScreen() {
  const s = useStore()
  const { busy, run } = useBusy()
  const { toast, show } = useToast()

  async function discover(full: boolean) {
    await run("Discovery", async (status) => {
      const result = await sonos.discover(full ? [] : knownIps(), status)
      if (!result) {
        await Dialog.alert({
          title: "No speakers found",
          message: "Make sure the phone is on the same Wi-Fi as Sonos and that Scripting has Local Network access (iOS Settings → Privacy → Local Network). You can also add a speaker IP manually (Sonos app → Settings → System → About My System).",
        })
        return
      }
      setSpeakers(result.speakers)
      show(`${result.speakers.filter((x) => !x.invisible).length} speakers via ${result.method}`)
    })
  }

  async function addManualIp() {
    const ip = await Dialog.prompt({ title: "Speaker IP", message: "Any Sonos speaker's IPv4 address", placeholder: "192.168.1.23" })
    if (!ip?.trim()) return
    await run("Checking IP", async () => {
      const info = await sonos.probeSpeaker(ip.trim(), 4)
      if (!info) throw new Error(`Nothing answered on http://${ip.trim()}:1400`)
      updateSettings({ sonosManualIps: [...new Set([...s.settings.sonosManualIps, ip.trim()])] })
      log.info(`Manual IP ${ip.trim()} is ${info.name} (${info.model})`)
      const topo = await sonos.getTopology(ip.trim())
      setSpeakers(topo)
      show(`Added ${info.name}`)
    })
  }

  const groups = groupsOf(s.speakers)
  const hidden = s.speakers.filter((x) => x.invisible)

  return (
    <List
      navigationTitle="Sonos Speakers"
      navigationBarTitleDisplayMode="inline"
      toast={toast}
      refreshable={() => discover(false)}
    >
      <Section
        footer={
          <Text>
            Discovery tries known IPs, then Bonjour, then scans your /24 subnet on port 1400. iOS asks for Local Network access the first time.
          </Text>
        }
      >
        <BusyRow text={busy} />
        <Button title="Discover speakers" systemImage="dot.radiowaves.left.and.right" action={() => discover(false)} />
        <Button title="Full rescan (ignore known IPs)" systemImage="arrow.triangle.2.circlepath" action={() => discover(true)} />
        <Button title="Add speaker by IP" systemImage="plus" action={addManualIp} />
        {s.speakersScannedAt ? <KeyValue label="Last scan" value={new Date(s.speakersScannedAt).toLocaleString()} /> : null}
      </Section>

      {groups.map((g) => (
        <Section key={g.coordinator.uuid} header={<Text>{g.members.length ? `Group: ${[g.coordinator, ...g.members].map((m) => m.name).join(" + ")}` : g.coordinator.name}</Text>}>
          {[g.coordinator, ...g.members].map((sp) => (
            <NavigationLink key={sp.uuid} destination={<SpeakerDetail uuid={sp.uuid} />}>
              <HStack>
                <Image systemName={sp.uuid === g.coordinator.uuid ? "hifispeaker.fill" : "hifispeaker"} />
                <VStack alignment="leading">
                  <Text>{sp.name}</Text>
                  <Text font="caption" foregroundStyle="secondaryLabel">{`${sp.ip}${sp.uuid === g.coordinator.uuid && g.members.length ? " · coordinator" : ""}`}</Text>
                </VStack>
              </HStack>
            </NavigationLink>
          ))}
        </Section>
      ))}

      {hidden.length ? (
        <Section header={<Text>Hidden (subs, surrounds, satellites)</Text>}>
          {hidden.map((sp) => (
            <KeyValue key={sp.uuid} label={sp.name} value={sp.ip || sp.uuid} />
          ))}
        </Section>
      ) : null}

      {s.settings.sonosManualIps.length ? (
        <Section header={<Text>Manual IPs</Text>}>
          {s.settings.sonosManualIps.map((ip) => (
            <HStack
              key={ip}
              trailingSwipeActions={{
                actions: [
                  <Button title="Remove" role="destructive" action={() => updateSettings({ sonosManualIps: s.settings.sonosManualIps.filter((x) => x !== ip) })} />,
                ],
              }}
            >
              <Text>{ip}</Text>
            </HStack>
          ))}
        </Section>
      ) : null}
    </List>
  )
}

function SpeakerDetail({ uuid }: { uuid: string }) {
  const s = useStore()
  const { busy, run } = useBusy()
  const { toast, show } = useToast()
  const [info, setInfo] = useState<Record<string, string>>({})
  const sp = s.speakers.find((x) => x.uuid === uuid)
  if (!sp) return <Text>Speaker not found</Text>
  const speaker = sp
  const others = s.speakers.filter((x) => !x.invisible && x.uuid !== uuid && x.coordinator === x.uuid)
  const coordinatorName = s.speakers.find((x) => x.uuid === speaker.coordinator)?.name ?? speaker.coordinator ?? "?"

  async function refreshInfo() {
    await run("Reading state", async () => {
      const next: Record<string, string> = {}
      const device = await sonos.probeSpeaker(speaker.ip, 4)
      if (device) next.Model = device.model
      next.State = await sonos.getTransportState(speaker.ip)
      next.Volume = String(await sonos.getVolume(speaker.ip))
      const pos = await sonos.getPositionInfo(speaker.ip)
      next["Track URI"] = pos.trackUri || "-"
      const title = pos.metadata ? /<dc:title>([^<]*)<\/dc:title>/.exec(pos.metadata)?.[1] : undefined
      if (title) next.Title = title
      const media = await sonos.getMediaInfo(speaker.ip)
      next.Source = media.uri || "-"
      log.info(`State of ${speaker.name}`, { ...next, trackMetadata: pos.metadata, sourceMetadata: media.metadata })
      setInfo(next)
    })
  }

  async function action(label: string, fn: () => Promise<unknown>) {
    await run(label, async () => {
      await fn()
      show(`${label}: done`)
    })
  }

  async function setVolumePrompt() {
    const v = await Dialog.prompt({ title: "Volume", message: "0–100", placeholder: info.Volume ?? "20", keyboardType: "numberPad" })
    if (v == null || v === "" || isNaN(Number(v))) return
    await action("Volume", () => sonos.setVolume(speaker.ip, Math.max(0, Math.min(100, Number(v)))))
  }

  return (
    <List navigationTitle={speaker.name} navigationBarTitleDisplayMode="inline" toast={toast} onAppear={refreshInfo}>
      <Section header={<Text>Speaker</Text>}>
        <KeyValue label="IP" value={speaker.ip} />
        <KeyValue label="UUID" value={speaker.uuid} />
        <KeyValue label="Group" value={speaker.coordinator === speaker.uuid ? "Coordinator" : `Member of ${coordinatorName}`} />
        {Object.entries(info).map(([k, v]) => (
          <KeyValue key={k} label={k} value={v} />
        ))}
        <BusyRow text={busy} />
        <Button title="Refresh state" systemImage="arrow.clockwise" action={refreshInfo} />
        <Button title="Copy UUID" systemImage="doc.on.doc" action={async () => { await copy(speaker.uuid); show("Copied") }} />
      </Section>

      <Section header={<Text>Test controls</Text>} footer={<Text>Play/pause on a group member is rejected (UPnP 701); send them to the coordinator.</Text>}>
        <Button title="Play" systemImage="play.fill" action={() => action("Play", () => sonos.play(speaker.ip))} />
        <Button title="Pause" systemImage="pause.fill" action={() => action("Pause", () => sonos.pause(speaker.ip))} />
        <Button title="Next track" systemImage="forward.fill" action={() => action("Next", () => sonos.next(speaker.ip))} />
        <Button title="Set volume…" systemImage="speaker.wave.2" action={setVolumePrompt} />
        <Button title="Show queue in log" systemImage="list.number" action={() => action("Queue", async () => log.info(`Queue of ${speaker.name}`, await sonos.getQueue(speaker.ip, 50)))} />
      </Section>

      <Section header={<Text>Grouping</Text>}>
        {speaker.coordinator !== speaker.uuid ? (
          <Button title="Leave group" systemImage="rectangle.portrait.and.arrow.right" action={() => action("Leave group", () => sonos.leaveGroup(speaker.ip))} />
        ) : null}
        <Menu title="Join group of…" systemImage="link">
          {others.map((o) => (
            <Button key={o.uuid} title={o.name} action={() => action(`Join ${o.name}`, () => sonos.joinGroup(speaker.ip, o.uuid))} />
          ))}
        </Menu>
        <Text font="caption" foregroundStyle="secondaryLabel">Pull to refresh the speaker list afterwards to see the new grouping.</Text>
      </Section>
    </List>
  )
}

