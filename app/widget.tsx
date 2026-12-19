import { Button, Color, HStack, Image, Script, Spacer, Text, Toggle, VStack, Widget } from "scripting"
import {
  WidgetExpandIntent,
  WidgetNextIntent,
  WidgetPreviousIntent,
  WidgetPlayScenarioIntent,
  WidgetSpeakerVolumeIntent,
  WidgetToggleIntent,
  WidgetVolumeDownIntent,
  WidgetVolumeUpIntent,
} from "./app_intents"
import { expireLiveActivity, idleDeadline, nowPlayingURL, volumeSummary } from "./lib/liveactivity"
import { cacheNowPlaying, isExpanded, pendingNowPlaying, readCachedNowPlaying } from "./lib/nowplaying"
import { WIDGET_VOLUME_STEP, getNowPlaying } from "./lib/play"
import { RunState, queueBusy, runState } from "./lib/queue"
import * as spotify from "./lib/spotify"
import { init, getState } from "./lib/store"
import { NowPlaying, Scenario } from "./lib/types"

const isPlaying = (np: NowPlaying) => np.state === "PLAYING" || np.state === "TRANSITIONING"

/** Render recent button results immediately, and refresh older snapshots from Sonos. */
async function loadNowPlaying(): Promise<NowPlaying | null> {
  const pending = pendingNowPlaying()
  if (pending) return pending
  const cached = readCachedNowPlaying()
  // While a scenario runs, draw at once so its state shows up without waiting for the speakers.
  if (cached && (queueBusy() || Date.now() - cached.at < 10_000)) return cached.np
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeout = new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), 4000) })
    const live = await Promise.race([getNowPlaying(undefined, false), timeout])
    const newer = readCachedNowPlaying()
    const optimistic = pendingNowPlaying()
    if (optimistic) return optimistic
    if (newer && newer.at !== cached?.at) return newer.np
    if (live === "timeout") {
      await expireLiveActivity(null)
      return cached?.np ?? null
    }
    cacheNowPlaying(live)
    await expireLiveActivity(live)
    return live
  } catch {
    await expireLiveActivity(null)
    return pendingNowPlaying() ?? readCachedNowPlaying()?.np ?? null
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

const BACKGROUND = { colors: ["#1F4A37", "#14231F", "#0E1013"] as Color[], startPoint: "topLeading" as const, endPoint: "bottomTrailing" as const }
const FILL = "rgba(255,255,255,0.12)"

/** What iOS adds around the label of a button toggle, on both sides together. */
const TOGGLE_PADDING = { width: 24, height: 14 }

/**
 * A toggle, because iOS switches it as soon as it is tapped: it lights up green, the green `main` button goes dark.
 * iOS draws the filled shape. Without `width` it fills the row.
 */
function Control({ icon, intent, width, height = 44, main = false }: { icon: string; intent: any; width?: number; height?: number; main?: boolean }) {
  const inner = height - TOGGLE_PADDING.height
  return (
    <Toggle value={main} intent={intent} toggleStyle="button" buttonBorderShape="capsule" tint="systemGreen">
      <Image
        systemName={icon}
        font={height * (main ? 0.5 : 0.4)}
        foregroundStyle="white"
        frame={width ? { width: width - TOGGLE_PADDING.width, height: inner } : { maxWidth: "infinity", minHeight: inner, maxHeight: inner }}
      />
    </Toggle>
  )
}

/** Lock Screen widgets are tinted by the system, so their buttons stay bare symbols. */
function AccessoryControl({ icon, intent, size }: { icon: string; intent: any; size: number }) {
  return (
    <Button intent={intent} buttonStyle="plain">
      <Image systemName={icon} font={size * 0.4} frame={{ maxWidth: "infinity", minHeight: size, maxHeight: size }} background={{ style: FILL, shape: "capsule" }} contentShape="rect" />
    </Button>
  )
}

/** With volume: minus and plus at the outer edges, as wide as previous and next and set apart from them. */
function Controls({ np, withVolume, height }: { np: NowPlaying; withVolume: boolean; height?: number }) {
  const uuid = np.coordinatorUuid
  const gap = <Spacer frame={{ width: 8 }} />
  return (
    <HStack spacing={6} frame={{ maxWidth: "infinity" }}>
      {withVolume ? <Control icon="speaker.minus.fill" intent={WidgetVolumeDownIntent({ uuid })} height={height} /> : null}
      {withVolume ? gap : null}
      <Control icon="backward.fill" intent={WidgetPreviousIntent({ uuid })} height={height} />
      <Control icon={isPlaying(np) ? "pause.fill" : "play.fill"} intent={WidgetToggleIntent({ uuid })} height={height} main />
      <Control icon="forward.fill" intent={WidgetNextIntent({ uuid })} height={height} />
      {withVolume ? gap : null}
      {withVolume ? <Control icon="speaker.plus.fill" intent={WidgetVolumeUpIntent({ uuid })} height={height} /> : null}
    </HStack>
  )
}

/**
 * Where it plays and how loud. Track info is left out on purpose: the widget cannot follow tracks in the background.
 * With `full` every speaker is named, on up to two lines, and the volume gets its own line. `big` is for the
 * small widget: larger names without the icon, so they have the whole width.
 */
function Room({ np, withVolume, expandable = false, full = false, big = false }: { np: NowPlaying; withVolume: boolean; expandable?: boolean; full?: boolean; big?: boolean }) {
  const names = [np.coordinatorName, ...np.members.filter((m) => m.uuid !== np.coordinatorUuid).map((m) => m.name)]
  const room = full ? names.join(" + ") : np.members.length > 1 ? `${np.coordinatorName} +${np.members.length - 1}` : np.coordinatorName
  const title = (
    <HStack spacing={6}>
      {big ? null : <Image systemName="hifispeaker.2.fill" foregroundStyle="systemGreen" />}
      <Text font={big ? "title3" : full ? "headline" : "body"} fontWeight="semibold" lineLimit={full ? 2 : 1} minScaleFactor={big ? 0.7 : full ? 0.8 : 1} multilineTextAlignment="leading" frame={big ? { maxWidth: "infinity", alignment: "leading" } : undefined}>{room}</Text>
      {expandable ? <Image systemName={isExpanded(np) ? "chevron.up" : "chevron.down"} font="caption" foregroundStyle="secondaryLabel" /> : null}
    </HStack>
  )
  const heading = expandable ? <Button intent={WidgetExpandIntent({ uuid: np.coordinatorUuid })} buttonStyle="plain">{title}</Button> : title
  const volume = <Text font="caption" foregroundStyle="secondaryLabel">{`Volume ${volumeSummary(np)}`}</Text>
  if (full) {
    return (
      <VStack alignment="leading" spacing={2} frame={{ maxWidth: "infinity", alignment: "leading" }}>
        {heading}
        {withVolume ? volume : null}
      </VStack>
    )
  }
  return (
    <HStack spacing={6}>
      {heading}
      {withVolume ? <Spacer /> : null}
      {withVolume ? volume : null}
    </HStack>
  )
}

/** Volume row of the small widget, which has no room for it beside the transport buttons. */
function Volume({ np }: { np: NowPlaying }) {
  const uuid = np.coordinatorUuid
  return (
    <HStack spacing={6}>
      <Control icon="speaker.minus.fill" intent={WidgetVolumeDownIntent({ uuid })} height={38} />
      <Text font="subheadline" fontWeight="semibold" frame={{ minWidth: 28 }}>{volumeSummary(np)}</Text>
      <Control icon="speaker.plus.fill" intent={WidgetVolumeUpIntent({ uuid })} height={38} />
    </HStack>
  )
}

/** One row per speaker with its own volume buttons. */
function Speakers({ np, height, spacing }: { np: NowPlaying; height: number; spacing: number }) {
  const uuid = np.coordinatorUuid
  return (
    <VStack spacing={spacing}>
      {np.members.map((m) => (
        <HStack key={m.uuid} spacing={10}>
          <Control icon="speaker.minus.fill" intent={WidgetSpeakerVolumeIntent({ uuid, member: m.uuid, delta: -WIDGET_VOLUME_STEP })} width={64} height={height} />
          <Text font="subheadline" lineLimit={1}>{m.name}</Text>
          <Spacer />
          <Text font="subheadline" foregroundStyle="secondaryLabel">{String(m.volume)}</Text>
          <Control icon="speaker.plus.fill" intent={WidgetSpeakerVolumeIntent({ uuid, member: m.uuid, delta: WIDGET_VOLUME_STEP })} width={64} height={height} />
        </HStack>
      ))}
    </VStack>
  )
}

const RUN_LOOK: Record<RunState, { icon: string; tint: Color; label?: string }> = {
  waiting: { icon: "clock.fill", tint: "systemGray", label: "Waiting…" },
  running: { icon: "hourglass", tint: "systemBlue", label: "Running…" },
  ok: { icon: "checkmark.circle.fill", tint: "systemGreen" },
  failed: { icon: "exclamationmark.triangle.fill", tint: "systemOrange" },
}

/** A toggle, because iOS switches it on as soon as it is tapped, before the script runs. */
function ScenarioButton({ sc }: { sc: Scenario }) {
  const run = runState(sc.id)
  const look = run ? RUN_LOOK[run.state] : null
  return (
    <Toggle value={!!run} intent={WidgetPlayScenarioIntent({ id: sc.id })} toggleStyle="button" buttonBorderShape={{ roundedRectangleRadius: 14 }} tint={look?.tint ?? "systemGreen"}>
      <HStack spacing={8} frame={{ maxWidth: "infinity", minHeight: 30 - TOGGLE_PADDING.height, maxHeight: 90 - TOGGLE_PADDING.height, alignment: "leading" }}>
        <Image systemName={look?.icon ?? "play.circle.fill"} foregroundStyle="white" font={22} />
        <VStack alignment="leading" spacing={0}>
          <Text font="subheadline" fontWeight="semibold" foregroundStyle="white" lineLimit={look?.label ? 1 : 2} minScaleFactor={0.8}>{sc.name}</Text>
          {look?.label ? <Text font="caption2" foregroundStyle="white" lineLimit={1}>{look.label}</Text> : null}
        </VStack>
      </HStack>
    </Toggle>
  )
}

function ScenarioGrid({ list, columns }: { list: Scenario[]; columns: number }) {
  const rows: Scenario[][] = []
  for (let i = 0; i < list.length; i += columns) rows.push(list.slice(i, i + columns))
  return (
    <VStack spacing={6}>
      {rows.map((row, i) => (
        <HStack key={String(i)} spacing={6}>
          {row.map((sc) => <ScenarioButton key={sc.id} sc={sc} />)}
        </HStack>
      ))}
    </VStack>
  )
}

/** Only looks like a button: a tap outside the real buttons opens the app anyway, and small widgets allow no links. */
function OpenApp() {
  return (
    <HStack spacing={5} padding={{ horizontal: 8 }} frame={{ maxWidth: "infinity", minHeight: 26, maxHeight: 26 }} background={{ style: FILL, shape: "capsule" }}>
      <Image systemName="arrow.up.forward.app" font="caption" foregroundStyle="systemGreen" />
      <Text font="caption" fontWeight="semibold" lineLimit={1} minScaleFactor={0.7}>Open Sonos Scenarios</Text>
    </HStack>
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
  const visible = scenarios.filter((sc) => sc.showInWidgets !== false).sort((a, b) => a.name.localeCompare(b.name))
  const np = wantScenarios || single ? null : await loadNowPlaying()
  // Soon enough that the state of a scenario button does not linger.
  const ends = scenarios.map((sc) => runState(sc.id)?.until).filter((t): t is number => !!t)
  const next = queueBusy() ? Date.now() + 15_000 : ends.length ? Math.min(...ends) : Date.now() + 2 * 60 * 1000
  const deadline = idleDeadline()
  const reload = { policy: "after" as const, date: new Date(deadline && deadline > Date.now() ? Math.min(next, deadline) : next) }

  const roomText = (n: NowPlaying) => (n.members.length > 1 ? `${n.coordinatorName} +${n.members.length - 1}` : n.coordinatorName)

  let content
  if (family === "accessoryInline") {
    content = <Text>{np ? `${isPlaying(np) ? "▶" : "⏸"} ${roomText(np)}` : "Sonos"}</Text>
  } else if (family === "accessoryCircular") {
    content = np ? <AccessoryControl icon={isPlaying(np) ? "pause.fill" : "play.fill"} intent={WidgetToggleIntent({ uuid: np.coordinatorUuid })} size={54} /> : <Image systemName="hifispeaker.fill" />
  } else if (family === "accessoryRectangular") {
    content = np ? (
      <VStack spacing={4}>
        <Text font="caption" lineLimit={1}>{roomText(np)}</Text>
        <HStack spacing={6}>
          <AccessoryControl icon="backward.fill" intent={WidgetPreviousIntent({ uuid: np.coordinatorUuid })} size={38} />
          <AccessoryControl icon={isPlaying(np) ? "pause.fill" : "play.fill"} intent={WidgetToggleIntent({ uuid: np.coordinatorUuid })} size={38} />
          <AccessoryControl icon="forward.fill" intent={WidgetNextIntent({ uuid: np.coordinatorUuid })} size={38} />
        </HStack>
      </VStack>
    ) : (
      <Text font="caption">{visible[0] ? visible[0].name : "Nothing playing"}</Text>
    )
  } else {
    const columns = family === "systemSmall" ? 1 : family === "systemExtraLarge" ? 4 : 2
    const maxScenarios = family === "systemSmall" ? 3 : family === "systemMedium" ? 6 : family === "systemExtraLarge" ? 20 : 10
    // Only widgets taller than a third of the screen show scenarios below the player.
    const belowPlayer = visible.slice(0, 8)
    const list = single ? [single] : visible.slice(0, maxScenarios)
    // Speakers can be listed only if all of them fit.
    const maxSpeakers = family === "systemSmall" ? 0 : family === "systemMedium" ? 3 : 5
    const expandable = !!np && np.members.length > 1 && np.members.length <= maxSpeakers
    const expanded = expandable && isExpanded(np!)
    // The large widget has room for the button as long as the speakers or scenarios leave some.
    const openBelowPlayer = expanded ? np!.members.length <= 4 : belowPlayer.length <= 6
    const rows = Math.ceil(list.length / columns)
    const openBelowList = family === "systemSmall" || rows <= (family === "systemMedium" ? 2 : 4)
    if (np && family === "systemSmall") {
      content = (
        <VStack alignment="leading" spacing={8} padding={{ horizontal: 10, vertical: 8 }}>
          <VStack frame={{ maxHeight: "infinity", alignment: "top" }}>
            <Room np={np} withVolume={false} full big />
          </VStack>
          <Controls np={np} withVolume={false} height={38} />
          <Volume np={np} />
        </VStack>
      )
    } else if (np && family === "systemMedium" && expanded) {
      content = (
        <VStack alignment="leading" spacing={4} padding={{ horizontal: 12, vertical: 6 }}>
          <Room np={np} withVolume expandable />
          <Speakers np={np} height={np.members.length === 2 ? 52 : 38} spacing={4} />
        </VStack>
      )
    } else if (np && family === "systemMedium") {
      content = (
        <VStack alignment="leading" spacing={8} padding={12}>
          <Room np={np} withVolume expandable={expandable} full />
          <Spacer />
          <Controls np={np} withVolume height={50} />
        </VStack>
      )
    } else if (np) {
      content = (
        <VStack alignment="leading" spacing={expanded ? 6 : 10} padding={expanded ? 8 : 14} frame={{ maxHeight: "infinity", alignment: "top" }}>
          <Room np={np} withVolume expandable={expandable} full={!expanded} />
          <Controls np={np} withVolume height={expanded ? 44 : 50} />
          {expanded ? <Speakers np={np} height={44} spacing={3} /> : null}
          {!expanded && belowPlayer.length ? <Text font="caption" foregroundStyle="secondaryLabel">Scenarios</Text> : null}
          {!expanded && belowPlayer.length ? (
            <VStack frame={{ maxHeight: "infinity", alignment: "top" }}>
              <ScenarioGrid list={belowPlayer} columns={columns} />
            </VStack>
          ) : (
            <Spacer />
          )}
          {openBelowPlayer ? <OpenApp /> : null}
        </VStack>
      )
    } else if (list.length === 0) {
      content = (
        <VStack padding={family === "systemSmall" ? 10 : 12}>
          <VStack frame={{ maxHeight: "infinity" }}>
            <Empty text={scenarios.length ? "No scenario is visible in widgets" : "Create a scenario in Sonos Scenarios"} />
          </VStack>
          <OpenApp />
        </VStack>
      )
    } else {
      content = (
        <VStack alignment="leading" spacing={8} padding={family === "systemSmall" ? 10 : 12} frame={{ maxHeight: "infinity", alignment: "top" }}>
          {family === "systemSmall" ? null : <Text font="caption" foregroundStyle="secondaryLabel">Scenarios</Text>}
          <VStack frame={{ maxHeight: "infinity", alignment: "top" }}>
            <ScenarioGrid list={list} columns={columns} />
          </VStack>
          {openBelowList ? <OpenApp /> : null}
        </VStack>
      )
    }
  }
  const url = nowPlayingURL(np?.coordinatorUuid)
  // Lock Screen widgets are tinted by the system; transparent and blur widgets draw their own background.
  const plain = family.startsWith("accessory")
  const background = plain || Widget.isTransparentMode || Widget.isBlurMode ? undefined : { style: BACKGROUND, shape: "rect" as const }
  const root = plain ? (
    <VStack widgetURL={url}>{content}</VStack>
  ) : (
    <VStack widgetURL={url} frame={{ maxWidth: "infinity", maxHeight: "infinity" }} widgetBackground={background} environments={{ colorScheme: "dark" }}>
      {content}
    </VStack>
  )
  Widget.present(root, reload)
  Script.exit()
}

run()
