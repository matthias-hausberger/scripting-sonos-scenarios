import { Button, HStack, Image, List, Navigation, NavigationLink, NavigationStack, Picker, Script, Section, Spacer, Text, VStack, useEffect } from "scripting"
import { STRATEGY_LABELS, playPreset } from "../lib/play"
import { deletePreset, newId, speakerName, updateSettings, useStore } from "../lib/store"
import { PlayStrategy, Preset } from "../lib/types"
import { BusyRow, useBusy, useToast } from "./common"
import { DebugScreen } from "./DebugScreen"
import { PlaylistsScreen } from "./PlaylistsScreen"
import { openSetupGuide } from "./SetupGuide"
import { openPresetEditor } from "./PresetEditor"
import { SpeakersScreen } from "./SpeakersScreen"
import { SpotifyOnSonosScreen } from "./SpotifyOnSonosScreen"
import { SpotifySettings } from "./SpotifySettings"

function StatusRow({ ok, title, detail }: { ok: boolean; title: string; detail: string }) {
  return (
    <HStack>
      <Image systemName={ok ? "checkmark.circle.fill" : "exclamationmark.circle"} foregroundStyle={ok ? "systemGreen" : "systemOrange"} />
      <Text>{title}</Text>
      <Spacer />
      <Text foregroundStyle="secondaryLabel" lineLimit={1}>{detail}</Text>
    </HStack>
  )
}

export function Home() {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const { busy, run } = useBusy()
  const { toast, show } = useToast()
  const visibleSpeakers = s.speakers.filter((x) => !x.invisible)
  const acc = s.settings.spotifyOnSonos

  useEffect(() => {
    if (!s.settings.onboarded) openSetupGuide()
  }, [])

  function newPreset() {
    const preset: Preset = {
      id: newId("p"),
      name: "",
      playlist: { uri: "", name: "" },
      speakers: [],
      exclusive: true,
      volume: null,
      shuffle: false,
      strategy: s.settings.defaultStrategy,
    }
    openPresetEditor(preset, true)
  }

  return (
    <NavigationStack>
      <List
        navigationTitle={Script.name}
        navigationBarTitleDisplayMode="large"
        toast={toast}
        toolbar={{
          topBarLeading: <Button title="Close" systemImage="xmark" action={() => dismiss()} />,
          topBarTrailing: <Button title="New preset" systemImage="plus" action={newPreset} />,
        }}
      >
        <Section header={<Text>Setup</Text>}>
          <Button title={s.settings.onboarded ? "Setup guide" : "Continue setup"} systemImage="list.bullet.clipboard" action={openSetupGuide} />
          <NavigationLink destination={<SpotifySettings />}>
            <StatusRow ok={s.spotifyConnected} title="Spotify login (optional)" detail={s.spotifyConnected ? "Connected" : "For search"} />
          </NavigationLink>
          <NavigationLink destination={<SpeakersScreen />}>
            <StatusRow ok={visibleSpeakers.length > 0} title="Sonos speakers" detail={visibleSpeakers.length ? `${visibleSpeakers.length} found` : "Discover"} />
          </NavigationLink>
          <NavigationLink destination={<SpotifyOnSonosScreen />}>
            <StatusRow ok={!!acc && !acc.source.startsWith("default")} title="Spotify on Sonos" detail={acc ? `sid ${acc.sid} · sn ${acc.sn}` : "Detect"} />
          </NavigationLink>
          <Picker
            title="Default method"
            pickerStyle="menu"
            value={s.settings.defaultStrategy}
            onChanged={(v: string) => updateSettings({ defaultStrategy: v as PlayStrategy })}
          >
            {(Object.keys(STRATEGY_LABELS) as PlayStrategy[]).map((k) => (
              <Text key={k} tag={k}>{STRATEGY_LABELS[k]}</Text>
            ))}
          </Picker>
        </Section>

        <Section
          header={<Text>Presets</Text>}
          footer={<Text>A preset is a playlist plus speakers. Shortcuts start presets by name. Tap to edit, swipe left to play or delete.</Text>}
        >
          <BusyRow text={busy} />
          {s.presets.length === 0 ? <Text foregroundStyle="secondaryLabel">No presets yet.</Text> : null}
          {s.presets.map((p) => (
            <Button
              key={p.id}
              action={() => openPresetEditor(p, false)}
              trailingSwipeActions={{
                allowsFullSwipe: false,
                actions: [
                  <Button
                    title="Delete"
                    systemImage="trash"
                    role="destructive"
                    action={async () => {
                      if (await Dialog.confirm({ title: `Delete “${p.name}”?`, message: "Shortcuts using this name will stop working." })) deletePreset(p.id)
                    }}
                  />,
                  <Button
                    title="Play"
                    systemImage="play.fill"
                    tint="systemGreen"
                    action={() => run(`Play ${p.name}`, async (status) => show(await playPreset(p, { onStatus: status })))}
                  />,
                ],
              }}
            >
              <HStack>
                <VStack alignment="leading">
                  <Text foregroundStyle="label">{p.name}</Text>
                  <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={1}>
                    {`${p.playlist.name} → ${p.speakers.map(speakerName).join(" + ") || "no speaker"}`}
                  </Text>
                </VStack>
                <Spacer />
                <Image systemName="chevron.right" foregroundStyle="tertiaryLabel" />
              </HStack>
            </Button>
          ))}
          <Button title="New preset" systemImage="plus" action={newPreset} />
        </Section>

        <Section header={<Text>Browse</Text>}>
          <NavigationLink destination={<PlaylistsScreen />}>
            <HStack><Text>Playlists</Text><Spacer /><Text foregroundStyle="secondaryLabel">{`${s.playlists.length} saved`}</Text></HStack>
          </NavigationLink>
          <NavigationLink destination={<DebugScreen />}>
            <HStack>
              <Text>Debug</Text>
              <Spacer />
              <Text foregroundStyle="secondaryLabel">{s.settings.debug ? "Verbose" : "Normal"}</Text>
            </HStack>
          </NavigationLink>
        </Section>
      </List>
    </NavigationStack>
  )
}
