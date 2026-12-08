import { Button, HStack, Image, List, Navigation, Picker, Section, Slider, Spacer, Text, Toggle, VStack, useState } from "scripting"
import { describeStep, describeWhere, hourLabel, magicRules } from "../lib/scenario"
import { magicStep, startsMusic } from "../lib/steps"
import { speakerName, useStore } from "../lib/store"
import { GroupTarget, MediaRef, PlayAction, PlayStep, PlayWhere, ScheduleEntry, Step, VolumeStep } from "../lib/types"
import { Cover, KIND_LABEL, presentSheet } from "./common"
import { pickMedia } from "./ScenariosTab"
import { selectSpeakers } from "./SpeakerSelect"

export const STEP_LABEL: Record<Step["type"], string> = {
  play: "Play",
  join: "Add speaker to a group",
  leave: "Remove speaker from its group",
  volume: "Set or change volume",
}

export const STEP_ICON: Record<Step["type"], string> = {
  play: "playpause.circle.fill",
  join: "plus.circle.fill",
  leave: "minus.circle.fill",
  volume: "speaker.wave.2.fill",
}

const ACTION_LABEL: Record<PlayAction, string> = { play: "Play", pause: "Pause", toggle: "Toggle", magic: "Magic" }
const ACTION_ICON: Record<PlayAction, string> = { play: "play.circle.fill", pause: "pause.circle.fill", toggle: "playpause.circle.fill", magic: "wand.and.stars" }

export const stepIcon = (step: Step) => (step.type === "play" ? ACTION_ICON[step.action] : STEP_ICON[step.type])

