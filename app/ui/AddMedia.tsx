import { Button, HStack, List, Navigation, NavigationLink, Section, Spacer, Text, TextField, VStack, useEffect, useState } from "scripting"
import * as spotify from "../lib/spotify"
import { getState, saveMedia, useStore } from "../lib/store"
import { MediaRef, SpotifyPlaylist } from "../lib/types"
import { BusyRow, Cover, KIND_LABEL, presentSheet, useBusy } from "./common"
import { Shot } from "./Guide"

/** “Add from Spotify” sheet. Resolves with the saved item, or undefined when cancelled. */
export function addMedia(initial?: MediaRef): Promise<MediaRef | undefined> {
  return presentSheet<MediaRef>(<AddMedia initial={initial} />)
}

/** Reads a Spotify link from the clipboard; null with an alert if there is none. */
export async function readClipboardMedia(): Promise<MediaRef | null> {
  const text = (await Pasteboard.getString()) ?? ""
  const ref = await spotify.mediaFromInput(text)
  if (!ref) {
    await Dialog.alert({
      title: "No Spotify link found",
      message: "In Spotify open a playlist, album or song → Share → Copy link, then come back and tap “Paste link”.",
    })
  }
  return ref
}

function toRef(p: SpotifyPlaylist): MediaRef {
  return { uri: p.uri, kind: "playlist", name: p.name, owner: p.owner, imageUrl: p.imageUrl }
}

function AddMedia({ initial }: { initial?: MediaRef }) {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const { busy, run } = useBusy()
  const [preview, setPreview] = useState<MediaRef | null>(initial ?? null)
  const [text, setText] = useState("")

  async function paste() {
    await run("Reading link", async () => {
      const ref = await readClipboardMedia()
      if (ref) setPreview(ref)
    })
  }

  async function fromText(input = text) {
    await run("Reading link", async () => {
      const ref = await spotify.mediaFromInput(input)
      if (!ref) throw new Error("That does not look like a Spotify playlist, album or song link.")
      setPreview(ref)
      setText("")
    })
  }

  function save() {
    if (!preview) return
    saveMedia(preview)
    HapticFeedback.notificationSuccess()
    dismiss(preview)
  }

  return (
    <List
      navigationTitle="Add from Spotify"
      navigationBarTitleDisplayMode="inline"
      toolbar={{ cancellationAction: <Button title="Cancel" action={() => dismiss()} /> }}
    >
      {preview ? (
        <Section>
          <VStack spacing={10} frame={{ maxWidth: "infinity" }} padding={{ vertical: 8 }}>
            <Cover url={preview.imageUrl} size={180} radius={16} />
            <Text font="title3" fontWeight="bold" multilineTextAlignment="center">{preview.name}</Text>
            <Text foregroundStyle="secondaryLabel">{[KIND_LABEL[preview.kind], preview.owner].filter(Boolean).join(" · ")}</Text>
          </VStack>
          <Button title="Save" systemImage="checkmark.circle.fill" action={save} />
          <Button title="Choose a different link" systemImage="arrow.uturn.backward" action={() => setPreview(null)} />
        </Section>
      ) : (
        <>
          <Section header={<Text>Step 1</Text>}>
            <VStack alignment="leading" spacing={6}>
              <Text font="headline">Copy the link in Spotify</Text>
              <Text font="subheadline" foregroundStyle="secondaryLabel">Open a playlist, album or song, tap the share button, then “Copy link”.</Text>
            </VStack>
            <Shot name="spotify-1-share" />
            <Shot name="spotify-2-copy-link" />
            <Button title="Open Spotify" systemImage="arrow.up.forward.app" action={() => Safari.openURL("spotify:")} />
          </Section>
          <Section
            header={<Text>Step 2</Text>}
            footer={<Text>Sonos plays it with the Spotify account that is linked in the Sonos app. You can also share an item straight from Spotify to this script.</Text>}
          >
            <VStack alignment="leading" spacing={6}>
              <Text font="headline">Paste the link here</Text>
              <Text font="subheadline" foregroundStyle="secondaryLabel">Tap the button, or paste it into the field.</Text>
            </VStack>
            <Button title="Paste link from Spotify" systemImage="doc.on.clipboard" action={paste} />
            <TextField
              title="Link"
              value={text}
              onChanged={(v: string) => {
                setText(v)
                if (!busy && spotify.looksLikeMediaLink(v)) fromText(v)
              }}
              prompt="https://open.spotify.com/…"
              autocorrectionDisabled
              textInputAutocapitalization="never"
            />
            <Button title="Use link" systemImage="link" action={() => fromText()} />
            <BusyRow text={busy} />
          </Section>
        </>
      )}

      {preview || !s.spotifyConnected ? null : (
        <Section header={<Text>Spotify account</Text>}>
          <NavigationLink destination={<SpotifyBrowse onPick={(ref) => setPreview(ref)} />}>
            <HStack><Text>Search and my playlists</Text><Spacer /></HStack>
          </NavigationLink>
        </Section>
      )}
    </List>
  )
}

function SpotifyBrowse({ onPick }: { onPick: (ref: MediaRef) => void }) {
  const dismiss = Navigation.useDismiss()
  const { busy, run } = useBusy()
  const [mine, setMine] = useState<SpotifyPlaylist[]>([])
  const [results, setResults] = useState<SpotifyPlaylist[] | null>(null)
  const [query, setQuery] = useState("")

  useEffect(() => {
    if (getState().spotifyConnected) run("Loading playlists", async () => setMine(await spotify.myPlaylists()))
  }, [])

  async function search() {
    const q = query.trim()
    if (!q) return setResults(null)
    await run("Searching", async () => setResults(await spotify.searchPlaylists(q)))
  }

  const list = results ?? mine
  return (
    <List
      navigationTitle="Spotify"
      navigationBarTitleDisplayMode="inline"
      searchable={{ value: query, onChanged: (v: string) => { setQuery(v); if (!v.trim()) setResults(null) }, prompt: "Search playlists" }}
      onSubmit={{ triggers: "search", action: search }}
    >
      <BusyRow text={busy} />
      <Section header={<Text>{results ? `Results (${results.length})` : `My playlists (${mine.length})`}</Text>}>
        {list.map((p) => (
          <Button key={p.uri} action={() => { onPick(toRef(p)); dismiss() }}>
            <HStack>
              <Cover url={p.imageUrl} />
              <VStack alignment="leading">
                <Text lineLimit={1} foregroundStyle="label">{p.name}</Text>
                <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={1}>{p.owner}</Text>
              </VStack>
              <Spacer />
            </HStack>
          </Button>
        ))}
      </Section>
    </List>
  )
}
