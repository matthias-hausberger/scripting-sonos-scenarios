import { Button, HStack, Image, List, Navigation, Section, Spacer, Text, Toggle, VStack, useState } from "scripting"
import { describeSpeakers } from "../lib/scenario"
import { playOnSpeakers } from "../lib/play"
import { afterPlay } from "../lib/liveactivityStart"
import * as spotify from "../lib/spotify"
import { mediaUrisOf } from "../lib/steps"
import { removeMedia, useStore } from "../lib/store"
import { MediaRef } from "../lib/types"
import { BusyRow, Cover, KIND_LABEL, presentSheet, useBusy, useToast } from "./common"
import { selectSpeakers } from "./SpeakerSelect"
import { newScenario, openScenario } from "./ScenariosTab"

/** Detail sheet of a library item: play it on chosen speakers, or build a scenario around it. */
export function openMedia(media: MediaRef): Promise<void> {
  return presentSheet<void>(<MediaSheet uri={media.uri} />) as Promise<void>
}

function MediaSheet({ uri }: { uri: string }) {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const { busy, run } = useBusy()
  const { toast, show } = useToast()
  const [speakers, setSpeakers] = useState(s.settings.quickSpeakers)
  const [shuffle, setShuffle] = useState(false)
  const [loop, setLoop] = useState(false)
  const media = s.library.find((m) => m.uri === uri)
  if (!media) return <List navigationTitle="Removed" toolbar={{ confirmationAction: <Button title="Done" action={() => dismiss()} /> }}><Text>Removed from library</Text></List>
  const scenarios = s.scenarios.filter((sc) => mediaUrisOf(sc).includes(uri))

  return (
    <List
      navigationTitle={KIND_LABEL[media.kind]}
      navigationBarTitleDisplayMode="inline"
      toast={toast}
      toolbar={{ confirmationAction: <Button title="Done" action={() => dismiss()} /> }}
    >
      <Section>
        <VStack spacing={8} frame={{ maxWidth: "infinity" }} padding={{ vertical: 6 }}>
          <Cover url={media.imageUrl} size={190} radius={18} />
          <Text font="title3" fontWeight="bold" multilineTextAlignment="center">{media.name}</Text>
          {media.owner ? <Text foregroundStyle="secondaryLabel">{media.owner}</Text> : null}
        </VStack>
        <BusyRow text={busy} />
      </Section>

      <Section>
        <Toggle title="Shuffle" value={shuffle} onChanged={setShuffle} />
        <Toggle title="Loop" value={loop} onChanged={setLoop} />
      </Section>

      <Section header={<Text>Play</Text>} footer={<Text>The first selected speaker leads the group. “Keep” leaves a speaker’s volume as it is.</Text>}>
        <Button
          action={async () => {
            const chosen = await selectSpeakers(speakers)
            if (chosen) setSpeakers(chosen)
          }}
        >
          <HStack>
            <Text foregroundStyle="label">Speakers</Text>
            <Spacer />
            <Text foregroundStyle="secondaryLabel" lineLimit={2} multilineTextAlignment="trailing">{describeSpeakers(speakers)}</Text>
            <Image systemName="chevron.right" foregroundStyle="tertiaryLabel" />
          </HStack>
        </Button>
        <Button
          title="Play"
          systemImage="play.circle.fill"
          action={async () => {
            let chosen = speakers
            if (chosen.length === 0) {
              const picked = await selectSpeakers(chosen)
              if (!picked) return
              chosen = picked
              setSpeakers(picked)
            }
            await run("Play", async (status) => {
              show(await playOnSpeakers(chosen, media, { shuffle, loop, onStatus: status }))
              afterPlay()
            })
          }}
        />
      </Section>

      <Section header={<Text>Scenarios</Text>} footer={<Text>A scenario saves this item together with its speakers, so a Shortcut can start it.</Text>}>
        {scenarios.map((sc) => (
          <Button key={sc.id} action={() => openScenario(sc)}>
            <HStack>
              <Text foregroundStyle="label">{sc.name}</Text>
              <Spacer />
              <Image systemName="chevron.right" foregroundStyle="tertiaryLabel" />
            </HStack>
          </Button>
        ))}
        <Button title="New scenario" systemImage="plus.rectangle.on.rectangle" action={() => newScenario(media)} />
      </Section>

      <Section>
        <Button title="Open in Spotify" systemImage="arrow.up.forward.app" action={() => Safari.openURL(spotify.webUrl(media.uri))} />
        <Button
          title="Remove from library"
          systemImage="trash"
          role="destructive"
          action={async () => {
            const message = scenarios.length ? `${scenarios.length} scenario${scenarios.length > 1 ? "s" : ""} using it will be deleted too.` : "It can be added again later."
            if (await Dialog.confirm({ title: `Remove “${media.name}”?`, message })) {
              removeMedia(media.uri)
              dismiss()
            }
          }}
        />
      </Section>
    </List>
  )
}
