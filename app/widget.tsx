import { Button, HStack, Image, Spacer, Text, VStack, Widget } from "scripting"
import {
  WidgetNextIntent,
  WidgetPreviousIntent,
  WidgetPlayScenarioIntent,
  WidgetToggleIntent,
  WidgetVolumeDownIntent,
  WidgetVolumeUpIntent,
} from "./app_intents"
import { volumeSummary } from "./lib/liveactivity"
import { cacheNowPlaying, pendingNowPlaying, readCachedNowPlaying, recentWidgetRun } from "./lib/nowplaying"
import { getNowPlaying } from "./lib/play"
import * as spotify from "./lib/spotify"
import { init, getState } from "./lib/store"
import { NowPlaying, Scenario } from "./lib/types"

const isPlaying = (np: NowPlaying) => np.state === "PLAYING" || np.state === "TRANSITIONING"

/** Live state if Sonos answers quickly, otherwise the last state the app saw. */
async function loadNowPlaying(): Promise<NowPlaying | null> {
  // Right after a button press: show what was asked for instead of a half-done state.
  const pending = pendingNowPlaying()
  if (pending) return pending
  const cached = readCachedNowPlaying()
  try {
    const live = await Promise.race([getNowPlaying(undefined, false), new Promise<"timeout">((r) => setTimeout(() => r("timeout"), 4000))])
    if (live === "timeout") return cached?.np ?? null
    cacheNowPlaying(live)
    return live
  } catch {
    return cached?.np ?? null
  }
}

/** A filled button: the whole shape is the touch target and dims while pressed. Without `width` it fills the row. */
function Control({ icon, intent, width, height = 44, main = false }: { icon: string; intent: any; width?: number; height?: number; main?: boolean }) {
  return (
    <Button intent={intent} buttonStyle="plain">
      <Image
        systemName={icon}
        font={height * (main ? 0.5 : 0.4)}
        foregroundStyle={main ? "white" : "label"}
        frame={width ? { width, height } : { maxWidth: "infinity", minHeight: height, maxHeight: height }}
        background={{ style: main ? "systemGreen" : "secondarySystemFill", shape: "capsule" }}
      />
    </Button>
  )
}

/** With volume: minus and plus at the outer edges, set apart from the transport buttons, which share the rest. */
function Controls({ np, withVolume }: { np: NowPlaying; withVolume: boolean }) {
  const uuid = np.coordinatorUuid
  return (
    <HStack spacing={withVolume ? 16 : 0} frame={{ maxWidth: "infinity" }}>
      {withVolume ? <Control icon="speaker.minus.fill" intent={WidgetVolumeDownIntent({ uuid })} width={42} /> : null}
      <HStack spacing={6}>
        <Control icon="backward.fill" intent={WidgetPreviousIntent({ uuid })} />
        <Control icon={isPlaying(np) ? "pause.fill" : "play.fill"} intent={WidgetToggleIntent({ uuid })} main />
        <Control icon="forward.fill" intent={WidgetNextIntent({ uuid })} />
      </HStack>
      {withVolume ? <Control icon="speaker.plus.fill" intent={WidgetVolumeUpIntent({ uuid })} width={42} /> : null}
    </HStack>
  )
}

/** Where it plays and how loud. Track info is left out on purpose: the widget cannot follow tracks in the background. */
function Room({ np, withVolume }: { np: NowPlaying; withVolume: boolean }) {
  const room = np.members.length > 1 ? `${np.coordinatorName} +${np.members.length - 1}` : np.coordinatorName
  return (
    <HStack spacing={6}>
      <Image systemName="hifispeaker.2.fill" foregroundStyle="systemGreen" />
      <Text fontWeight="semibold" lineLimit={1}>{room}</Text>
      {withVolume ? <Spacer /> : null}
      {withVolume ? <Text font="caption" foregroundStyle="secondaryLabel">{`Volume ${volumeSummary(np)}`}</Text> : null}
    </HStack>
  )
}

function ScenarioButton({ sc }: { sc: Scenario }) {
  const run = recentWidgetRun()
  const ran = run?.id === sc.id ? run : null
  return (
    <Button intent={WidgetPlayScenarioIntent({ id: sc.id })} buttonStyle="plain">
      <HStack
        spacing={8}
        padding={{ horizontal: 12 }}
        frame={{ maxWidth: "infinity", minHeight: 46, maxHeight: 64, alignment: "leading" }}
        background={{ style: "secondarySystemFill", shape: { type: "rect", cornerRadius: 16 } }}
      >
        <Image
          systemName={!ran ? "play.circle.fill" : ran.ok ? "checkmark.circle.fill" : "exclamationmark.triangle.fill"}
          foregroundStyle={ran && !ran.ok ? "systemOrange" : "systemGreen"}
          font={24}
        />
        <Text font="subheadline" fontWeight="semibold" lineLimit={2}>{sc.name}</Text>
      </HStack>
    </Button>
  )
}

