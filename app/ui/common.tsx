import { HStack, ProgressView, Spacer, Text, useEffect, useState } from "scripting"
import { errorMessage, getLog, log, subscribeLog } from "../lib/log"

export function useToast() {
  const [visible, setVisible] = useState(false)
  const [message, setMessage] = useState("")
  const show = (text: string) => {
    setMessage(text)
    setVisible(true)
  }
  const toast = { isPresented: visible, onChanged: setVisible, message, duration: 2.5, position: "bottom" as const }
  return { toast, show }
}

/** Runs async actions with a busy label and shows failures in an alert (and the log). */
export function useBusy() {
  const [busy, setBusy] = useState<string | null>(null)
  async function run<T>(label: string, fn: (setStatus: (text: string) => void) => Promise<T>): Promise<T | undefined> {
    if (busy) return undefined
    setBusy(label)
    try {
      return await fn((text) => setBusy(text))
    } catch (e) {
      log("error", "ui", `${label} failed`, e)
      HapticFeedback.notificationError()
      await Dialog.alert({ title: `${label} failed`, message: errorMessage(e) })
      return undefined
    } finally {
      setBusy(null)
    }
  }
  return { busy, run }
}

export function BusyRow({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <HStack>
      <ProgressView progressViewStyle="circular" />
      <Text foregroundStyle="secondaryLabel">{text}</Text>
    </HStack>
  )
}

export function KeyValue({ label, value }: { label: string; value: string }) {
  return (
    <HStack>
      <Text>{label}</Text>
      <Spacer />
      <Text foregroundStyle="secondaryLabel" lineLimit={1} textSelection>
        {value}
      </Text>
    </HStack>
  )
}

export async function copy(text: string) {
  await Pasteboard.setString(text)
  HapticFeedback.lightImpact()
}

export function useLogVersion(): number {
  const [version, setVersion] = useState(getLog().length)
  useEffect(() => subscribeLog(() => setVersion((v) => v + 1)), [])
  return version
}
