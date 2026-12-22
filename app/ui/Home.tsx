import { Button, HStack, Image, List, Navigation, NavigationStack, Script, ScrollView, Section, Spacer, Tab, TabView, Text, VStack, useEffect, useState } from "scripting"
import { NO_SPEAKERS_HELP, scanSpeakers } from "../lib/play"
import { byLastPlayed, markBootFinished, useStore } from "../lib/store"
import { logger } from "../lib/log"
import { MediaKind, MediaRef } from "../lib/types"
import { AddCard, MediaCard, MediaRow, Prompt, Shelf, useBusy, useToast, BusyRow } from "./common"
import { addMedia } from "./AddMedia"
import { openLinkFrom, openMedia } from "./MediaSheet"
import { NowPlayingSection } from "./NowPlaying"
import { ScenariosTab } from "./ScenariosTab"
import { openSettings } from "./Settings"

/** How many items each shelf on Home shows; its title opens the full list. */
const SHELF_SIZE = 10

function LibraryList({ title, kinds }: { title: string; kinds: MediaKind[] }) {
  const s = useStore()
  const { toast, show } = useToast()
  const [query, setQuery] = useState("")
  const search = query.trim().toLowerCase()
  const items = byLastPlayed(s.library).filter((m) => kinds.includes(m.kind) && `${m.name} ${m.owner ?? ""}`.toLowerCase().includes(search))

  async function add() {
    const added = await addMedia()
    if (added) show(`Saved “${added.name}”`)
  }

  return (
    <List navigationTitle={title} navigationBarTitleDisplayMode="inline" toast={toast} searchable={{ value: query, onChanged: setQuery, prompt: "Search" }}>
      <Section>
        <Button title="Add" systemImage="plus" action={add} />
      </Section>
      {items.length === 0 ? <Text foregroundStyle="secondaryLabel">Nothing found.</Text> : null}
      {items.map((m) => <MediaRow key={m.uri} media={m} onTap={() => openMedia(m)} />)}
    </List>
  )
}

function HomeTab() {
  const s = useStore()
  const { busy, run } = useBusy()
  const { toast, show } = useToast()
  const visible = s.speakers.filter((x) => !x.invisible)
  const library = byLastPlayed(s.library)
  const playlists = library.filter((m) => m.kind === "playlist")
  const others = library.filter((m) => m.kind !== "playlist")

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
          topBarTrailing: [
            <Button title="Add from Spotify" systemImage="plus" action={add} />,
            <Button title="Settings" systemImage="gearshape" action={() => openSettings()} />,
          ],
        }}
      >
        <VStack alignment="leading" spacing={26} padding={{ vertical: 8 }}>
          {busy ? <HStack padding={{ horizontal: 20 }}><BusyRow text={busy} /></HStack> : null}

          <NowPlayingSection />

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
            <Shelf title="Playlists" destination={<LibraryList title="Playlists" kinds={["playlist"]} />}>
              {playlists.slice(0, SHELF_SIZE).map((m: MediaRef) => <MediaCard key={m.uri} media={m} onTap={() => openMedia(m)} />)}
              <AddCard label="Add playlist" onTap={add} />
            </Shelf>
          )}

          {others.length ? (
            <Shelf title="Albums & Songs" destination={<LibraryList title="Albums & Songs" kinds={["album", "track"]} />}>
              {others.slice(0, SHELF_SIZE).map((m: MediaRef) => <MediaCard key={m.uri} media={m} onTap={() => openMedia(m)} />)}
              <AddCard label="Add album or song" onTap={add} />
            </Shelf>
          ) : null}

          {s.library.length > 0 ? (
            <VStack padding={{ horizontal: 20 }}>
              <Button action={add} buttonStyle="bordered" tint="systemGreen" controlSize="large">
                <HStack spacing={8} frame={{ maxWidth: "infinity" }}>
                  <Spacer />
                  <Image systemName="plus.circle.fill" />
                  <Text font="headline">Add from Spotify</Text>
                  <Spacer />
                </HStack>
              </Button>
            </VStack>
          ) : null}
        </VStack>
      </ScrollView>
    </NavigationStack>
  )
}

const log = logger("home")

/** `params`: what the script was started with; a Spotify link in it opens its play screen. */
export function Home({ params }: { params: Record<string, any> }) {
  const s = useStore()
  const [tab, setTab] = useState(0)

  useEffect(() => {
    markBootFinished()
    // Waits for Home to finish appearing; a sheet presented during that is dropped.
    setTimeout(() => openLinkFrom(params), 600)
    // A share-sheet shortcut that runs the script while it is open resumes it with the link instead.
    return Script.onResume((e) => {
      log.info("Resumed", { queryParameters: e.queryParameters })
      openLinkFrom(e.queryParameters)
    })
  }, [])

  return (
    <TabView tabIndex={tab} onTabIndexChanged={setTab}>
      <Tab title="Home" systemImage="house" value={0}>
        <HomeTab />
      </Tab>
      <Tab title="Shortcuts" systemImage="square.stack.3d.up.fill" value={1}>
        <NavigationStack>
          <ScenariosTab />
        </NavigationStack>
      </Tab>
    </TabView>
  )
}
