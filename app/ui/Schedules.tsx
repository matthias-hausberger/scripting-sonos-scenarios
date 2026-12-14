// Global schedules: music by time of day that several scenarios share.

import { Button, HStack, Image, List, Navigation, NavigationLink, Picker, Section, Spacer, Text, TextField, Toggle, VStack, useState } from "scripting"
import { describeSchedule, hourLabel } from "../lib/scenario"
import { entryMedia, withEntryMedia } from "../lib/steps"
import { deleteSchedule, newId, saveSchedule, scenariosUsing, useStore } from "../lib/store"
import { MediaRef, PlayStep, Schedule, ScheduleEntry } from "../lib/types"
import { MediaLine, presentSheet } from "./common"
import { pickMediaList } from "./ScenariosTab"

export const SCHEDULE_HELP =
  "Each entry applies from its time until the next one. Before the first time of the day, the latest one applies. When a time has several items, one is chosen at random."

const HOURS = Array.from({ length: 24 }, (_, i) => i)
const NEW_ENTRY_HOURS = [6, 11, 14, 18, 22]

/** Shuffle or loop of a shared entry, which may leave it to the scenario. */
function Choice({ title, value, onChange }: { title: string; value?: boolean; onChange: (v?: boolean) => void }) {
  return (
    <Picker
      title={title}
      pickerStyle="menu"
      value={value === undefined ? "default" : value ? "on" : "off"}
      onChanged={(v: string) => onChange(v === "default" ? undefined : v === "on")}
    >
      <Text tag="default">As in the scenario</Text>
      <Text tag="on">On</Text>
      <Text tag="off">Off</Text>
    </Picker>
  )
}

/**
 * One entry per start time: the hour, one or more items (picked at random when several) and how they play.
 * Swipe to delete. `defaults` are the settings of the step an own schedule belongs to; without them it is a global one.
 */
export function ScheduleRows({ entries, defaults, onChange }: { entries: ScheduleEntry[]; defaults?: { shuffle: boolean; loop: boolean }; onChange: (e: ScheduleEntry[]) => void }) {
  const set = (i: number, patch: Partial<ScheduleEntry>) => onChange(entries.map((e, j) => (j === i ? { ...e, ...patch } : e)))
  const setItems = (i: number, items: MediaRef[]) => onChange(entries.map((e, j) => (j === i ? withEntryMedia(e, items) : e)))
  const pick = async (i: number) => {
    const chosen = await pickMediaList(entryMedia(entries[i]))
    if (chosen) setItems(i, chosen)
  }
  const removeItem = (i: number, uri: string) => {
    setItems(i, entryMedia(entries[i]).filter((m) => m.uri !== uri))
  }
  const add = () => {
    const free = [...NEW_ENTRY_HOURS, ...HOURS].find((h) => !entries.some((e) => e.from === h))
    if (free !== undefined) onChange([...entries, { from: free }])
  }
  return (
    <>
      {entries.map((entry, i) => {
        const items = entryMedia(entry)
        return (
          <VStack
            key={String(i)}
            alignment="leading"
            spacing={8}
            trailingSwipeActions={{ actions: [<Button title="Delete" systemImage="trash" role="destructive" action={() => onChange(entries.filter((_, j) => j !== i))} />] }}
          >
            <Picker title="From" pickerStyle="menu" value={String(entry.from)} onChanged={(v: string) => set(i, { from: Number(v) })}>
              {HOURS.map((h) => <Text key={String(h)} tag={String(h)}>{hourLabel(h)}</Text>)}
            </Picker>
            {items.length === 0 ? (
              <Button action={() => pick(i)} buttonStyle="plain">
                <MediaLine empty="Tap to choose music" />
              </Button>
            ) : (
              <>
                {items.map((m) => (
                  <HStack key={m.uri} spacing={8}>
                    <Button action={() => pick(i)} buttonStyle="plain">
                      <MediaLine media={m} empty="" />
                    </Button>
                    {items.length > 1 ? (
                      <Button action={() => removeItem(i, m.uri)} buttonStyle="borderless">
                        <Image systemName="minus.circle.fill" foregroundStyle="systemRed" font={22} />
                      </Button>
                    ) : null}
                  </HStack>
                ))}
                <Button action={() => pick(i)} buttonStyle="borderless">
                  <HStack spacing={6}>
                    <Image systemName="plus.circle" foregroundStyle="systemGreen" />
                    <Text font="subheadline" foregroundStyle="systemGreen">{items.length > 1 ? "Add or change music" : "Add another (random)"}</Text>
                    <Spacer />
                  </HStack>
                </Button>
                {items.length > 1 ? <Text font="caption" foregroundStyle="secondaryLabel">One of these is picked at random.</Text> : null}
              </>
            )}
            {defaults ? <Toggle title="Shuffle" value={entry.shuffle ?? defaults.shuffle} onChanged={(v: boolean) => set(i, { shuffle: v })} /> : <Choice title="Shuffle" value={entry.shuffle} onChange={(shuffle) => set(i, { shuffle })} />}
            {defaults ? <Toggle title="Loop" value={entry.loop ?? defaults.loop} onChanged={(v: boolean) => set(i, { loop: v })} /> : <Choice title="Loop" value={entry.loop} onChange={(loop) => set(i, { loop })} />}
          </VStack>
        )
      })}
      <Button title="Add time" systemImage="plus" action={add} />
    </>
  )
}

