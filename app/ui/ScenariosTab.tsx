import { Button, HStack, Image, List, Navigation, Picker, Script, Section, Spacer, Text, TextField, Toggle, VStack, useState } from "scripting"
import { playScenario } from "../lib/play"
import { afterPlay } from "../lib/liveactivityStart"
import { deleteScenario, findPreset, getState, newId, saveScenario, useStore } from "../lib/store"
import { MediaRef, Scenario } from "../lib/types"
import { addMedia } from "./AddMedia"
import { BusyRow, Cover, KIND_LABEL, Prompt, copy, presentSheet, useBusy, useToast } from "./common"
import { editPreset, newPresetTemplate } from "./PresetsTab"
import { bundleForScenario, saveBundleFile, shareLink } from "../lib/share"
import { MiniPlayer } from "./NowPlaying"

export function shortcutInfo(sc: Scenario): string {
  return JSON.stringify({ action: "play", scenario: sc.name })
}

export function editScenario(scenario: Scenario, isNew: boolean): Promise<Scenario | undefined> {
  return presentSheet<Scenario>(<ScenarioEditor initial={scenario} isNew={isNew} />)
}

export function openScenario(scenario: Scenario): Promise<void> {
  return presentSheet<void>(<ScenarioSheet id={scenario.id} />) as Promise<void>
}

/** Starts a new scenario for `media`; asks for a preset first when none exists. */
export async function newScenario(media?: MediaRef): Promise<Scenario | undefined> {
  const presets = getState().presets
  if (presets.length === 0) {
    const created = await editPreset(newPresetTemplate(), true)
    if (!created) return undefined
  }
  const first = getState().presets[0]
  const chosen = media ?? (await pickMedia())
  if (!chosen) return undefined
  return editScenario(
    { id: newId("sc"), name: chosen.name, presetId: first.id, media: chosen, shuffle: false, loop: false, pauseOthers: false },
    true,
  )
}

export function pickMedia(): Promise<MediaRef | undefined> {
  return presentSheet<MediaRef>(<MediaPicker />)
}

