import { Button, HStack, Image, List, Menu, Navigation, Script, Section, Spacer, Text, TextField, VStack, useState } from "scripting"
import { afterPlay } from "../lib/liveactivityStart"
import { playScenario } from "../lib/play"
import { coverOf, describeScenario, describeStep, newStep } from "../lib/scenario"
import { bundleForScenario, saveBundleFile, shareLink } from "../lib/share"
import { deleteScenario, findPreset, getState, newId, saveScenario, useStore } from "../lib/store"
import { MediaRef, Scenario, Step } from "../lib/types"
import { addMedia } from "./AddMedia"
import { BusyRow, Cover, KIND_LABEL, Prompt, copy, presentSheet, useBusy, useToast } from "./common"
import { MiniPlayer } from "./NowPlaying"
import { editPreset, newPresetTemplate } from "./PresetsTab"
import { STEP_ICON, STEP_LABEL, editStep } from "./StepEditor"

export function shortcutInfo(sc: Scenario): string {
  return JSON.stringify({ action: "play", scenario: sc.name })
}

export function editScenario(scenario: Scenario, isNew: boolean): Promise<Scenario | undefined> {
  return presentSheet<Scenario>(<ScenarioEditor initial={scenario} isNew={isNew} />)
}

export function openScenario(scenario: Scenario): Promise<void> {
  return presentSheet<void>(<ScenarioSheet id={scenario.id} />) as Promise<void>
}

/** Starts a new scenario that plays `media`; asks for a preset first when none exists. */
export async function newScenario(media?: MediaRef): Promise<Scenario | undefined> {
  if (getState().presets.length === 0) {
    const created = await editPreset(newPresetTemplate(), true)
    if (!created) return undefined
  }
  const first = getState().presets[0]
  const chosen = media ?? (await pickMedia())
  if (!chosen) return undefined
  return editScenario(
    { id: newId("sc"), name: chosen.name, steps: [{ type: "play", presetId: first.id, media: chosen, shuffle: false, loop: false, pauseOthers: false }] },
    true,
  )
}

/** Starts an empty scenario for steps that change groups and volumes without starting music. */
export function newAdjustScenario(): Promise<Scenario | undefined> {
  return editScenario({ id: newId("sc"), name: "", steps: [] }, true)
}

export function pickMedia(): Promise<MediaRef | undefined> {
  return presentSheet<MediaRef>(<MediaPicker />)
}

