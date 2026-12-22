import { Button, HStack, Image, List, Navigation, Path, Script, Section, Spacer, Text, VStack } from "scripting"
import { ShortcutTrigger } from "../lib/scenario"
import { presentSheet } from "./common"

export function openGuide(): Promise<void> {
  return presentSheet<void>(<Guide />) as Promise<void>
}

export function openHomeScreenGuide(): Promise<void> {
  return presentSheet<void>(<HomeScreenGuide />) as Promise<void>
}

/** Shortcut that only opens this script, so it can sit on the Home Screen like an app. */
const HOME_SCREEN_SHORTCUT_URL = "https://www.icloud.com/shortcuts/90abc918770348a191c7976f6e02b2bf"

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

const shots = new Map<string, UIImage | null>()

/**
 * A cropped screenshot from app/assets/tutorial with the button to tap marked in red. Decoded before the first layout
 * and sized by its own aspect ratio; loaded by path, the list measured it before the file was read and drew it tiny.
 */
export function Shot({ name }: { name: string }) {
  if (!shots.has(name)) shots.set(name, UIImage.fromFile(Path.join(Script.directory, "assets", "tutorial", `${name}.webp`)))
  const image = shots.get(name)
  if (!image) return null
  return (
    <HStack>
      <Spacer />
      <Image image={image} resizable aspectRatio={{ value: image.width / image.height, contentMode: "fit" }} frame={{ maxWidth: 340 }} clipShape={{ type: "rect", cornerRadius: 12 }} />
      <Spacer />
    </HStack>
  )
}

/** One numbered step of a tutorial: what to do, and the screenshots that show it. */
function TutorialStep({ n, title, text, shots = [] }: { n: number; title: string; text?: string; shots?: string[] }) {
  return (
    <Section header={<Text>{`Step ${n}`}</Text>}>
      <VStack alignment="leading" spacing={6}>
        <Text font="headline">{title}</Text>
        {text ? <Text font="subheadline" foregroundStyle="secondaryLabel">{text}</Text> : null}
      </VStack>
      {shots.map((name) => <Shot key={name} name={name} />)}
    </Section>
  )
}

/** What to do in the Shortcuts app after opening one of the prepared shortcuts. */
export function ShortcutTutorial({ trigger }: { trigger: ShortcutTrigger }) {
  const automation = trigger !== "custom"
  let n = 1
  return (
    <>
      <TutorialStep n={n++} title="Tap “Set Up Shortcut”" text="iOS shows the shortcut you just opened." shots={["1-set-up"]} />
      {trigger === "nfc" ? (
        <TutorialStep n={n++} title="Tap “Choose” and scan your NFC tag" text="Hold the top of your iPhone near the tag until it is recognized, then tap Next." shots={["2-nfc-choose"]} />
      ) : null}
      {trigger === "time" ? (
        <TutorialStep n={n++} title="Choose the time" text="Tap the time, choose when it should run every day, then tap Next." shots={["2-time"]} />
      ) : null}
      {automation ? (
        <>
          <TutorialStep n={n++} title="Turn “Enabled” ON, then tap Next" text="It is off at first, and an automation that is off never runs. Switch it on yourself, then tap Next." shots={["3-enabled"]} />
          <TutorialStep n={n++} title="Turn “Notify” ON, then tap Next" text="Also off at first. Switch it on, then tap Next." shots={["3-notify"]} />
        </>
      ) : null}
      <TutorialStep n={n++} title="Paste the config and tap “Add Shortcut”" text="The config is already copied. Tap into the Text field, choose Paste, then tap Add Shortcut." shots={["4-paste"]} />
      <TutorialStep
        n={n++}
        title="Run it once and tap “Allow”"
        text={`In the Shortcuts app tap the play button of the new shortcut. iOS asks whether it may run actions from Scripting: tap Allow.${automation ? " Otherwise the automation cannot run on its own later." : ""}`}
        shots={["5-run", "5-allow"]}
      />
      <TutorialStep
        n={n++}
        title="Optional: rename it"
        text="With several shortcuts, a clear name keeps you organized: long-press the shortcut, tap Rename, type a name such as “Kitchen NFC” and tap Done."
        shots={["6-rename-menu", "6-rename-dialog"]}
      />
    </>
  )
}

