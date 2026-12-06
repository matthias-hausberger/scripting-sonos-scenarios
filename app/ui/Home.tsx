import { Button, HStack, Image, List, Navigation, NavigationStack, Script, ScrollView, Section, Tab, TabView, Text, VStack, useEffect, useState } from "scripting"
import { NO_SPEAKERS_HELP, scanSpeakers } from "../lib/play"
import { markBootFinished, useStore } from "../lib/store"
import { MediaRef } from "../lib/types"
import { AddCard, MediaCard, Prompt, Shelf, useBusy, useToast, BusyRow } from "./common"
import { addMedia } from "./AddMedia"
import { openMedia } from "./MediaSheet"
import { MiniPlayer } from "./NowPlaying"
import { PresetsTab } from "./PresetsTab"
import { ScenariosTab, newScenario, openScenario } from "./ScenariosTab"
import { openSettings } from "./Settings"
import { coverOf, describeScenario } from "../lib/scenario"

function HomeTab() {
  const s = useStore()
  const { busy, run } = useBusy()
  const { toast, show } = useToast()
  const visible = s.speakers.filter((x) => !x.invisible)
  const playlists = s.library.filter((m) => m.kind === "playlist")
  const others = s.library.filter((m) => m.kind !== "playlist")

  async function scan() {
    await run("Looking for speakers", async (status) => {
      const found = await scanSpeakers(false, status)
      if (!found) await Dialog.alert({ title: "No speakers found", message: NO_SPEAKERS_HELP })
      else show(`${found.length} speakers found`)
    })
  }

  async function add() {
    const added = await addMedia()
    if (added) show(`Saved “${added.name}”`)
  }

  return (
    <NavigationStack>
      <ScrollView
        navigationTitle="Home"
        navigationBarTitleDisplayMode="large"
        toast={toast}
        toolbar={{
          topBarLeading: <Button title="Close" systemImage="xmark" action={() => Script.exit()} />,
          topBarTrailing: <Button title="Settings" systemImage="gearshape" action={() => openSettings()} />,
        }}
        safeAreaInset={{ bottom: { content: <MiniPlayer /> } }}
      >
        <VStack alignment="leading" spacing={26} padding={{ vertical: 8 }}>
          {busy ? <HStack padding={{ horizontal: 20 }}><BusyRow text={busy} /></HStack> : null}

          {visible.length === 0 ? (
            <VStack padding={{ horizontal: 20 }}>
              <Prompt
                icon="hifispeaker.2.fill"
                title="Find your Sonos speakers"
                text="Make sure your iPhone is on the same Wi-Fi as your speakers. iOS asks for Local Network access once."
                primary={{ title: "Find speakers", action: scan }}
              />
            </VStack>
          ) : null}

          {s.library.length === 0 ? (
            <VStack padding={{ horizontal: 20 }}>
              <Prompt
                icon="music.note.list"
                title="Add your first playlist"
                text="Open Spotify, copy the link of a playlist, album or song and paste it here."
                primary={{ title: "Add from Spotify", action: add }}
              />
            </VStack>
          ) : (
            <Shelf title="Playlists">
              {playlists.map((m: MediaRef) => <MediaCard key={m.uri} media={m} onTap={() => openMedia(m)} />)}
              <AddCard label="Add playlist" onTap={add} />
            </Shelf>
          )}

          {others.length ? (
            <Shelf title="Albums & Songs">
              {others.map((m: MediaRef) => <MediaCard key={m.uri} media={m} onTap={() => openMedia(m)} />)}
              <AddCard label="Add album or song" onTap={add} />
            </Shelf>
          ) : null}

          {s.scenarios.length ? (
            <Shelf title="Scenarios">
              {s.scenarios.map((sc) => (
                <MediaCard key={sc.id} media={coverOf(sc)} icon="slider.horizontal.3" title={sc.name} subtitle={describeScenario(sc)} onTap={() => openScenario(sc)} />
              ))}
              <AddCard label="New scenario" onTap={() => newScenario()} />
            </Shelf>
          ) : s.library.length > 0 ? (
            <VStack padding={{ horizontal: 20 }}>
              <Prompt
                icon="play.square.stack.fill"
                title="Create a scenario"
                text="A scenario plays something on a preset (speakers and volumes). Shortcuts start scenarios."
                primary={{ title: "New scenario", action: () => newScenario() }}
              />
            </VStack>
          ) : null}
        </VStack>
      </ScrollView>
    </NavigationStack>
  )
}

export function Home() {
  const s = useStore()
  const [tab, setTab] = useState(0)

  useEffect(() => {
    markBootFinished()
  }, [])

  return (
    <TabView tabIndex={tab} onTabIndexChanged={setTab}>
      <Tab title="Home" systemImage="house" value={0}>
        <HomeTab />
      </Tab>
      <Tab title="Presets" systemImage="hifispeaker.2" value={1}>
        <NavigationStack>
          <PresetsTab />
        </NavigationStack>
      </Tab>
      <Tab title="Scenarios" systemImage="play.square.stack" value={2}>
        <NavigationStack>
          <ScenariosTab />
        </NavigationStack>
      </Tab>
    </TabView>
  )
}
