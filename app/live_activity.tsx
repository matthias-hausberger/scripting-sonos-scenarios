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
import { ACTIVITY_NAME, ActivityState } from "./lib/liveactivity"

function Controls({ state }: { state: ActivityState }) {
  const uuid = state.coordinatorUuid
  return (
    <HStack spacing={24}>
      <Button intent={VolumeDownIntent({ uuid })} buttonStyle="plain">
        <Image systemName="speaker.minus.fill" font={19} />
      </Button>
      <Button intent={PreviousTrackIntent({ uuid })} buttonStyle="plain">
        <Image systemName="backward.fill" font={20} />
      </Button>
      <Button intent={TogglePlayIntent({ uuid })} buttonStyle="plain">
        <Image systemName={state.playing ? "pause.fill" : "play.fill"} font={26} />
      </Button>
      <Button intent={NextTrackIntent({ uuid })} buttonStyle="plain">
        <Image systemName="forward.fill" font={20} />
      </Button>
      <Button intent={VolumeUpIntent({ uuid })} buttonStyle="plain">
        <Image systemName="speaker.plus.fill" font={19} />
      </Button>
    </HStack>
  )
}

function Room({ state }: { state: ActivityState }) {
  return (
    <HStack spacing={8}>
      <Image systemName="hifispeaker.2.fill" foregroundStyle="systemGreen" />
      <Text fontWeight="semibold" lineLimit={1}>{state.room}</Text>
    </HStack>
  )
}

const NowPlayingActivity = LiveActivity.register<ActivityState>(ACTIVITY_NAME, (state) => (
  <LiveActivityUI
    content={
      <VStack spacing={12} padding={14}>
        <HStack>
          <Room state={state} />
          <Spacer />
        </HStack>
        <Controls state={state} />
      </VStack>
    }
    compactLeading={<Image systemName="hifispeaker.fill" foregroundStyle="systemGreen" />}
    compactTrailing={<Image systemName={state.playing ? "pause.fill" : "play.fill"} />}
    minimal={<Image systemName="hifispeaker.fill" foregroundStyle="systemGreen" />}
  >
    <LiveActivityUIExpandedCenter>
      <Room state={state} />
    </LiveActivityUIExpandedCenter>
    <LiveActivityUIExpandedBottom>
      <Controls state={state} />
    </LiveActivityUIExpandedBottom>
  </LiveActivityUI>
))

export default NowPlayingActivity
