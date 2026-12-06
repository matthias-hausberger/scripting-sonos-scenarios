import { Button, HStack, Image, List, Navigation, Picker, Section, Slider, Spacer, Text, TextField, VStack, useState } from "scripting"
import { presetIdsOf } from "../lib/steps"
import { deletePreset, newId, savePreset, speakerName, useStore } from "../lib/store"
import { Preset } from "../lib/types"
import { Prompt, presentSheet } from "./common"
import { openSettings } from "./Settings"
import { MiniPlayer } from "./NowPlaying"

export function newPresetTemplate(): Preset {
  return { id: newId("p"), name: "", members: [] }
}

export function editPreset(preset: Preset, isNew: boolean): Promise<Preset | undefined> {
  return presentSheet<Preset>(<PresetEditor initial={preset} isNew={isNew} />)
}

export function PresetsTab() {
  const s = useStore()
  const visible = s.speakers.filter((x) => !x.invisible)

  async function create() {
    if (visible.length === 0) {
      await Dialog.alert({ title: "No speakers yet", message: "Scan for your Sonos speakers first (Home → Find speakers, or Settings → Speakers)." })
      return
    }
    await editPreset(newPresetTemplate(), true)
  }

  return (
    <List
      navigationTitle="Presets"
      navigationBarTitleDisplayMode="large"
      safeAreaInset={{ bottom: { content: <MiniPlayer /> } }}
      toolbar={{ topBarTrailing: <Button title="New preset" systemImage="plus" action={create} /> }}
    >
      {s.presets.length === 0 ? (
        <Section footer={<Text>A preset says where music plays: which speakers form a group and how loud each one is.</Text>}>
          <Prompt
            icon="hifispeaker.2.fill"
            title="Create your first preset"
            text="Pick the speakers for a room or a group, and set a volume for each of them."
            primary={{ title: "New preset", action: create }}
            secondary={visible.length === 0 ? { title: "Scan for speakers", action: () => openSettings() } : undefined}
          />
        </Section>
      ) : (
        <Section footer={<Text>Tap a preset to edit it. Swipe left to delete.</Text>}>
          {s.presets.map((p) => (
            <Button
              key={p.id}
              action={() => editPreset(p, false)}
              trailingSwipeActions={{
                allowsFullSwipe: false,
                actions: [
                  <Button
                    title="Delete"
                    systemImage="trash"
                    role="destructive"
                    action={async () => {
                      const used = s.scenarios.filter((sc) => presetIdsOf(sc).includes(p.id)).length
                      const message = used ? `${used} scenario${used > 1 ? "s" : ""} using it will be deleted too.` : "This cannot be undone."
                      if (await Dialog.confirm({ title: `Delete “${p.name}”?`, message })) deletePreset(p.id)
                    }}
                  />,
                ],
              }}
            >
              <HStack>
                <Image systemName="hifispeaker.2.fill" foregroundStyle="systemGreen" frame={{ width: 36 }} />
                <VStack alignment="leading">
                  <Text foregroundStyle="label">{p.name}</Text>
                  <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={2}>
                    {p.members.map((m) => `${speakerName(m.uuid)}${m.volume === null ? "" : ` ${m.volume}`}`).join(" · ") || "No speakers"}
                  </Text>
                </VStack>
                <Spacer />
                <Image systemName="chevron.right" foregroundStyle="tertiaryLabel" />
              </HStack>
            </Button>
          ))}
        </Section>
      )}
    </List>
  )
}

