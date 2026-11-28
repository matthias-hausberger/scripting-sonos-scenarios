import { Button, HStack, Image, List, Navigation, NavigationStack, Picker, Script, Section, Slider, Spacer, Text, TextField, Toggle, VStack, useState } from "scripting"
import { STRATEGY_LABELS, playPreset } from "../lib/play"
import { deletePreset, savePreset, useStore } from "../lib/store"
import { PlayStrategy, Preset } from "../lib/types"
import { BusyRow, copy, useBusy, useToast } from "./common"
import { pickPlaylist } from "./PlaylistsScreen"

export function openPresetEditor(preset: Preset, isNew: boolean): Promise<void> {
  return Navigation.present({
    element: (
      <NavigationStack>
        <PresetEditor initial={preset} isNew={isNew} />
      </NavigationStack>
    ),
    modalPresentationStyle: "pageSheet",
  })
}

export function shortcutJson(preset: Preset): string {
  return JSON.stringify({ action: "play", preset: preset.name })
}

export function runUrl(preset: Preset): string {
  return Script.createRunSingleURLScheme(Script.name, { preset: preset.name })
}

function PresetEditor({ initial, isNew }: { initial: Preset; isNew: boolean }) {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const { busy, run } = useBusy()
  const { toast, show } = useToast()
  const [p, setP] = useState<Preset>(initial)
  const speakers = s.speakers.filter((x) => !x.invisible)
  const update = (patch: Partial<Preset>) => setP((cur) => ({ ...cur, ...patch }))

  function toggleSpeaker(uuid: string) {
    update({ speakers: p.speakers.includes(uuid) ? p.speakers.filter((u) => u !== uuid) : [...p.speakers, uuid] })
  }

  function makeCoordinator(uuid: string) {
    update({ speakers: [uuid, ...p.speakers.filter((u) => u !== uuid)] })
  }

  const problems = [
    !p.name.trim() ? "Name is empty" : null,
    !p.playlist.uri ? "No playlist chosen" : null,
    p.speakers.length === 0 ? "No speaker selected" : null,
    s.presets.some((o) => o.id !== p.id && o.name.trim().toLowerCase() === p.name.trim().toLowerCase()) ? "Another preset has this name" : null,
  ].filter((x): x is string => !!x)

  function save() {
    if (problems.length) {
      Dialog.alert({ title: "Cannot save", message: problems.join("\n") })
      return
    }
    savePreset({ ...p, name: p.name.trim() })
    dismiss()
  }

  return (
    <List
      navigationTitle={isNew ? "New Preset" : "Edit Preset"}
      navigationBarTitleDisplayMode="inline"
      toast={toast}
      toolbar={{
        cancellationAction: <Button title="Cancel" action={() => dismiss()} />,
        confirmationAction: <Button title="Save" action={save} />,
      }}
    >
      <Section header={<Text>Name</Text>} footer={<Text>Shortcuts and NFC tags refer to the preset by this name.</Text>}>
        <TextField title="Name" value={p.name} onChanged={(v: string) => update({ name: v })} prompt="e.g. Kids room – bedtime" />
      </Section>

      <Section header={<Text>Playlist</Text>}>
        {p.playlist.uri ? (
          <VStack alignment="leading">
            <Text>{p.playlist.name}</Text>
            <Text font="caption" foregroundStyle="secondaryLabel">{p.playlist.uri}</Text>
          </VStack>
        ) : (
          <Text foregroundStyle="secondaryLabel">None</Text>
        )}
        <Button
          title={p.playlist.uri ? "Change playlist" : "Choose playlist"}
          systemImage="music.note.list"
          action={async () => {
            const picked = await pickPlaylist()
            if (picked) update({ playlist: picked, name: p.name || picked.name })
          }}
        />
      </Section>

      <Section
        header={<Text>Speakers</Text>}
        footer={<Text>Tap to include. The first speaker is the group coordinator (long-press another one to make it the coordinator).</Text>}
      >
        {speakers.length === 0 ? <Text foregroundStyle="secondaryLabel">No speakers yet. Run discovery under Sonos Speakers.</Text> : null}
        {speakers.map((sp) => {
          const index = p.speakers.indexOf(sp.uuid)
          return (
            <Button
              key={sp.uuid}
              action={() => toggleSpeaker(sp.uuid)}
              contextMenu={{ menuItems: <Button title="Make coordinator" systemImage="star" action={() => makeCoordinator(sp.uuid)} /> }}
            >
              <HStack>
                <Image systemName={index >= 0 ? "checkmark.circle.fill" : "circle"} foregroundStyle={index >= 0 ? "systemGreen" : "tertiaryLabel"} />
                <Text foregroundStyle="label">{sp.name}</Text>
                <Spacer />
                {index === 0 ? <Text font="caption" foregroundStyle="secondaryLabel">coordinator</Text> : null}
                {index > 0 ? <Text font="caption" foregroundStyle="secondaryLabel">{`#${index + 1}`}</Text> : null}
              </HStack>
            </Button>
          )
        })}
        {p.speakers
          .filter((u) => !speakers.some((sp) => sp.uuid === u))
          .map((u) => (
            <Button key={u} title={`Missing speaker ${u} (tap to remove)`} role="destructive" action={() => toggleSpeaker(u)} />
          ))}
        <Toggle title="Only these speakers" value={p.exclusive} onChanged={(v: boolean) => update({ exclusive: v })} />
      </Section>

      <Section header={<Text>Playback</Text>}>
        <Toggle title="Shuffle" value={p.shuffle} onChanged={(v: boolean) => update({ shuffle: v })} />
        <Toggle title="Set volume" value={p.volume !== null} onChanged={(v: boolean) => update({ volume: v ? 20 : null })} />
        {p.volume !== null ? (
          <HStack>
            <Text>{`${p.volume}`}</Text>
            <Slider min={0} max={100} step={1} value={p.volume} onChanged={(v: number) => update({ volume: Math.round(v) })} />
          </HStack>
        ) : null}
        <Picker title="Method" pickerStyle="menu" value={p.strategy} onChanged={(v: string) => update({ strategy: v as PlayStrategy })}>
          {(Object.keys(STRATEGY_LABELS) as PlayStrategy[]).map((k) => (
            <Text key={k} tag={k}>{STRATEGY_LABELS[k]}</Text>
          ))}
        </Picker>
      </Section>

      <Section header={<Text>Test</Text>}>
        <BusyRow text={busy} />
        <Button
          title="Play now"
          systemImage="play.fill"
          action={() => run("Play", async (status) => show(await playPreset(p, { onStatus: status })))}
        />
        {(Object.keys(STRATEGY_LABELS) as PlayStrategy[])
          .filter((k) => k !== p.strategy)
          .map((k) => (
            <Button key={k} title={`Try with ${STRATEGY_LABELS[k]}`} systemImage="arrow.triangle.branch" action={() => run("Play", async (status) => show(await playPreset(p, { strategy: k, onStatus: status })))} />
          ))}
      </Section>

      <Section header={<Text>Shortcuts</Text>} footer={<Text>In Shortcuts, add Scripting’s “Run Script” action for this script and pass the name (or the JSON) as input. The URL opens the app instead.</Text>}>
        <Button title="Copy name" systemImage="textformat" action={async () => { await copy(p.name); show("Copied") }} />
        <Button title="Copy JSON input" systemImage="curlybraces" action={async () => { await copy(shortcutJson(p)); show("Copied") }} />
        <Button title="Copy run URL" systemImage="link" action={async () => { await copy(runUrl(p)); show("Copied") }} />
      </Section>

      {!isNew ? (
        <Section>
          <Button
            title="Delete preset"
            role="destructive"
            systemImage="trash"
            action={async () => {
              if (!(await Dialog.confirm({ title: `Delete “${p.name}”?`, message: "Shortcuts using this name will stop working." }))) return
              deletePreset(p.id)
              dismiss()
            }}
          />
        </Section>
      ) : null}
    </List>
  )
}