/** Edits one step in a sheet. `canPlay` is false when another step already starts music. Resolves undefined when cancelled. */
export function editStep(step: Step, canPlay: boolean): Promise<Step | undefined> {
  return presentSheet<Step>(<StepEditor initial={step} canPlay={canPlay} />)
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

function VolumeForm({ step: st, onChange }: { step: VolumeStep; onChange: (s: VolumeStep) => void }) {
  const perSpeaker = st.where === "speakers" && !st.wholeGroup

  async function choose() {
    const chosen = await selectSpeakers(st.speakers.map((m) => ({ uuid: m.uuid, volume: null })), { volumes: false })
    if (!chosen) return
    const speakers = chosen.map((m) => ({ uuid: m.uuid, value: st.speakers.find((x) => x.uuid === m.uuid)?.value ?? st.value }))
    onChange({ ...st, speakers, wholeGroup: undefined })
  }

  return (
    <>
      <Section
        header={<Text>Where</Text>}
        footer={<Text>{st.where === "speakers" ? (st.wholeGroup ? "Applies to every speaker in the group of this speaker. Choosing speakers again changes only those." : "Changes only the chosen speakers.") : st.where === "playing" ? "Every speaker of the group that is playing at that moment." : "Every speaker that is playing."}</Text>}
      >
        <Picker title="Target" pickerStyle="menu" value={st.where} onChanged={(v: string) => onChange({ ...st, where: v as PlayWhere, wholeGroup: undefined })}>
          <Text tag="speakers">Chosen speakers</Text>
          <Text tag="playing">Whatever is playing now</Text>
          <Text tag="allPlaying">All speakers that are playing</Text>
        </Picker>
        {st.where !== "speakers" ? null : (
          <Button action={choose}>
            <HStack>
              <Text foregroundStyle="label">Speakers</Text>
              <Spacer />
              <Text foregroundStyle="secondaryLabel" lineLimit={2} multilineTextAlignment="trailing">
                {st.speakers.length ? `${st.wholeGroup ? "Group of " : ""}${st.speakers.map((m) => speakerName(m.uuid)).join(", ")}` : "no speakers"}
              </Text>
              <Image systemName="chevron.right" foregroundStyle="tertiaryLabel" />
            </HStack>
          </Button>
        )}
      </Section>
      <Section header={<Text>Volume</Text>} footer={<Text>{st.mode === "set" ? "Sets 0–100, the same scale as the Sonos app." : "Adds or subtracts this amount, limited to 0–100."}</Text>}>
        <Picker
          title="Mode"
          pickerStyle="segmented"
          value={st.mode}
          onChanged={(v: string) => {
            const mode = v as VolumeStep["mode"]
            onChange({ ...st, mode, value: defaultAmount(mode), speakers: st.speakers.map((m) => ({ ...m, value: defaultAmount(mode) })) })
          }}
        >
          <Text tag="change">Change by</Text>
          <Text tag="set">Set to</Text>
        </Picker>
        {perSpeaker ? (
          st.speakers.map((m) => (
            <AmountRow
              key={m.uuid}
              label={speakerName(m.uuid)}
              mode={st.mode}
              value={m.value}
              onChange={(value) => onChange({ ...st, speakers: st.speakers.map((x) => (x.uuid === m.uuid ? { ...x, value } : x)) })}
            />
          ))
        ) : (
          <AmountRow mode={st.mode} value={st.value} onChange={(value) => onChange({ ...st, value, speakers: st.speakers.map((m) => ({ ...m, value })) })} />
        )}
      </Section>
    </>
  )
}

function MediaLine({ media, empty }: { media?: MediaRef; empty: string }) {
  if (!media) return <Text foregroundStyle="secondaryLabel">{empty}</Text>
  return (
    <HStack>
      <Cover url={media.imageUrl} size={48} />
      <VStack alignment="leading">
        <Text foregroundStyle="label">{media.name}</Text>
        <Text font="caption" foregroundStyle="secondaryLabel">{KIND_LABEL[media.kind]}</Text>
      </VStack>
      <Spacer />
    </HStack>
  )
}

const HOURS = Array.from({ length: 24 }, (_, i) => i)
const NEW_ENTRY_HOURS = [6, 11, 14, 18, 22]

/** One entry per start time: the hour, the item and how it plays. Swipe to delete. */
function ScheduleRows({ step, onChange }: { step: PlayStep; onChange: (e: ScheduleEntry[]) => void }) {
  const entries = step.schedule ?? []
  const set = (i: number, patch: Partial<ScheduleEntry>) => onChange(entries.map((e, j) => (j === i ? { ...e, ...patch } : e)))
  const pick = async (i: number) => {
    const media = await pickMedia()
    if (media) set(i, { media })
  }
  const add = () => {
    const free = [...NEW_ENTRY_HOURS, ...HOURS].find((h) => !entries.some((e) => e.from === h))
    if (free !== undefined) onChange([...entries, { from: free }])
  }
  return (
    <>
      {entries.map((entry, i) => (
        <VStack
          key={String(i)}
          alignment="leading"
          trailingSwipeActions={{ actions: [<Button title="Delete" systemImage="trash" role="destructive" action={() => onChange(entries.filter((_, j) => j !== i))} />] }}
        >
          <Picker title="From" pickerStyle="menu" value={String(entry.from)} onChanged={(v: string) => set(i, { from: Number(v) })}>
            {HOURS.map((h) => <Text key={String(h)} tag={String(h)}>{hourLabel(h)}</Text>)}
          </Picker>
          <Button action={() => pick(i)} buttonStyle="plain">
            <MediaLine media={entry.media} empty="Tap to choose music" />
          </Button>
          <Toggle title="Shuffle" value={entry.shuffle ?? step.shuffle} onChanged={(v: boolean) => set(i, { shuffle: v })} />
          <Toggle title="Loop" value={entry.loop ?? step.loop} onChanged={(v: boolean) => set(i, { loop: v })} />
        </VStack>
      ))}
      <Button title="Add time" systemImage="plus" action={add} />
    </>
  )
}

/** Everything of a magic step below the action picker. */
function MagicForm({ step: st, onChange }: { step: PlayStep; onChange: (s: PlayStep) => void }) {
  return (
    <>
      <Section header={<Text>What it does</Text>} footer={<Text>In short: if all chosen speakers are playing, they stop. In every other case, all of them start playing.</Text>}>
        {magicRules(st).map((rule) => (
          <VStack key={rule.when} alignment="leading" spacing={2}>
            <Text font="subheadline" fontWeight="semibold">{rule.when}</Text>
            <Text font="caption" foregroundStyle="secondaryLabel">{rule.then}</Text>
          </VStack>
        ))}
      </Section>
      <Section header={<Text>Speakers</Text>} footer={<Text>The first speaker leads a newly started group. A speaker’s volume is set when it starts or joins.</Text>}>
        <Button
          action={async () => {
            const chosen = await selectSpeakers(st.speakers)
            if (chosen) onChange({ ...st, speakers: chosen })
          }}
        >
          <HStack>
            <Text foregroundStyle="label">Speakers</Text>
            <Spacer />
            <Text foregroundStyle="secondaryLabel" lineLimit={2} multilineTextAlignment="trailing">{describeWhere(st)}</Text>
            <Image systemName="chevron.right" foregroundStyle="tertiaryLabel" />
          </HStack>
        </Button>
      </Section>
      <Section
        header={<Text>Music</Text>}
        footer={<Text>{st.bySchedule ? "Each item applies from its time until the next one. Before the first time of the day, the latest one applies." : "Always this playlist, album or song."} A Shortcut can pass a Spotify link as “playNow” to start that in any case.</Text>}
      >
        <Picker
          title="Music"
          pickerStyle="segmented"
          value={st.bySchedule ? "schedule" : "item"}
          onChanged={(v: string) => onChange({ ...st, bySchedule: v === "schedule", schedule: st.schedule?.length ? st.schedule : [{ from: NEW_ENTRY_HOURS[0], media: st.media }] })}
        >
          <Text tag="item">Always the same</Text>
          <Text tag="schedule">By time of day</Text>
        </Picker>
        {st.bySchedule ? (
          <ScheduleRows step={st} onChange={(schedule) => onChange({ ...st, schedule })} />
        ) : (
          <>
            <MediaLine media={st.media} empty="Nothing chosen" />
            <Button
              title={st.media ? "Change item" : "Choose item"}
              systemImage="music.note.list"
              action={async () => {
                const media = await pickMedia()
                if (media) onChange({ ...st, media })
              }}
            />
            <Toggle title="Shuffle" value={st.shuffle} onChanged={(v: boolean) => onChange({ ...st, shuffle: v })} />
            <Toggle title="Loop" value={st.loop} onChanged={(v: boolean) => onChange({ ...st, loop: v })} />
          </>
        )}
        <VStack alignment="leading" spacing={6}>
          <Toggle title="Join music playing elsewhere" value={st.join !== false} onChanged={(v: boolean) => onChange({ ...st, join: v })} />
          <Text font="caption" foregroundStyle="secondaryLabel">
            {st.join !== false
              ? "On: if another speaker is already playing, the chosen speakers join it and play what it plays. The music above is then ignored. It only starts when nothing is playing anywhere."
              : "Off: music on other speakers is ignored and left alone. If no chosen speaker is playing, they start the music above."}
          </Text>
          <Text font="caption" foregroundStyle="secondaryLabel">If one of the chosen speakers is already playing, the others always join it, and the music above is not used.</Text>
        </VStack>
      </Section>
      <Section
        header={<Text>When it stops</Text>}
        footer={<Text>{st.wholeGroup === false ? "Off: only the chosen speakers stop. Other speakers in their group keep playing." : "On: speakers you did not choose stop too, if they are grouped with a chosen one."}</Text>}
      >
        <Toggle title="Pause the whole group" value={st.wholeGroup !== false} onChanged={(v: boolean) => onChange({ ...st, wholeGroup: v ? undefined : false })} />
      </Section>
    </>
  )
}

function whereHelp(st: PlayStep): string {
  if (st.where === "speakers") return st.action === "pause" ? "The speakers to pause." : "The first speaker leads the group."
  if (st.where === "allPlaying") return st.action === "toggle" ? "Pauses every playing group. The next run starts those again." : "Pauses every playing group."
  return st.action === "pause"
    ? "The speaker or group that is playing at that moment."
    : "The speaker or group that is playing at that moment. If nothing plays, what was paused last."
}

function StepEditor({ initial, canPlay }: { initial: Step; canPlay: boolean }) {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const [step, setStep] = useState<Step>(initial)

  function save() {
    if (step.type === "play") {
      if (step.where === "speakers" && step.speakers.length === 0) return void Dialog.alert({ title: "Incomplete", message: "Choose at least one speaker." })
      if (step.action === "magic" && step.bySchedule) {
        const entries = step.schedule ?? []
        if (!entries.length || entries.some((e) => !e.media)) return void Dialog.alert({ title: "Incomplete", message: "Choose music for every time." })
        if (new Set(entries.map((e) => e.from)).size < entries.length) return void Dialog.alert({ title: "Same time twice", message: "Give every entry its own start time." })
      } else if (startsMusic(step) && !step.keepCurrent && !step.media) return void Dialog.alert({ title: "Incomplete", message: "Choose something to play." })
    }
    if (step.type === "volume" && step.where === "speakers" && step.speakers.length === 0) {
      return void Dialog.alert({ title: "Incomplete", message: "Choose at least one speaker." })
    }
    if ((step.type === "join" || step.type === "leave") && !step.speaker) {
      return void Dialog.alert({ title: "Incomplete", message: "Choose a speaker." })
    }
    dismiss(step)
  }

  async function changeMedia(current: PlayStep) {
    const picked: MediaRef | undefined = await pickMedia()
    if (picked) setStep({ ...current, media: picked })
  }

  let form
  if (step.type === "play") {
    const st = step
    const actions: PlayAction[] = canPlay ? ["play", "pause", "toggle", "magic"] : ["pause"]
    const changeAction = (action: PlayAction) => {
      if (action === "magic") return setStep(magicStep(st))
      const where = action === "play" && st.where === "allPlaying" ? "playing" : st.where
      setStep({ ...st, action, where, wholeGroup: st.action === "magic" ? undefined : st.wholeGroup, bySchedule: false })
    }
    const actionSection = (
      <Section
        footer={<Text>{!canPlay ? "Another step already plays, so this one can only pause." : st.action === "magic" ? "Turns the chosen speakers on or off, whatever the situation." : st.action === "toggle" ? "Pauses when the target is playing, otherwise starts it." : st.action === "play" ? "Always starts playing." : "Always pauses."}</Text>}
      >
        <Picker title="Action" pickerStyle="segmented" value={st.action} onChanged={(v: string) => changeAction(v as PlayAction)}>
          {actions.map((a) => <Text key={a} tag={a}>{ACTION_LABEL[a]}</Text>)}
        </Picker>
      </Section>
    )
    form = st.action === "magic" ? (
      <>
        {actionSection}
        <MagicForm step={st} onChange={setStep} />
      </>
    ) : (
      <>
        {actionSection}
        <Section header={<Text>Where</Text>} footer={<Text>{whereHelp(st)}</Text>}>
          <Picker title="Target" pickerStyle="menu" value={st.where} onChanged={(v: string) => setStep({ ...st, where: v as PlayWhere })}>
            <Text tag="speakers">Chosen speakers</Text>
            <Text tag="playing">Whatever is playing now</Text>
            {st.action === "play" ? null : <Text tag="allPlaying">All speakers that are playing</Text>}
          </Picker>
          {st.where !== "speakers" ? null : (
            <Button
              action={async () => {
                const chosen = await selectSpeakers(st.speakers)
                if (chosen) setStep({ ...st, speakers: chosen })
              }}
            >
              <HStack>
                <Text foregroundStyle="label">Speakers</Text>
                <Spacer />
                <Text foregroundStyle="secondaryLabel" lineLimit={2} multilineTextAlignment="trailing">{describeWhere(st)}</Text>
                <Image systemName="chevron.right" foregroundStyle="tertiaryLabel" />
              </HStack>
            </Button>
          )}
        </Section>
        {startsMusic(st) ? (
          <Section
            header={<Text>What</Text>}
            footer={<Text>{st.keepCurrent ? "Continues what the speakers have. The item is only played when there is nothing to continue." : "Switches to this item, whatever played before. A song is played within the current queue, which continues afterwards."}</Text>}
          >
            <Picker title="Music" pickerStyle="segmented" value={st.keepCurrent ? "current" : "item"} onChanged={(v: string) => setStep({ ...st, keepCurrent: v === "current" })}>
              <Text tag="item">Play an item</Text>
              <Text tag="current">Continue current</Text>
            </Picker>
            {st.media ? (
              <HStack>
                <Cover url={st.media.imageUrl} size={48} />
                <VStack alignment="leading">
                  <Text>{st.media.name}</Text>
                  <Text font="caption" foregroundStyle="secondaryLabel">{KIND_LABEL[st.media.kind]}</Text>
                </VStack>
              </HStack>
            ) : (
              <Text foregroundStyle="secondaryLabel">{st.keepCurrent ? "No item for when there is nothing to continue" : "Nothing chosen"}</Text>
            )}
            <Button title={st.media ? "Change item" : "Choose item"} systemImage="music.note.list" action={() => changeMedia(st)} />
            {st.media && st.keepCurrent ? <Button title="Remove item" systemImage="xmark.circle" role="destructive" action={() => setStep({ ...st, media: undefined })} /> : null}
            {st.media ? <Toggle title="Shuffle" value={st.shuffle} onChanged={(v: boolean) => setStep({ ...st, shuffle: v })} /> : null}
            {st.media ? <Toggle title="Loop" value={st.loop} onChanged={(v: boolean) => setStep({ ...st, loop: v })} /> : null}
          </Section>
        ) : null}
        {startsMusic(st) && st.where === "speakers" ? (
          <Section
            header={<Text>When it starts</Text>}
            footer={<Text>{st.pauseOthers ? "Every speaker that is not selected is paused and taken out of the group." : "Speakers that are not selected are not paused."}</Text>}
          >
            <Toggle title="Pause other speakers" value={st.pauseOthers} onChanged={(v: boolean) => setStep({ ...st, pauseOthers: v })} />
          </Section>
        ) : null}
        {st.action !== "play" && st.where === "speakers" ? (
          <Section
            header={<Text>When it pauses</Text>}
            footer={<Text>{st.wholeGroup === false ? "Only the selected speakers go silent. One that plays in a group leaves it, and the others keep playing." : "If a selected speaker plays in a group, every speaker of that group is paused."}</Text>}
          >
            <Toggle title="Pause the whole group" value={st.wholeGroup !== false} onChanged={(v: boolean) => setStep({ ...st, wholeGroup: v ? undefined : false })} />
          </Section>
        ) : null}
      </>
    )
  } else if (step.type === "join") {
    const st = step
    form = (
      <>
        <Section footer={<Text>The speaker plays what you choose here: a speaker stands for the group it is in at that moment. With “Whatever is playing now” the app looks at all speakers, no matter which app started the music.</Text>}>
          <SpeakerPicker title="Speaker" value={st.speaker} onChange={(v) => setStep({ ...st, speaker: v })} />
          <TargetPicker value={st.target} onChange={(t) => setStep({ ...st, target: t })} />
        </Section>
        <Section header={<Text>Volume</Text>}>
          <Toggle
            title="Set a volume"
            value={st.volume !== null}
            onChanged={(v: boolean) => setStep({ ...st, volume: v ? 20 : null })}
          />
          {st.volume !== null ? (
            <HStack spacing={10}>
              <Text>{String(st.volume)}</Text>
              <Slider min={0} max={100} step={1} value={st.volume} onChanged={(v: number) => setStep({ ...st, volume: Math.round(v) })} />
            </HStack>
          ) : null}
        </Section>
      </>
    )
  } else if (step.type === "leave") {
    const st = step
    form = (
      <Section footer={<Text>The speaker leaves its group and stops playing the group’s music.</Text>}>
        <SpeakerPicker title="Speaker" value={st.speaker} onChange={(v) => setStep({ ...st, speaker: v })} />
      </Section>
    )
  } else {
    form = <VolumeForm step={step} onChange={setStep} />
  }

  return (
    <List
      navigationTitle={STEP_LABEL[step.type]}
      navigationBarTitleDisplayMode="inline"
      toolbar={{
        cancellationAction: <Button title="Cancel" action={() => dismiss()} />,
        confirmationAction: <Button title="Done" action={save} />,
      }}
    >
      {form}
      <Section>
        <HStack>
          <Image systemName="text.alignleft" foregroundStyle="secondaryLabel" />
          <Text font="caption" foregroundStyle="secondaryLabel">{describeStep(step)}</Text>
          <Spacer />
        </HStack>
      </Section>
    </List>
  )
}
