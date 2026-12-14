import { Button, HStack, Image, List, Menu, Navigation, Picker, Script, Section, Spacer, Text, TextField, Toggle, VStack, useState } from "scripting"
import { afterPlay } from "../lib/liveactivityStart"
import { getStatus, playScenario } from "../lib/play"
import { commandFor, coverOf, describeScenario, describeStep, newStep } from "../lib/scenario"
import { bundleForScenario, saveBundleFile, shareLink } from "../lib/share"
import { playStep, startsMusic } from "../lib/steps"
import { byLastPlayed, deleteScenario, getState, newId, saveScenario, useStore } from "../lib/store"
import { MediaRef, Scenario, Step } from "../lib/types"
import { addMedia } from "./AddMedia"
import { BusyRow, Cover, KIND_LABEL, Prompt, SHORTCUT_URL, copy, offerShortcut, presentSheet, useBusy, useToast } from "./common"
import { SchedulesLink } from "./Schedules"
import { openSettings } from "./Settings"
import { STEP_ICON, STEP_LABEL, editStep, stepIcon } from "./StepEditor"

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
  const steps: Step[] = media ? [playStep({ speakers: getState().settings.quickSpeakers, media })] : []
  return editScenario({ id: newId("sc"), name: media?.name ?? "", steps }, true)
}

export function pickMediaList(initial: MediaRef[], { allowEmpty = false } = {}): Promise<MediaRef[] | undefined> {
  return presentSheet<MediaRef[]>(<MediaMultiPicker initial={initial} allowEmpty={allowEmpty} />)
}

const STEP_TYPES: Step["type"][] = ["play", "join", "leave", "volume"]

/** Defines one action and hands its config to a Shortcut, without saving a scenario. */
async function directShortcut(type: Step["type"]) {
  const step = await editStep(newStep(type), true)
  if (step) await presentSheet(<DirectShortcut initial={step} />)
}

function DirectShortcut({ initial }: { initial: Step }) {
  const dismiss = Navigation.useDismiss()
  const { toast, show } = useToast()
  const [step, setStep] = useState(initial)
  const config = commandFor(step)
  return (
    <List
      navigationTitle="iOS Shortcut"
      navigationBarTitleDisplayMode="inline"
      toast={toast}
      toolbar={{ confirmationAction: <Button title="Done" action={() => dismiss()} /> }}
    >
      <Section header={<Text>Action</Text>}>
        <HStack alignment="top">
          <Image systemName={stepIcon(step)} foregroundStyle="systemGreen" frame={{ width: 28 }} />
          <Text font="subheadline">{describeStep(step)}</Text>
          <Spacer />
        </HStack>
        <Button
          title="Change"
          systemImage="slider.horizontal.3"
          action={async () => {
            const edited = await editStep(step, true)
            if (edited) setStep(edited)
          }}
        />
      </Section>
      <Section header={<Text>Config</Text>} footer={<Text>Copy the config, open Shortcuts, add the shortcut and paste when it asks. Changing the action later means pasting the new config.</Text>}>
        <Text font="caption" foregroundStyle="secondaryLabel" textSelection>{config}</Text>
        <Button title="Copy config" systemImage="doc.on.doc" action={async () => { await copy(config); show("Copied") }} />
        <Button title="Open Shortcuts" systemImage="arrow.up.forward.app" action={() => Safari.openURL(SHORTCUT_URL)} />
      </Section>
    </List>
  )
}

