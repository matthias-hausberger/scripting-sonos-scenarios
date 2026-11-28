import { Button, HStack, Image, List, Navigation, NavigationLink, NavigationStack, Script, Section, Spacer, Text, VStack } from "scripting"
import { knownIps } from "../lib/play"
import * as sonos from "../lib/sonos"
import { newId, setFavorites, setSpeakers, updateSettings, useStore } from "../lib/store"
import { BusyRow, copy, useBusy, useToast } from "./common"
import { DebugScreen } from "./DebugScreen"
import { PlaylistsScreen, addFromClipboard } from "./PlaylistsScreen"
import { openPresetEditor } from "./PresetEditor"
import { SpeakersScreen } from "./SpeakersScreen"
import { SpotifyOnSonosScreen } from "./SpotifyOnSonosScreen"
import { SpotifySettings } from "./SpotifySettings"

export function openSetupGuide(): Promise<void> {
  return Navigation.present({
    element: (
      <NavigationStack>
        <SetupGuide />
      </NavigationStack>
    ),
    modalPresentationStyle: "pageSheet",
  })
}

function StepHeader({ n, title, done }: { n: number; title: string; done: boolean }) {
  return (
    <HStack>
      <Image systemName={done ? "checkmark.circle.fill" : `${n}.circle`} foregroundStyle={done ? "systemGreen" : "secondaryLabel"} />
      <Text>{title}</Text>
    </HStack>
  )
}

function Bullet({ text }: { text: string }) {
  return (
    <HStack alignment="top">
      <Text foregroundStyle="secondaryLabel">•</Text>
      <Text font="subheadline">{text}</Text>
      <Spacer />
    </HStack>
  )
}

function Steps({ lines }: { lines: string[] }) {
  return (
    <VStack alignment="leading" spacing={6}>
      {lines.map((line, i) => (
        <HStack key={String(i)} alignment="top">
          <Text font="subheadline" foregroundStyle="secondaryLabel">{`${i + 1}.`}</Text>
          <Text font="subheadline">{line}</Text>
          <Spacer />
        </HStack>
      ))}
    </VStack>
  )
}

