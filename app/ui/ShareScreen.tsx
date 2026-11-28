import { Button, List, Navigation, NavigationStack, Section, Text, VStack } from "scripting"
import { newId, useStore } from "../lib/store"
import { PlaylistRef } from "../lib/types"
import { KeyValue } from "./common"
import { openPresetEditor } from "./PresetEditor"

/** Shown after a playlist was shared to the script (share sheet or Shortcut). It is already saved. */
export function presentShareScreen(playlist: PlaylistRef): Promise<void> {
  return Navigation.present({
    element: (
      <NavigationStack>
        <ShareScreen playlist={playlist} />
      </NavigationStack>
    ),
    modalPresentationStyle: "pageSheet",
  })
}

function ShareScreen({ playlist }: { playlist: PlaylistRef }) {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const presetsUsing = s.presets.filter((p) => p.playlist.uri === playlist.uri)

  return (
    <List
      navigationTitle="Playlist saved"
      navigationBarTitleDisplayMode="inline"
      toolbar={{ confirmationAction: <Button title="Done" action={() => dismiss()} /> }}
    >
      <Section footer={<Text>Saved to the playlist library of Sonos Spotify. You can use it in presets now.</Text>}>
        <VStack alignment="leading">
          <Text font="headline">{playlist.name}</Text>
          <Text font="caption" foregroundStyle="secondaryLabel">{playlist.uri}</Text>
        </VStack>
        {presetsUsing.length ? <KeyValue label="Used by" value={presetsUsing.map((p) => p.name).join(", ")} /> : null}
      </Section>
      <Section>
        <Button
          title="Create preset now"
          systemImage="plus.rectangle.on.rectangle"
          action={async () => {
            await openPresetEditor(
              {
                id: newId("p"),
                name: playlist.name,
                playlist,
                speakers: [],
                exclusive: true,
                volume: null,
                shuffle: false,
                strategy: s.settings.defaultStrategy,
              },
              true,
            )
            dismiss()
          }}
        />
        <Button title="Done" action={() => dismiss()} />
      </Section>
    </List>
  )
}