/** What is wrong with the entries, or null when they can be used. */
export function entriesProblem(entries: ScheduleEntry[]): { title: string; message: string } | null {
  if (!entries.length || entries.some((e) => entryMedia(e).length === 0)) return { title: "Incomplete", message: "Choose music for every time." }
  if (new Set(entries.map((e) => e.from)).size < entries.length) return { title: "Same time twice", message: "Give every entry its own start time." }
  return null
}

/** Creates (without `schedule`) or edits a global schedule; resolves with the saved one. */
export function editSchedule(schedule?: Schedule): Promise<Schedule | undefined> {
  return presentSheet<Schedule>(<ScheduleEditor initial={schedule ?? { id: newId("sched"), name: "", entries: [{ from: NEW_ENTRY_HOURS[0] }] }} isNew={!schedule} />)
}

function ScheduleEditor({ initial, isNew }: { initial: Schedule; isNew: boolean }) {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const [schedule, setSchedule] = useState<Schedule>(initial)
  const users = scenariosUsing(schedule.id)

  function save() {
    const name = schedule.name.trim()
    if (!name) return void Dialog.alert({ title: "Name is missing", message: "Give the schedule a name." })
    if (s.schedules.some((x) => x.id !== schedule.id && x.name.trim().toLowerCase() === name.toLowerCase())) {
      return void Dialog.alert({ title: "Name already used", message: `Another schedule is called “${name}”.` })
    }
    const problem = entriesProblem(schedule.entries)
    if (problem) return void Dialog.alert(problem)
    dismiss(saveSchedule({ ...schedule, name }))
  }

  return (
    <List
      navigationTitle={isNew ? "New schedule" : "Edit schedule"}
      navigationBarTitleDisplayMode="inline"
      toolbar={{
        cancellationAction: <Button title="Cancel" action={() => dismiss()} />,
        confirmationAction: <Button title="Save" action={save} />,
      }}
    >
      <Section header={<Text>Name</Text>}>
        <TextField title="Name" value={schedule.name} onChanged={(name: string) => setSchedule({ ...schedule, name })} prompt="e.g. Everyday" />
      </Section>
      <Section header={<Text>Music by time of day</Text>} footer={<Text>{SCHEDULE_HELP}</Text>}>
        <ScheduleRows entries={schedule.entries} onChange={(entries) => setSchedule({ ...schedule, entries })} />
      </Section>
      {isNew ? null : (
        <Section header={<Text>Used by</Text>} footer={<Text>Changes apply to all of these.</Text>}>
          {users.length ? users.map((sc) => <Text key={sc.id}>{sc.name}</Text>) : <Text foregroundStyle="secondaryLabel">No scenario yet</Text>}
        </Section>
      )}
      {isNew ? null : (
        <Section>
          <Button
            title="Delete schedule"
            systemImage="trash"
            role="destructive"
            action={async () => {
              if (users.length) return void Dialog.alert({ title: "Still in use", message: `Choose other music in these scenarios first: ${users.map((sc) => sc.name).join(", ")}` })
              if (await Dialog.confirm({ title: `Delete “${initial.name}”?`, message: "Shortcuts that name this schedule will stop working." })) {
                deleteSchedule(schedule.id)
                dismiss()
              }
            }}
          />
        </Section>
      )}
    </List>
  )
}