export function ScenariosTab() {
  const s = useStore()
  const { toast, show } = useToast()
  const { busy, run } = useBusy()

  async function create() {
    if (s.library.length === 0) {
      const added = await addMedia()
      if (!added) return
      await newScenario(added)
      return
    }
    await newScenario()
  }

  return (
    <List
      navigationTitle="Scenarios"
      navigationBarTitleDisplayMode="large"
      safeAreaInset={{ bottom: { content: <MiniPlayer /> } }}
      toast={toast}
      toolbar={{ topBarTrailing: <Button title="New scenario" systemImage="plus" action={create} /> }}
    >
      <BusyRow text={busy} />
      {s.scenarios.length === 0 ? (
        <Section footer={<Text>A scenario is a preset plus a playlist, album or song. Shortcuts start scenarios by name.</Text>}>
          <Prompt
            icon="play.square.stack.fill"
            title="Create your first scenario"
            text="Combine something to play with the speakers it should play on."
            primary={{ title: "New scenario", action: create }}
          />
        </Section>
      ) : (
        <Section footer={<Text>Tap for options, swipe right to play.</Text>}>
          {s.scenarios.map((sc) => (
            <Button
              key={sc.id}
              action={() => openScenario(sc)}
              leadingSwipeActions={{
                allowsFullSwipe: true,
                actions: [
                  <Button
                    title="Play"
                    systemImage="play.fill"
                    tint="systemGreen"
                    action={() => run(`Play ${sc.name}`, async (status) => { show(await playScenario(sc, { onStatus: status })); afterPlay() })}
                  />,
                ],
              }}
            >
              <HStack>
                <Cover url={sc.media.imageUrl} size={48} />
                <VStack alignment="leading">
                  <Text foregroundStyle="label">{sc.name}</Text>
                  <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={1}>
                    {`${sc.media.name} → ${findPreset(sc.presetId)?.name ?? "missing preset"}`}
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

function ScenarioSheet({ id }: { id: string }) {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const { busy, run } = useBusy()
  const { toast, show } = useToast()
  const sc = s.scenarios.find((x) => x.id === id)
  if (!sc) return <List navigationTitle="Scenario" toolbar={{ confirmationAction: <Button title="Done" action={() => dismiss()} /> }}><Text>Deleted</Text></List>
  const preset = findPreset(sc.presetId)

  async function createShortcut() {
    await copy(shortcutInfo(sc!))
    await Dialog.alert({
      title: "Shortcut info copied",
      message: `In the new shortcut add “Scripting → Run Intent Script”, choose “${Script.name}”, tap “Texts” and paste the copied text. Turn off “Open When Run” so the app does not open.`,
    })
    Safari.openURL("shortcuts://create-shortcut")
  }

  return (
    <List
      navigationTitle={sc.name}
      navigationBarTitleDisplayMode="inline"
      toast={toast}
      toolbar={{ confirmationAction: <Button title="Done" action={() => dismiss()} /> }}
    >
      <Section>
        <VStack spacing={8} frame={{ maxWidth: "infinity" }} padding={{ vertical: 6 }}>
          <Cover url={sc.media.imageUrl} size={150} radius={16} />
          <Text font="title3" fontWeight="bold">{sc.name}</Text>
          <Text foregroundStyle="secondaryLabel" multilineTextAlignment="center">
            {`${KIND_LABEL[sc.media.kind]} “${sc.media.name}” on ${preset?.name ?? "missing preset"}${sc.shuffle ? " · shuffle" : ""}${sc.loop ? " · loop" : ""}${sc.pauseOthers ? " · pauses others" : ""}`}
          </Text>
        </VStack>
        <BusyRow text={busy} />
        <Button
          title="Play now"
          systemImage="play.fill"
          action={() => run(`Play ${sc.name}`, async (status) => { show(await playScenario(sc, { onStatus: status })); afterPlay() })}
        />
        <Button title="Edit" systemImage="slider.horizontal.3" action={() => editScenario(sc, false)} />
      </Section>
      <Section header={<Text>Shortcuts</Text>} footer={<Text>The shortcut starts this scenario by name.</Text>}>
        {s.settings.shortcutTemplateUrl ? (
          <Button title="Install Shortcut template" systemImage="square.and.arrow.down" action={() => Safari.openURL(s.settings.shortcutTemplateUrl)} />
        ) : null}
        <Button title="Create shortcut" systemImage="plus.app" action={createShortcut} />
        <Button title="Share scenario (AirDrop, Messages)" systemImage="square.and.arrow.up" action={() => ShareSheet.present([shareLink(bundleForScenario(sc))])} />
        <Button
          title="Share as file"
          systemImage="doc.badge.arrow.up"
          action={async () => ShareSheet.present([await saveBundleFile(bundleForScenario(sc), sc.name)])}
        />
        <Button title="Copy shortcut info" systemImage="doc.on.doc" action={async () => { await copy(shortcutInfo(sc)); show("Copied") }} />
        <Button title="Copy name only" systemImage="textformat" action={async () => { await copy(sc.name); show("Copied") }} />
      </Section>
      <Section>
        <Button
          title="Delete scenario"
          systemImage="trash"
          role="destructive"
          action={async () => {
            if (await Dialog.confirm({ title: `Delete “${sc.name}”?`, message: "Shortcuts using this name will stop working." })) {
              deleteScenario(sc.id)
              dismiss()
            }
          }}
        />
      </Section>
    </List>
  )
}

function ScenarioEditor({ initial, isNew }: { initial: Scenario; isNew: boolean }) {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const [sc, setSc] = useState<Scenario>({ ...initial, shuffle: !!initial.shuffle, loop: !!initial.loop, pauseOthers: !!initial.pauseOthers })

  async function changeMedia() {
    const picked = await pickMedia()
    if (picked) setSc({ ...sc, media: picked, name: sc.name && sc.name !== sc.media.name ? sc.name : picked.name })
  }

  async function addPreset() {
    const created = await editPreset(newPresetTemplate(), true)
    if (created) setSc({ ...sc, presetId: created.id })
  }

  function save() {
    const name = sc.name.trim()
    if (!name) return void Dialog.alert({ title: "Name is missing", message: "Shortcuts start a scenario by its name." })
    const clash = s.scenarios.find((x) => x.id !== sc.id && x.name.trim().toLowerCase() === name.toLowerCase())
    if (clash) return void Dialog.alert({ title: "Name already used", message: `Another scenario is called “${clash.name}”.` })
    if (!findPreset(sc.presetId)) return void Dialog.alert({ title: "Choose a preset", message: "A scenario needs a preset." })
    saveScenario({ ...sc, name })
    dismiss(sc)
  }

  return (
    <List
      navigationTitle={isNew ? "New scenario" : "Edit scenario"}
      navigationBarTitleDisplayMode="inline"
      toolbar={{
        cancellationAction: <Button title="Cancel" action={() => dismiss()} />,
        confirmationAction: <Button title="Save" action={save} />,
      }}
    >
      <Section header={<Text>Name</Text>} footer={<Text>Shortcuts refer to the scenario by this name.</Text>}>
        <TextField title="Name" value={sc.name} onChanged={(v: string) => setSc({ ...sc, name: v })} prompt="e.g. Kids room – bedtime" />
      </Section>

      <Section header={<Text>Plays</Text>}>
        <HStack>
          <Cover url={sc.media.imageUrl} size={48} />
          <VStack alignment="leading">
            <Text>{sc.media.name}</Text>
            <Text font="caption" foregroundStyle="secondaryLabel">{KIND_LABEL[sc.media.kind]}</Text>
          </VStack>
        </HStack>
        <Button title="Change" systemImage="music.note.list" action={changeMedia} />
        <Toggle title="Shuffle" value={sc.shuffle} onChanged={(v: boolean) => setSc({ ...sc, shuffle: v })} />
        <Toggle title="Loop" value={!!sc.loop} onChanged={(v: boolean) => setSc({ ...sc, loop: v })} />
      </Section>

      <Section header={<Text>Where</Text>}>
        {s.presets.length ? (
          <Picker title="Preset" pickerStyle="menu" value={sc.presetId} onChanged={(v: string) => setSc({ ...sc, presetId: v })}>
            {s.presets.map((p) => (
              <Text key={p.id} tag={p.id}>{p.name}</Text>
            ))}
          </Picker>
        ) : null}
        <Button title="New preset" systemImage="plus" action={addPreset} />
      </Section>

      <Section
        header={<Text>Other speakers</Text>}
        footer={<Text>Pauses every speaker that is not part of the preset and takes it out of the preset’s group.</Text>}
      >
        <Toggle title="Pause other speakers" value={sc.pauseOthers} onChanged={(v: boolean) => setSc({ ...sc, pauseOthers: v })} />
      </Section>
    </List>
  )
}

function MediaPicker() {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  return (
    <List
      navigationTitle="Choose"
      navigationBarTitleDisplayMode="inline"
      toolbar={{ cancellationAction: <Button title="Cancel" action={() => dismiss()} /> }}
    >
      <Section>
        <Button
          title="Add from Spotify"
          systemImage="plus.circle"
          action={async () => {
            const added = await addMedia()
            if (added) dismiss(added)
          }}
        />
      </Section>
      <Section header={<Text>{`Library (${s.library.length})`}</Text>}>
        {s.library.map((m) => (
          <Button key={m.uri} action={() => dismiss(m)}>
            <HStack>
              <Cover url={m.imageUrl} />
              <VStack alignment="leading">
                <Text lineLimit={1} foregroundStyle="label">{m.name}</Text>
                <Text font="caption" foregroundStyle="secondaryLabel">{KIND_LABEL[m.kind]}</Text>
              </VStack>
              <Spacer />
            </HStack>
          </Button>
        ))}
      </Section>
    </List>
  )
}