export function ScenariosTab() {
  const s = useStore()
  const { toast, show } = useToast()
  const { busy, run } = useBusy()

  async function createPlay() {
    if (s.library.length === 0) {
      const added = await addMedia()
      if (!added) return
      await newScenario(added)
      return
    }
    await newScenario()
  }

  const newMenu = (
    <Menu title="New scenario" systemImage="plus">
      <Button title="Play something…" systemImage="play.circle" action={createPlay} />
      <Button title="Change groups or volume…" systemImage="slider.horizontal.3" action={() => newAdjustScenario()} />
    </Menu>
  )

  return (
    <List
      navigationTitle="Scenarios"
      navigationBarTitleDisplayMode="large"
      safeAreaInset={{ bottom: { content: <MiniPlayer /> } }}
      toast={toast}
      toolbar={{ topBarTrailing: newMenu }}
    >
      <BusyRow text={busy} />
      {s.scenarios.length === 0 ? (
        <Section footer={<Text>A scenario is a list of steps: play a playlist, album or song on a preset, add or remove a speaker, change the volume. Shortcuts start scenarios by name.</Text>}>
          <Prompt
            icon="play.square.stack.fill"
            title="Create your first scenario"
            text="Combine something to play with the speakers it should play on, or save a change like “add the terrace to what is playing”."
            primary={{ title: "Play something…", action: createPlay }}
            secondary={{ title: "Change groups or volume…", action: () => newAdjustScenario() }}
          />
        </Section>
      ) : (
        <Section footer={<Text>Tap for options, swipe right to run.</Text>}>
          {s.scenarios.map((sc) => (
            <Button
              key={sc.id}
              action={() => openScenario(sc)}
              leadingSwipeActions={{
                allowsFullSwipe: true,
                actions: [
                  <Button
                    title="Run"
                    systemImage="play.fill"
                    tint="systemGreen"
                    action={() => run(`Run ${sc.name}`, async (status) => { show(await playScenario(sc, { onStatus: status })); afterPlay() })}
                  />,
                ],
              }}
            >
              <HStack>
                <Cover url={coverOf(sc)?.imageUrl} size={48} icon="slider.horizontal.3" />
                <VStack alignment="leading">
                  <Text foregroundStyle="label">{sc.name}</Text>
                  <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={2}>{describeScenario(sc)}</Text>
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
          <Cover url={coverOf(sc)?.imageUrl} size={150} radius={16} icon="slider.horizontal.3" />
          <Text font="title3" fontWeight="bold">{sc.name}</Text>
        </VStack>
        <BusyRow text={busy} />
        <Button
          title="Run now"
          systemImage="play.fill"
          action={() => run(`Run ${sc.name}`, async (status) => { show(await playScenario(sc, { onStatus: status })); afterPlay() })}
        />
        <Button title="Edit" systemImage="slider.horizontal.3" action={() => editScenario(sc, false)} />
      </Section>
      <Section header={<Text>{`Steps (${sc.steps.length})`}</Text>}>
        {sc.steps.map((st, i) => (
          <HStack key={String(i)} alignment="top">
            <Image systemName={STEP_ICON[st.type]} foregroundStyle="systemGreen" frame={{ width: 28 }} />
            <Text font="subheadline">{describeStep(st)}</Text>
            <Spacer />
          </HStack>
        ))}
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
  const [sc, setSc] = useState<Scenario>(initial)

  const setSteps = (steps: Step[]) => setSc({ ...sc, steps })

  async function addStep(type: Step["type"]) {
    if (type === "play" && s.presets.length === 0) {
      const created = await editPreset(newPresetTemplate(), true)
      if (!created) return
    }
    let step = newStep(type)
    if (step.type === "play") {
      const media = await pickMedia()
      if (!media) return
      step = { ...step, media, presetId: getState().presets[0]?.id ?? "" }
    }
    const edited = await editStep(step)
    if (edited) setSteps([...sc.steps, edited])
  }

  async function changeStep(i: number) {
    const edited = await editStep(sc.steps[i])
    if (edited) setSteps(sc.steps.map((x, j) => (j === i ? edited : x)))
  }

  function move(i: number, by: number) {
    const j = i + by
    if (j < 0 || j >= sc.steps.length) return
    const steps = [...sc.steps]
    ;[steps[i], steps[j]] = [steps[j], steps[i]]
    setSteps(steps)
  }

  function save() {
    const name = sc.name.trim()
    if (!name) return void Dialog.alert({ title: "Name is missing", message: "Shortcuts start a scenario by its name." })
    const clash = s.scenarios.find((x) => x.id !== sc.id && x.name.trim().toLowerCase() === name.toLowerCase())
    if (clash) return void Dialog.alert({ title: "Name already used", message: `Another scenario is called “${clash.name}”.` })
    if (sc.steps.length === 0) return void Dialog.alert({ title: "No steps", message: "Add at least one step." })
    for (const st of sc.steps) {
      if (st.type === "play" && !findPreset(st.presetId)) return void Dialog.alert({ title: "Choose a preset", message: "A play step needs a preset." })
    }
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
        <TextField title="Name" value={sc.name} onChanged={(v: string) => setSc({ ...sc, name: v })} prompt="e.g. Terrace on" />
      </Section>

      <Section header={<Text>Steps</Text>} footer={<Text>Steps run in order. Tap a step to edit it, swipe to delete, long-press to move it.</Text>}>
        {sc.steps.length === 0 ? <Text foregroundStyle="secondaryLabel">No steps yet.</Text> : null}
        {sc.steps.map((st, i) => (
          <Button
            key={String(i)}
            action={() => changeStep(i)}
            trailingSwipeActions={{
              allowsFullSwipe: true,
              actions: [<Button title="Delete" systemImage="trash" role="destructive" action={() => setSteps(sc.steps.filter((_, j) => j !== i))} />],
            }}
            contextMenu={{
              menuItems: (
                <>
                  {i > 0 ? <Button title="Move up" systemImage="arrow.up" action={() => move(i, -1)} /> : null}
                  {i < sc.steps.length - 1 ? <Button title="Move down" systemImage="arrow.down" action={() => move(i, 1)} /> : null}
                  <Button title="Delete" systemImage="trash" role="destructive" action={() => setSteps(sc.steps.filter((_, j) => j !== i))} />
                </>
              ),
            }}
          >
            <HStack alignment="top">
              <Image systemName={STEP_ICON[st.type]} foregroundStyle="systemGreen" frame={{ width: 28 }} />
              <Text font="subheadline" foregroundStyle="label">{describeStep(st)}</Text>
              <Spacer />
            </HStack>
          </Button>
        ))}
        <Menu title="Add step" systemImage="plus">
          {(["play", "join", "leave", "volume", "pause"] as Step["type"][]).map((t) => (
            <Button key={t} title={STEP_LABEL[t]} systemImage={STEP_ICON[t]} action={() => addStep(t)} />
          ))}
        </Menu>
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
