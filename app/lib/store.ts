import { useEffect, useState } from "scripting"
import { setVerbose } from "./log"
import { PlaylistRef, Preset, Settings, SonosFavorite, SonosSpeaker } from "./types"

export const DEFAULT_REDIRECT_URI = "http://127.0.0.1:8888/callback"

export function defaultSettings(): Settings {
  return {
    debug: true,
    onboarded: false,
    spotifyRedirectUri: DEFAULT_REDIRECT_URI,
    sonosManualIps: [],
    spotifyOnSonos: null,
    defaultStrategy: "sonos-queue",
  }
}

export interface State {
  settings: Settings
  presets: Preset[]
  /** Playlists saved via share sheet, clipboard, search or link. */
  playlists: PlaylistRef[]
  speakers: SonosSpeaker[]
  speakersScannedAt: number | null
  favorites: SonosFavorite[]
  spotifyConnected: boolean
}

const K = {
  settings: "settings",
  presets: "presets",
  playlists: "playlists",
  speakers: "speakers",
  speakersScannedAt: "speakersScannedAt",
  favorites: "favorites",
}

let state: State = {
  settings: defaultSettings(),
  presets: [],
  playlists: [],
  speakers: [],
  speakersScannedAt: null,
  favorites: [],
  spotifyConnected: false,
}

const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((l) => l())
}

export function init(spotifyConnected: boolean) {
  const stored = Storage.get<Partial<Settings>>(K.settings)
  state = {
    settings: { ...defaultSettings(), ...(stored ?? {}) },
    presets: Storage.get<Preset[]>(K.presets) ?? [],
    playlists: Storage.get<PlaylistRef[]>(K.playlists) ?? [],
    speakers: Storage.get<SonosSpeaker[]>(K.speakers) ?? [],
    speakersScannedAt: Storage.get<number>(K.speakersScannedAt),
    favorites: Storage.get<SonosFavorite[]>(K.favorites) ?? [],
    spotifyConnected,
  }
  setVerbose(state.settings.debug)
}

export function getState(): State {
  return state
}

export function useStore(): State {
  const [, setTick] = useState(0)
  useEffect(() => {
    const listener = () => setTick((t) => t + 1)
    listeners.add(listener)
    listener()
    return () => {
      listeners.delete(listener)
    }
  }, [])
  return state
}

export function updateSettings(patch: Partial<Settings>) {
  state = { ...state, settings: { ...state.settings, ...patch } }
  Storage.set(K.settings, state.settings)
  setVerbose(state.settings.debug)
  emit()
}

export function setSpeakers(speakers: SonosSpeaker[]) {
  state = { ...state, speakers, speakersScannedAt: Date.now() }
  Storage.set(K.speakers, speakers)
  Storage.set(K.speakersScannedAt, state.speakersScannedAt)
  emit()
}

export function setFavorites(favorites: SonosFavorite[]) {
  state = { ...state, favorites }
  Storage.set(K.favorites, favorites)
  emit()
}

export function setSpotifyConnected(connected: boolean) {
  state = { ...state, spotifyConnected: connected }
  emit()
}

export function savePreset(preset: Preset) {
  const exists = state.presets.some((p) => p.id === preset.id)
  const presets = exists ? state.presets.map((p) => (p.id === preset.id ? preset : p)) : [...state.presets, preset]
  state = { ...state, presets }
  Storage.set(K.presets, presets)
  emit()
}

export function deletePreset(id: string) {
  const presets = state.presets.filter((p) => p.id !== id)
  state = { ...state, presets }
  Storage.set(K.presets, presets)
  emit()
}

/** Adds or updates a saved playlist (matched by URI); newest first. */
export function savePlaylist(playlist: PlaylistRef) {
  const playlists = [playlist, ...state.playlists.filter((p) => p.uri !== playlist.uri)]
  state = { ...state, playlists }
  Storage.set(K.playlists, playlists)
  emit()
}

export function removePlaylist(uri: string) {
  const playlists = state.playlists.filter((p) => p.uri !== uri)
  state = { ...state, playlists }
  Storage.set(K.playlists, playlists)
  emit()
}

/** Finds a preset by id or (case-insensitive) name, for Shortcuts and deep links. */
export function findPreset(key: string): Preset | undefined {
  const k = key.trim().toLowerCase()
  return state.presets.find((p) => p.id === key.trim()) ?? state.presets.find((p) => p.name.trim().toLowerCase() === k)
}

export function speakerName(uuid: string): string {
  return state.speakers.find((s) => s.uuid === uuid)?.name ?? uuid
}

export function newId(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}
