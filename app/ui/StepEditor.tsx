import { Button, HStack, Image, List, Navigation, Picker, Section, Slider, Spacer, Text, Toggle, VStack, useState } from "scripting"
import { describeStep, describeWhere } from "../lib/scenario"
import { startsMusic } from "../lib/steps"
import { useStore } from "../lib/store"
import { GroupTarget, MediaRef, PlayAction, PlayStep, PlayWhere, Step } from "../lib/types"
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

const ACTION_LABEL: Record<PlayAction, string> = { play: "Play", pause: "Pause", toggle: "Toggle" }
const ACTION_ICON: Record<PlayAction, string> = { play: "play.circle.fill", pause: "pause.circle.fill", toggle: "playpause.circle.fill" }

export const stepIcon = (step: Step) => (step.type === "play" ? ACTION_ICON[step.action] : STEP_ICON[step.type])

/** Edits one step in a sheet. `canPlay` is false when another step already starts music. Resolves undefined when cancelled. */
export function editStep(step: Step, canPlay: boolean): Promise<Step | undefined> {
  return presentSheet<Step>(<StepEditor initial={step} canPlay={canPlay} />)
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

function whereHelp(st: PlayStep): string {
  if (st.where === "speakers") return st.action === "pause" ? "A group is paused as a whole." : "The first speaker leads the group."
  if (st.where === "allPlaying") return st.action === "toggle" ? "Pauses every playing group. The next run starts those again." : "Pauses every playing group."
  return st.action === "pause"
    ? "The speaker or group that is playing when the scenario runs."
    : "The speaker or group that is playing when the scenario runs. If nothing plays, what was paused last."
}

function StepEditor({ initial, canPlay }: { initial: Step; canPlay: boolean }) {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const [step, setStep] = useState<Step>(initial)

  function save() {
    if (step.type === "play") {
      if (step.where === "speakers" && step.speakers.length === 0) return void Dialog.alert({ title: "Incomplete", message: "Choose at least one speaker." })
      if (startsMusic(step) && !step.keepCurrent && !step.media) return void Dialog.alert({ title: "Incomplete", message: "Choose something to play." })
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
    const actions: PlayAction[] = canPlay ? ["play", "pause", "toggle"] : ["pause"]
    form = (
      <>
        <Section
          footer={<Text>{!canPlay ? "Another step already plays, so this one can only pause." : st.action === "toggle" ? "Pauses when the target is playing, otherwise starts it." : st.action === "play" ? "Always starts playing." : "Always pauses."}</Text>}
        >
          <Picker
            title="Action"
            pickerStyle="segmented"
            value={st.action}
            onChanged={(v: string) => setStep({ ...st, action: v as PlayAction, where: v === "play" && st.where === "allPlaying" ? "playing" : st.where })}
          >
            {actions.map((a) => <Text key={a} tag={a}>{ACTION_LABEL[a]}</Text>)}
          </Picker>
        </Section>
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
            footer={<Text>{st.keepCurrent ? "Continues what the speakers have. The item is only played when there is nothing to continue." : "Switches to this item, whatever played before."}</Text>}
          >
            <Picker title="Music" pickerStyle="segmented" value={st.keepCurrent ? "current" : "item"} onChanged={(v: string) => setStep({ ...st, keepCurrent: v === "current" })}>
              <Text tag="current">Continue current</Text>
              <Text tag="item">Play an item</Text>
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
          <Section footer={<Text>Pauses every speaker that is not selected and takes it out of the group.</Text>}>
            <Toggle title="Pause other speakers" value={st.pauseOthers} onChanged={(v: boolean) => setStep({ ...st, pauseOthers: v })} />
          </Section>
        ) : null}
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
  } else {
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
