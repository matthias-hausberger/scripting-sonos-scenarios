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
        <Text font="caption" foregroundStyle="secondaryLabel">Other inputs: “list”, “pause”, “toggle”, “next”, “volume_up” and “volume_down”.</Text>
        {s.settings.shortcutTemplateUrl ? (
          <Button title="Install Shortcut template" systemImage="square.and.arrow.down" action={() => Safari.openURL(s.settings.shortcutTemplateUrl)} />
        ) : null}
        <Button title="Open Shortcuts" systemImage="arrow.up.forward.app" action={() => Safari.openURL("shortcuts://")} />
      </Section>
      <Section header={<Text>Widget and Live Activity</Text>} footer={<Text>Widgets cannot update every second; iOS refreshes them every few minutes and right after you press one of their buttons. For a live view use the Live Activity (Settings → Now playing).</Text>}>
        <Steps
          lines={[
            "Long-press the Home Screen → + → Scripting → pick a size → Add.",
            `Long-press the widget → Edit Widget → Script: “${Script.name}”.`,
            "Parameter: leave empty for Now Playing (with play, next and volume buttons) or the scenario buttons when nothing plays. Type “scenarios” to always show scenario buttons, or a scenario name for a single button.",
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
