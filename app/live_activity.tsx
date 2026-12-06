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
import { NextTrackIntent, TogglePlayIntent, VolumeDownIntent, VolumeUpIntent } from "./app_intents"
import { ACTIVITY_NAME, ActivityState } from "./lib/liveactivity"

function Controls({ state }: { state: ActivityState }) {
  return (
    <HStack spacing={26}>
      <Button intent={VolumeDownIntent({})} buttonStyle="plain">
        <Image systemName="speaker.minus.fill" font={20} />
      </Button>
      <Button intent={TogglePlayIntent({})} buttonStyle="plain">
        <Image systemName={state.playing ? "pause.fill" : "play.fill"} font={24} />
      </Button>
      <Button intent={NextTrackIntent({})} buttonStyle="plain">
        <Image systemName="forward.fill" font={20} />
      </Button>
      <Button intent={VolumeUpIntent({})} buttonStyle="plain">
        <Image systemName="speaker.plus.fill" font={20} />
      </Button>
    </HStack>
  )
}

function Info({ state }: { state: ActivityState }) {
  return (
    <VStack alignment="leading" spacing={2}>
      <Text fontWeight="semibold" lineLimit={1}>{state.title}</Text>
      <Text font="caption" lineLimit={1} foregroundStyle="secondaryLabel">{[state.artist, state.room].filter(Boolean).join(" · ")}</Text>
    </VStack>
  )
}

const NowPlayingActivity = LiveActivity.register<ActivityState>(ACTIVITY_NAME, (state) => (
  <LiveActivityUI
    content={
      <VStack spacing={10} padding={14}>
        <HStack spacing={10}>
          <Image systemName="hifispeaker.2.fill" font={22} foregroundStyle="systemGreen" />
          <Info state={state} />
          <Spacer />
          <Text font="caption" foregroundStyle="secondaryLabel">{state.volume}</Text>
        </HStack>
        <Controls state={state} />
      </VStack>
    }
    compactLeading={<Image systemName="hifispeaker.fill" foregroundStyle="systemGreen" />}
    compactTrailing={<Image systemName={state.playing ? "waveform" : "pause.fill"} />}
    minimal={<Image systemName="hifispeaker.fill" foregroundStyle="systemGreen" />}
  >
    <LiveActivityUIExpandedCenter>
      <Info state={state} />
    </LiveActivityUIExpandedCenter>
    <LiveActivityUIExpandedBottom>
      <Controls state={state} />
    </LiveActivityUIExpandedBottom>
  </LiveActivityUI>
))

export default NowPlayingActivity
