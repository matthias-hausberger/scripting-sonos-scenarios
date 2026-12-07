import { Button, HStack, Image, List, Navigation, Picker, Section, Slider, Spacer, Text, Toggle, VStack, useState } from "scripting"
import { describeSpeakers, describeStep } from "../lib/scenario"
import { useStore } from "../lib/store"
import { GroupTarget, MediaRef, Step } from "../lib/types"
import { Cover, KIND_LABEL, presentSheet } from "./common"
import { pickMedia } from "./ScenariosTab"
import { selectSpeakers } from "./SpeakerSelect"

export const STEP_LABEL: Record<Step["type"], string> = {
  play: "Play something",
  join: "Add speaker to a group",
  leave: "Remove speaker from its group",
  volume: "Set or change volume",
  pause: "Pause speakers",
}

export const STEP_ICON: Record<Step["type"], string> = {
  play: "play.circle.fill",
  join: "plus.circle.fill",
  leave: "minus.circle.fill",
  volume: "speaker.wave.2.fill",
  pause: "pause.circle.fill",
}

/** Edits one step in a sheet. Resolves with the changed step, or undefined when cancelled. */
export function editStep(step: Step): Promise<Step | undefined> {
  return presentSheet<Step>(<StepEditor initial={step} />)
}

const encodeTarget = (t: GroupTarget) =>
  t.kind === "playing" ? "playing" : t.kind === "allPlaying" ? "all" : t.kind === "group" ? `g:${t.uuid}` : `s:${t.uuid}`
const decodeTarget = (v: string): GroupTarget =>
  v === "all" ? { kind: "allPlaying" } : v.startsWith("g:") ? { kind: "group", uuid: v.slice(2) } : v.startsWith("s:") ? { kind: "speaker", uuid: v.slice(2) } : { kind: "playing" }

/** Picks a speaker or a group (a group is listed by the names of its speakers). */
function TargetPicker({ value, onChange, allowAllPlaying = false }: { value: GroupTarget; onChange: (t: GroupTarget) => void; allowAllPlaying?: boolean }) {
  const s = useStore()
  const speakers = s.speakers.filter((x) => !x.invisible)
  const groups = speakers
    .filter((x) => (x.coordinator ?? x.uuid) === x.uuid)
    .map((leader) => ({ leader, members: speakers.filter((m) => (m.coordinator ?? m.uuid) === leader.uuid) }))
    .filter((g) => g.members.length > 1)
  return (
    <Picker title="Speaker or group" pickerStyle="menu" value={encodeTarget(value)} onChanged={(v: string) => onChange(decodeTarget(v))}>
      <Text tag="playing">Whatever is playing now</Text>
      {allowAllPlaying ? <Text tag="all">All speakers that are playing</Text> : null}
      {groups.map((g) => (
        <Text key={`g:${g.leader.uuid}`} tag={`g:${g.leader.uuid}`}>{g.members.map((m) => m.name).join(" + ")}</Text>
      ))}
      {speakers.map((sp) => (
        <Text key={sp.uuid} tag={`s:${sp.uuid}`}>{sp.name}</Text>
      ))}
    </Picker>
  )
}

function SpeakerPicker({ title, value, onChange, allowAll = false }: { title: string; value: string; onChange: (uuid: string) => void; allowAll?: boolean }) {
  const s = useStore()
  const speakers = s.speakers.filter((x) => !x.invisible)
  return (
    <Picker title={title} pickerStyle="menu" value={value} onChanged={onChange}>
      {allowAll ? <Text tag="all">All speakers of the group</Text> : null}
      {speakers.map((sp) => (
        <Text key={sp.uuid} tag={sp.uuid}>{sp.name}</Text>
      ))}
    </Picker>
  )
}

