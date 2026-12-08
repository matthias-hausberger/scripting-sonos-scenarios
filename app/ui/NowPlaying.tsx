import { Button, HStack, Image, List, Menu, Navigation, Script, Section, Slider, Spacer, Text, VStack, useEffect, useRef, useState } from "scripting"
import { VOLUME_STEP, runStep, skipNext, skipPrevious } from "../lib/play"
import { useStore } from "../lib/store"
import { Change, emit, forgetPendingVolumes, hasLoaded, holdPolling, press, refreshNowPlaying, setNowPlaying, useNowPlaying } from "../lib/nowplaying"
import * as sonos from "../lib/sonos"
import { NowPlaying } from "../lib/types"
import { Cover, presentSheet } from "./common"
import { errorMessage, log } from "../lib/log"
import { updateLiveActivity, volumeSummary } from "../lib/liveactivity"

const isPlaying = (np: NowPlaying) => np.state === "PLAYING" || np.state === "TRANSITIONING"

/** Volume and play/pause show their result at once; a failed one silently goes back. */
async function optimisticPress(np: NowPlaying, change: Change) {
  HapticFeedback.mediumImpact()
  const confirmed = await press(np, change, (next) => {
    emit()
    return updateLiveActivity(next)
  })
  if (!confirmed) return
  setNowPlaying(confirmed)
  updateLiveActivity(confirmed)
  setTimeout(refreshNowPlaying, 700)
}

function useTransport() {
  const [busy, setBusy] = useState(false)
  async function skip(fn: (np: NowPlaying) => Promise<void>, np: NowPlaying) {
    if (busy) return
    HapticFeedback.mediumImpact()
    setBusy(true)
    try {
      await fn(np)
      setTimeout(refreshNowPlaying, 700)
    } catch (e) {
      HapticFeedback.notificationError()
      log("warn", "nowplaying", "Control failed", errorMessage(e))
    } finally {
      setBusy(false)
      updateLiveActivity()
    }
  }
  return {
    toggle: (np: NowPlaying) => optimisticPress(np, { toggle: true }),
    previous: (np: NowPlaying) => skip(skipPrevious, np),
    next: (np: NowPlaying) => skip(skipNext, np),
    volume: (np: NowPlaying, delta: number) => optimisticPress(np, { volume: delta }),
  }
}

/** How long a start from the widget or Live Activity waits for the speakers before staying on Home. */
const OPEN_WAIT_MS = 10000
const startedAt = Date.now()
let openRequested = Script.queryParameters?.open === "nowplaying"

/** Opens the sheet once when the widget or Live Activity started the app, and only if something is playing. */
function useOpenFromURL(groups: NowPlaying[]) {
  const loaded = hasLoaded()
  useEffect(() => {
    if (!openRequested || !loaded) return
    openRequested = false
    if (Date.now() - startedAt > OPEN_WAIT_MS) return
    const playing = groups.filter(isPlaying)
    const np = playing.find((g) => g.coordinatorUuid === Script.queryParameters.group) ?? playing[0]
    if (np) presentSheet(<NowPlayingSheet uuid={np.coordinatorUuid} />)
  }, [loaded])
}

/** “Now playing” block at the end of the Home tab, one card per group; nothing is shown while nothing plays. */
export function NowPlayingSection() {
  const groups = useNowPlaying()
  useOpenFromURL(groups)
  if (groups.length === 0) return null
  return (
    <VStack alignment="leading" spacing={10}>
      <Text font="title2" fontWeight="bold" padding={{ horizontal: 20 }}>Now playing</Text>
      <VStack spacing={12} padding={{ horizontal: 16 }}>
        {groups.map((np) => <MiniPlayer key={np.coordinatorUuid} np={np} />)}
      </VStack>
    </VStack>
  )
}

const speakerNames = (np: NowPlaying) => [np.coordinatorName, ...np.members.filter((m) => m.uuid !== np.coordinatorUuid).map((m) => m.name)].join(" + ")

