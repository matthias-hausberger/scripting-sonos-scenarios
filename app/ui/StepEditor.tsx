// “Configure shortcut”: a step-by-step flow that ends with the config for an iOS Shortcut. New or existing
// shortcut → when it runs (new only) → what happens → which speakers → what music (or how loud) → how to set it up.
// Every step is its own pushed screen, so the system back button and swipe work.

import { Button, DisclosureGroup, HStack, Image, List, Navigation, NavigationDestination, NavigationStack, Picker, Section, Slider, Spacer, Text, Toggle, VStack, VirtualNode, useObservable, useState } from "scripting"
import { getStatus } from "../lib/play"
import { ShortcutTrigger, describeStep, magicRules, newStep, shortcutConfig } from "../lib/scenario"
import { magicStep, playStep, startsMusic } from "../lib/steps"
import { getState, shortId, speakerName, useStore } from "../lib/store"
import { GroupTarget, PlayAction, PlayStep, PlayWhere, SpeakerVolume, Step, VolumeStep } from "../lib/types"
import { BusyRow, SHORTCUT_URLS, copy, presentSheet, useBusy, useToast } from "./common"
import { ShortcutTutorial } from "./Guide"
import { ScheduleSummary, byUse, editSchedule } from "./Schedules"
import { SpeakerSections } from "./SpeakerSelect"

type Mode = "new" | "existing"
type Kind = PlayAction | "join" | "leave" | "volume"
type Page = "mode" | "trigger" | "action" | "speakers" | "music" | "schedules" | "volume" | "finish"

/** What was chosen so far, kept so the flow can reopen where it was after swiping it away by accident. */
type Draft = { mode: Mode; shortcutId: string; trigger?: ShortcutTrigger; kind?: Kind; step: Step; path: () => string[] }

/**
 * Opens the flow.
 * Swiping the sheet down cannot be intercepted, so it closes and then asks; “Keep going” reopens it on the same screen.
 */
export async function configureShortcut(): Promise<void> {
  let draft: Draft | undefined
  while (true) {
    const result = await Navigation.present({
      element: <ShortcutWizard draft={draft} onDraft={(d) => (draft = d)} />,
      modalPresentationStyle: "pageSheet",
    })
    const path = draft?.path() ?? []
    if (result === "done" || path.length === 0 || path[path.length - 1] === "finish") return
    const close = await Dialog.confirm({ title: "Close this shortcut?", message: "What you chose so far is lost. Schedules you saved stay.", confirmLabel: "Close", cancelLabel: "Keep going" })
    if (close) return
    draft = { ...draft!, path: () => path }
  }
}

const KINDS: { kind: Kind; title: string; text: string; icon: string }[] = [
  { kind: "play", title: "Play", text: "Start music on speakers.", icon: "play.circle.fill" },
  { kind: "toggle", title: "Play or pause", text: "Pause the speakers when they are playing, otherwise start the music.", icon: "playpause.circle.fill" },
  { kind: "magic", title: "Magic", text: "Turn chosen speakers on or off. They join music that already plays elsewhere.", icon: "wand.and.stars" },
  { kind: "pause", title: "Pause", text: "Pause speakers, or whatever is playing.", icon: "pause.circle.fill" },
  { kind: "join", title: "Add a speaker to a group", text: "The speaker plays along with the others.", icon: "plus.circle.fill" },
  { kind: "leave", title: "Remove a speaker from its group", text: "The speaker stops playing the group’s music.", icon: "minus.circle.fill" },
  { kind: "volume", title: "Change the volume", text: "Set it, or turn it up or down.", icon: "speaker.wave.2.fill" },
]

const TRIGGERS: { trigger: ShortcutTrigger; title: string; text: string; icon: string }[] = [
  { trigger: "nfc", title: "NFC tag", text: "When you hold your iPhone near an NFC tag.", icon: "wave.3.right.circle.fill" },
  { trigger: "time", title: "At a time of day", text: "Every day at a time you choose.", icon: "alarm.fill" },
  { trigger: "custom", title: "Custom", text: "You start it yourself: from the Home Screen, with Siri, the Action button or your own automation.", icon: "hand.tap.fill" },
]

