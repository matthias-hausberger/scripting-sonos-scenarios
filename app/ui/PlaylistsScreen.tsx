import { Button, HStack, Image, List, Menu, Navigation, NavigationLink, NavigationStack, Section, Spacer, Text, VStack, useEffect, useState } from "scripting"
import { playPreset } from "../lib/play"
import * as spotify from "../lib/spotify"
import { getState, newId, removePlaylist, savePlaylist, useStore } from "../lib/store"
import { PlaylistRef, Preset, SpotifyPlaylist } from "../lib/types"
import { BusyRow, KeyValue, copy, useBusy, useToast } from "./common"
import { openPresetEditor } from "./PresetEditor"

/** Presents the playlist list as a picker; resolves with the chosen playlist or null. */
export async function pickPlaylist(): Promise<PlaylistRef | null> {
  const result = await Navigation.present<PlaylistRef>({
    element: (
      <NavigationStack>
        <PlaylistsScreen picking />
      </NavigationStack>
    ),
    modalPresentationStyle: "pageSheet",
  })
  return result ?? null
}

/** Reads a Spotify link from the clipboard and saves it. Returns the playlist, or null with an alert. */
export async function addFromClipboard(): Promise<PlaylistRef | null> {
  const text = (await Pasteboard.getString()) ?? ""
  const ref = await spotify.playlistFromInput(text)
  if (!ref) {
    await Dialog.alert({
      title: "No Spotify link on the clipboard",
      message: "In Spotify, open a playlist → ⋯ or Share → Copy link. Then try again.",
    })
    return null
  }
  savePlaylist(ref)
  return ref
}

function toRef(p: SpotifyPlaylist): PlaylistRef {
  return { uri: p.uri, name: p.name, owner: p.owner, imageUrl: p.imageUrl }
}

interface Row {
  ref: PlaylistRef
  subtitle: string
}

export function PlaylistsScreen({ picking = false }: { picking?: boolean }) {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const { busy, run } = useBusy()
  const { toast, show } = useToast()
  const [mine, setMine] = useState<SpotifyPlaylist[]>([])
  const [results, setResults] = useState<SpotifyPlaylist[] | null>(null)
  const [query, setQuery] = useState("")

  async function loadMine() {
    if (!getState().spotifyConnected) return
    await run("Loading playlists", async () => setMine(await spotify.myPlaylists()))
  }

  useEffect(() => {
    loadMine()
  }, [])

  async function search() {
    const q = query.trim()
    if (!q) {
      setResults(null)
      return
    }
    await run("Searching", async () => {
      const ref = await spotify.playlistFromInput(q)
      if (ref) {
        savePlaylist(ref)
        setQuery("")
        setResults(null)
        show(`Saved “${ref.name}”`)
        return
      }
      if (!getState().spotifyConnected) throw new Error("Searching by name needs the optional Spotify login. Paste a playlist link instead.")
      setResults(await spotify.searchPlaylists(q))
    })
  }

  function choose(ref: PlaylistRef) {
    savePlaylist(ref)
    dismiss(ref)
  }

  function row({ ref, subtitle }: Row, saved: boolean) {
    const content = (
      <HStack>
        <VStack alignment="leading">
          <Text lineLimit={1} foregroundStyle="label">{ref.name}</Text>
          <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={1}>{subtitle}</Text>
        </VStack>
        <Spacer />
        {picking ? <Image systemName="plus.circle" foregroundStyle="systemGreen" /> : null}
      </HStack>
    )
    const swipe = saved
      ? { actions: [<Button title="Remove" role="destructive" action={() => removePlaylist(ref.uri)} />] }
      : { actions: [<Button title="Save" tint="systemGreen" action={() => { savePlaylist(ref); show(`Saved “${ref.name}”`) }} />] }
    if (picking) {
      return (
        <Button key={ref.uri} action={() => choose(ref)} trailingSwipeActions={swipe}>
          {content}
        </Button>
      )
    }
    return (
      <NavigationLink key={ref.uri} destination={<PlaylistDetail playlist={ref} />} trailingSwipeActions={swipe}>
        {content}
      </NavigationLink>
    )
  }

  const filter = (name: string) => !query.trim() || results !== null || name.toLowerCase().includes(query.trim().toLowerCase())
  const savedRows: Row[] = s.playlists.filter((p) => filter(p.name)).map((p) => ({ ref: p, subtitle: p.owner || p.uri }))
  const apiRow = (p: SpotifyPlaylist): Row => ({ ref: toRef(p), subtitle: [p.owner, p.total != null ? `${p.total} tracks` : null].filter(Boolean).join(" · ") })

  return (
    <List
      navigationTitle={picking ? "Choose Playlist" : "Playlists"}
      navigationBarTitleDisplayMode="inline"
      toast={toast}
      refreshable={loadMine}
      searchable={{
        value: query,
        onChanged: (v: string) => {
          setQuery(v)
          if (!v.trim()) setResults(null)
        },
        prompt: s.spotifyConnected ? "Search Spotify or paste a link" : "Paste a Spotify link",
      }}
      onSubmit={{ triggers: "search", action: search }}
      toolbar={picking ? { cancellationAction: <Button title="Cancel" action={() => dismiss()} /> } : undefined}
    >
      <Section
        header={<Text>Add</Text>}
        footer={
          <Text>
            {`Share a playlist from the Spotify app to this script, or copy its link and tap “Add from clipboard”. No Spotify developer app is needed for that.${s.spotifyConnected ? "" : " Searching by name needs the optional Spotify login (Setup → Spotify)."}`}
          </Text>
        }
      >
        <BusyRow text={busy} />
        <Button
          title="Add from clipboard"
          systemImage="doc.on.clipboard"
          action={() =>
            run("Adding", async () => {
              const ref = await addFromClipboard()
              if (!ref) return
              if (picking) dismiss(ref)
              else show(`Saved “${ref.name}”`)
            })
          }
        />
        <Button title="Open Spotify" systemImage="arrow.up.forward.app" action={() => Safari.openURL("spotify:")} />
      </Section>

      {results ? (
        <Section header={<Text>{`Search results (${results.length})`}</Text>} footer={<Text>Development-mode apps get 10 results per page; this loads up to 30. Spotify-owned editorial playlists are not returned to new apps, but you can paste their link.</Text>}>
          {results.map((p) => row(apiRow(p), false))}
        </Section>
      ) : null}

      <Section header={<Text>{`Saved (${s.playlists.length})`}</Text>}>
        {s.playlists.length === 0 ? <Text foregroundStyle="secondaryLabel">Nothing saved yet.</Text> : null}
        {savedRows.map((r) => row(r, true))}
      </Section>

      {s.spotifyConnected ? (
        <Section header={<Text>{`My Spotify playlists (${mine.length})`}</Text>}>
          {mine.filter((p) => filter(p.name)).map((p) => row(apiRow(p), s.playlists.some((x) => x.uri === p.uri)))}
        </Section>
      ) : null}
    </List>
  )
}