export function SchedulesScreen() {
  const s = useStore()
  return (
    <List navigationTitle="Global Schedules" navigationBarTitleDisplayMode="inline">
      <Section footer={<Text>A schedule says what to play at which time of day. Choose it in the play step of any scenario.</Text>}>
        {s.schedules.map((schedule) => (
          <Button key={schedule.id} action={() => editSchedule(schedule)}>
            <HStack>
              <VStack alignment="leading">
                <Text foregroundStyle="label">{schedule.name}</Text>
                <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={2}>{describeSchedule(schedule)}</Text>
              </VStack>
              <Spacer />
              <Image systemName="chevron.right" foregroundStyle="tertiaryLabel" />
            </HStack>
          </Button>
        ))}
        <Button title="New schedule" systemImage="plus" action={() => editSchedule()} />
      </Section>
    </List>
  )
}

export function SchedulesLink() {
  const s = useStore()
  return (
    <NavigationLink destination={<SchedulesScreen />}>
      <HStack>
        <Image systemName="clock" foregroundStyle="systemGreen" />
        <Text>Global Schedules</Text>
        <Spacer />
        <Text foregroundStyle="secondaryLabel">{String(s.schedules.length)}</Text>
      </HStack>
    </NavigationLink>
  )
}

/** The part of a play step that chooses a global schedule or creates one. */
export function ScheduleChoice({ step, onChange }: { step: PlayStep; onChange: (s: PlayStep) => void }) {
  const s = useStore()
  const chosen = s.schedules.find((x) => x.id === step.scheduleId)
  const select = (scheduleId: string) => onChange({ ...step, scheduleId })
  return (
    <>
      {s.schedules.length ? (
        <Picker title="Schedule" pickerStyle="menu" value={chosen?.id ?? ""} onChanged={select}>
          <Text tag="">Choose…</Text>
          {s.schedules.map((x) => <Text key={x.id} tag={x.id}>{x.name}</Text>)}
        </Picker>
      ) : (
        <Text foregroundStyle="secondaryLabel">No global schedule yet</Text>
      )}
      {chosen ? <Text font="caption" foregroundStyle="secondaryLabel">{describeSchedule(chosen)}</Text> : null}
      {chosen ? <Button title="Edit schedule" systemImage="slider.horizontal.3" action={() => editSchedule(chosen)} /> : null}
      <Button
        title="New schedule"
        systemImage="plus"
        action={async () => {
          const created = await editSchedule()
          if (created) select(created.id)
        }}
      />
      <Toggle title="Shuffle" value={step.shuffle} onChanged={(shuffle: boolean) => onChange({ ...step, shuffle })} />
      <Toggle title="Loop" value={step.loop} onChanged={(loop: boolean) => onChange({ ...step, loop })} />
      <Text font="caption" foregroundStyle="secondaryLabel">Shuffle and loop apply where the schedule leaves them open.</Text>
    </>
  )
}
