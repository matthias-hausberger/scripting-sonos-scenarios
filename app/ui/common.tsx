import { Button, Device, HStack, Image, LazyVGrid, Navigation, NavigationLink, NavigationStack, ProgressView, ScrollView, Spacer, Text, VStack, useEffect, useState } from "scripting"
import { errorMessage, getLog, log, subscribeLog } from "../lib/log"
import { loadCover } from "../lib/cover"
import { MediaKind, MediaRef } from "../lib/types"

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

export const SHORTCUT_URL = "https://www.icloud.com/shortcuts/fc43ee6878564ccc9ab338111152b13e"

/** Copies the config a Shortcut passes in and offers to open the prepared iOS Shortcut. */
export async function offerShortcut(config: string) {
  await copy(config)
  if (await Dialog.confirm({
    title: "Config copied",
    message: "The config has been pasted to your clipboard. Open the iOS Shortcut and paste it when it asks for the config.",
    confirmLabel: "Open Shortcut",
  })) Safari.openURL(SHORTCUT_URL)
}

export function useLogVersion(): number {
  const [version, setVersion] = useState(getLog().length)
  useEffect(() => subscribeLog(() => setVersion((v) => v + 1)), [])
  return version
}

export const KIND_LABEL: Record<MediaKind, string> = { playlist: "Playlist", album: "Album", track: "Song" }

/** Square cover with a music-note placeholder. */
export function Cover({ url, file, size = 44, radius = 8, icon = "music.note" }: { url?: string; file?: string; size?: number; radius?: number; icon?: string }) {
  const placeholder = (
    <Image
      systemName={icon}
      foregroundStyle="tertiaryLabel"
      frame={{ width: size, height: size }}
      background="secondarySystemFill"
      clipShape={{ type: "rect", cornerRadius: radius }}
    />
  )
  const local = loadCover(file)
  if (local) {
    return <Image image={local} resizable scaleToFill frame={{ width: size, height: size }} clipShape={{ type: "rect", cornerRadius: radius }} />
  }
  if (!url) return placeholder
  return (
    <Image
      imageUrl={url}
      resizable
      scaleToFill
      placeholder={placeholder}
      frame={{ width: size, height: size }}
      clipShape={{ type: "rect", cornerRadius: radius }}
    />
  )
}

/** Cover edge length for the two-column grid on Home (20 pt margins, 14 pt gap). */
const GRID_SIZE = Math.floor((Device.screen.width - 40 - 14) / 2)

/** Large tappable card for the two-column grid (Sonos home style). */
export function MediaCard({ media, title, subtitle, onTap, size = GRID_SIZE, icon }: { media?: MediaRef; title?: string; subtitle?: string; onTap: () => void; size?: number; icon?: string }) {
  return (
    <Button action={onTap} buttonStyle="plain">
      <VStack alignment="leading" spacing={6} frame={{ width: size }}>
        <Cover url={media?.imageUrl} size={size} radius={14} icon={icon} />
        <Text font="subheadline" fontWeight="semibold" lineLimit={1} foregroundStyle="label">{title ?? media?.name ?? ""}</Text>
        <Text font="caption" lineLimit={1} foregroundStyle="secondaryLabel">{subtitle ?? (media ? KIND_LABEL[media.kind] : "")}</Text>
      </VStack>
    </Button>
  )
}

/** The “+” tile at the end of a grid. */
export function AddCard({ label, onTap, size = GRID_SIZE }: { label: string; onTap: () => void; size?: number }) {
  return (
    <Button action={onTap} buttonStyle="plain">
      <VStack alignment="leading" spacing={6} frame={{ width: size }}>
        <Image
          systemName="plus"
          font={28}
          foregroundStyle="secondaryLabel"
          frame={{ width: size, height: size }}
          background="tertiarySystemFill"
          clipShape={{ type: "rect", cornerRadius: 14 }}
        />
        <Text font="subheadline" fontWeight="semibold" lineLimit={1} foregroundStyle="label">{label}</Text>
        <Text font="caption" foregroundStyle="secondaryLabel"> </Text>
      </VStack>
    </Button>
  )
}

/** Title plus a two-column grid. With `destination` the title opens it. */
export function Shelf({ title, destination, children }: { title: string; destination?: any; children: any }) {
  const heading = (
    <HStack spacing={6} padding={{ horizontal: 20 }}>
      <Text font="title2" fontWeight="bold" foregroundStyle="label">{title}</Text>
      {destination ? <Image systemName="chevron.right" font="headline" foregroundStyle="secondaryLabel" /> : null}
    </HStack>
  )
  return (
    <VStack alignment="leading" spacing={10}>
      {destination ? <NavigationLink destination={destination} buttonStyle="plain">{heading}</NavigationLink> : heading}
      <LazyVGrid columns={[{ size: { type: "flexible" } }, { size: { type: "flexible" } }]} alignment="leading" spacing={14} padding={{ horizontal: 20 }}>
        {children}
      </LazyVGrid>
    </VStack>
  )
}

/** A library item as a list row. */
export function MediaRow({ media, onTap }: { media: MediaRef; onTap: () => void }) {
  return (
    <Button action={onTap}>
      <HStack>
        <Cover url={media.imageUrl} />
        <VStack alignment="leading">
          <Text lineLimit={1} foregroundStyle="label">{media.name}</Text>
          <Text font="caption" foregroundStyle="secondaryLabel" lineLimit={1}>{[KIND_LABEL[media.kind], media.owner].filter(Boolean).join(" · ")}</Text>
        </VStack>
        <Spacer />
      </HStack>
    </Button>
  )
}

/** Empty-state prompt with an icon, text and up to two buttons. */
export function Prompt({
  icon,
  title,
  text,
  primary,
  secondary,
}: {
  icon: string
  title: string
  text: string
  primary?: { title: string; action: () => void }
  secondary?: { title: string; action: () => void }
}) {
  return (
    <VStack spacing={12} padding={24} frame={{ maxWidth: "infinity" }} background={{ style: "secondarySystemGroupedBackground", shape: { type: "rect", cornerRadius: 20 } }}>
      <Image systemName={icon} font={34} foregroundStyle="systemGreen" />
      <Text font="title3" fontWeight="bold" multilineTextAlignment="center">{title}</Text>
      <Text foregroundStyle="secondaryLabel" multilineTextAlignment="center">{text}</Text>
      {primary ? <Button title={primary.title} action={primary.action} buttonStyle="borderedProminent" tint="systemGreen" /> : null}
      {secondary ? <Button title={secondary.title} action={secondary.action} /> : null}
    </VStack>
  )
}

/** Presents a view as a sheet and resolves when it is dismissed. */
export function presentSheet<T = void>(element: any, fullScreen = false): Promise<T | undefined> {
  return Navigation.present<T>({
    element: <NavigationStack>{element}</NavigationStack>,
    modalPresentationStyle: fullScreen ? "fullScreen" : "pageSheet",
  }) as Promise<T | undefined>
}

/** Cover, name and kind of the chosen item. */
export function MediaLine({ media, empty }: { media?: MediaRef; empty: string }) {
  if (!media) return <Text foregroundStyle="secondaryLabel">{empty}</Text>
  return (
    <HStack>
      <Cover url={media.imageUrl} size={48} />
      <VStack alignment="leading">
        <Text foregroundStyle="label">{media.name}</Text>
        <Text font="caption" foregroundStyle="secondaryLabel">{KIND_LABEL[media.kind]}</Text>
      </VStack>
      <Spacer />
    </HStack>
  )
}