const kindOf = (step: Step): Kind => (step.type === "play" ? step.action : step.type)

/** The step for `kind`, keeping the speakers and music chosen so far. */
function stepFor(kind: Kind, prev: Step): Step {
  if (kind === kindOf(prev)) return prev
  if (kind === "join" || kind === "leave" || kind === "volume") return prev.type === kind ? prev : newStep(kind)
  const speakers = prev.type === "play" ? prev.speakers : []
  const music = prev.type === "play" ? { scheduleId: prev.scheduleId, bySchedule: prev.bySchedule, schedule: prev.schedule } : {}
  if (kind === "magic") return magicStep(playStep({ speakers, ...music }))
  const where = prev.type === "play" && prev.action !== "magic" ? prev.where : "speakers"
  return playStep({ action: kind, speakers, ...music, where: kind === "play" && where === "allPlaying" ? "playing" : where })
}

/** A large tappable option with an icon, a title and a line of text. */
function BigChoice({ icon, title, text, selected, onTap }: { icon: string; title: string; text: string; selected: boolean; onTap: () => void }) {
  return (
    <Button action={onTap}>
      <HStack spacing={14} padding={{ vertical: 10 }}>
        <Image systemName={icon} font={30} foregroundStyle="systemGreen" frame={{ width: 40 }} />
        <VStack alignment="leading" spacing={3}>
          <Text font="headline" foregroundStyle="label">{title}</Text>
          <Text font="subheadline" foregroundStyle="secondaryLabel">{text}</Text>
        </VStack>
        <Spacer />
        <Image systemName={selected ? "checkmark.circle.fill" : "chevron.right"} foregroundStyle={selected ? "systemGreen" : "tertiaryLabel"} />
      </HStack>
    </Button>
  )
}

function Question({ text }: { text: string }) {
  return <Text font="title2" fontWeight="bold" foregroundStyle="label">{text}</Text>
}

/** What a speaker joins: whatever is playing, or the group of another speaker. */
function TargetPicker({ value, onChange }: { value: GroupTarget; onChange: (t: GroupTarget) => void }) {
  const s = useStore()
  return (
    <Picker
      title="Join"
      pickerStyle="menu"
      value={value.kind === "playing" ? "playing" : value.uuid}
      onChanged={(v: string) => onChange(v === "playing" ? { kind: "playing" } : { kind: "speaker", uuid: v })}
    >
      <Text tag="playing">Whatever is playing now</Text>
      {s.speakers.filter((x) => !x.invisible).map((sp) => (
        <Text key={sp.uuid} tag={sp.uuid}>{sp.name}</Text>
      ))}
    </Picker>
  )
}

function SpeakerPicker({ title, value, onChange }: { title: string; value: string; onChange: (uuid: string) => void }) {
  const s = useStore()
  return (
    <Picker title={title} pickerStyle="menu" value={value} onChanged={onChange}>
      <Text tag="">Choose…</Text>
      {s.speakers.filter((x) => !x.invisible).map((sp) => (
        <Text key={sp.uuid} tag={sp.uuid}>{sp.name}</Text>
      ))}
    </Picker>
  )
}

const defaultAmount = (mode: VolumeStep["mode"]) => (mode === "set" ? 20 : 5)

/** Slider for a volume (0–100) or an amount to change by (±50). */
function AmountRow({ label, mode, value, onChange }: { label?: string; mode: VolumeStep["mode"]; value: number; onChange: (v: number) => void }) {
  const text = mode === "change" && value > 0 ? `+${value}` : String(value)
  return (
    <VStack alignment="leading" spacing={2}>
      <HStack>
        {label ? <Text>{label}</Text> : null}
        <Spacer />
        <Text foregroundStyle="secondaryLabel">{text}</Text>
      </HStack>
      {mode === "set" ? (
        <Slider min={0} max={100} step={1} value={value} onChanged={(v: number) => onChange(Math.round(v))} />
      ) : (
        <Slider min={-50} max={50} step={1} value={value} onChanged={(v: number) => onChange(Math.round(v))} />
      )}
    </VStack>
  )
}

