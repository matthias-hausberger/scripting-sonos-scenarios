import { Button, HStack, Image, Spacer, Text, VStack, Widget } from "scripting"
import {
  WidgetNextIntent,
  WidgetPreviousIntent,
  WidgetPlayScenarioIntent,
  WidgetToggleIntent,
  WidgetVolumeDownIntent,
  WidgetVolumeUpIntent,
} from "./app_intents"
import { cacheNowPlaying, readCachedNowPlaying } from "./lib/nowplaying"
import { getNowPlaying } from "./lib/play"
import * as spotify from "./lib/spotify"
import { init, getState } from "./lib/store"
import { NowPlaying, Scenario } from "./lib/types"

const isPlaying = (np: NowPlaying) => np.state === "PLAYING" || np.state === "TRANSITIONING"

/** Live state if Sonos answers quickly, otherwise the last state the app saw. */
async function loadNowPlaying(): Promise<NowPlaying | null> {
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

function Round({ icon, intent, size = 34 }: { icon: string; intent: any; size?: number }) {
  return (
    <Button intent={intent} buttonStyle="plain">
      <Image systemName={icon} font={size * 0.5} frame={{ width: size, height: size }} background="secondarySystemFill" clipShape="circle" />
    </Button>
  )
}

function Controls({ np, withVolume }: { np: NowPlaying; withVolume: boolean }) {
  return (
    <HStack spacing={12}>
      {withVolume ? <Round icon="speaker.minus.fill" intent={WidgetVolumeDownIntent({ uuid: np.coordinatorUuid })} /> : null}
      <Round icon="backward.fill" intent={WidgetPreviousIntent({ uuid: np.coordinatorUuid })} />
      <Round icon={isPlaying(np) ? "pause.fill" : "play.fill"} intent={WidgetToggleIntent({ uuid: np.coordinatorUuid })} />
      <Round icon="forward.fill" intent={WidgetNextIntent({ uuid: np.coordinatorUuid })} />
      {withVolume ? <Round icon="speaker.plus.fill" intent={WidgetVolumeUpIntent({ uuid: np.coordinatorUuid })} /> : null}
    </HStack>
  )
}

/** Where it plays. Track info is left out on purpose: the widget cannot follow tracks in the background. */
function Room({ np }: { np: NowPlaying }) {
  const room = np.members.length > 1 ? `${np.coordinatorName} +${np.members.length - 1}` : np.coordinatorName
  return (
    <HStack spacing={6}>
      <Image systemName="hifispeaker.2.fill" foregroundStyle="systemGreen" />
      <Text fontWeight="semibold" lineLimit={1}>{room}</Text>
    </HStack>
  )
}

function ScenarioButton({ sc }: { sc: Scenario }) {
  return (
    <Button intent={WidgetPlayScenarioIntent({ id: sc.id })} buttonStyle="plain">
      <HStack spacing={8} padding={10} frame={{ maxWidth: "infinity", alignment: "leading" }} background={{ style: "secondarySystemFill", shape: { type: "rect", cornerRadius: 14 } }}>
        <Image systemName="play.circle.fill" foregroundStyle="systemGreen" font={20} />
        <Text font="subheadline" fontWeight="medium" lineLimit={1}>{sc.name}</Text>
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
  const reload = { policy: "after" as const, date: new Date(Date.now() + 2 * 60 * 1000) }

  const roomText = (n: NowPlaying) => (n.members.length > 1 ? `${n.coordinatorName} +${n.members.length - 1}` : n.coordinatorName)

  let content
  if (family === "accessoryInline") {
    content = <Text>{np ? `${isPlaying(np) ? "▶" : "⏸"} ${roomText(np)}` : "Sonos"}</Text>
  } else if (family === "accessoryCircular") {
    content = np ? <Round icon={isPlaying(np) ? "pause.fill" : "play.fill"} intent={WidgetToggleIntent({ uuid: np.coordinatorUuid })} size={40} /> : <Image systemName="hifispeaker.fill" />
  } else if (family === "accessoryRectangular") {
    content = np ? (
      <HStack spacing={8}>
        <Text font="caption" lineLimit={1}>{roomText(np)}</Text>
        <Spacer />
        <Round icon="backward.fill" intent={WidgetPreviousIntent({ uuid: np.coordinatorUuid })} size={28} />
        <Round icon={isPlaying(np) ? "pause.fill" : "play.fill"} intent={WidgetToggleIntent({ uuid: np.coordinatorUuid })} size={28} />
        <Round icon="forward.fill" intent={WidgetNextIntent({ uuid: np.coordinatorUuid })} size={28} />
      </HStack>
    ) : (
      <Text font="caption">{scenarios[0] ? scenarios[0].name : "Nothing playing"}</Text>
    )
  } else {
    const columns = family === "systemSmall" ? 1 : 2
    const maxScenarios = family === "systemSmall" ? 2 : family === "systemMedium" ? 4 : 8
    const list = single ? [single] : scenarios.slice(0, maxScenarios)
    if (np && family === "systemSmall") {
      content = (
        <VStack alignment="leading" spacing={8} padding={12}>
          <Room np={np} />
          <Spacer />
          <Controls np={np} withVolume={false} />
        </VStack>
      )
    } else if (np && family === "systemMedium") {
      content = (
        <VStack alignment="leading" spacing={8} padding={14}>
          <Room np={np} />
          <Spacer />
          <Controls np={np} withVolume />
        </VStack>
      )
    } else if (np) {
      content = (
        <VStack alignment="leading" spacing={14} padding={16}>
          <Room np={np} />
          <Controls np={np} withVolume />
          <Text font="caption" foregroundStyle="secondaryLabel">Scenarios</Text>
          <ScenarioGrid list={scenarios.slice(0, maxScenarios)} columns={2} />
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
