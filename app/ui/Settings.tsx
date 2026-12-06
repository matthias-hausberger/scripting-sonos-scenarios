import { Button, HStack, Image, List, NavigationLink, Section, Spacer, Text, TextField, Toggle, Navigation } from "scripting"
import { NO_SPEAKERS_HELP, scanSpeakers } from "../lib/play"
import { stopLiveActivities } from "../lib/liveactivity"
import { startNowPlayingActivity } from "../lib/liveactivityStart"
import { errorMessage } from "../lib/log"
import { updateSettings, useStore } from "../lib/store"
import { BusyRow, presentSheet, useBusy, useToast } from "./common"
import { DebugScreen } from "./DebugScreen"
import { DiagnosticsScreen } from "./Diagnostics"
import { openGuide } from "./Guide"
import { importFromText } from "./ImportScreen"
import { bundleAll, saveBundleFile, shareLink } from "../lib/share"
import { SpeakersScreen } from "./SpeakersScreen"
import { SpotifyOnSonosScreen } from "./SpotifyOnSonosScreen"
import { SpotifySettings } from "./SpotifySettings"

export function openSettings(): Promise<void> {
  return presentSheet<void>(<Settings />) as Promise<void>
}

function Row({ icon, title, detail, ok }: { icon: string; title: string; detail?: string; ok?: boolean }) {
  return (
    <HStack>
      <Image systemName={icon} foregroundStyle={ok === false ? "systemOrange" : "systemGreen"} frame={{ width: 30 }} />
      <Text>{title}</Text>
      <Spacer />
      {detail ? <Text foregroundStyle="secondaryLabel" lineLimit={1}>{detail}</Text> : null}
    </HStack>
  )
}

function Settings() {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const { busy, run } = useBusy()
  const { toast, show } = useToast()
  const visible = s.speakers.filter((x) => !x.invisible)
  const acc = s.settings.spotifyOnSonos
  const accOk = !!acc && !acc.source.startsWith("default")

  async function scan() {
    await run("Looking for speakers", async (status) => {
      const found = await scanSpeakers(true, status)
      if (!found) await Dialog.alert({ title: "No speakers found", message: NO_SPEAKERS_HELP })
      else show(`${found.length} speakers found`)
    })
  }

  async function startActivity() {
    await run("Starting Live Activity", async () => {
      await startNowPlayingActivity()
      show("Live Activity started")
    })
  }

  return (
    <List
      navigationTitle="Settings"
      navigationBarTitleDisplayMode="inline"
      toast={toast}
      toolbar={{ confirmationAction: <Button title="Done" action={() => dismiss()} /> }}
    >
      <Section header={<Text>Sonos</Text>}>
        <BusyRow text={busy} />
        <Button title="Scan for speakers again" systemImage="dot.radiowaves.left.and.right" action={scan} />
        <NavigationLink destination={<SpeakersScreen />}>
          <Row icon="hifispeaker.2.fill" title="Speakers" detail={visible.length ? `${visible.length} found` : "None yet"} ok={visible.length > 0} />
        </NavigationLink>
        <NavigationLink destination={<SpotifyOnSonosScreen />}>
          <Row icon="link" title="Spotify on Sonos" detail={acc ? `sid ${acc.sid} · sn ${acc.sn}` : "Detect"} ok={accOk} />
        </NavigationLink>
      </Section>

      <Section header={<Text>Spotify (optional)</Text>} footer={<Text>A login lets you search Spotify and pick from your own playlists. It also enables the Spotify Connect fallback. Playing on Sonos works without it.</Text>}>
        <NavigationLink destination={<SpotifySettings />}>
          <Row icon="person.crop.circle" title="Spotify login" detail={s.spotifyConnected ? "Connected" : "Not connected"} />
        </NavigationLink>
        <Toggle
          title="Use Spotify Connect if Sonos fails"
          value={s.settings.spotifyConnectFallback && s.spotifyConnected}
          onChanged={(v: boolean) => {
            if (v && !s.spotifyConnected) return void Dialog.alert({ title: "Log in first", message: "Spotify Connect needs the optional Spotify login above." })
            updateSettings({ spotifyConnectFallback: v })
          }}
        />
      </Section>

      <Section header={<Text>Now playing</Text>} footer={<Text>The Live Activity (Lock Screen, Dynamic Island) and the widget show where music plays and give you previous, play/pause, next and volume buttons. They do not show the song, because iOS does not let the script keep them current in the background.</Text>}>
        <Toggle
          title="Show Live Activity when playing"
          value={!!s.settings.liveActivityOnPlay}
          onChanged={(v: boolean) => updateSettings({ liveActivityOnPlay: v })}
        />
        <Button title="Start Live Activity" systemImage="platter.filled.top.iphone" action={startActivity} />
        <Button title="Stop Live Activity" systemImage="xmark.circle" action={() => stopLiveActivities().catch((e) => Dialog.alert({ title: "Failed", message: errorMessage(e) }))} />
      </Section>

      <Section
        header={<Text>Share and import</Text>}
        footer={<Text>Everything keeps its id, so importing a newer version later updates it instead of adding a copy. Scenarios can also be shared one by one from the scenario menu.</Text>}
      >
        <Button title="Share my setup (link)" systemImage="square.and.arrow.up" action={() => ShareSheet.present([shareLink(bundleAll())])} />
        <Button
          title="Share my setup (file)"
          systemImage="doc.badge.arrow.up"
          action={() => run("Creating file", async () => { await ShareSheet.present([await saveBundleFile(bundleAll(), "Sonos Spotify setup")]) })}
        />
        <Button
          title="Import from clipboard"
          systemImage="doc.on.clipboard"
          action={async () => {
            if (!(await importFromText((await Pasteboard.getString()) ?? ""))) await Dialog.alert({ title: "Nothing to import", message: "Copy a share link or file contents first." })
          }}
        />
        <Button
          title="Import from file"
          systemImage="folder"
          action={() =>
            run("Reading file", async () => {
              const [path] = await DocumentPicker.pickFiles({ allowsMultipleSelection: false })
              if (!path) return
              if (!(await importFromText(await FileManager.readAsString(path)))) throw new Error("This file is not a Sonos Spotify share.")
            })
          }
        />
      </Section>

      <Section header={<Text>Shortcuts</Text>} footer={<Text>Optional iCloud link of a Shortcut template. When set, scenarios offer “Install Shortcut template”.</Text>}>
        <TextField
          title="Template link"
          value={s.settings.shortcutTemplateUrl}
          onChanged={(v: string) => updateSettings({ shortcutTemplateUrl: v.trim() })}
          prompt="https://www.icloud.com/shortcuts/…"
          autocorrectionDisabled
          textInputAutocapitalization="never"
        />
      </Section>

      <Section header={<Text>Help</Text>}>
        <Button title="Help: Shortcuts" systemImage="questionmark.circle" action={() => openGuide()} />
        <NavigationLink destination={<DiagnosticsScreen />}>
          <Row icon="stethoscope" title="Report a problem" />
        </NavigationLink>
        <NavigationLink destination={<DebugScreen />}>
          <Row icon="ladybug" title="Debug" detail={s.settings.debug ? "Verbose" : "Normal"} />
        </NavigationLink>
      </Section>
    </List>
  )
}