function PlaylistDetail({ playlist }: { playlist: PlaylistRef }) {
  const s = useStore()
  const { busy, run } = useBusy()
  const { toast, show } = useToast()
  const speakers = s.speakers.filter((x) => !x.invisible)
  const saved = s.playlists.find((p) => p.uri === playlist.uri)
  const current = saved ?? playlist

  async function testPlay(uuid: string) {
    const preset: Preset = {
      id: "test",
      name: "Test",
      playlist: current,
      speakers: [uuid],
      exclusive: false,
      volume: null,
      shuffle: false,
      strategy: s.settings.defaultStrategy,
    }
    await run("Test play", async (status) => show(await playPreset(preset, { onStatus: status })))
  }

  async function rename() {
    const name = await Dialog.prompt({ title: "Rename", defaultValue: current.name, placeholder: "Playlist name" })
    if (name?.trim()) savePlaylist({ ...current, name: name.trim() })
  }

  return (
    <List navigationTitle={current.name} navigationBarTitleDisplayMode="inline" toast={toast}>
      <Section>
        {current.owner ? <KeyValue label="Owner" value={current.owner} /> : null}
        <KeyValue label="URI" value={current.uri} />
        <Button title="Copy URI" systemImage="doc.on.doc" action={async () => { await copy(current.uri); show("Copied") }} />
        <Button title="Open in Spotify" systemImage="arrow.up.forward.app" action={() => Safari.openURL(spotify.webUrl(current.uri))} />
      </Section>
      <Section header={<Text>Library</Text>}>
        {saved ? (
          <Button title="Rename" systemImage="pencil" action={rename} />
        ) : (
          <Button title="Save to library" systemImage="tray.and.arrow.down" action={() => { savePlaylist(playlist); show("Saved") }} />
        )}
        {saved ? <Button title="Remove from library" role="destructive" systemImage="trash" action={() => removePlaylist(playlist.uri)} /> : null}
      </Section>
      <Section header={<Text>Use</Text>}>
        <BusyRow text={busy} />
        <Button
          title="Create preset"
          systemImage="plus.rectangle.on.rectangle"
          action={() => {
            savePlaylist(current)
            openPresetEditor(
              {
                id: newId("p"),
                name: current.name,
                playlist: current,
                speakers: [],
                exclusive: true,
                volume: null,
                shuffle: false,
                strategy: s.settings.defaultStrategy,
              },
              true,
            )
          }}
        />
        <Menu title="Play now on…" systemImage="play.circle">
          {speakers.map((sp) => (
            <Button key={sp.uuid} title={sp.name} action={() => testPlay(sp.uuid)} />
          ))}
        </Menu>
      </Section>
    </List>
  )
}
