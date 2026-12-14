import { Button, HStack, Image, List, Navigation, Picker, Section, Slider, Spacer, Text, Toggle, VStack, useState } from "scripting"
import { describeStep, describeWhere, magicRules } from "../lib/scenario"
import { entryMedia, magicStep, startsMusic, withEntryMedia } from "../lib/steps"
import { speakerName, useStore } from "../lib/store"
import { GroupTarget, PlayAction, PlayStep, PlayWhere, Step, VolumeStep } from "../lib/types"
import { MediaLine, presentSheet } from "./common"
import { pickMediaList } from "./ScenariosTab"
import { SCHEDULE_HELP, ScheduleChoice, ScheduleRows, entriesProblem } from "./Schedules"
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

/** What to start, the same for play, toggle and magic: one or more items (random), or music by time of day (own or global schedule). */
function MusicSource({ step: st, onChange }: { step: PlayStep; onChange: (s: PlayStep) => void }) {
  const entries = st.schedule ?? []
  const items = entryMedia(st)
  // With "continue current" the item is optional, and without one there is nothing to set.
  const options = st.action === "magic" || items.length > 0
  const choose = async () => {
    const chosen = await pickMediaList(items, { allowEmpty: st.keepCurrent })
    if (chosen) onChange(withEntryMedia(st, chosen))
  }
  const removeItem = (uri: string) => {
    onChange(withEntryMedia(st, items.filter((m) => m.uri !== uri)))
  }
  return (
    <>
      <Picker
        title="Source"
        pickerStyle="menu"
        value={st.bySchedule ? "time" : "item"}
        onChanged={(v: string) => onChange({ ...st, bySchedule: v === "time", scheduleId: undefined, schedule: v === "time" ? entries : st.schedule })}
      >
        <Text tag="item">Specific item</Text>
        <Text tag="time">By time of day</Text>
      </Picker>
      {!st.bySchedule ? (
        <>
          {items.length === 0 ? (
            <>
              <MediaLine empty={st.keepCurrent ? "No item for when there is nothing to continue" : "Nothing chosen"} />
              <Button title="Choose music" systemImage="music.note.list" action={choose} />
            </>
          ) : (
            <>
              {items.map((m) => (
                <HStack key={m.uri} spacing={8}>
                  <Button action={choose} buttonStyle="plain">
                    <MediaLine media={m} empty="" />
                  </Button>
                  {items.length > 1 || st.keepCurrent ? (
                    <Button action={() => removeItem(m.uri)} buttonStyle="borderless">
                      <Image systemName="minus.circle.fill" foregroundStyle="systemRed" font={22} />
                    </Button>
                  ) : null}
                </HStack>
              ))}
              <Button title={items.length > 1 ? "Add or change music" : "Add another (random)"} systemImage="plus.circle" action={choose} />
              {items.length > 1 ? <Text font="caption" foregroundStyle="secondaryLabel">One of these is picked at random.</Text> : null}
            </>
          )}
          {options ? <Toggle title="Shuffle" value={st.shuffle} onChanged={(v: boolean) => onChange({ ...st, shuffle: v })} /> : null}
          {options ? <Toggle title="Loop" value={st.loop} onChanged={(v: boolean) => onChange({ ...st, loop: v })} /> : null}
        </>
      ) : st.scheduleId !== undefined ? (
        <>
          <ScheduleChoice step={st} onChange={onChange} />
          <Button title="Use own times instead" systemImage="arrow.uturn.backward" action={() => onChange({ ...st, scheduleId: undefined, schedule: [] })} />
        </>
      ) : (
        <>
          <ScheduleRows entries={entries} defaults={st} onChange={(schedule) => onChange({ ...st, schedule })} />
          {entries.some((e) => entryMedia(e).length > 0) ? null : <Button title="Choose global schedule" systemImage="clock" action={() => onChange({ ...st, scheduleId: "", schedule: undefined })} />}
        </>
      )}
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
        footer={<Text>{st.bySchedule ? SCHEDULE_HELP : entryMedia(st).length > 1 ? "Picks one of these at random each time." : "Always this playlist, album or song (add several to pick one at random)."} A Shortcut can pass a Spotify link as “playNow” to start that in any case.</Text>}
      >
        <MusicSource step={st} onChange={onChange} />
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
      if (startsMusic(step) && step.scheduleId !== undefined) {
        if (!s.schedules.some((x) => x.id === step.scheduleId)) return void Dialog.alert({ title: "Incomplete", message: "Choose a schedule or create one." })
      } else if (startsMusic(step) && step.bySchedule) {
        const problem = entriesProblem(step.schedule ?? [])
        if (problem) return void Dialog.alert(problem)
      } else if (startsMusic(step) && !step.keepCurrent && entryMedia(step).length === 0) return void Dialog.alert({ title: "Incomplete", message: "Choose something to play." })
    }
    if (step.type === "volume" && step.where === "speakers" && step.speakers.length === 0) {
      return void Dialog.alert({ title: "Incomplete", message: "Choose at least one speaker." })
    }
    if ((step.type === "join" || step.type === "leave") && !step.speaker) {
      return void Dialog.alert({ title: "Incomplete", message: "Choose a speaker." })
    }
    dismiss(step)
  }

  let form
  if (step.type === "play") {
    const st = step
    const actions: PlayAction[] = canPlay ? ["play", "pause", "toggle", "magic"] : ["pause"]
    const changeAction = (action: PlayAction) => {
      if (action === "magic") return setStep(magicStep(st))
      const where = action === "play" && st.where === "allPlaying" ? "playing" : st.where
      setStep({ ...st, action, where, wholeGroup: st.action === "magic" ? undefined : st.wholeGroup })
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
            footer={<Text>{st.bySchedule ? SCHEDULE_HELP : "Add several items to pick one at random each time. A song is played within the current queue, which continues afterwards."}</Text>}
          >
            <MusicSource step={st} onChange={setStep} />
          </Section>
        ) : null}
        {startsMusic(st) ? (
          <Section
            footer={<Text>{st.keepCurrent
              ? "On: if the speakers still have music loaded, for example paused earlier, it resumes where it stopped, however long ago. The music above only starts when there is nothing to resume, and may be left empty."
              : "Off: the music above always starts, replacing whatever the speakers played before."}</Text>}
          >
            <Toggle title="Continue current music if there is any" value={st.keepCurrent} onChanged={(v: boolean) => setStep({ ...st, keepCurrent: v })} />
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
