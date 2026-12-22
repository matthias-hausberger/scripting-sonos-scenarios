// Schedules: what to play, optionally by time of day. Every shortcut that plays music uses one, so changing a
// schedule changes all of them.

import { Button, DisclosureGroup, HStack, Image, List, Navigation, NavigationLink, Picker, Section, Spacer, Text, TextField, Toggle, VStack, useState } from "scripting"
import { describeSchedule, entryLabel, hourLabel, sortedEntries } from "../lib/scenario"
import { entryAt, entryMedia, withEntryMedia } from "../lib/steps"
import { byLastPlayed, deleteSchedule, getState, newId, saveSchedule, scheduleUse, useStore } from "../lib/store"
import { MediaRef, Schedule, ScheduleEntry } from "../lib/types"
import { addMedia } from "./AddMedia"
import { Cover, KIND_LABEL, MediaLine, presentSheet } from "./common"

const HOURS = Array.from({ length: 24 }, (_, i) => i)
/** Where a second time goes when there is only one. */
const FIRST_SPLIT = 18

function HourPicker({ title, value, min, max, onChange }: { title: string; value: number; min: number; max: number; onChange: (hour: number) => void }) {
  return (
    <Picker title={title} pickerStyle="menu" value={String(value)} onChanged={(v: string) => onChange(Number(v))}>
      {HOURS.filter((h) => h >= min && h <= max).map((h) => <Text key={String(h)} tag={String(h)}>{hourLabel(h)}</Text>)}
    </Picker>
  )
}

/** What is wrong with the entries, or null when they can be used. */
export function entriesProblem(entries: ScheduleEntry[]): { title: string; message: string } | null {
  if (!entries.length || entries.some((e) => entryMedia(e).length === 0)) return { title: "Music is missing", message: "Choose music for every time." }
  if (new Set(entries.map((e) => e.from)).size < entries.length) return { title: "Same time twice", message: "Give every time its own hour." }
  return null
}

function uniqueName(base: string, id?: string): string {
  const taken = (n: string) => getState().schedules.some((x) => x.id !== id && x.name.trim().toLowerCase() === n.trim().toLowerCase())
  let name = base.trim()
  for (let i = 2; taken(name); i++) name = `${base.trim()} (${i})`
  return name
}

/** Creates (without `schedule`) or edits a schedule; resolves with the saved one. */
export function editSchedule(schedule?: Schedule): Promise<Schedule | undefined> {
  return presentSheet<Schedule>(<ScheduleEditor initial={schedule ?? { id: newId("sched"), name: "", entries: [{ from: 0 }] }} isNew={!schedule} />)
}

/** The hour where a new time goes: in the middle of the longest stretch. */
function freeHour(entries: ScheduleEntry[]): number | undefined {
  if (entries.length === 1) return FIRST_SPLIT
  let best: { from: number; length: number } | undefined
  entries.forEach((e, i) => {
    const length = (entries[i + 1]?.from ?? 24) - e.from
    if (!best || length > best.length) best = { from: e.from, length }
  })
  return best && best.length >= 2 ? best.from + Math.floor(best.length / 2) : undefined
}

async function confirmDelete(schedule: Schedule): Promise<boolean> {
  const confirmed = await Dialog.confirm({
    title: `Delete “${schedule.name}”?`,
    message: `Shortcuts that use this schedule stop playing music. You would have to configure each of them again and paste the new config.\n\n${usageText(schedule.id)}.`,
    confirmLabel: "Delete",
  })
  if (confirmed) deleteSchedule(schedule.id)
  return confirmed
}