function whereHelp(st: PlayStep): string {
  if (st.where === "speakers") return st.action === "pause" ? "The speakers to pause." : "The first speaker leads the group. A number after a name is the volume it gets."
  if (st.where === "allPlaying") return st.action === "toggle" ? "Pauses every playing group. The next run starts those again." : "Pauses every playing group."
  return st.action === "pause"
    ? "The speaker or group that is playing at that moment."
    : "The speaker or group that is playing at that moment. If nothing plays, what was paused last."
}

/** Step 4: which speakers. */
function SpeakersPage({ head, step, onChange }: { head: VirtualNode; step: Step; onChange: (s: Step) => void }) {
  if (step.type === "join") {
    return (
      <>
        <Section header={head} footer={<Text>The speaker plays what you choose here: a speaker stands for the group it is in at that moment. “Whatever is playing now” looks at all speakers, no matter which app started the music.</Text>}>
          <SpeakerPicker title="Speaker" value={step.speaker} onChange={(speaker) => onChange({ ...step, speaker })} />
          <TargetPicker value={step.target} onChange={(target) => onChange({ ...step, target })} />
        </Section>
        <Section header={<Text>Volume</Text>}>
          <Toggle title="Set a volume" value={step.volume !== null} onChanged={(v: boolean) => onChange({ ...step, volume: v ? 20 : null })} />
          {step.volume !== null ? <AmountRow mode="set" value={step.volume} onChange={(volume) => onChange({ ...step, volume })} /> : null}
        </Section>
      </>
    )
  }
  if (step.type === "leave") {
    return (
      <Section header={head} footer={<Text>The speaker leaves its group and stops playing the group’s music.</Text>}>
        <SpeakerPicker title="Speaker" value={step.speaker} onChange={(speaker) => onChange({ ...step, speaker })} />
      </Section>
    )
  }
  if (step.type === "volume") {
    const members = step.speakers.map((m) => ({ uuid: m.uuid, volume: null }))
    const choose = (chosen: SpeakerVolume[]) => onChange({ ...step, speakers: chosen.map((m) => ({ uuid: m.uuid, value: step.speakers.find((x) => x.uuid === m.uuid)?.value ?? step.value })), wholeGroup: undefined })
    return (
      <>
        <Section header={head} footer={<Text>{step.where === "speakers" ? (step.wholeGroup ? "Applies to every speaker in the group of this speaker. Choosing speakers again changes only those." : "Changes only the chosen speakers, each by its own amount.") : step.where === "playing" ? "Every speaker of the group that is playing at that moment." : "Every speaker that is playing."}</Text>}>
          <Picker title="Target" pickerStyle="menu" value={step.where} onChanged={(v: string) => onChange({ ...step, where: v as PlayWhere, wholeGroup: undefined })}>
            <Text tag="speakers">Chosen speakers</Text>
            <Text tag="playing">Whatever is playing now</Text>
            <Text tag="allPlaying">All speakers that are playing</Text>
          </Picker>
        </Section>
        {step.where === "speakers" ? <SpeakerSections members={members} onChange={choose} volumes={false} /> : null}
      </>
    )
  }
  const choose = (speakers: SpeakerVolume[]) => onChange({ ...step, speakers })
  if (step.action === "magic") {
    return <SpeakerSections head={head} members={step.speakers} onChange={choose} />
  }
  return (
    <>
      <Section header={head} footer={<Text>{whereHelp(step)}</Text>}>
        <Picker title="Target" pickerStyle="menu" value={step.where} onChanged={(v: string) => onChange({ ...step, where: v as PlayWhere })}>
          <Text tag="speakers">Chosen speakers</Text>
          <Text tag="playing">Whatever is playing now</Text>
          {step.action === "play" ? null : <Text tag="allPlaying">All speakers that are playing</Text>}
        </Picker>
      </Section>
      {step.where === "speakers" ? <SpeakerSections members={step.speakers} onChange={choose} volumes={startsMusic(step)} /> : null}
      {step.action !== "play" && step.where === "speakers" ? (
        <Section
          header={<Text>When it pauses</Text>}
          footer={<Text>{step.wholeGroup === false ? "Only the chosen speakers go silent. One that plays in a group leaves it, and the others keep playing." : "If a chosen speaker plays in a group, every speaker of that group is paused."}</Text>}
        >
          <Toggle title="Pause the whole group" value={step.wholeGroup !== false} onChanged={(v: boolean) => onChange({ ...step, wholeGroup: v ? undefined : false })} />
        </Section>
      ) : null}
    </>
  )
}

