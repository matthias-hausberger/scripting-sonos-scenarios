import { Button, HStack, Image, List, Menu, Navigation, Section, Slider, Spacer, Text, VStack, useEffect, useRef, useState } from "scripting"
import { VOLUME_STEP, adjustVolume, runStep, skipNext, skipPrevious, togglePlayPause } from "../lib/play"
import { useStore } from "../lib/store"
import { holdPolling, refreshNowPlaying, setNowPlaying, useNowPlaying } from "../lib/nowplaying"
import * as sonos from "../lib/sonos"
import { NowPlaying } from "../lib/types"
import { Cover, presentSheet } from "./common"
import { errorMessage, log } from "../lib/log"
import { updateLiveActivity } from "../lib/liveactivity"

const isPlaying = (np: NowPlaying) => np.state === "PLAYING" || np.state === "TRANSITIONING"

function useTransport() {
  const [busy, setBusy] = useState(false)
  async function act(fn: (np: NowPlaying) => Promise<NowPlaying | void>, np: NowPlaying) {
    if (busy) return
    setBusy(true)
    try {
      const next = await fn(np)
      if (next) setNowPlaying(next)
      setTimeout(refreshNowPlaying, 700)
    } catch (e) {
      log("warn", "nowplaying", "Control failed", errorMessage(e))
    } finally {
      setBusy(false)
      updateLiveActivity()
    }
  }
  return {
    toggle: (np: NowPlaying) =>
      act(async (n) => {
        await togglePlayPause(n)
        return { ...n, state: isPlaying(n) ? "PAUSED_PLAYBACK" : "PLAYING" }
      }, np),
    previous: (np: NowPlaying) => act(async (n) => void (await skipPrevious(n)), np),
    next: (np: NowPlaying) => act(async (n) => void (await skipNext(n)), np),
    volume: (np: NowPlaying, delta: number) => act((n) => adjustVolume(n, delta), np),
  }
}

/** Sonos-style bar above the tab bar: current track, play/pause, next and volume. */
export function MiniPlayer() {
  const np = useNowPlaying()
  const t = useTransport()
  if (!np) return null
  const playing = isPlaying(np)
  const volumes = np.members.map((m) => m.volume)
  const summary = volumes.length === 1 ? String(volumes[0]) : `${Math.min(...volumes)}–${Math.max(...volumes)}`

  return (
    <VStack
      spacing={10}
      padding={14}
      background={{ style: "#2B3340", shape: { type: "rect", cornerRadius: 22 } }}
    >
      <HStack spacing={12}>
        <Button action={() => presentSheet(<NowPlayingSheet />)} buttonStyle="plain">
          <HStack spacing={12}>
            <Cover url={np.imageUrl} file={np.coverPath} size={46} radius={8} />
            <VStack alignment="leading" spacing={2}>
              <Text fontWeight="semibold" lineLimit={1} foregroundStyle="white">{np.title || "Playing"}</Text>
              <Text font="caption" lineLimit={1} foregroundStyle="rgba(255,255,255,0.7)">
                {[np.artist, np.members.length > 1 ? `${np.coordinatorName} +${np.members.length - 1}` : np.coordinatorName].filter(Boolean).join(" · ")}
              </Text>
            </VStack>
            <Spacer />
          </HStack>
        </Button>
        <Button action={() => t.previous(np)} buttonStyle="plain">
          <Image systemName="backward.fill" font={18} foregroundStyle="white" frame={{ width: 32, height: 44 }} />
        </Button>
        <Button action={() => t.toggle(np)} buttonStyle="plain">
          <Image systemName={playing ? "pause.fill" : "play.fill"} font={22} foregroundStyle="white" frame={{ width: 44, height: 44 }} />
        </Button>
        <Button action={() => t.next(np)} buttonStyle="plain">
          <Image systemName="forward.fill" font={20} foregroundStyle="white" frame={{ width: 36, height: 44 }} />
        </Button>
      </HStack>
      <HStack spacing={10}>
        <Button action={() => t.volume(np, -VOLUME_STEP)} buttonStyle="plain">
          <Image systemName="speaker.minus.fill" font={18} foregroundStyle="white" frame={{ width: 44, height: 32 }} />
        </Button>
        <Spacer />
        <Image systemName="speaker.wave.2.fill" font={13} foregroundStyle="rgba(255,255,255,0.7)" />
        <Text font="subheadline" foregroundStyle="white">{summary}</Text>
        <Spacer />
        <Button action={() => t.volume(np, VOLUME_STEP)} buttonStyle="plain">
          <Image systemName="speaker.plus.fill" font={18} foregroundStyle="white" frame={{ width: 44, height: 32 }} />
        </Button>
      </HStack>
    </VStack>
  )
}

function NowPlayingSheet() {
  const np = useNowPlaying()
  const dismiss = Navigation.useDismiss()
  const t = useTransport()
  const store = useStore()
  const others = np ? store.speakers.filter((x) => !x.invisible && !np.members.some((m) => m.uuid === x.uuid)) : []

  async function groupChange(step: Parameters<typeof runStep>[0]) {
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
      <Section header={<Text>Volume</Text>} footer={<Text>{`Drag a slider to change that speaker live. The buttons change all speakers by ${VOLUME_STEP}.`}</Text>}>
        <HStack>
          <Button action={() => t.volume(np, -VOLUME_STEP)} buttonStyle="borderless">
            <HStack spacing={6}>
              <Image systemName="speaker.minus.fill" />
              <Text>{`All −${VOLUME_STEP}`}</Text>
            </HStack>
          </Button>
          <Spacer />
          <Button action={() => t.volume(np, VOLUME_STEP)} buttonStyle="borderless">
            <HStack spacing={6}>
              <Text>{`All +${VOLUME_STEP}`}</Text>
              <Image systemName="speaker.plus.fill" />
            </HStack>
          </Button>
        </HStack>
        {np.members.map((m) => (
          <SpeakerSlider key={m.uuid} np={np} member={m} />
        ))}
      </Section>
    </List>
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

  return (
    <VStack alignment="leading" spacing={2}>
      <HStack>
        <Text>{member.name}</Text>
        <Spacer />
        <Text foregroundStyle="secondaryLabel">{String(value)}</Text>
      </HStack>
      <HStack spacing={10}>
        <Image systemName="speaker.fill" foregroundStyle="secondaryLabel" />
        <Slider
          min={0}
          max={100}
          step={1}
          value={value}
          onChanged={(v: number) => {
            const r = Math.round(v)
            latest.current = r
            setValue(r)
            holdPolling(3000)
            if (Date.now() - lastSent.current >= 100) send(r)
          }}
          onEditingChanged={(isEditing: boolean) => {
            editing.current = isEditing
            holdPolling(3000)
            if (!isEditing) {
              send(latest.current)
              setNowPlaying({ ...np, members: np.members.map((m) => (m.uuid === member.uuid ? { ...m, volume: latest.current } : m)) })
            }
          }}
        />
        <Image systemName="speaker.wave.3.fill" foregroundStyle="secondaryLabel" />
      </HStack>
    </VStack>
  )
}
