import { Button, HStack, Image, List, Navigation, Section, Slider, Spacer, Text, Toggle, VStack, VirtualNode, useEffect, useState } from "scripting"
import { PlayingGroup, currentlyPlaying } from "../lib/play"
import { speakerName, updateSettings, useStore } from "../lib/store"
import { SpeakerVolume } from "../lib/types"
import { presentSheet } from "./common"

/** True when the selection is exactly the speakers of the group. */
export function isSameGroup(g: PlayingGroup, speakers: SpeakerVolume[]): boolean {
  return g.members.length === speakers.length && g.members.every((m) => speakers.some((x) => x.uuid === m.uuid))
}

/**
 * Lets the user choose speakers (a playing group as a whole, or any combination) and, per speaker, a volume (0–100) or “keep”. The first selected speaker leads
 * the group. Resolves with the selection (also remembered as the default for new play steps), or undefined.
 * With `volumes: false` only the speakers are chosen and nothing is remembered.
 */
export function selectSpeakers(initial: SpeakerVolume[], { volumes = true } = {}): Promise<SpeakerVolume[] | undefined> {
  return presentSheet<SpeakerVolume[]>(<SpeakerSelect initial={initial} volumes={volumes} />)
}

function SpeakerSelect({ initial, volumes }: { initial: SpeakerVolume[]; volumes: boolean }) {
  const dismiss = Navigation.useDismiss()
  const [members, setMembers] = useState<SpeakerVolume[]>(initial)

  function done() {
    if (members.length === 0) return void Dialog.alert({ title: "No speakers selected", message: "Select at least one speaker." })
    if (volumes) updateSettings({ quickSpeakers: members })
    dismiss(members)
  }

  return (
    <List
      navigationTitle="Speakers"
      navigationBarTitleDisplayMode="inline"
      toolbar={{
        cancellationAction: <Button title="Cancel" action={() => dismiss()} />,
        confirmationAction: <Button title="Done" action={done} />,
      }}
    >
      <SpeakerSections members={members} onChange={setMembers} volumes={volumes} />
    </List>
  )
}

/**
 * The sections of a speaker choice, for use inside a List: playing groups to take as a whole, every speaker to
 * combine freely, and with `volumes` a volume (or “keep”) per chosen speaker. `head` goes above the first section.
 */
export function SpeakerSections({ members, onChange, volumes = true, head }: { members: SpeakerVolume[]; onChange: (m: SpeakerVolume[]) => void; volumes?: boolean; head?: VirtualNode }) {
  const s = useStore()
  const speakers = s.speakers.filter((x) => !x.invisible)
  const indexOf = (uuid: string) => members.findIndex((m) => m.uuid === uuid)
  const [playing, setPlaying] = useState<PlayingGroup[]>([])
  useEffect(() => {
    currentlyPlaying().then(setPlaying, () => {})
  }, [])

  /** Replaces the selection with the group; volumes already set for its speakers stay. */
  function choose(g: PlayingGroup) {
    onChange(g.members.map((m) => ({ uuid: m.uuid, volume: members.find((x) => x.uuid === m.uuid)?.volume ?? null })))
  }

  function toggle(uuid: string) {
    onChange(indexOf(uuid) >= 0 ? members.filter((m) => m.uuid !== uuid) : [...members, { uuid, volume: null }])
  }

  function setVolume(uuid: string, volume: number | null) {
    onChange(members.map((m) => (m.uuid === uuid ? { ...m, volume } : m)))
  }

  function makeLeader(uuid: string) {
    const m = members.find((x) => x.uuid === uuid)
    if (m) onChange([m, ...members.filter((x) => x.uuid !== uuid)])
  }

  const header = (text: string, first: boolean) => (first && head ? <VStack alignment="leading" spacing={8}>{head}<Text>{text}</Text></VStack> : <Text>{text}</Text>)

  return (
    <>
      {playing.length ? (
        <Section header={header("Currently playing", true)}>
          {playing.map((g) => (
            <Button key={g.members[0].uuid} action={() => choose(g)}>
              <HStack>
                <Image systemName={isSameGroup(g, members) ? "checkmark.circle.fill" : "circle"} foregroundStyle={isSameGroup(g, members) ? "systemGreen" : "tertiaryLabel"} />
                <VStack alignment="leading">
                  <Text foregroundStyle="label">{g.members.map((m) => m.name).join(" + ")}</Text>
                  {g.title ? <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={1}>{g.title}</Text> : null}
                </VStack>
                <Spacer />
              </HStack>
            </Button>
          ))}
        </Section>
      ) : null}

      <Section
        header={header("Speakers", playing.length === 0)}
        footer={volumes ? <Text>The first selected speaker leads the group. Long-press a selected speaker to make it the leader.</Text> : undefined}
      >
        {speakers.length === 0 ? <Text foregroundStyle="secondaryLabel">No speakers found yet. Scan for them in Settings → Speakers.</Text> : null}
        {speakers.map((sp) => {
          const i = indexOf(sp.uuid)
          return (
            <Button
              key={sp.uuid}
              action={() => toggle(sp.uuid)}
              contextMenu={i >= 0 ? { menuItems: <Button title="Make leader" systemImage="star" action={() => makeLeader(sp.uuid)} /> } : undefined}
            >
              <HStack>
                <Image systemName={i >= 0 ? "checkmark.circle.fill" : "circle"} foregroundStyle={i >= 0 ? "systemGreen" : "tertiaryLabel"} />
                <Text foregroundStyle="label">{sp.name}</Text>
                <Spacer />
                {volumes && i === 0 && members.length > 1 ? <Text font="caption" foregroundStyle="secondaryLabel">Leader</Text> : null}
              </HStack>
            </Button>
          )
        })}
      </Section>

      {volumes && members.length ? (
        <Section header={<Text>Volume</Text>} footer={<Text>“Keep volume” leaves the speaker as it is. Otherwise 0–100, the same scale as the Sonos app.</Text>}>
          {members.map((m) => (
            <VStack key={m.uuid} alignment="leading" spacing={4}>
              <HStack>
                <Text>{speakerName(m.uuid)}</Text>
                <Spacer />
                <Text foregroundStyle="secondaryLabel">{m.volume === null ? "Keep" : String(m.volume)}</Text>
              </HStack>
              <Toggle title="Keep volume" value={m.volume === null} onChanged={(v: boolean) => setVolume(m.uuid, v ? null : 20)} />
              {m.volume === null ? null : (
                <HStack spacing={12}>
                  <Image systemName="speaker.fill" foregroundStyle="secondaryLabel" />
                  <Slider min={0} max={100} step={1} value={m.volume} onChanged={(v: number) => setVolume(m.uuid, Math.round(v))} />
                  <Image systemName="speaker.wave.3.fill" foregroundStyle="secondaryLabel" />
                </HStack>
              )}
            </VStack>
          ))}
        </Section>
      ) : null}
    </>
  )
}
