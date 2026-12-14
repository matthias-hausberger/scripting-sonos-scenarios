import { Button, HStack, Image, List, Menu, Navigation, Section, Spacer, Text, Toggle, VStack, useEffect, useState } from "scripting"
import { commandFor, describeSpeakers, describeWhere } from "../lib/scenario"
import { PlayingGroup, currentlyPlaying, playOnSpeakers } from "../lib/play"
import { afterPlay } from "../lib/liveactivityStart"
import * as spotify from "../lib/spotify"
import { dependsOn, entryMedia, mediaUrisOf, playStep, playSteps, startingMedia, startsMusic } from "../lib/steps"
import { byLastRun, removeMedia, saveMedia, useStore } from "../lib/store"
import { MediaRef, SpeakerVolume } from "../lib/types"
import { BusyRow, Cover, KIND_LABEL, offerShortcut, presentSheet, useBusy, useToast } from "./common"
import { runScenario } from "./ScenariosTab"
import { isSameGroup, selectSpeakers } from "./SpeakerSelect"

/** Play a playlist, album or song: a library item, or one just shared that is not saved yet. */
export function openMedia(media: MediaRef): Promise<void> {
  return presentSheet<void>(<MediaSheet opened={media} />) as Promise<void>
}

function MediaSheet({ opened }: { opened: MediaRef }) {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const { busy, run } = useBusy()
  const { toast, show } = useToast()
  const [chosen, setChosen] = useState<SpeakerVolume[] | null>(null)
  const [shuffle, setShuffle] = useState(false)
  const [loop, setLoop] = useState(false)
  const [playing, setPlaying] = useState<PlayingGroup[] | null>(null)
  const loadPlaying = () => currentlyPlaying().then(setPlaying, () => setPlaying([]))
  useEffect(() => {
    loadPlaying()
  }, [])
  const saved = s.library.find((m) => m.uri === opened.uri)
  const media = saved ?? opened
  const scenarios = s.scenarios.filter((sc) => mediaUrisOf(sc).includes(media.uri))
  const playable = byLastRun(s.scenarios).filter((sc) => playSteps(sc).some(startsMusic))
  // Until the user picks something: the first group that is playing, otherwise the last selection.
  const speakers = chosen ?? playing?.[0]?.members.map((m) => ({ uuid: m.uuid, volume: null })) ?? s.settings.quickSpeakers
  const loading = chosen === null && playing === null
  const current = playing?.find((g) => isSameGroup(g, speakers))

  async function pick() {
    const picked = await selectSpeakers(speakers)
    if (picked) setChosen(picked)
    return picked
  }

  async function shortcutOnSpeakers() {
    const target = speakers.length ? speakers : await pick()
    if (target) await offerShortcut(commandFor(playStep({ speakers: target, media, shuffle, loop })))
  }

  return (
    <List
      navigationTitle={KIND_LABEL[media.kind]}
      navigationBarTitleDisplayMode="inline"
      toast={toast}
      // From the share sheet closing ends the script, which would cut off playback.
      interactiveDismissDisabled={!!busy}
      toolbar={{ confirmationAction: <Button title="Done" disabled={!!busy} action={() => dismiss()} /> }}
    >
      <Section>
        <VStack spacing={8} frame={{ maxWidth: "infinity" }} padding={{ vertical: 6 }}>
          <Cover url={media.imageUrl} size={190} radius={18} />
          <Text font="title3" fontWeight="bold" multilineTextAlignment="center">{media.name}</Text>
          {media.owner ? <Text foregroundStyle="secondaryLabel">{media.owner}</Text> : null}
        </VStack>
        <BusyRow text={busy} />
      </Section>

      <Section footer={<Text>{`If one of these speakers is playing, its whole group gets this, otherwise only these speakers. A number after a name is the volume it gets.${media.kind === "track" ? " A song is slipped into the playing queue, which continues afterwards." : ""}`}</Text>}>
        <Toggle title="Shuffle" value={shuffle} onChanged={setShuffle} />
        <Toggle title="Loop" value={loop} onChanged={setLoop} />
        <Button disabled={loading} action={pick}>
          <HStack>
            <Text foregroundStyle="label">Speakers</Text>
            <Spacer />
            <VStack alignment="trailing">
              <Text foregroundStyle="secondaryLabel" lineLimit={2} multilineTextAlignment="trailing">{loading ? "Looking…" : describeSpeakers(speakers)}</Text>
              {current ? <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={1}>{`Playing ${current.title}`.trim()}</Text> : null}
            </VStack>
            <Image systemName="chevron.right" foregroundStyle="tertiaryLabel" />
          </HStack>
        </Button>
        <Button
          title="Play"
          systemImage="play.circle.fill"
          disabled={loading}
          action={async () => {
            const target = speakers.length ? speakers : await pick()
            if (!target) return
            HapticFeedback.mediumImpact()
            // Keeps the row from jumping to another group once the playing state changes.
            setChosen(target)
            await run("Play", async (status) => {
              show(await playOnSpeakers(target, media, { shuffle, loop, requested: true, onStatus: status }))
              afterPlay()
              loadPlaying()
            })
          }}
        />
      </Section>

      {playable.length ? (
        <Section header={<Text>Play with scenario</Text>} footer={<Text>Runs the scenario with this item; a playing group of its speakers gets it as a whole. Speakers, volumes, shuffle and loop come from the scenario, which stays unchanged.</Text>}>
          {playable.map((sc) => (
            <Button key={sc.id} action={() => runScenario(startingMedia(sc, media), run, show, true)}>
              <HStack>
                <VStack alignment="leading">
                  <Text foregroundStyle="label">{sc.name}</Text>
                  <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={1}>{describeWhere(playSteps(sc).filter(startsMusic)[0])}</Text>
                </VStack>
                <Spacer />
                <Image systemName="play.circle.fill" font={24} foregroundStyle="systemGreen" />
              </HStack>
            </Button>
          ))}
        </Section>
      ) : null}

      <Section>
        {saved ? null : (
          <Button
            title="Save to library"
            systemImage="plus.circle"
            action={() => {
              saveMedia(media)
              show("Saved")
            }}
          />
        )}
        <Menu title="Create iOS Shortcut" systemImage="plus.app">
          <Button title="On these speakers" systemImage="hifispeaker.2" action={shortcutOnSpeakers} />
          <Button title="On whatever is playing" systemImage="waveform" action={() => offerShortcut(commandFor(playStep({ where: "playing", media, shuffle, loop })))} />
          {playable.length ? (
            <Menu title="With a scenario" systemImage="play.square.stack">
              {playable.map((sc) => <Button key={sc.id} title={sc.name} action={() => offerShortcut(JSON.stringify({ action: "play", id: sc.id, media: spotify.webUrl(media.uri) }))} />)}
            </Menu>
          ) : null}
        </Menu>
        <Button title="Open in Spotify" systemImage="arrow.up.forward.app" action={() => Safari.openURL(spotify.webUrl(media.uri))} />
        {saved ? (
          <Button
            title="Remove from library"
            systemImage="trash"
            role="destructive"
            action={async () => {
              const deleted = scenarios.filter((sc) => dependsOn(sc, media.uri)).length
              const inSchedules = s.schedules.some((x) => x.entries.some((e) => entryMedia(e).some((m) => m.uri === media.uri)))
              const message = deleted ? `${deleted} scenario${deleted > 1 ? "s" : ""} using it will be deleted too.` : scenarios.length || inSchedules ? "It is also removed from the scenarios and schedules that use it." : "It can be added again later."
              if (await Dialog.confirm({ title: `Remove “${media.name}”?`, message })) {
                removeMedia(media.uri)
                dismiss()
              }
            }}
          />
        ) : null}
      </Section>
    </List>
  )
}
