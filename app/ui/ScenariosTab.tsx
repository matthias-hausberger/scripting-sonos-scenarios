// The Shortcuts tab: scenarios moved to iOS Shortcuts, which are configured here step by step.

import { Button, HStack, Image, List, Script, Section, Spacer, Text, VStack } from "scripting"
import { useStore } from "../lib/store"
import { SchedulesSection } from "./Schedules"
import { openSettings } from "./Settings"
import { configureShortcut } from "./StepEditor"

export function ScenariosTab() {
  const s = useStore()
  return (
    <List
      navigationTitle="Shortcuts"
      navigationBarTitleDisplayMode="large"
      toolbar={{
        topBarLeading: <Button title="Close" systemImage="xmark" action={() => Script.exit()} />,
        topBarTrailing: <Button title="Settings" systemImage="gearshape" action={() => openSettings()} />,
      }}
    >
      {s.scenarios.length ? (
        <Section>
          <HStack alignment="top" spacing={12}>
            <Image systemName="arrow.triangle.turn.up.right.diamond.fill" font={26} foregroundStyle="systemBlue" />
            <VStack alignment="leading" spacing={4}>
              <Text font="headline">Scenarios have moved to iOS Shortcuts</Text>
              <Text font="subheadline" foregroundStyle="secondaryLabel">The shortcuts, NFC tags and automations you already set up keep working. For anything new, configure a shortcut below.</Text>
            </VStack>
            <Spacer />
          </HStack>
        </Section>
      ) : null}
      <Section>
        <Button action={() => configureShortcut()} buttonStyle="borderedProminent" tint="systemGreen" controlSize="large">
          <HStack spacing={10} frame={{ maxWidth: "infinity" }} padding={{ vertical: 10 }}>
            <Spacer />
            <Image systemName="plus.app.fill" font="title2" />
            <Text font="title3" fontWeight="semibold">Configure shortcut</Text>
            <Spacer />
          </HStack>
        </Button>
      </Section>
      <SchedulesSection />
    </List>
  )
}