function StepEditor({ initial }: { initial: Step }) {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const [step, setStep] = useState<Step>(initial)

  function save() {
    if (step.type === "play" && (!step.media.uri || step.speakers.length === 0)) {
      return void Dialog.alert({ title: "Incomplete", message: "Choose something to play and at least one speaker." })
    }
    if ((step.type === "join" || step.type === "leave") && !step.speaker) {
      return void Dialog.alert({ title: "Incomplete", message: "Choose a speaker." })
    }
    dismiss(step)
  }

  async function changeMedia(current: Extract<Step, { type: "play" }>) {
    const picked: MediaRef | undefined = await pickMedia()
    if (picked) setStep({ ...current, media: picked })
  }

  let form
  if (step.type === "play") {
    const st = step
    form = (
      <>
        <Section header={<Text>Plays</Text>}>
          <HStack>
            <Cover url={st.media.imageUrl} size={48} />
            <VStack alignment="leading">
              <Text>{st.media.name || "Nothing chosen"}</Text>
              {st.media.uri ? <Text font="caption" foregroundStyle="secondaryLabel">{KIND_LABEL[st.media.kind]}</Text> : null}
            </VStack>
          </HStack>
          <Button title="Change" systemImage="music.note.list" action={() => changeMedia(st)} />
          <Toggle title="Shuffle" value={!!st.shuffle} onChanged={(v: boolean) => setStep({ ...st, shuffle: v })} />
          <Toggle title="Loop" value={!!st.loop} onChanged={(v: boolean) => setStep({ ...st, loop: v })} />
        </Section>
        <Section header={<Text>Where</Text>}>
          <Button
            action={async () => {
              const chosen = await selectSpeakers(st.speakers)
              if (chosen) setStep({ ...st, speakers: chosen })
            }}
          >
            <HStack>
              <Text foregroundStyle="label">Speakers</Text>
              <Spacer />
              <Text foregroundStyle="secondaryLabel" lineLimit={2} multilineTextAlignment="trailing">{describeSpeakers(st.speakers)}</Text>
              <Image systemName="chevron.right" foregroundStyle="tertiaryLabel" />
            </HStack>
          </Button>
        </Section>
        <Section footer={<Text>Pauses every speaker that is not selected and takes it out of the group.</Text>}>
          <Toggle title="Pause other speakers" value={!!st.pauseOthers} onChanged={(v: boolean) => setStep({ ...st, pauseOthers: v })} />
        </Section>
      </>
    )
  } else if (step.type === "join") {
    const st = step
    form = (
      <>
        <Section footer={<Text>The speaker plays what the speaker or group you choose plays. With “Whatever is playing now” the app looks at all speakers, no matter which app started the music.</Text>}>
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
  } else if (step.type === "volume") {
    const st = step
    form = (
      <>
        <Section header={<Text>Who</Text>}>
          <SpeakerPicker title="Speaker" value={st.speaker} allowAll onChange={(v) => setStep({ ...st, speaker: v })} />
          {st.speaker === "all" ? <TargetPicker value={st.target} allowAllPlaying onChange={(t) => setStep({ ...st, target: t })} /> : null}
        </Section>
        <Section header={<Text>Volume</Text>} footer={<Text>{st.mode === "set" ? "Sets 0–100, the same scale as the Sonos app." : "Adds or subtracts this amount on every affected speaker, limited to 0–100."}</Text>}>
          <Picker
            title="Mode"
            pickerStyle="segmented"
            value={st.mode}
            onChanged={(v: string) => setStep({ ...st, mode: v as "set" | "change", value: v === "set" ? 20 : 5 })}
          >
            <Text tag="change">Change by</Text>
            <Text tag="set">Set to</Text>
          </Picker>
          <HStack spacing={10}>
            <Text frame={{ width: 44 }}>{st.mode === "change" && st.value > 0 ? `+${st.value}` : String(st.value)}</Text>
            {st.mode === "set" ? (
              <Slider min={0} max={100} step={1} value={st.value} onChanged={(v: number) => setStep({ ...st, value: Math.round(v) })} />
            ) : (
              <Slider min={-50} max={50} step={1} value={st.value} onChanged={(v: number) => setStep({ ...st, value: Math.round(v) })} />
            )}
          </HStack>
        </Section>
      </>
    )
  } else {
    const st = step
    form = (
      <Section footer={<Text>“All speakers that are playing” pauses every group that plays something, even when different songs play in different rooms. A group is paused as a whole.</Text>}>
        <TargetPicker value={st.target} allowAllPlaying onChange={(t) => setStep({ ...st, target: t })} />
      </Section>
    )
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