function Option({ title, text, value, onChange }: { title: string; text: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <VStack alignment="leading" spacing={4}>
      <Toggle title={title} value={value} onChanged={onChange} />
      <Text font="caption" foregroundStyle="secondaryLabel">{text}</Text>
    </VStack>
  )
}

/** The step with this schedule as its music. */
function withSchedule(step: PlayStep, scheduleId: string): PlayStep {
  return { ...step, scheduleId, bySchedule: true, schedule: getState().schedules.find((x) => x.id === scheduleId)?.entries }
}

const SHOWN_IN_FLOW = 3

/** For play, toggle and magic: a schedule (which also says whether it shuffles and loops), and the options for experts. */
function MusicPage({ head, step, onChange, showAll }: { head: VirtualNode; step: PlayStep; onChange: (s: PlayStep) => void; showAll: () => void }) {
  const s = useStore()
  const chosen = s.schedules.find((x) => x.id === step.scheduleId)
  const select = (scheduleId: string) => onChange(withSchedule(step, scheduleId))
  const magic = step.action === "magic"
  const sorted = byUse(s.schedules)
  const top = sorted.slice(0, SHOWN_IN_FLOW)
  // A schedule chosen under “Show all” stays visible here.
  const shown = chosen && !top.includes(chosen) ? [...top, chosen] : top
  const create = (
    <Button
      title="Create a new schedule"
      systemImage="plus.circle"
      action={async () => {
        const created = await editSchedule()
        if (created) select(created.id)
      }}
    />
  )
  return (
    <>
      {s.schedules.length ? (
        <Section
          header={
            <VStack alignment="leading" spacing={6}>
              {head}
              <Text font="subheadline" foregroundStyle="secondaryLabel" textCase={null}>Use a schedule you set up before</Text>
            </VStack>
          }
          footer={<Text>A schedule says what plays, all day or by time of day, and whether it shuffles and loops. It is shared with the other shortcuts that use it: changing it later changes all of them.</Text>}
        >
          {shown.map((x) => (
            <Button key={x.id} action={() => select(x.id)}>
              <ScheduleSummary schedule={x} checked={x.id === chosen?.id} />
            </Button>
          ))}
          {sorted.length > SHOWN_IN_FLOW ? <Button title={`Show all (${sorted.length})`} systemImage="list.bullet" action={showAll} /> : null}
          {chosen ? <Button title={`Edit “${chosen.name}”`} systemImage="slider.horizontal.3" action={() => editSchedule(chosen).then((saved) => saved && select(saved.id))} /> : null}
        </Section>
      ) : null}

      <Section header={s.schedules.length ? <Text>Or create a new one</Text> : head}>{create}</Section>

      <Section>
        <DisclosureGroup title="Advanced options">
          {magic ? null : (
            <Option
              title="Continue current music if there is any"
              text="Music the speakers still have loaded, for example paused earlier, resumes instead. The schedule only starts when there is nothing to resume, and may then be left out."
              value={step.keepCurrent}
              onChange={(keepCurrent) => onChange({ ...step, keepCurrent })}
            />
          )}
          {!magic && step.where === "speakers" ? (
            <Option title="Pause other speakers" text="Every speaker that is not chosen is paused and taken out of the group." value={step.pauseOthers} onChange={(pauseOthers) => onChange({ ...step, pauseOthers })} />
          ) : null}
          {magic ? (
            <Option
              title="Join music playing elsewhere"
              text="If another speaker is already playing, the chosen speakers join it. Off: they start the schedule on their own."
              value={step.join !== false}
              onChange={(join) => onChange({ ...step, join })}
            />
          ) : null}
          {magic ? (
            <Option
              title="Pause the whole group"
              text="When it stops, speakers you did not choose stop too if they are grouped with a chosen one."
              value={step.wholeGroup !== false}
              onChange={(v) => onChange({ ...step, wholeGroup: v ? undefined : false })}
            />
          ) : null}
        </DisclosureGroup>
      </Section>

      {magic ? (
        <Section header={<Text>What Magic does</Text>}>
          {magicRules(step).map((rule) => (
            <VStack key={rule.when} alignment="leading" spacing={2}>
              <Text font="subheadline" fontWeight="semibold">{rule.when}</Text>
              <Text font="caption" foregroundStyle="secondaryLabel">{rule.then}</Text>
            </VStack>
          ))}
        </Section>
      ) : null}
    </>
  )
}

