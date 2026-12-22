import { Button, HStack, Image, List, Navigation, ProgressView, Section, Spacer, Text, VStack, ZStack, useEffect, useState } from "scripting"
import { describeSpeakers } from "../lib/scenario"
import { PlayingGroup, currentlyPlaying, playOnSpeakers } from "../lib/play"
import { afterPlay } from "../lib/liveactivityStart"
import * as spotify from "../lib/spotify"
import { entryMedia, withoutMediaInEntries } from "../lib/steps"
import { removeMedia, saveMedia, useStore } from "../lib/store"
import { MediaRef, SpeakerVolume } from "../lib/types"
import { BusyRow, Cover, KIND_LABEL, presentSheet, useBusy, useToast } from "./common"
import { isSameGroup, selectSpeakers } from "./SpeakerSelect"

/** A round on/off button like shuffle and repeat on a player: green when on. */
function ModeButton({ icon, label, on, onTap }: { icon: string; label: string; on: boolean; onTap: () => void }) {
  return (
    <Button action={onTap} buttonStyle="plain" accessibilityLabel={`${label} ${on ? "on" : "off"}`}>
      <Image
        systemName={icon}
        font={20}
        fontWeight="semibold"
        foregroundStyle={on ? "systemGreen" : "secondaryLabel"}
        frame={{ width: 52, height: 52 }}
        background={{ style: on ? "rgba(52,199,89,0.2)" : "tertiarySystemFill", shape: "circle" }}
      />
    </Button>
  )
}

/**
 * Opens the play screen for a Spotify link anywhere in `params`, e.g. the input a share-sheet shortcut passes when it
 * runs the script. Resolves false when there is none.
 */
export async function openLinkFrom(params: Record<string, any> | null): Promise<boolean> {
  const text = params ? JSON.stringify(params) : ""
  if (!spotify.parseMediaInput(text) && !/spotify\.link|spoti\.fi/.test(text)) return false
  const media = await spotify.mediaFromInput(text)
  if (!media) return false
  await openMedia(media)
  return true
}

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
  // Until the user picks something: the first group that is playing, otherwise the last selection.
  const speakers = chosen ?? playing?.[0]?.members.map((m) => ({ uuid: m.uuid, volume: null })) ?? s.settings.quickSpeakers
  const loading = chosen === null && playing === null
  const current = playing?.find((g) => isSameGroup(g, speakers))

  async function pick() {
    const picked = await selectSpeakers(speakers)
    if (picked) setChosen(picked)
    return picked
  }

  async function play() {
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
        <VStack spacing={18} frame={{ maxWidth: "infinity" }} padding={{ vertical: 10 }}>
          <VStack spacing={6}>
            <Cover url={media.imageUrl} size={220} radius={18} />
            <Text font="title2" fontWeight="bold" multilineTextAlignment="center" padding={{ top: 8 }}>{media.name}</Text>
            {media.owner ? <Text foregroundStyle="secondaryLabel" multilineTextAlignment="center">{media.owner}</Text> : null}
          </VStack>
          <HStack>
            <Spacer />
            <ModeButton icon="shuffle" label="Shuffle" on={shuffle} onTap={() => setShuffle(!shuffle)} />
            <Spacer />
            <Button buttonStyle="plain" disabled={loading || !!busy} accessibilityLabel="Play" action={play}>
              <ZStack frame={{ width: 84, height: 84 }} background={{ style: loading ? "systemGray3" : "systemGreen", shape: "circle" }}>
                {busy ? <ProgressView progressViewStyle="circular" tint="white" controlSize="large" /> : <Image systemName="play.fill" font={34} foregroundStyle="white" padding={{ leading: 5 }} />}
              </ZStack>
            </Button>
            <Spacer />
            <ModeButton icon="repeat" label="Loop" on={loop} onTap={() => setLoop(!loop)} />
            <Spacer />
          </HStack>
          <Text font="footnote" foregroundStyle={shuffle || loop ? "systemGreen" : "secondaryLabel"}>
            {[shuffle ? "Shuffle on" : "", loop ? "Loop on" : ""].filter(Boolean).join(" · ") || "In order, plays once"}
          </Text>
        </VStack>
        <BusyRow text={busy} />
      </Section>

      <Section footer={<Text>{`If one of these speakers is playing, its whole group gets this, otherwise only these speakers. A number after a name is the volume it gets.${media.kind === "track" ? " A song is slipped into the playing queue, which continues afterwards." : ""}`}</Text>}>
        <Button disabled={loading} action={pick}>
          <HStack>
            <Image systemName="hifispeaker.2.fill" foregroundStyle="systemGreen" />
            <Text foregroundStyle="label">Play on</Text>
            <Spacer />
            <VStack alignment="trailing">
              <Text foregroundStyle="secondaryLabel" lineLimit={2} multilineTextAlignment="trailing">{loading ? "Looking…" : describeSpeakers(speakers)}</Text>
              {current ? <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={1}>{`Playing ${current.title}`.trim()}</Text> : null}
            </VStack>
            <Image systemName="chevron.right" foregroundStyle="tertiaryLabel" />
          </HStack>
        </Button>
      </Section>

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
        <Button title="Open in Spotify" systemImage="arrow.up.forward.app" action={() => Safari.openURL(spotify.webUrl(media.uri))} />
        {saved ? (
          <Button
            title="Remove from library"
            systemImage="trash"
            role="destructive"
            action={async () => {
              const using = s.schedules.filter((x) => x.entries.some((e) => entryMedia(e).some((m) => m.uri === media.uri)))
              const only = using.filter((x) => withoutMediaInEntries(x.entries, media.uri).length === 0)
              if (only.length) return void Dialog.alert({ title: "Still needed", message: `It is the only music of ${only.map((x) => `“${x.name}”`).join(", ")}. Choose other music in ${only.length > 1 ? "these schedules" : "this schedule"} first.` })
              const message = using.length ? `It is also removed from ${using.map((x) => `“${x.name}”`).join(", ")}.` : "It can be added again later."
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
