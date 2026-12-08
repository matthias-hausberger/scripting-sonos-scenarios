import {
  Button,
  HStack,
  Image,
  LiveActivity,
  LiveActivityUI,
  LiveActivityUIExpandedBottom,
  LiveActivityUIExpandedCenter,
  Spacer,
  Text,
  VStack,
} from "scripting"
import { NextTrackIntent, PreviousTrackIntent, TogglePlayIntent, VolumeDownIntent, VolumeUpIntent } from "./app_intents"
import { ACTIVITY_NAME, ActivityState, nowPlayingURL } from "./lib/liveactivity"

/** A filled button: the whole shape is the touch target and dims while pressed. */
function Control({ icon, intent, width = 46, main = false }: { icon: string; intent: any; width?: number; main?: boolean }) {
  return (
    <Button intent={intent} buttonStyle="plain">
      <Image
        systemName={icon}
        font={main ? 24 : 19}
        foregroundStyle={main ? "white" : "label"}
        frame={{ width, height: 46 }}
        background={{ style: main ? "systemGreen" : "secondarySystemFill", shape: "capsule" }}
      />
    </Button>
  )
}

/** Volume sits at the outer edges, well apart from the transport buttons in the middle. */
function Controls({ state }: { state: ActivityState }) {
  const uuid = state.coordinatorUuid
  return (
    <HStack spacing={0} frame={{ maxWidth: "infinity" }}>
      <Control icon="speaker.minus.fill" intent={VolumeDownIntent({ uuid })} />
      <Spacer />
      <HStack spacing={10}>
        <Control icon="backward.fill" intent={PreviousTrackIntent({ uuid })} width={50} />
        <Control icon={state.playing ? "pause.fill" : "play.fill"} intent={TogglePlayIntent({ uuid })} width={62} main />
        <Control icon="forward.fill" intent={NextTrackIntent({ uuid })} width={50} />
      </HStack>
      <Spacer />
      <Control icon="speaker.plus.fill" intent={VolumeUpIntent({ uuid })} />
    </HStack>
  )
}

function Room({ state }: { state: ActivityState }) {
  return (
    <HStack spacing={8}>
      <Image systemName="hifispeaker.2.fill" foregroundStyle="systemGreen" />
      <Text fontWeight="semibold" lineLimit={1}>{state.room}</Text>
      {state.volume ? <Text foregroundStyle="secondaryLabel">{`· Volume ${state.volume}`}</Text> : null}
    </HStack>
  )
}

const NowPlayingActivity = LiveActivity.register<ActivityState>(ACTIVITY_NAME, (state) => {
  const url = nowPlayingURL(state.coordinatorUuid)
  return (
    <LiveActivityUI
      content={
        <VStack spacing={12} padding={14} widgetURL={url}>
          <HStack>
            <Room state={state} />
            <Spacer />
          </HStack>
          <Controls state={state} />
        </VStack>
      }
      compactLeading={<Image systemName="hifispeaker.fill" foregroundStyle="systemGreen" widgetURL={url} />}
      compactTrailing={<Image systemName={state.playing ? "pause.fill" : "play.fill"} widgetURL={url} />}
      minimal={<Image systemName="hifispeaker.fill" foregroundStyle="systemGreen" widgetURL={url} />}
    >
      <LiveActivityUIExpandedCenter>
        <VStack widgetURL={url}>
          <Room state={state} />
        </VStack>
      </LiveActivityUIExpandedCenter>
      <LiveActivityUIExpandedBottom>
        <Controls state={state} />
      </LiveActivityUIExpandedBottom>
    </LiveActivityUI>
  )
})

export default NowPlayingActivity