/** Card for one group: speakers, current track, previous/play/next and volume. */
function MiniPlayer({ np }: { np: NowPlaying }) {
  const t = useTransport()
  const playing = isPlaying(np)
  const summary = volumeSummary(np)

  return (
    <VStack
      spacing={18}
      padding={{ vertical: 20, horizontal: 16 }}
      background={{ style: "#2B3340", shape: { type: "rect", cornerRadius: 22 } }}
    >
      <HStack spacing={6}>
        <Image systemName="hifispeaker.2.fill" font={13} foregroundStyle="systemGreen" />
        <Text font="subheadline" fontWeight="semibold" lineLimit={1} foregroundStyle="white">{speakerNames(np)}</Text>
        <Spacer />
      </HStack>
      <HStack spacing={12}>
        <Button action={() => presentSheet(<NowPlayingSheet uuid={np.coordinatorUuid} />)} buttonStyle="plain">
          <HStack spacing={12}>
            <Cover url={np.imageUrl} file={np.coverPath} size={58} radius={10} />
            <VStack alignment="leading" spacing={2}>
              <Text fontWeight="semibold" lineLimit={1} foregroundStyle="white">{np.title || "Playing"}</Text>
              <Text font="caption" lineLimit={1} foregroundStyle="rgba(255,255,255,0.7)">
                {np.artist}
              </Text>
            </VStack>
            <Spacer />
          </HStack>
        </Button>
        <Button action={() => t.previous(np)} buttonStyle="plain">
          <Image systemName="backward.fill" font={18} foregroundStyle="white" frame={{ width: 32, height: 58 }} />
        </Button>
        <Button action={() => t.toggle(np)} buttonStyle="plain">
          <Image systemName={playing ? "pause.fill" : "play.fill"} font={22} foregroundStyle="white" frame={{ width: 44, height: 58 }} />
        </Button>
        <Button action={() => t.next(np)} buttonStyle="plain">
          <Image systemName="forward.fill" font={20} foregroundStyle="white" frame={{ width: 36, height: 58 }} />
        </Button>
      </HStack>
      <HStack spacing={10}>
        <Button action={() => t.volume(np, -VOLUME_STEP)} buttonStyle="plain">
          <Image systemName="speaker.minus.fill" font={18} foregroundStyle="white" frame={{ width: 68, height: 48 }} background={{ style: "rgba(255,255,255,0.14)", shape: "capsule" }} />
        </Button>
        <Spacer />
        <Image systemName="speaker.wave.2.fill" font={13} foregroundStyle="rgba(255,255,255,0.7)" />
        <Text font="subheadline" foregroundStyle="white">{summary}</Text>
        <Spacer />
        <Button action={() => t.volume(np, VOLUME_STEP)} buttonStyle="plain">
          <Image systemName="speaker.plus.fill" font={18} foregroundStyle="white" frame={{ width: 68, height: 48 }} background={{ style: "rgba(255,255,255,0.14)", shape: "capsule" }} />
        </Button>
      </HStack>
    </VStack>
  )
}