/** Config for a Shortcut that asks for the state of one speaker or of all, with a preview of the answer. */
function StatusShortcut() {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const { toast, show } = useToast()
  const { busy, run } = useBusy()
  const [uuid, setUuid] = useState("")
  const [output, setOutput] = useState("")
  const config = JSON.stringify({ action: "status", speaker: uuid || undefined })
  return (
    <List
      navigationTitle="Status info"
      navigationBarTitleDisplayMode="inline"
      toast={toast}
      toolbar={{ confirmationAction: <Button title="Done" action={() => dismiss()} /> }}
    >
      <Section footer={<Text>{uuid ? "State, volume and group of this speaker, and whether music plays anywhere." : "Every speaker and group, with state, volume and track."}</Text>}>
        <Picker title="Status of" pickerStyle="menu" value={uuid} onChanged={(v: string) => { setUuid(v); setOutput("") }}>
          <Text tag="">All speakers</Text>
          {s.speakers.filter((x) => !x.invisible).map((sp) => (
            <Text key={sp.uuid} tag={sp.uuid}>{sp.name}</Text>
          ))}
        </Picker>
      </Section>
      <Section header={<Text>Config</Text>} footer={<Text>In Shortcuts add Scripting › Run Intent Script, choose this script and paste the config into Texts. Then add Get Dictionary from Input to read the answer. Settings → Help and diagnostics → Help has an example.</Text>}>
        <Text font="caption" foregroundStyle="secondaryLabel" textSelection>{config}</Text>
        <Button title="Copy config" systemImage="doc.on.doc" action={async () => { await copy(config); show("Copied") }} />
        <Button title="Open Shortcuts" systemImage="arrow.up.forward.app" action={() => Safari.openURL("shortcuts://")} />
      </Section>
      <Section header={<Text>Output</Text>}>
        <BusyRow text={busy} />
        <Button
          title="Show current output"
          systemImage="eye"
          action={() => run("Reading status", async () => setOutput(JSON.stringify(await getStatus(uuid || undefined), null, 2)))}
        />
        {output ? <Text font="caption" foregroundStyle="secondaryLabel" textSelection>{output}</Text> : null}
        {output ? <Button title="Copy output" systemImage="doc.on.doc" action={async () => { await copy(output); show("Copied") }} /> : null}
      </Section>
    </List>
  )
}

export function runScenario(sc: Scenario, run: ReturnType<typeof useBusy>["run"], show: (text: string) => void, requested = false) {
  HapticFeedback.mediumImpact()
  run(`Run ${sc.name}`, async (status) => {
    const message = await playScenario(sc, { requested, onStatus: status })
    if (message === null) return show(`“${sc.name}” is already running`)
    show(message)
    HapticFeedback.notificationSuccess()
    afterPlay()
  })
}

/** Cover, name and summary of a scenario in a list. */
export function ScenarioSummary({ sc }: { sc: Scenario }) {
  return (
    <HStack>
      <Cover url={coverOf(sc)?.imageUrl} size={48} icon="slider.horizontal.3" />
      <VStack alignment="leading">
        <Text foregroundStyle="label">{sc.name}</Text>
        <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={2}>{describeScenario(sc)}</Text>
      </VStack>
      <Spacer />
      <Image systemName="chevron.right" foregroundStyle="tertiaryLabel" />
    </HStack>
  )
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
                    action={() => runScenario(sc, run, show)}
                  />,
                ],
              }}
            >
              <ScenarioSummary sc={sc} />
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
      <Section header={<Text>Advanced</Text>} footer={<Text>Music by time of day that several scenarios share.</Text>}>
        <SchedulesLink />
      </Section>
      <Section footer={<Text>An alternative to a scenario: define a single action and put its config straight into an iOS Shortcut or NFC automation, or ask for status info to branch on.</Text>}>
        <Menu title="Create iOS Shortcut directly" systemImage="plus.app" font="subheadline">
          {STEP_TYPES.map((t) => <Button key={t} title={STEP_LABEL[t]} systemImage={STEP_ICON[t]} action={() => directShortcut(t)} />)}
          <Button title="Get status info" systemImage="info.circle" action={() => presentSheet(<StatusShortcut />)} />
        </Menu>
      </Section>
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
        <Button action={() => runScenario(sc, run, show)} buttonStyle="borderedProminent" tint="systemGreen" controlSize="large">
          <HStack spacing={10} frame={{ maxWidth: "infinity" }} padding={{ vertical: 8 }}>
            <Spacer />
            <Image systemName="play.fill" font="title2" />
            <Text font="title3" fontWeight="semibold">Run now</Text>
            <Spacer />
          </HStack>
        </Button>
      </Section>
      <Section header={<Text>{`Steps (${sc.steps.length})`}</Text>}>
        {sc.steps.map((st, i) => (
          <HStack key={String(i)} alignment="top">
            <Image systemName={stepIcon(st)} foregroundStyle="systemGreen" frame={{ width: 28 }} />
            <Text font="subheadline">{describeStep(st)}</Text>
            <Spacer />
          </HStack>
        ))}
        <Button title="Edit scenario" systemImage="slider.horizontal.3" action={() => editScenario(sc, false)} />
      </Section>
      <Section header={<Text>Shortcuts</Text>} footer={<Text>The shortcut starts this scenario by its id, so renaming the scenario does not break it.</Text>}>
        <Button title="Create iOS Shortcut" systemImage="plus.app" action={() => offerShortcut(shortcutInfo(sc))} />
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

  /** Only one step of a scenario may start music; `i` is the step being edited. */
  const canPlay = (i: number) => !sc.steps.some((x, j) => j !== i && x.type === "play" && startsMusic(x))

  async function addStep(type: Step["type"]) {
    const allowed = canPlay(sc.steps.length)
    const edited = await editStep(newStep(type, allowed), allowed)
    if (edited) setSteps([...sc.steps, edited])
  }

  async function changeStep(i: number) {
    const edited = await editStep(sc.steps[i], canPlay(i))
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
      if (st.type === "play" && st.where === "speakers" && st.speakers.length === 0) return void Dialog.alert({ title: "Choose speakers", message: "A play step needs at least one speaker." })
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
              <Image systemName={stepIcon(st)} foregroundStyle="systemGreen" frame={{ width: 28 }} />
              <Text font="subheadline" foregroundStyle="label">{describeStep(st)}</Text>
              <Spacer />
            </HStack>
          </Button>
        ))}
        <Menu title="Add step" systemImage="plus">
          {STEP_TYPES.map((t) => (
            <Button key={t} title={STEP_LABEL[t]} systemImage={STEP_ICON[t]} action={() => addStep(t)} />
          ))}
        </Menu>
      </Section>

      <Section>
        <Toggle title="Visible in Widgets" value={sc.showInWidgets !== false} onChanged={(v: boolean) => setSc({ ...sc, showInWidgets: v })} />
      </Section>
    </List>
  )
}