/** For volume: set or change, and by how much. */
function VolumePage({ head, step, onChange }: { head: VirtualNode; step: VolumeStep; onChange: (s: VolumeStep) => void }) {
  const perSpeaker = step.where === "speakers" && !step.wholeGroup
  return (
    <Section header={head} footer={<Text>{step.mode === "set" ? "Sets 0–100, the same scale as the Sonos app." : "Adds or subtracts this amount, limited to 0–100."}</Text>}>
      <Picker
        title="Mode"
        pickerStyle="segmented"
        value={step.mode}
        onChanged={(v: string) => {
          const mode = v as VolumeStep["mode"]
          onChange({ ...step, mode, value: defaultAmount(mode), speakers: step.speakers.map((m) => ({ ...m, value: defaultAmount(mode) })) })
        }}
      >
        <Text tag="change">Change by</Text>
        <Text tag="set">Set to</Text>
      </Picker>
      {perSpeaker ? (
        step.speakers.map((m) => (
          <AmountRow
            key={m.uuid}
            label={speakerName(m.uuid)}
            mode={step.mode}
            value={m.value}
            onChange={(value) => onChange({ ...step, speakers: step.speakers.map((x) => (x.uuid === m.uuid ? { ...x, value } : x)) })}
          />
        ))
      ) : (
        <AmountRow mode={step.mode} value={step.value} onChange={(value) => onChange({ ...step, value, speakers: step.speakers.map((m) => ({ ...m, value })) })} />
      )}
    </Section>
  )
}