/** How to put a shortcut that opens this app on the Home Screen. */
function HomeScreenGuide() {
  const dismiss = Navigation.useDismiss()
  return (
    <List
      navigationTitle="Add to Home Screen"
      navigationBarTitleDisplayMode="inline"
      toolbar={{ confirmationAction: <Button title="Done" action={() => dismiss()} /> }}
    >
      <Section footer={<Text>A shortcut opens Sonos Scenarios directly, with its own name and icon on your Home Screen. The same shortcut can also be a button in the share sheet, to play anything from Spotify in one tap.</Text>}>
        <Button title="Add “Sonos Automations” to Shortcuts" systemImage="plus.app" action={() => Safari.openURL(HOME_SCREEN_SHORTCUT_URL)} />
      </Section>
      <TutorialStep n={1} title="Add the shortcut" text="Tap the button above, then tap Add Shortcut." />
      <TutorialStep n={2} title="Open it and tap ⓘ" text="In the Shortcuts app tap ⋯ on the new “Sonos Automations” shortcut, then tap ⓘ at the bottom." shots={["home-1-info"]} />
      <TutorialStep n={3} title="Tap “Add to Home Screen”" shots={["home-2-add"]} />
      <TutorialStep n={4} title="Tap the check mark" text="You can change the name and the icon first." shots={["home-3-done"]} />
      <TutorialStep
        n={5}
        title="Optional: remove Scripting from the Home Screen"
        text="Long-press the Scripting icon → Remove App → Remove from Home Screen. Do not delete the app: Sonos Scenarios and all your shortcuts run inside Scripting."
        shots={["home-4-scripting"]}
      />
      <Section>
        <VStack alignment="leading" spacing={6}>
          <Text font="title3" fontWeight="bold">Optional: a share button for Spotify</Text>
          <Text font="subheadline" foregroundStyle="secondaryLabel">Once set up, “Sonos Automations” appears when you share a playlist, album or song in Spotify. Tap it and the play screen opens: play it right away or save it to your library. This is a one-time setup.</Text>
        </VStack>
      </Section>
      <TutorialStep n={6} title="In Spotify, tap the share button" text="Open any playlist, album or song." shots={["spotify-1-share"]} />
      <TutorialStep n={7} title="Swipe the bottom row to the end and tap “More”" text="Swipe the row of apps to the left until “More” appears." shots={["share-1-more"]} />
      <TutorialStep n={8} title="Tap “View More”" text="It is at the end of the row of actions." shots={["share-2-view-more"]} />
      <TutorialStep n={9} title="Scroll down and tap “Edit Actions”" shots={["share-3-edit"]} />
      <TutorialStep n={10} title="Tap + next to “Sonos Automations”, then the check mark" text="It is at the bottom of the list. The action now appears in the share sheet for good." shots={["share-4-add", "share-5-done"]} />
      <TutorialStep n={11} title="From now on: share → “Sonos Automations”" text="Sonos Scenarios opens with the play screen for what you shared." shots={["share-6-use"]} />
    </List>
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
      <Section header={<Text>Control Sonos with a Shortcut</Text>} footer={<Text>The config starts with a comment that says what it does. Other inputs: “status”, “pause”, “toggle”, “next”, “previous”, “volume_up” and “volume_down”.</Text>}>
        <Steps
          lines={[
            "Shortcuts tab → Configure shortcut. Choose a new or an existing shortcut, when it runs (NFC tag, a time of day, or yourself), what happens, which speakers and what music.",
            "For a new shortcut tap Create shortcut and follow the steps with pictures. For an existing one, paste the config into its Text.",
          ]}
        />
        <Button title="Open Shortcuts" systemImage="arrow.up.forward.app" action={() => Safari.openURL("shortcuts://")} />
      </Section>

      <Section header={<Text>Schedules</Text>} footer={<Text>Shortcuts made before keep working as they are, including scenarios.</Text>}>
        <Steps
          lines={[
            "Every shortcut that plays music uses a schedule. With one time it always plays the same; add a time to play something else from that hour on.",
            "Changing a schedule changes every shortcut that uses it, without touching the shortcuts.",
          ]}
        />
      </Section>

      <Section header={<Text>Magic</Text>} footer={<Text>The Magic step explains what it does with the options you choose.</Text>}>
        <Steps
          lines={[
            "One shortcut turns chosen speakers on or off, whatever the situation: ideal for an NFC tag.",
            "To always play a copied link, add \"playNow\" with a variable to the config in your Shortcut. When it is empty, magic works as usual.",
          ]}
        />
      </Section>

      <Section header={<Text>If-then Shortcuts</Text>} footer={<Text>Example: one button for the pool speaker. On failure the answer is a text starting with “Error:”.</Text>}>
        <Steps
          lines={[
            "Get the config: Shortcuts tab → Configure shortcut → Advanced: status info for if-then Shortcuts (at the bottom) → choose the speaker.",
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
          ]}
        />
      </Section>

      <Section header={<Text>Share with other phones</Text>} footer={<Text>Everything keeps its id. Importing a newer version later updates it; items you changed more recently stay.</Text>}>
        <Steps
          lines={[
            "Settings → Share and import → Share my setup sends your library and schedules.",
            "On the other phone open the link (it asks to open Scripting) and tap Import, or share the file to Scripting.",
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
