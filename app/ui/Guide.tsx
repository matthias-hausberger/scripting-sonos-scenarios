import { Button, HStack, List, Navigation, Script, Section, Spacer, Text, VStack } from "scripting"
import { useStore } from "../lib/store"
import { presentSheet } from "./common"

export function openGuide(): Promise<void> {
  return presentSheet<void>(<Guide />) as Promise<void>
}

function Steps({ lines }: { lines: string[] }) {
  return (
    <VStack alignment="leading" spacing={6}>
      {lines.map((line, i) => (
        <HStack key={String(i)} alignment="top">
          <Text font="subheadline" foregroundStyle="secondaryLabel">{`${i + 1}.`}</Text>
          <Text font="subheadline">{line}</Text>
          <Spacer />
        </HStack>
      ))}
    </VStack>
  )
}

/** Short reference: Shortcuts, widget and sharing from Spotify. */
function Guide() {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  return (
    <List
      navigationTitle="Help"
      navigationBarTitleDisplayMode="inline"
      toolbar={{ confirmationAction: <Button title="Done" action={() => dismiss()} /> }}
    >
      <Section header={<Text>Start a scenario with a Shortcut</Text>}>
        <Steps
          lines={[
            "Open a scenario and tap Create shortcut. This copies the shortcut info and opens Shortcuts.",
            "Add the action Scripting → Run Intent Script and choose this script. If speakers cannot be reached from the Shortcuts extension, use Run Intent in App.",
            "In the action tap Texts (not Parameter) and paste the copied info.",
            "Turn off “Open When Run” and “Show When Run” so the app stays closed while the scenario starts.",
          ]}
        />
        <Text font="caption" foregroundStyle="secondaryLabel">Scenarios can also add or remove speakers and change volumes; build them with “Change groups or volume…”.</Text>
        <Text font="caption" foregroundStyle="secondaryLabel">Other inputs: “list”, “pause”, “toggle”, “next”, “previous”, “volume_up” and “volume_down”.</Text>
        {s.settings.shortcutTemplateUrl ? (
          <Button title="Install Shortcut template" systemImage="square.and.arrow.down" action={() => Safari.openURL(s.settings.shortcutTemplateUrl)} />
        ) : null}
        <Button title="Open Shortcuts" systemImage="arrow.up.forward.app" action={() => Safari.openURL("shortcuts://")} />
      </Section>
      <Section header={<Text>Widget and Live Activity</Text>} footer={<Text>The widget and the Live Activity show where music plays and give you previous, play/pause, next and volume buttons. They do not show the song: iOS does not let the script keep them current in the background.</Text>}>
        <Steps
          lines={[
            "Long-press the Home Screen → + → Scripting → pick a size → Add.",
            `Long-press the widget → Edit Widget → Script: “${Script.name}”.`,
            "Parameter: leave empty for the playback buttons (scenario buttons when nothing plays). Type “scenarios” to always show scenario buttons, or a scenario id or name for a single button.",
          ]}
        />
      </Section>

      <Section header={<Text>Share scenarios with other phones</Text>} footer={<Text>Everything keeps its id. Importing a newer version later updates it; items you changed more recently stay.</Text>}>
        <Steps
          lines={[
            "Open a scenario → Share scenario (AirDrop, Messages). The link contains the scenario and its items.",
            "On the other phone open the link (it asks to open Scripting) and tap Import.",
            "Or use Share as file and, on the other phone, share the file to Scripting. Turn on Files in the script’s Intent settings once.",
            "Settings → Share and import → Share my setup sends everything at once.",
          ]}
        />
      </Section>

      <Section header={<Text>Share from Spotify</Text>}>
        <Steps
          lines={[
            `Once: in Scripting open “${Script.name}” → Intent settings and turn on URLs and Text.`,
            "In Spotify: Share → More (⋯) → Scripting → this script.",
            "Or copy the link and use Add from Spotify → Paste link.",
          ]}
        />
      </Section>

    </List>
  )
}