function ScheduleEditor({ initial, isNew }: { initial: Schedule; isNew: boolean }) {
  const dismiss = Navigation.useDismiss()
  const [schedule, setSchedule] = useState<Schedule>({ ...initial, entries: sortedEntries(initial.entries) })
  const entries = schedule.entries

  const setEntries = (next: ScheduleEntry[]) => {
    const sorted = sortedEntries(next)
    // A new schedule is named after its first music until it gets a name.
    const first = entryMedia(sorted[0] ?? {})[0]
    const name = isNew && !schedule.name.trim() && first ? uniqueName(first.name, schedule.id) : schedule.name
    setSchedule({ ...schedule, name, entries: sorted })
  }
  const patch = (i: number, p: Partial<ScheduleEntry>) => setEntries(entries.map((e, j) => (j === i ? { ...e, ...p } : e)))

  async function pick(i: number, list = entries) {
    const chosen = await pickMediaList(entryMedia(list[i]))
    if (chosen) setEntries(list.map((e, j) => (j === i ? withEntryMedia(e, chosen) : e)))
  }

  async function addTime() {
    const hour = freeHour(entries)
    if (hour === undefined) return void Dialog.alert({ title: "No room", message: "Every hour already has its own music." })
    const next = sortedEntries([...entries.map((e, i) => (entries.length === 1 && i === 0 ? { ...e, from: 0 } : e)), { from: hour }])
    setEntries(next)
    await pick(next.findIndex((e) => e.from === hour), next)
  }

  function removeTime(i: number) {
    // The time before takes over; without one, the time after starts where this one did.
    const rest = entries.filter((_, j) => j !== i)
    setEntries(i === 0 ? rest.map((e, j) => (j === 0 ? { ...e, from: entries[0].from } : e)) : rest)
  }

  function save() {
    const name = schedule.name.trim()
    if (!name) return void Dialog.alert({ title: "Name is missing", message: "Give the schedule a name." })
    if (uniqueName(name, schedule.id) !== name) return void Dialog.alert({ title: "Name already used", message: `Another schedule is called “${name}”.` })
    const problem = entriesProblem(entries)
    if (problem) return void Dialog.alert(problem)
    dismiss(saveSchedule({ ...schedule, name }))
  }

  return (
    <List
      navigationTitle={isNew ? "New schedule" : "Edit schedule"}
      navigationBarTitleDisplayMode="inline"
      // Swiping down would throw away the changes.
      interactiveDismissDisabled
      toolbar={{
        cancellationAction: <Button title="Cancel" action={() => dismiss()} />,
        confirmationAction: <Button title="Save" action={save} />,
      }}
    >
      <Section header={isNew ? <Text>Name</Text> : <Text textCase={null}>{usageText(schedule.id)}</Text>}>
        <TextField title="Name" value={schedule.name} onChanged={(name: string) => setSchedule({ ...schedule, name })} prompt="e.g. Everyday" />
      </Section>

      {entries.length > 1 ? <TimesExplained entries={entries} /> : null}

      {entries.map((entry, i) => {
        const items = entryMedia(entry)
        const last = i === entries.length - 1
        return (
          <Section key={`${i}-${entry.from}`} header={<Text>{entryLabel(entries, i)}</Text>}>
            {i > 0 || entry.from > 0 ? (
              <HourPicker title="From" value={entry.from} min={i > 0 ? entries[i - 1].from + 1 : 0} max={last ? 23 : entries[i + 1].from - 1} onChange={(from) => patch(i, { from })} />
            ) : null}
            {!last ? (
              <HourPicker title="Until" value={entries[i + 1].from} min={entry.from + 1} max={(entries[i + 2]?.from ?? 24) - 1} onChange={(from) => patch(i + 1, { from })} />
            ) : null}
            {items.map((m) => (
              <HStack key={m.uri} spacing={8}>
                <Button action={() => pick(i)} buttonStyle="plain">
                  <MediaLine media={m} empty="" />
                </Button>
                {items.length > 1 ? (
                  <Button action={() => setEntries(entries.map((e, j) => (j === i ? withEntryMedia(e, items.filter((x) => x.uri !== m.uri)) : e)))} buttonStyle="borderless">
                    <Image systemName="minus.circle.fill" foregroundStyle="systemRed" font={22} />
                  </Button>
                ) : null}
              </HStack>
            ))}
            <Button
              title={items.length === 0 ? "Choose music" : items.length === 1 ? "Add more (one is picked at random)" : "Add or change music"}
              systemImage={items.length === 0 ? "music.note.list" : "plus.circle"}
              action={() => pick(i)}
            />
            {items.length ? (
              <DisclosureGroup title={entry.shuffle || entry.loop ? `Shuffle and loop (${[entry.shuffle ? "shuffle" : "", entry.loop ? "loop" : ""].filter(Boolean).join(", ")})` : "Shuffle and loop"}>
                <Toggle title="Shuffle" value={entry.shuffle === true} onChanged={(shuffle: boolean) => patch(i, { shuffle })} />
                <Toggle title="Loop" value={entry.loop === true} onChanged={(loop: boolean) => patch(i, { loop })} />
              </DisclosureGroup>
            ) : null}
            {entries.length > 1 ? <Button title="Remove this time" systemImage="trash" role="destructive" action={() => removeTime(i)} /> : null}
          </Section>
        )
      })}

      <Section
        footer={
          <Text>
            {entries.length === 1
              ? "Right now this plays the same music at any time of day. To play something else in the evening, for example, add a time: from that hour on the new music plays, before it this one."
              : "A new time splits the longest stretch in two. When a time has several items, one of them is picked at random each time."}
          </Text>
        }
      >
        <Button title={entries.length === 1 ? "Play something else from a certain time" : "Add a time"} systemImage="clock.badge.plus" action={addTime} />
      </Section>

      {isNew ? null : (
        <Section footer={<Text>Changes apply to every shortcut that uses this schedule. Deleting it breaks those shortcuts.</Text>}>
          <Button title="Delete schedule" systemImage="trash" role="destructive" action={() => confirmDelete(initial).then((deleted) => deleted && dismiss())} />
        </Section>
      )}
    </List>
  )
}

