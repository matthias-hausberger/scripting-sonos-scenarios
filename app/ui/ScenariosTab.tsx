import { Button, HStack, Image, List, Menu, Navigation, Script, Section, Spacer, Text, TextField, VStack, useState } from "scripting"
import { afterPlay } from "../lib/liveactivityStart"
import { playScenario } from "../lib/play"
import { coverOf, describeScenario, describeStep, newStep } from "../lib/scenario"
import { bundleForScenario, saveBundleFile, shareLink } from "../lib/share"
import { deleteScenario, getState, newId, saveScenario, useStore } from "../lib/store"
import { MediaRef, Scenario, Step } from "../lib/types"
import { addMedia } from "./AddMedia"
import { BusyRow, Cover, KIND_LABEL, Prompt, copy, presentSheet, useBusy, useToast } from "./common"
import { openSettings } from "./Settings"
import { STEP_ICON, STEP_LABEL, editStep } from "./StepEditor"

const SHORTCUT_URL = "https://www.icloud.com/shortcuts/fc43ee6878564ccc9ab338111152b13e"

/** What a Shortcut passes in. Only the id, so renaming the scenario does not break the shortcut. */
export function shortcutInfo(sc: Scenario): string {
  return JSON.stringify({ action: "play", id: sc.id })
}

export function editScenario(scenario: Scenario, isNew: boolean): Promise<Scenario | undefined> {
  return presentSheet<Scenario>(<ScenarioEditor initial={scenario} isNew={isNew} />)
}

export function openScenario(scenario: Scenario): Promise<void> {
  return presentSheet<void>(<ScenarioSheet id={scenario.id} />) as Promise<void>
}

/** Opens the editor for a new scenario. With `media` it starts with a play step for it. */
export function newScenario(media?: MediaRef): Promise<Scenario | undefined> {
  const steps: Step[] = media
    ? [{ type: "play", speakers: getState().settings.quickSpeakers, media, shuffle: false, loop: false, pauseOthers: false }]
    : []
  return editScenario({ id: newId("sc"), name: media?.name ?? "", steps }, true)
}

export function pickMedia(): Promise<MediaRef | undefined> {
  return presentSheet<MediaRef>(<MediaPicker />)
}

export function ScenariosTab() {
  const s = useStore()
  const { toast, show } = useToast()
  const { busy, run } = useBusy()

  return (
    <List
      navigationTitle="Scenarios"
      navigationBarTitleDisplayMode="large"
      toast={toast}
      toolbar={{
        topBarLeading: <Button title="Close" systemImage="xmark" action={() => Script.exit()} />,
        topBarTrailing: [
          <Button title="New scenario" systemImage="plus" action={() => newScenario()} />,
          <Button title="Settings" systemImage="gearshape" action={() => openSettings()} />,
        ],
      }}
    >
      <BusyRow text={busy} />
      {s.scenarios.length === 0 ? (
        <Section footer={<Text>A scenario is a list of steps: play a playlist, album or song on chosen speakers, add or remove a speaker, change the volume. Shortcuts start scenarios by name.</Text>}>
          <Prompt
            icon="play.square.stack.fill"
            title="Create your first scenario"
            text="Play something on chosen speakers, or save a change like “add the terrace to what is playing”."
            primary={{ title: "New scenario", action: () => newScenario() }}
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
      {s.scenarios.length > 0 ? (
        <Section>
          <Button action={() => newScenario()} buttonStyle="plain">
            <HStack frame={{ maxWidth: "infinity" }} padding={{ vertical: 14 }}>
              <Spacer />
              <Image systemName="plus.circle.fill" font={28} foregroundStyle="systemGreen" />
              <Text font="headline" foregroundStyle="systemGreen">New scenario</Text>
              <Spacer />
            </HStack>
          </Button>
        </Section>
      ) : null}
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
    if (await Dialog.confirm({
      title: "Config copied",
      message: "The config has been pasted to your clipboard. Open the iOS Shortcut and paste it when it asks for the config.",
      confirmLabel: "Open Shortcut",
    })) Safari.openURL(SHORTCUT_URL)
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
      <Section header={<Text>Shortcuts</Text>} footer={<Text>The shortcut starts this scenario by its id, so renaming the scenario does not break it.</Text>}>
        <Button title="Create iOS Shortcut" systemImage="plus.app" action={createShortcut} />
        <Button title="Share scenario (AirDrop, Messages)" systemImage="square.and.arrow.up" action={() => ShareSheet.present([shareLink(bundleForScenario(sc))])} />
        <Button
          title="Share as file"
          systemImage="doc.badge.arrow.up"
          action={async () => ShareSheet.present([await saveBundleFile(bundleForScenario(sc), sc.name)])}
        />
        <Button title="Copy shortcut info" systemImage="doc.on.doc" action={async () => { await copy(shortcutInfo(sc)); show("Copied") }} />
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
    let step = newStep(type)
    if (step.type === "play") {
      const media = await pickMedia()
      if (!media) return
      step = { ...step, media }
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
      if (st.type === "play" && st.speakers.length === 0) return void Dialog.alert({ title: "Choose speakers", message: "A play step needs at least one speaker." })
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
      <Section header={<Text>Name</Text>}>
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
