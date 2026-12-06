import { Button, List, Section, Text, Toggle, VStack, useState } from "scripting"
import { buildReport, saveReport } from "../lib/diagnostics"
import { BusyRow, copy, useBusy, useToast } from "./common"

function summaryOf(report: string): string[] {
  const lines = report.split("\n")
  const start = lines.indexOf("===== SUMMARY =====")
  if (start < 0) return []
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((l) => l.startsWith("====="))
  return (end < 0 ? rest : rest.slice(0, end)).filter((l) => l.trim())
}

/** Creates one shareable text file that explains remotely what is wrong. */
export function DiagnosticsScreen() {
  const { busy, run } = useBusy()
  const { toast, show } = useToast()
  const [playbackTest, setPlaybackTest] = useState(true)
  const [report, setReport] = useState<string | null>(null)
  const [path, setPath] = useState<string | null>(null)

  async function create() {
    await run("Creating report", async (status) => {
      const text = await buildReport({ playbackTest, onStatus: status })
      const file = await saveReport(text)
      setReport(text)
      setPath(file)
      HapticFeedback.notificationSuccess()
      await ShareSheet.present([file])
    })
  }

  return (
    <List navigationTitle="Report a problem" navigationBarTitleDisplayMode="inline" toast={toast}>
      <Section
        footer={
          <Text>
            The report checks your network, your Sonos speakers, Spotify and this app, and includes the log. It contains speaker and playlist names and local IP addresses, but no passwords or tokens. It takes up to a minute.
          </Text>
        }
      >
        <Text>Something not working? Create a report and send the file to whoever helps you.</Text>
        <Toggle title="Include playback test" value={playbackTest} onChanged={setPlaybackTest} />
        <BusyRow text={busy} />
        <Button title="Create and share report" systemImage="doc.text.magnifyingglass" action={create} />
      </Section>

      {playbackTest ? (
        <Section footer={<Text>The test starts the first playlist of your library on one speaker for a few seconds and then pauses. That speaker’s queue is replaced.</Text>}>
          <Text font="caption" foregroundStyle="secondaryLabel">About the playback test</Text>
        </Section>
      ) : null}

      {report ? (
        <Section header={<Text>Result</Text>}>
          <VStack alignment="leading" spacing={6}>
            {summaryOf(report).map((l, i) => (
              <Text key={String(i)} font="subheadline" foregroundStyle={l.startsWith("[ok]") ? "systemGreen" : l.startsWith("[PROBLEM]") ? "systemRed" : "secondaryLabel"}>
                {l}
              </Text>
            ))}
          </VStack>
          {path ? <Button title="Share report again" systemImage="square.and.arrow.up" action={() => ShareSheet.present([path])} /> : null}
          <Button title="Copy report text" systemImage="doc.on.doc" action={async () => { await copy(report); show("Copied") }} />
        </Section>
      ) : null}
    </List>
  )
}