/** How long ago `time` was, roughly. */
function ago(time: number): string {
  const min = Math.round((Date.now() - time) / 60000)
  if (min < 1) return "just now"
  if (min < 60) return `${min} min ago`
  if (min < 48 * 60) return `${Math.round(min / 60)} h ago`
  return `${Math.round(min / 1440)} days ago`
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

/** By how many shortcuts the schedule was played how often, e.g. “Used by 2 shortcuts 14 times in the last 30 days”. */
function usageText(id: string): string {
  const use = scheduleUse(id)
  return `Used by ${plural(use.shortcuts, "shortcut")} ${plural(use.runs, "time")} in the last ${use.days === 1 ? "day" : `${use.days} days`}`
}

/** The usage, and when it was played last. */
function usageLine(id: string): string {
  const last = scheduleUse(id).last
  return last ? `${usageText(id)} · last ${ago(last)}` : usageText(id)
}

/** How a schedule with several times works, with what it plays right now. */
function TimesExplained({ entries }: { entries: ScheduleEntry[] }) {
  const hour = new Date().getHours()
  const now = entryAt(entries, hour)
  const playing = now ? entryMedia(now).map((m) => `“${m.name}”`).join(" or ") : ""
  return (
    <Section header={<Text>Plays by time of day</Text>}>
      <Text font="subheadline">
        {`What plays depends on when the shortcut runs. Each time below starts at its hour and lasts until the next one starts${entries[0].from === 0 ? "." : `; the last one lasts through the night until ${hourLabel(entries[0].from)}.`} Changing where one time ends also moves where the next one starts, so there are never gaps.`}
      </Text>
      {playing ? <Text font="subheadline" foregroundStyle="secondaryLabel">{`If it ran now (${hourLabel(hour)}), it would play ${playing}.`}</Text> : null}
    </Section>
  )
}

/** Cover, name and times of a schedule in a list, and how much shortcuts use it. */
export function ScheduleSummary({ schedule, checked }: { schedule: Schedule; checked?: boolean }) {
  return (
    <HStack>
      {checked === undefined ? null : <Image systemName={checked ? "checkmark.circle.fill" : "circle"} foregroundStyle={checked ? "systemGreen" : "tertiaryLabel"} />}
      <Cover url={entryMedia(schedule.entries[0] ?? {})[0]?.imageUrl} size={44} icon="clock" />
      <VStack alignment="leading">
        <Text foregroundStyle="label">{schedule.name}</Text>
        <Text font="caption2" foregroundStyle="tertiaryLabel">{usageLine(schedule.id)}</Text>
        <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={2}>{describeSchedule(schedule)}</Text>
      </VStack>
      <Spacer />
    </HStack>
  )
}

/** Most played by shortcuts first (runs in the last 30 days, then most recent); otherwise in the saved order. */
export function byUse(schedules: Schedule[]): Schedule[] {
  const use = new Map(schedules.map((x) => [x.id, scheduleUse(x.id)]))
  const runs = (x: Schedule) => use.get(x.id)?.runs ?? 0
  const last = (x: Schedule) => use.get(x.id)?.last ?? 0
  return [...schedules].sort((a, b) => runs(b) - runs(a) || last(b) - last(a))
}

const SHOWN_ON_TAB = 5

/** The most used schedules, “Show all” when there are more, and a button for a new one. */
export function SchedulesSection() {
  const s = useStore()
  const sorted = byUse(s.schedules)
  return (
    <Section
      header={
        <VStack alignment="leading" spacing={4} padding={{ top: 12 }}>
          <Text font="title2" fontWeight="bold" foregroundStyle="label">Schedules</Text>
          <Text font="subheadline" foregroundStyle="secondaryLabel">Schedules are what your shortcuts play: always the same music, or something else from certain times of day. Changing a schedule changes every shortcut that uses it.</Text>
        </VStack>
      }
    >
      {sorted.slice(0, SHOWN_ON_TAB).map((schedule) => (
        <Button key={schedule.id} action={() => editSchedule(schedule)}>
          <ScheduleSummary schedule={schedule} />
        </Button>
      ))}
      {sorted.length > SHOWN_ON_TAB ? (
        <NavigationLink destination={<AllSchedules />}>
          <Text>{`Show all (${sorted.length})`}</Text>
        </NavigationLink>
      ) : null}
      <Button title="New schedule" systemImage="plus" action={() => editSchedule()} />
    </Section>
  )
}

/** Every schedule, most used first. */
function AllSchedules() {
  const s = useStore()
  return (
    <List navigationTitle="All schedules" navigationBarTitleDisplayMode="inline" toolbar={{ topBarTrailing: <Button title="New schedule" systemImage="plus" action={() => editSchedule()} /> }}>
      <Section>
        {byUse(s.schedules).map((schedule) => (
          <Button key={schedule.id} action={() => editSchedule(schedule)}>
            <ScheduleSummary schedule={schedule} />
          </Button>
        ))}
      </Section>
    </List>
  )
}

export function pickMediaList(initial: MediaRef[]): Promise<MediaRef[] | undefined> {
  return presentSheet<MediaRef[]>(<MediaMultiPicker initial={initial} />)
}

function MediaMultiPicker({ initial }: { initial: MediaRef[] }) {
  const s = useStore()
  const dismiss = Navigation.useDismiss()
  const [selected, setSelected] = useState<MediaRef[]>(initial)
  const [query, setQuery] = useState("")
  const search = query.trim().toLowerCase()
  const library = byLastPlayed(s.library)
  const missing = selected.filter((m) => !library.some((x) => x.uri === m.uri))
  const items = [...missing, ...library].filter((m) => `${m.name} ${m.owner ?? ""}`.toLowerCase().includes(search))
  const isSelected = (uri: string) => selected.some((m) => m.uri === uri)

  function toggle(media: MediaRef) {
    setSelected(isSelected(media.uri) ? selected.filter((m) => m.uri !== media.uri) : [...selected, media])
  }

  function done() {
    if (selected.length === 0) return void Dialog.alert({ title: "Nothing chosen", message: "Choose at least one item." })
    dismiss(selected)
  }

  return (
    <List
      navigationTitle={selected.length > 1 ? `Choose (${selected.length})` : "Choose"}
      navigationBarTitleDisplayMode="inline"
      searchable={{ value: query, onChanged: setQuery, prompt: "Search" }}
      toolbar={{
        cancellationAction: <Button title="Cancel" action={() => dismiss()} />,
        confirmationAction: <Button title="Done" action={done} />,
      }}
    >
      <Section>
        <Button
          title="Add from Spotify"
          systemImage="plus.circle"
          action={async () => {
            const added = await addMedia()
            if (added && !isSelected(added.uri)) setSelected([...selected, added])
          }}
        />
      </Section>
      <Section
        header={<Text>{`Library (${items.length})`}</Text>}
        footer={<Text>Choose one item, or several to pick one at random each time.</Text>}
      >
        {items.length === 0 ? <Text foregroundStyle="secondaryLabel">{search ? "Nothing found." : "No items in library yet."}</Text> : null}
        {items.map((m) => {
          const checked = isSelected(m.uri)
          return (
            <Button key={m.uri} action={() => toggle(m)}>
              <HStack>
                <Image systemName={checked ? "checkmark.circle.fill" : "circle"} foregroundStyle={checked ? "systemGreen" : "tertiaryLabel"} />
                <Cover url={m.imageUrl} />
                <VStack alignment="leading">
                  <Text lineLimit={1} foregroundStyle="label">{m.name}</Text>
                  <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={1}>{[KIND_LABEL[m.kind], m.owner].filter(Boolean).join(" · ")}</Text>
                </VStack>
                <Spacer />
              </HStack>
            </Button>
          )
        })}
      </Section>
    </List>
  )
}
