import { Button, HStack, List, Navigation, Script, Section, Spacer, Text, VStack } from "scripting"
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
            "Open a scenario and tap Create iOS Shortcut. The config is copied to your clipboard. Without a scenario: Scenarios → Create iOS Shortcut directly.",
            "Tap Open Shortcut and add it. When it asks for the config, paste.",
          ]}
        />
        <Text font="caption" foregroundStyle="secondaryLabel">Scenarios can also add or remove speakers and change volumes; build them with “Change groups or volume…”.</Text>
        <Text font="caption" foregroundStyle="secondaryLabel">Other inputs: “list”, “status”, “pause”, “toggle”, “next”, “previous”, “volume_up” and “volume_down”.</Text>
        <Button title="Open Shortcuts" systemImage="arrow.up.forward.app" action={() => Safari.openURL("shortcuts://")} />
      </Section>
      <Section header={<Text>Magic</Text>} footer={<Text>The step itself explains what it does with the options you choose.</Text>}>
        <Steps
          lines={[
            "Edit a scenario → Add step → Play, then set the action to Magic. Choose speakers and music (always the same, or by time of day).",
            "Create iOS Shortcut for the scenario and use it with NFC, Siri or the Home Screen.",
            "To always play a copied link, add \"playNow\" with a variable to the config in your Shortcut. When it is empty, magic works as usual.",
          ]}
        />
      </Section>

      <Section header={<Text>If-then Shortcuts</Text>} footer={<Text>Example: one button for the pool speaker. On failure the answer is a text starting with “Error:”.</Text>}>
        <Steps
          lines={[
            "Get the config: Scenarios → Create iOS Shortcut directly → Get status info → choose the speaker.",
            "In Shortcuts add Run Intent Script (Scripting) with this script and the config in Texts.",
            "Add Get Dictionary from Input, then Get Dictionary Value for “situation”.",
            "If it is “playing”: run a Pause config for the speaker with “Pause the whole group” turned off.",
            "Otherwise, if “situation” is “elsewhere”: run an Add speaker to a group config (to whatever is playing).",
            "Otherwise (“idle”): run a Play config for the speaker.",
          ]}
        />
        <Text font="caption" foregroundStyle="secondaryLabel">Other values: “state” (playing, paused, stopped), “volume” (0–100), “grouped”, “coordinator”, “members”, “title”, “artist”, “album”, “anythingPlaying” and “playingSpeakers”.</Text>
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
            "Or use Share as file and, on the other phone, share the file to Scripting.",
            "Settings → Share and import → Share my setup sends everything at once.",
          ]}
        />
      </Section>

      <Section header={<Text>Share from Spotify</Text>}>
        <Steps
          lines={[
            "In Spotify: Share → More (⋯) → Scripting → this script.",
            "Choose speakers and tap Play (this also saves the item), or only Save to library.",
            "Or copy the link and use Add from Spotify → Paste link.",
          ]}
        />
      </Section>

    </List>
  )
}
