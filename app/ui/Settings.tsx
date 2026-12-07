import { Button, HStack, Image, List, Menu, Navigation, NavigationLink, Script, Section, Spacer, Text, Toggle, VStack } from "scripting"
import { stopLiveActivities } from "../lib/liveactivity"
import { startNowPlayingActivity } from "../lib/liveactivityStart"
import { updateSettings, useStore } from "../lib/store"
import { bundleAll, saveBundleFile, shareLink } from "../lib/share"
import { BusyRow, presentSheet, useBusy, useToast } from "./common"
import { DebugScreen } from "./DebugScreen"
import { DiagnosticsScreen } from "./Diagnostics"
import { openGuide } from "./Guide"
import { importFromText } from "./ImportScreen"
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
  const { run: runActivity } = useBusy()
  const { toast, show } = useToast()
  const visible = s.speakers.filter((x) => !x.invisible)
  const acc = s.settings.spotifyOnSonos
  const accOk = !!acc && !acc.source.startsWith("default")

  return (
    <List
      navigationTitle="Settings"
      navigationBarTitleDisplayMode="inline"
      toast={toast}
      toolbar={{ confirmationAction: <Button title="Done" action={() => dismiss()} /> }}
    >
      <Section header={<Text>Sonos</Text>}>
        <NavigationLink destination={<SpeakersScreen />}>
          <Row icon="hifispeaker.2.fill" title="Speakers" detail={visible.length ? `${visible.length} found` : "None yet"} ok={visible.length > 0} />
        </NavigationLink>
      </Section>

      <Section
        header={<Text>Spotify (optional)</Text>}
        footer={<Text>A login lets you search Spotify and pick from your own playlists. Playing on Sonos works without it.</Text>}
      >
        <NavigationLink destination={<SpotifySettings />}>
          <Row icon="person.crop.circle" title="Spotify login" detail={s.spotifyConnected ? "Connected" : "Not connected"} />
        </NavigationLink>
        {s.spotifyConnected ? (
          <Toggle
            title="Use Spotify Connect if Sonos fails"
            value={!!s.settings.spotifyConnectFallback}
            onChanged={(v: boolean) => updateSettings({ spotifyConnectFallback: v })}
          />
        ) : null}
      </Section>

      <Section
        header={<Text>Live Activity</Text>}
        footer={
          <VStack alignment="leading" spacing={8}>
            <Text>Shows where music plays, with previous, play/pause, next and volume buttons on the Lock Screen and in the Dynamic Island.</Text>
            <Button
              buttonStyle="borderless"
              action={() =>
                runActivity("Start Live Activity", async () => {
                  // Replaces a running one instead of adding a second.
                  await stopLiveActivities()
                  await startNowPlayingActivity()
                  HapticFeedback.notificationSuccess()
                  show("Live Activity started")
                })
              }
            >
              <Text font="footnote">Start Live Activity now</Text>
            </Button>
          </VStack>
        }
      >
        <Toggle
          title="Show when music starts"
          value={!!s.settings.liveActivityOnPlay}
          onChanged={(v: boolean) => updateSettings({ liveActivityOnPlay: v })}
        />
      </Section>

      <Section header={<Text>Share and import</Text>} footer={<Text>Importing a newer version of a scenario updates it instead of adding a copy.</Text>}>
        <BusyRow text={busy} />
        <Menu title="Share my setup" systemImage="square.and.arrow.up">
          <Button title="As link" systemImage="link" action={() => ShareSheet.present([shareLink(bundleAll())])} />
          <Button
            title="As file"
            systemImage="doc"
            action={() => run("Creating file", async () => { await ShareSheet.present([await saveBundleFile(bundleAll(), "Sonos Scenarios setup")]) })}
          />
        </Menu>
        <Menu title="Import" systemImage="square.and.arrow.down">
          <Button
            title="From clipboard"
            systemImage="doc.on.clipboard"
            action={async () => {
              if (!(await importFromText((await Pasteboard.getString()) ?? ""))) await Dialog.alert({ title: "Nothing to import", message: "Copy a share link or file contents first." })
            }}
          />
          <Button
            title="From file"
            systemImage="folder"
            action={() =>
              run("Reading file", async () => {
                const [path] = await DocumentPicker.pickFiles({ allowsMultipleSelection: false })
                if (!path) return
                if (!(await importFromText(await FileManager.readAsString(path)))) throw new Error("This file is not a Sonos Scenarios share.")
              })
            }
          />
        </Menu>
      </Section>

      <Section header={<Text>Help and diagnostics</Text>}>
        <Button title="Help" systemImage="questionmark.circle" action={() => openGuide()} />
        <NavigationLink destination={<DiagnosticsScreen />}>
          <Row icon="stethoscope" title="Report a problem" />
        </NavigationLink>
        <NavigationLink destination={<SpotifyOnSonosScreen />}>
          <Row icon="link" title="Spotify on Sonos" detail={acc ? `sid ${acc.sid} · sn ${acc.sn}` : "Detect"} ok={accOk} />
        </NavigationLink>
        <NavigationLink destination={<DebugScreen />}>
          <Row icon="ladybug" title="Debug" detail={s.settings.debug ? "Verbose" : "Normal"} />
        </NavigationLink>
      </Section>

      <Section>
        <HStack>
          <Text foregroundStyle="secondaryLabel">Version</Text>
          <Spacer />
          <Text foregroundStyle="secondaryLabel">{Script.metadata.version}</Text>
        </HStack>
      </Section>
    </List>
  )
}