function PresetEditor({ initial, isNew }: { initial: Preset; isNew: boolean }) {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const [p, setP] = useState<Preset>(initial)
  const speakers = s.speakers.filter((x) => !x.invisible)

  const indexOf = (uuid: string) => p.members.findIndex((m) => m.uuid === uuid)

  function toggle(uuid: string) {
    const i = indexOf(uuid)
    setP({ ...p, members: i >= 0 ? p.members.filter((m) => m.uuid !== uuid) : [...p.members, { uuid, volume: 20 }] })
  }

  function setVolume(uuid: string, volume: number | null) {
    setP({ ...p, members: p.members.map((m) => (m.uuid === uuid ? { ...m, volume } : m)) })
  }

  function makeCoordinator(uuid: string) {
    const m = p.members.find((x) => x.uuid === uuid)
    if (m) setP({ ...p, members: [m, ...p.members.filter((x) => x.uuid !== uuid)] })
  }

  async function save() {
    const name = p.name.trim()
    if (!name) return void Dialog.alert({ title: "Name is missing", message: "Give the preset a name, e.g. “Kids room”." })
    if (p.members.length === 0) return void Dialog.alert({ title: "No speakers selected", message: "Select at least one speaker." })
    savePreset({ ...p, name })
    dismiss(p)
  }

  return (
    <List
      navigationTitle={isNew ? "New preset" : "Edit preset"}
      navigationBarTitleDisplayMode="inline"
      toolbar={{
        cancellationAction: <Button title="Cancel" action={() => dismiss()} />,
        confirmationAction: <Button title="Save" action={save} />,
      }}
    >
      <Section header={<Text>Name</Text>}>
        <TextField title="Name" value={p.name} onChanged={(v: string) => setP({ ...p, name: v })} prompt="e.g. Kids room" />
      </Section>

      <Section
        header={<Text>Speakers</Text>}
        footer={<Text>The first selected speaker leads the group. Long-press a selected speaker to make it the leader.</Text>}
      >
        {speakers.length === 0 ? <Text foregroundStyle="secondaryLabel">No speakers found yet. Scan in Settings → Speakers.</Text> : null}
        {speakers.map((sp) => {
          const i = indexOf(sp.uuid)
          return (
            <Button
              key={sp.uuid}
              action={() => toggle(sp.uuid)}
              contextMenu={i >= 0 ? { menuItems: <Button title="Make leader" systemImage="star" action={() => makeCoordinator(sp.uuid)} /> } : undefined}
            >
              <HStack>
                <Image systemName={i >= 0 ? "checkmark.circle.fill" : "circle"} foregroundStyle={i >= 0 ? "systemGreen" : "tertiaryLabel"} />
                <Text foregroundStyle="label">{sp.name}</Text>
                <Spacer />
                {i === 0 && p.members.length > 1 ? <Text font="caption" foregroundStyle="secondaryLabel">Leader</Text> : null}
              </HStack>
            </Button>
          )
        })}
      </Section>

      {s.settings.spotifyAccounts.length > 1 ? (
        <Section
          header={<Text>Spotify account</Text>}
          footer={<Text>Automatic uses the first account and switches to the next one if an item cannot be played.</Text>}
        >
          <Picker
            title="Account"
            pickerStyle="menu"
            value={p.spotifyAccount ?? "auto"}
            onChanged={(v: string) => setP({ ...p, spotifyAccount: v === "auto" ? undefined : v })}
          >
            <Text tag="auto">Automatic</Text>
            {s.settings.spotifyAccounts.map((a) => (
              <Text key={a.sn} tag={a.sn}>{a.label}</Text>
            ))}
          </Picker>
        </Section>
      ) : null}

      {p.members.length ? (
        <Section header={<Text>Volume per speaker</Text>} footer={<Text>0–100, the same scale as the Sonos app.</Text>}>
          {p.members.map((m) => (
            <VStack key={m.uuid} alignment="leading" spacing={4}>
              <HStack>
                <Text>{speakerName(m.uuid)}</Text>
                <Spacer />
                <Text foregroundStyle="secondaryLabel">{m.volume === null ? "Unchanged" : String(m.volume)}</Text>
              </HStack>
              <HStack spacing={12}>
                <Image systemName="speaker.fill" foregroundStyle="secondaryLabel" />
                <Slider
                  min={0}
                  max={100}
                  step={1}
                  value={m.volume ?? 20}
                  onChanged={(v: number) => setVolume(m.uuid, Math.round(v))}
                  label={<Text>Volume</Text>}
                />
                <Image systemName="speaker.wave.3.fill" foregroundStyle="secondaryLabel" />
              </HStack>
              {m.volume === null ? null : <Button title="Leave volume unchanged" action={() => setVolume(m.uuid, null)} />}
            </VStack>
          ))}
        </Section>
      ) : null}
    </List>
  )
}