/** The config, and for a new shortcut the link and how to set it up. An existing shortcut keeps its trigger. */
function FinishPage({ step, id, mode, trigger, show }: { step: Step; id: string; mode: Mode; trigger: ShortcutTrigger; show: (text: string) => void }) {
  const config = shortcutConfig(step, id, mode === "new" ? trigger : undefined)
  const configText = <Text font="caption" foregroundStyle="secondaryLabel" textSelection>{config}</Text>
  const copyButton = <Button title="Copy config" systemImage="doc.on.doc" action={async () => { await copy(config); show("Copied") }} />
  return (
    <>
      <Section header={<Text>Your shortcut</Text>}>
        <HStack alignment="top">
          <Image systemName="checkmark.seal.fill" foregroundStyle="systemGreen" frame={{ width: 28 }} />
          <Text font="subheadline">{describeStep(step)}</Text>
          <Spacer />
        </HStack>
      </Section>
      {mode === "new" ? (
        <>
          <Section footer={<Text>Copies the config and opens the shortcut. Then follow the steps below.</Text>}>
            <Button
              action={async () => {
                await copy(config)
                Safari.openURL(SHORTCUT_URLS[trigger])
              }}
              buttonStyle="borderedProminent"
              tint="systemGreen"
              controlSize="large"
            >
              <HStack spacing={10} frame={{ maxWidth: "infinity" }} padding={{ vertical: 6 }}>
                <Spacer />
                <Image systemName="plus.app.fill" font="title2" />
                <Text font="title3" fontWeight="semibold">Create shortcut</Text>
                <Spacer />
              </HStack>
            </Button>
          </Section>
          <ShortcutTutorial trigger={trigger} />
          <Section footer={<Text>If the clipboard was overwritten in between, copy the config again.</Text>}>
            <DisclosureGroup title="Show config">{configText}</DisclosureGroup>
            {copyButton}
          </Section>
        </>
      ) : (
        <Section
          header={<Text>Config</Text>}
          footer={<Text>In the Shortcuts app tap ⋯ on your shortcut, replace the config text in it with this one and tap Done. Run it once with the play button so iOS asks for permission.</Text>}
        >
          {configText}
          {copyButton}
          <Button title="Open Shortcuts" systemImage="arrow.up.forward.app" action={() => Safari.openURL("shortcuts://")} />
        </Section>
      )}
    </>
  )
}