function ScenarioGrid({ list, columns }: { list: Scenario[]; columns: number }) {
  const rows: Scenario[][] = []
  for (let i = 0; i < list.length; i += columns) rows.push(list.slice(i, i + columns))
  return (
    <VStack spacing={8}>
      {rows.map((row, i) => (
        <HStack key={String(i)} spacing={8}>
          {row.map((sc) => <ScenarioButton key={sc.id} sc={sc} />)}
        </HStack>
      ))}
    </VStack>
  )
}

function Empty({ text }: { text: string }) {
  return (
    <VStack spacing={6}>
      <Image systemName="hifispeaker.2.fill" foregroundStyle="systemGreen" font={26} />
      <Text font="caption" foregroundStyle="secondaryLabel" multilineTextAlignment="center">{text}</Text>
    </VStack>
  )
}

async function run() {
  init(spotify.isConnected())
  const family = Widget.family
  const scenarios = getState().scenarios
  const param = Widget.parameter.trim()
  const wantScenarios = param.toLowerCase() === "scenarios"
  const single = scenarios.find((sc) => sc.id === param || sc.name.toLowerCase() === param.toLowerCase())
  const np = wantScenarios || single ? null : await loadNowPlaying()
  // Sooner after a scenario button, so its mark goes away again.
  const reload = { policy: "after" as const, date: new Date(Date.now() + (recentWidgetRun() ? 60 : 2 * 60) * 1000) }

  const roomText = (n: NowPlaying) => (n.members.length > 1 ? `${n.coordinatorName} +${n.members.length - 1}` : n.coordinatorName)

  let content
  if (family === "accessoryInline") {
    content = <Text>{np ? `${isPlaying(np) ? "▶" : "⏸"} ${roomText(np)}` : "Sonos"}</Text>
  } else if (family === "accessoryCircular") {
    content = np ? <Control icon={isPlaying(np) ? "pause.fill" : "play.fill"} intent={WidgetToggleIntent({ uuid: np.coordinatorUuid })} width={54} height={54} /> : <Image systemName="hifispeaker.fill" />
  } else if (family === "accessoryRectangular") {
    content = np ? (
      <VStack spacing={4}>
        <Text font="caption" lineLimit={1}>{roomText(np)}</Text>
        <HStack spacing={6}>
          <Control icon="backward.fill" intent={WidgetPreviousIntent({ uuid: np.coordinatorUuid })} height={38} />
          <Control icon={isPlaying(np) ? "pause.fill" : "play.fill"} intent={WidgetToggleIntent({ uuid: np.coordinatorUuid })} height={38} />
          <Control icon="forward.fill" intent={WidgetNextIntent({ uuid: np.coordinatorUuid })} height={38} />
        </HStack>
      </VStack>
    ) : (
      <Text font="caption">{scenarios[0] ? scenarios[0].name : "Nothing playing"}</Text>
    )
  } else {
    const columns = family === "systemSmall" ? 1 : 2
    const maxScenarios = family === "systemSmall" ? 2 : family === "systemMedium" ? 4 : 8
    // Below the playback buttons there is room for fewer.
    const belowPlayer = 6
    const list = single ? [single] : scenarios.slice(0, maxScenarios)
    if (np && family === "systemSmall") {
      content = (
        <VStack alignment="leading" spacing={8} padding={10}>
          <Room np={np} withVolume={false} />
          <Spacer />
          <Controls np={np} withVolume={false} />
        </VStack>
      )
    } else if (np && family === "systemMedium") {
      content = (
        <VStack alignment="leading" spacing={8} padding={14}>
          <Room np={np} withVolume />
          <Spacer />
          <Controls np={np} withVolume />
        </VStack>
      )
    } else if (np) {
      content = (
        <VStack alignment="leading" spacing={14} padding={16}>
          <Room np={np} withVolume />
          <Controls np={np} withVolume />
          <Text font="caption" foregroundStyle="secondaryLabel">Scenarios</Text>
          <ScenarioGrid list={scenarios.slice(0, belowPlayer)} columns={2} />
          <Spacer />
        </VStack>
      )
    } else if (list.length === 0) {
      content = <Empty text="Create a scenario in Sonos Scenarios" />
    } else {
      content = (
        <VStack alignment="leading" spacing={8} padding={12}>
          {family === "systemSmall" ? null : <Text font="caption" foregroundStyle="secondaryLabel">Scenarios</Text>}
          <ScenarioGrid list={list} columns={columns} />
          <Spacer />
        </VStack>
      )
    }
  }
  Widget.present(content, reload)
}

run()
