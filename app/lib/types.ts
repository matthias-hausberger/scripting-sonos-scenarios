export type LogLevel = "debug" | "info" | "warn" | "error"

export interface LogEntry {
  t: number
  level: LogLevel
  cat: string
  msg: string
  data?: string
}

/** One Sonos player as seen in the household topology. */
export interface SonosSpeaker {
  uuid: string
  name: string
  ip: string
  model?: string
  /** UUID of the group coordinator at the time of the last scan. */
  coordinator?: string
  groupId?: string
  invisible?: boolean
}

export interface SonosFavorite {
  title: string
  uri: string
  metadata: string
  /** True for containers (playlists, albums) that must be queued instead of set directly. */
  isContainer: boolean
  /** spotify:playlist:… if the favorite points to Spotify. */
  spotifyUri?: string
}

/** Values Sonos uses to identify the linked Spotify account. */
export interface SpotifyOnSonos {
  sid: string
  sn: string
  /** Service type in the cdudn token, normally sid * 256 + 7 (e.g. 2311 for sid 9, 3079 for sid 12). */
  serviceType: string
  /** Where the values came from (favorite, now playing, manual, default). */
  source: string
}

export type PlayStrategy = "sonos-queue" | "sonos-favorite" | "spotify-connect"

export interface PlaylistRef {
  uri: string
  name: string
  owner?: string
  imageUrl?: string
}

export interface Preset {
  id: string
  name: string
  playlist: PlaylistRef
  /** Speaker UUIDs; the first one becomes the group coordinator. */
  speakers: string[]
  /** Remove other speakers from the coordinator's group before playing. */
  exclusive: boolean
  volume: number | null
  shuffle: boolean
  strategy: PlayStrategy
}

export interface Settings {
  debug: boolean
  onboarded: boolean
  spotifyRedirectUri: string
  sonosManualIps: string[]
  spotifyOnSonos: SpotifyOnSonos | null
  defaultStrategy: PlayStrategy
}

export interface SpotifyPlaylist {
  id: string
  uri: string
  name: string
  owner: string
  imageUrl?: string
  total?: number
  description?: string
}

export interface SpotifyDevice {
  id: string | null
  name: string
  type: string
  is_active: boolean
  is_restricted: boolean
  volume_percent: number | null
}