function MediaMultiPicker({ initial, allowEmpty }: { initial: MediaRef[]; allowEmpty: boolean }) {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const [selected, setSelected] = useState<MediaRef[]>(initial)
  const [query, setQuery] = useState("")
  const search = query.trim().toLowerCase()
  const library = byLastPlayed(s.library)
  const missing = selected.filter((m) => !library.some((x) => x.uri === m.uri))
  const items = [...missing, ...library].filter((m) => `${m.name} ${m.owner ?? ""}`.toLowerCase().includes(search))
  const isSelected = (uri: string) => selected.some((m) => m.uri === uri)

  function toggle(media: MediaRef) {
    setSelected(isSelected(media.uri) ? selected.filter((m) => m.uri !== media.uri) : [...selected, media])
  }

  function done() {
    if (!allowEmpty && selected.length === 0) return void Dialog.alert({ title: "Nothing chosen", message: "Choose at least one item." })
    dismiss(selected)
  }

  return (
    <List
      navigationTitle={selected.length > 1 ? `Choose (${selected.length})` : "Choose"}
      navigationBarTitleDisplayMode="inline"
      searchable={{ value: query, onChanged: setQuery, prompt: "Search" }}
      toolbar={{
        cancellationAction: <Button title="Cancel" action={() => dismiss()} />,
        confirmationAction: <Button title="Done" action={done} />,
      }}
    >
      <Section>
        <Button
          title="Add from Spotify"
          systemImage="plus.circle"
          action={async () => {
            const added = await addMedia()
            if (added && !isSelected(added.uri)) setSelected([...selected, added])
          }}
        />
      </Section>
      <Section
        header={<Text>{`Library (${items.length})`}</Text>}
        footer={<Text>Choose one item, or several to pick one at random each time.</Text>}
      >
        {items.length === 0 ? <Text foregroundStyle="secondaryLabel">{search ? "Nothing found." : "No items in library yet."}</Text> : null}
        {items.map((m) => {
          const checked = isSelected(m.uri)
          return (
            <Button key={m.uri} action={() => toggle(m)}>
              <HStack>
                <Image systemName={checked ? "checkmark.circle.fill" : "circle"} foregroundStyle={checked ? "systemGreen" : "tertiaryLabel"} />
                <Cover url={m.imageUrl} />
                <VStack alignment="leading">
                  <Text lineLimit={1} foregroundStyle="label">{m.name}</Text>
                  <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={1}>{[KIND_LABEL[m.kind], m.owner].filter(Boolean).join(" · ")}</Text>
                </VStack>
                <Spacer />
              </HStack>
            </Button>
          )
        })}
      </Section>
    </List>
  )
}