function NowPlayingSheet({ uuid }: { uuid: string }) {
  const groups = useNowPlaying()
  const seen = useRef([uuid])
  // When the leader changes, follow the group that still holds its speakers.
  const np = groups.find((g) => g.coordinatorUuid === uuid) ?? groups.find((g) => g.members.some((m) => seen.current.includes(m.uuid)))
  if (np) seen.current = np.members.map((m) => m.uuid)
  const dismiss = Navigation.useDismiss()
  const t = useTransport()
  const store = useStore()
  const others = np ? store.speakers.filter((x) => !x.invisible && !np.members.some((m) => m.uuid === x.uuid)) : []

  async function groupChange(step: Parameters<typeof runStep>[0]) {
    HapticFeedback.mediumImpact()
    try {
      await runStep(step)
    } catch (e) {
      await Dialog.alert({ title: "Could not change the group", message: errorMessage(e) })
    }
    setTimeout(refreshNowPlaying, 800)
  }
  if (!np) {
    return (
      <List navigationTitle="Now playing" toolbar={{ confirmationAction: <Button title="Done" action={() => dismiss()} /> }}>
        <Text foregroundStyle="secondaryLabel">Nothing is playing.</Text>
      </List>
    )
  }
  const playing = isPlaying(np)
  return (
    <List
      navigationTitle="Now playing"
      navigationBarTitleDisplayMode="inline"
      toolbar={{ confirmationAction: <Button title="Done" action={() => dismiss()} /> }}
    >
      <Section>
        <VStack spacing={8} frame={{ maxWidth: "infinity" }} padding={{ vertical: 6 }}>
          <Cover url={np.imageUrl} file={np.coverPath} size={200} radius={18} />
          <Text font="title3" fontWeight="bold" multilineTextAlignment="center">{np.title || "Playing"}</Text>
          <Text foregroundStyle="secondaryLabel">{[np.artist, np.album].filter(Boolean).join(" · ")}</Text>
          <HStack spacing={32} padding={{ top: 4 }}>
            <Button action={() => t.previous(np)} buttonStyle="plain">
              <Image systemName="backward.circle.fill" font={46} foregroundStyle="label" />
            </Button>
            <Button action={() => t.toggle(np)} buttonStyle="plain">
              <Image systemName={playing ? "pause.circle.fill" : "play.circle.fill"} font={46} foregroundStyle="label" />
            </Button>
            <Button action={() => t.next(np)} buttonStyle="plain">
              <Image systemName="forward.circle.fill" font={46} foregroundStyle="label" />
            </Button>
          </HStack>
        </VStack>
      </Section>
      <Section header={<Text>Volume</Text>} footer={<Text>The top slider moves all speakers together by the same amount, between 0 and 100. The speaker icons change by 1.</Text>}>
        <AllVolume np={np} onStep={(d) => t.volume(np, d)} />
        {np.members.length > 1
          ? np.members.map((m) => <SpeakerSlider key={m.uuid} np={np} member={m} />)
          : null}
      </Section>
      <Section header={<Text>Speakers in this group</Text>} footer={<Text>Adding a speaker makes it play what this group plays. Removing it takes it out of the group.</Text>}>
        {np.members.map((m) => (
          <HStack key={m.uuid}>
            <Text>{m.name}</Text>
            <Spacer />
            {np.members.length > 1 ? (
              <Button
                action={() => groupChange({ type: "leave", speaker: m.uuid })}
                buttonStyle="borderless"
              >
                <Image systemName="minus.circle.fill" foregroundStyle="systemRed" font={22} />
              </Button>
            ) : null}
          </HStack>
        ))}
        {others.length ? (
          <Menu title="Add speaker" systemImage="plus.circle">
            {others.map((sp) => (
              <Button
                key={sp.uuid}
                title={sp.name}
                action={() => groupChange({ type: "join", speaker: sp.uuid, target: { kind: "speaker", uuid: np.coordinatorUuid }, volume: null })}
              />
            ))}
          </Menu>
        ) : null}
      </Section>
      <Section>
        <Button
          title="Open Sonos"
          systemImage="arrow.up.forward.app"
          action={async () => {
            if (!(await Safari.openURL("sonos-2://"))) await Dialog.alert({ title: "Could not open Sonos", message: "Is the Sonos app installed?" })
          }}
        />
      </Section>
    </List>
  )
}

const clamp100 = (n: number) => Math.max(0, Math.min(100, Math.round(n)))

/** A volume slider with a −1 and +1 button at its ends. */
function SliderRow({
  label,
  value,
  onChanged,
  onEditingChanged,
  onStep,
  bold = false,
}: {
  label: string
  value: number
  onChanged: (v: number) => void
  onEditingChanged: (editing: boolean) => void
  onStep: (delta: number) => void
  bold?: boolean
}) {
  return (
    <VStack alignment="leading" spacing={2}>
      <HStack>
        <Text fontWeight={bold ? "semibold" : "regular"}>{label}</Text>
        <Spacer />
        <Text foregroundStyle="secondaryLabel">{String(value)}</Text>
      </HStack>
      <HStack spacing={10}>
        <Button action={() => onStep(-1)} buttonStyle="borderless">
          <Image systemName="speaker.fill" foregroundStyle="secondaryLabel" frame={{ width: 28, height: 28 }} />
        </Button>
        <Slider min={0} max={100} step={1} value={value} onChanged={onChanged} onEditingChanged={onEditingChanged} />
        <Button action={() => onStep(1)} buttonStyle="borderless">
          <Image systemName="speaker.wave.3.fill" foregroundStyle="secondaryLabel" frame={{ width: 32, height: 28 }} />
        </Button>
      </HStack>
    </VStack>
  )
}

