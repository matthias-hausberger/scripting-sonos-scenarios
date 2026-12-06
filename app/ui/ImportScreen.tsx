import { Button, HStack, Image, List, Navigation, Section, ShapeStyle, Spacer, Text } from "scripting"
import { Bundle, ImportPlan, PlanStatus, applyImport, parseBundle, planImport } from "../lib/share"
import { BusyRow, presentSheet, useBusy } from "./common"

const STATUS: Record<PlanStatus, { label: string; color: ShapeStyle }> = {
  new: { label: "New", color: "systemGreen" },
  update: { label: "Update", color: "systemBlue" },
  same: { label: "Already there", color: "secondaryLabel" },
  older: { label: "You have a newer version", color: "secondaryLabel" },
}
const KIND_ICON = { scenario: "play.square.stack", preset: "hifispeaker.2", media: "music.note" } as const

/** Shows what an import would change and applies it on confirmation. Resolves with the number of saved items. */
export function presentImport(bundle: Bundle): Promise<number | undefined> {
  return presentSheet<number>(<ImportScreen bundle={bundle} />)
}

/** Parses shared text (link, JSON or payload) and opens the import screen. Returns false if it is not a share. */
export async function importFromText(text: string): Promise<boolean> {
  const bundle = parseBundle(text)
  if (!bundle) return false
  await presentImport(bundle)
  return true
}

function ImportScreen({ bundle }: { bundle: Bundle }) {
  const dismiss = Navigation.useDismiss()
  const { busy, run } = useBusy()
  const plan: ImportPlan = planImport(bundle)

  return (
    <List
      navigationTitle="Import"
      navigationBarTitleDisplayMode="inline"
      toolbar={{ cancellationAction: <Button title="Cancel" action={() => dismiss()} /> }}
    >
      <Section
        footer={
          <Text>
            {plan.changes
              ? "New items are added. Newer versions replace your copy. Items you changed more recently are kept."
              : "Nothing to import: you already have these items in the same or a newer version."}
          </Text>
        }
      >
        <BusyRow text={busy} />
        {plan.changes ? (
          <Button
            title={`Import ${plan.changes} item${plan.changes === 1 ? "" : "s"}`}
            systemImage="square.and.arrow.down"
            action={() =>
              run("Importing", async () => {
                const applied = await applyImport(bundle)
                HapticFeedback.notificationSuccess()
                dismiss(applied)
              })
            }
          />
        ) : null}
      </Section>
      <Section header={<Text>Contents</Text>}>
        {plan.items.map((item, i) => (
          <HStack key={String(i)}>
            <Image systemName={KIND_ICON[item.kind]} foregroundStyle="secondaryLabel" frame={{ width: 28 }} />
            <Text lineLimit={1}>{item.name}</Text>
            <Spacer />
            <Text font="caption" foregroundStyle={STATUS[item.status].color}>{STATUS[item.status].label}</Text>
          </HStack>
        ))}
      </Section>
    </List>
  )
}
