import { Button, List, Navigation, Section, Text, VStack } from "scripting"
import { MediaRef } from "../lib/types"
import { Cover, KIND_LABEL, presentSheet } from "./common"
import { newScenario } from "./ScenariosTab"

/** Shown after something was shared to the script (share sheet or Shortcut). It is already saved. */
export function presentShareScreen(media: MediaRef): Promise<void> {
  return presentSheet<void>(<ShareScreen media={media} />) as Promise<void>
}

function ShareScreen({ media }: { media: MediaRef }) {
  const dismiss = Navigation.useDismiss()
  return (
    <List
      navigationTitle={`${KIND_LABEL[media.kind]} saved`}
      navigationBarTitleDisplayMode="inline"
      toolbar={{ confirmationAction: <Button title="Done" action={() => dismiss()} /> }}
    >
      <Section footer={<Text>Saved to your library. Open the script to play it or build a scenario around it.</Text>}>
        <VStack spacing={8} frame={{ maxWidth: "infinity" }} padding={{ vertical: 6 }}>
          <Cover url={media.imageUrl} size={160} radius={16} />
          <Text font="title3" fontWeight="bold" multilineTextAlignment="center">{media.name}</Text>
        </VStack>
      </Section>
      <Section>
        <Button
          title="Create scenario now"
          systemImage="plus.rectangle.on.rectangle"
          action={async () => {
            await newScenario(media)
            dismiss()
          }}
        />
        <Button title="Done" action={() => dismiss()} />
      </Section>
    </List>
  )
}