export function SetupGuide() {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const { busy, run } = useBusy()
  const { toast, show } = useToast()
  const speakers = s.speakers.filter((x) => !x.invisible)
  const acc = s.settings.spotifyOnSonos
  const accDone = !!acc && !acc.source.startsWith("default")
  const firstPreset = s.presets[0]

  async function discover() {
    await run("Discovery", async (status) => {
      const r = await sonos.discover(knownIps(), status)
      if (!r) throw new Error("No speaker found. Check Wi-Fi and the Local Network permission (iOS Settings → Privacy & Security → Local Network → Scripting), or add an IP under Sonos Speakers.")
      setSpeakers(r.speakers)
      show(`${r.speakers.filter((x) => !x.invisible).length} speakers found`)
    })
  }

  async function detect() {
    const coordinator = speakers.find((x) => x.coordinator === x.uuid) ?? speakers[0]
    if (!coordinator) return
    await run("Detecting", async () => {
      const { found, favorites } = await sonos.detectSpotifyAccount(coordinator.ip)
      setFavorites(favorites)
      if (!found.length) throw new Error("No Spotify favorite found yet. Add a Spotify playlist to My Sonos in the Sonos app (see the steps above) and try again.")
      updateSettings({ spotifyOnSonos: found[0] })
      show(`Found sid ${found[0].sid} · sn ${found[0].sn}`)
    })
  }

  function finish() {
    updateSettings({ onboarded: true })
    dismiss()
  }

  return (
    <List
      navigationTitle="Setup"
      navigationBarTitleDisplayMode="inline"
      toast={toast}
      toolbar={{ confirmationAction: <Button title={s.settings.onboarded ? "Close" : "Later"} action={() => dismiss()} /> }}
    >
      <Section header={<Text>What you need</Text>}>
        <Bullet text="Sonos speakers (S2) on the same Wi-Fi as this iPhone." />
        <Bullet text="Spotify added to the Sonos app (Sonos app → Settings → Services & Voice → Add a service → Spotify). Premium is recommended; Free has shuffle and skip limits." />
        <Bullet text="Local Network access for Scripting. iOS asks the first time the app looks for speakers." />
        <Bullet text="Optional: a Spotify developer app. You only need it to search Spotify inside this app, list your own playlists, or use the Spotify Connect method. Playing on Sonos works without it." />
        <BusyRow text={busy} />
      </Section>

      <Section header={<StepHeader n={1} title="Find your speakers" done={speakers.length > 0} />}>
        <Text font="subheadline">{speakers.length ? `Found: ${speakers.map((x) => x.name).join(", ")}` : "Looks for Sonos speakers on your Wi-Fi. Allow Local Network access when iOS asks."}</Text>
        <Button title={speakers.length ? "Search again" : "Find speakers"} systemImage="dot.radiowaves.left.and.right" action={discover} />
        <NavigationLink destination={<SpeakersScreen />}><Text>Speakers, groups and manual IP</Text></NavigationLink>
      </Section>

      <Section header={<StepHeader n={2} title="Link Spotify on Sonos" done={accDone} />}>
        <Text font="subheadline">Sonos needs two values that identify your Spotify account. The app reads them from a Sonos favorite:</Text>
        <Steps
          lines={[
            "Open the Sonos app and find any Spotify playlist (Search or Browse → Spotify).",
            "Tap ⋯ → Add to My Sonos (or the heart).",
            "Come back here and tap Detect.",
          ]}
        />
        {accDone ? <Text font="caption" foregroundStyle="systemGreen">{`sid ${acc!.sid} · sn ${acc!.sn} (${acc!.source})`}</Text> : null}
        <Button title="Open Sonos app" systemImage="arrow.up.forward.app" action={() => Safari.openURL("sonos://")} />
        <Button title="Detect" systemImage="wand.and.stars" action={detect} />
        <NavigationLink destination={<SpotifyOnSonosScreen />}><Text>More options (manual, probe)</Text></NavigationLink>
      </Section>

      <Section header={<StepHeader n={3} title="Add playlists" done={s.playlists.length > 0} />}>
        <Text font="subheadline">Share them from the Spotify app:</Text>
        <Steps
          lines={[
            `Once: in Scripting, open the settings of “${Script.name}” → Intent settings and turn on URLs and Text. Then the script shows up in the share sheet.`,
            "In Spotify, open a playlist → ⋯ → Share → More (⋯) → Scripting → choose this script.",
            "The playlist is saved here. You can create a preset right away.",
          ]}
        />
        <Text font="subheadline">Or copy the link (Share → Copy link) and add it from the clipboard:</Text>
        <Button
          title="Add from clipboard"
          systemImage="doc.on.clipboard"
          action={() =>
            run("Adding", async () => {
              const ref = await addFromClipboard()
              if (ref) show(`Saved “${ref.name}”`)
            })
          }
        />
        <Button title="Open Spotify" systemImage="arrow.up.forward.app" action={() => Safari.openURL("spotify:")} />
        <NavigationLink destination={<PlaylistsScreen />}><Text>{`Saved playlists (${s.playlists.length})`}</Text></NavigationLink>
        <NavigationLink destination={<SpotifySettings />}>
          <HStack><Text>Optional: Spotify login for search</Text><Spacer /><Text foregroundStyle="secondaryLabel">{s.spotifyConnected ? "Connected" : "Off"}</Text></HStack>
        </NavigationLink>
      </Section>

      <Section header={<StepHeader n={4} title="Create a preset and test it" done={s.presets.length > 0} />}>
        <Text font="subheadline">A preset is a playlist plus one or more speakers (the first one leads the group), optionally with volume and shuffle. Use Play now in the editor to test it.</Text>
        <Button
          title="New preset"
          systemImage="plus"
          action={() =>
            openPresetEditor(
              {
                id: newId("p"),
                name: s.playlists[0]?.name ?? "",
                playlist: s.playlists[0] ?? { uri: "", name: "" },
                speakers: speakers[0] ? [speakers[0].uuid] : [],
                exclusive: true,
                volume: null,
                shuffle: false,
                strategy: s.settings.defaultStrategy,
              },
              true,
            )
          }
        />
      </Section>

      <Section header={<StepHeader n={5} title="NFC tag or Shortcut" done={false} />}>
        <Steps
          lines={[
            "Open Shortcuts → Automation → + → NFC → Scan, and hold the tag to the top of the iPhone.",
            "Choose Run Immediately, then Create New Shortcut.",
            "Add the action Scripting → Run Script, choose this script, and set the input to the preset name.",
            "Optional: for a menu, run the script with the input “list”, then Split Text by New Lines → Choose from List → Run Script with the chosen item.",
            "If the speakers cannot be reached from the automation, use Run Script in App instead.",
          ]}
        />
        {firstPreset ? (
          <Button title={`Copy “${firstPreset.name}”`} systemImage="doc.on.doc" action={async () => { await copy(firstPreset.name); show("Copied") }} />
        ) : null}
        <Button title="Open Shortcuts" systemImage="arrow.up.forward.app" action={() => Safari.openURL("shortcuts://")} />
      </Section>

      <Section footer={<Text>Something not working? Run the diagnostics and share the log.</Text>}>
        <NavigationLink destination={<DebugScreen />}><Text>Debug and diagnostics</Text></NavigationLink>
        <Button title="Finish setup" systemImage="checkmark" action={finish} />
      </Section>
    </List>
  )
}