/** What is missing on `page`, or null. */
function pageProblem(page: Page, step: Step): string | null {
  if (page === "speakers") {
    if ((step.type === "play" || step.type === "volume") && step.where === "speakers" && step.speakers.length === 0) return "Choose at least one speaker."
    if ((step.type === "join" || step.type === "leave") && !step.speaker) return "Choose a speaker."
  }
  if (page === "music" && step.type === "play") {
    const scheduled = getState().schedules.some((x) => x.id === step.scheduleId)
    if (!scheduled && (step.action === "magic" || !step.keepCurrent)) return "Choose a schedule or create one."
  }
  return null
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
      <Section header={<Text>Config</Text>} footer={<Text>In Shortcuts add Scripting › Run Intent Script, choose this script and paste the config into Texts. Then add Get Dictionary from Input to read the answer. Settings → Help has an example.</Text>}>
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

const FORM_PAGES: Page[] = ["speakers", "music", "volume"]

/** The screens of the flow for these choices; the first one is the root of the stack. */
function flow(mode: Mode, step: Step): Page[] {
  const extra: Page[] = step.type === "play" && startsMusic(step) ? ["music"] : step.type === "volume" ? ["volume"] : []
  return ["mode", ...(mode === "new" ? ["trigger" as const] : []), "action", "speakers", ...extra, "finish"]
}

function ShortcutWizard({ draft, onDraft }: { draft?: Draft; onDraft: (d: Draft) => void }) {
  const dismiss = Navigation.useDismiss()
  const { toast, show } = useToast()
  const path = useObservable<string[]>(draft?.path() ?? [])
  const [mode, setMode] = useState<Mode>(draft?.mode ?? "new")
  const [shortcutId] = useState(() => draft?.shortcutId ?? shortId())
  const [trigger, setTrigger] = useState<ShortcutTrigger | undefined>(draft?.trigger)
  const [kind, setKind] = useState<Kind | undefined>(draft?.kind)
  const [step, setStep] = useState<Step>(draft?.step ?? playStep())
  onDraft({ mode, shortcutId, trigger, kind, step, path: () => path.value })

  /** Pushes the screen after `from`. A choice made in the same tap is passed in, since the state is not updated yet. */
  function forward(from: Page, m = mode, st = step) {
    const pages = flow(m, st)
    path.setValue(pages.slice(1, pages.indexOf(from) + 2))
  }

  function next(from: Page) {
    const problem = pageProblem(from, step)
    if (problem) return void Dialog.alert({ title: "Not complete yet", message: problem })
    forward(from)
  }

  function screen(page: Page) {
    const pages = flow(mode, step)
    let content
    if (page === "mode") {
      content = (
        <Section
          header={<Question text="Would you like to create a new shortcut or configure an existing one?" />}
          footer={
            <Button buttonStyle="borderless" action={() => presentSheet(<StatusShortcut />)} padding={{ top: 24 }}>
              <Text font="footnote">Advanced: status info for if-then Shortcuts</Text>
            </Button>
          }
        >
          <BigChoice icon="plus.app.fill" title="Create a new shortcut" text="You get a ready-made shortcut to add, and pictures that show each step." selected={false} onTap={() => { setMode("new"); forward("mode", "new") }} />
          <BigChoice icon="slider.horizontal.3" title="Configure an existing shortcut" text="You already added a Sonos Scenarios shortcut and want it to do something else. You get the config to paste." selected={false} onTap={() => { setMode("existing"); forward("mode", "existing") }} />
        </Section>
      )
    } else if (page === "trigger") {
      content = (
        <Section header={<Question text="When should the shortcut run?" />}>
          {TRIGGERS.map((t) => <BigChoice key={t.trigger} icon={t.icon} title={t.title} text={t.text} selected={trigger === t.trigger} onTap={() => { setTrigger(t.trigger); forward("trigger") }} />)}
        </Section>
      )
    } else if (page === "action") {
      content = (
        <Section header={<Question text="What should happen?" />}>
          {KINDS.map((k) => (
            <BigChoice
              key={k.kind}
              icon={k.icon}
              title={k.title}
              text={k.text}
              selected={kind === k.kind}
              onTap={() => {
                const chosen = stepFor(k.kind, step)
                setKind(k.kind)
                setStep(chosen)
                forward("action", mode, chosen)
              }}
            />
          ))}
        </Section>
      )
    } else if (page === "speakers") {
      content = <SpeakersPage head={<Question text="Which speakers?" />} step={step} onChange={setStep} />
    } else if (page === "music" && step.type === "play") {
      content = <MusicPage head={<Question text="What music?" />} step={step} onChange={setStep} showAll={() => path.setValue([...path.value, "schedules"])} />
    } else if (page === "schedules" && step.type === "play") {
      content = (
        <Section>
          {byUse(getState().schedules).map((x) => (
            <Button
              key={x.id}
              action={() => {
                setStep(withSchedule(step, x.id))
                path.setValue(path.value.slice(0, -1))
              }}
            >
              <ScheduleSummary schedule={x} checked={x.id === step.scheduleId} />
            </Button>
          ))}
        </Section>
      )
    } else if (page === "volume" && step.type === "volume") {
      content = <VolumePage head={<Question text="How loud?" />} step={step} onChange={setStep} />
    } else {
      content = <FinishPage step={step} id={shortcutId} mode={mode} trigger={trigger ?? "custom"} show={show} />
    }
    const form = FORM_PAGES.includes(page)
    return (
      <List
        navigationTitle={page === "schedules" ? "All schedules" : `Step ${pages.indexOf(page) + 1} of ${pages.length}`}
        navigationBarTitleDisplayMode="inline"
        toast={toast}
        toolbar={
          page === "mode"
            ? { cancellationAction: <Button title="Cancel" action={() => dismiss()} /> }
            : page === "finish"
              ? { confirmationAction: <Button title="Done" action={() => dismiss("done")} /> }
              : form
                ? { confirmationAction: <Button title="Next" action={() => next(page)} /> }
                : undefined
        }
        navigationDestination={page === "mode" ? <NavigationDestination>{(p: string) => screen(p as Page)}</NavigationDestination> : undefined}
      >
        {content}
        {form ? (
          <Section>
            <Button action={() => next(page)} buttonStyle="borderedProminent" tint="systemGreen" controlSize="large">
              <HStack frame={{ maxWidth: "infinity" }}>
                <Spacer />
                <Text font="headline">Next</Text>
                <Spacer />
              </HStack>
            </Button>
          </Section>
        ) : null}
      </List>
    )
  }

  return <NavigationStack path={path}>{screen("mode")}</NavigationStack>
}