/**
 * One slider for the whole group. It shows the average and moves every speaker by the same amount
 * (+10 raises each by 10, stopping at 100; −10 lowers each by 10, stopping at 0).
 */
function AllVolume({ np, onStep }: { np: NowPlaying; onStep: (delta: number) => void }) {
  const average = () => Math.round(np.members.reduce((sum, m) => sum + m.volume, 0) / Math.max(1, np.members.length))
  const key = np.members.map((m) => m.volume).join(",")
  const [value, setValue] = useState(average())
  const editing = useRef(false)
  const base = useRef<number[]>([])
  const baseAverage = useRef(0)
  const latest = useRef(average())
  const lastSent = useRef(0)

  useEffect(() => {
    if (!editing.current) {
      setValue(average())
      latest.current = average()
    }
  }, [key])

  function begin() {
    if (editing.current) return
    editing.current = true
    base.current = np.members.map((m) => m.volume)
    baseAverage.current = average()
  }

  const targets = (v: number) => base.current.map((b) => clamp100(b + (v - baseAverage.current)))

  function send(v: number) {
    lastSent.current = Date.now()
    targets(v).forEach((volume, i) => {
      sonos.setVolume(np.members[i].ip, volume).catch((e) => log("warn", "nowplaying", `Volume on ${np.members[i].name} failed`, errorMessage(e)))
    })
  }

  return (
    <SliderRow
      label={np.members.length > 1 ? "All speakers" : np.members[0]?.name ?? "Volume"}
      bold
      value={value}
      onChanged={(v) => {
        begin()
        const r = Math.round(v)
        latest.current = r
        setValue(r)
        holdPolling(3000)
        if (Date.now() - lastSent.current >= 120) send(r)
      }}
      onEditingChanged={(isEditing) => {
        holdPolling(3000)
        if (isEditing) {
          forgetPendingVolumes(np.coordinatorUuid)
          return begin()
        }
        send(latest.current)
        const t = targets(latest.current)
        setNowPlaying({ ...np, members: np.members.map((m, i) => ({ ...m, volume: t[i] })) })
        editing.current = false
      }}
      onStep={onStep}
    />
  )
}

/** One speaker's volume. The speaker follows the slider while it is dragged. */
function SpeakerSlider({ np, member }: { np: NowPlaying; member: NowPlaying["members"][number] }) {
  const [value, setValue] = useState(member.volume)
  const editing = useRef(false)
  const latest = useRef(member.volume)
  const lastSent = useRef(0)

  useEffect(() => {
    if (!editing.current) {
      setValue(member.volume)
      latest.current = member.volume
    }
  }, [member.volume])

  function send(volume: number) {
    lastSent.current = Date.now()
    sonos.setVolume(member.ip, volume).catch((e) => log("warn", "nowplaying", `Volume on ${member.name} failed`, errorMessage(e)))
  }

  function commit(volume: number) {
    setNowPlaying({ ...np, members: np.members.map((m) => (m.uuid === member.uuid ? { ...m, volume } : m)) })
  }

  return (
    <SliderRow
      label={member.name}
      value={value}
      onChanged={(v) => {
        const r = Math.round(v)
        latest.current = r
        setValue(r)
        holdPolling(3000)
        if (Date.now() - lastSent.current >= 100) send(r)
      }}
      onEditingChanged={(isEditing) => {
        editing.current = isEditing
        holdPolling(3000)
        if (isEditing) forgetPendingVolumes(np.coordinatorUuid)
        if (!isEditing) {
          send(latest.current)
          commit(latest.current)
        }
      }}
      onStep={(d) => optimisticPress(np, { volume: d, member: member.uuid })}
    />
  )
}
