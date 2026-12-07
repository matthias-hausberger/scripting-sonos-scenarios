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

export type PlayStrategy = "sonos-queue" | "spotify-connect"

export type MediaKind = "playlist" | "album" | "track"

/** A Spotify account linked in the Sonos household (`sn` is Sonos' serial number for it). */
export interface SpotifyAccountInfo {
  sn: string
  label: string
}

/** A saved Spotify item (playlist, album or song). */
export interface MediaRef {
  uri: string
  name: string
  kind: MediaKind
  /** Owner (playlists) or other secondary line. */
  owner?: string
  imageUrl?: string
  /** When it was last played, or saved if not played since; lists are sorted by it. */
  usedAt?: number
  /** `sn` of the Spotify account that played this item last; tried first next time. */
  account?: string
}

/** A speaker with the volume to set when playing. */
export interface SpeakerVolume {
  uuid: string
  /** 0–100, null leaves the speaker's volume untouched. */
  volume: number | null
}

/** Which group a step acts on. `playing` is found by scanning the speakers, whoever started the music. */
export type GroupTarget =
  /** The first group that is playing right now. */
  | { kind: "playing" }
  /** Every group that is playing right now. */
  | { kind: "allPlaying" }
  /** One speaker, or the group it is in when the step runs. */
  | { kind: "speaker"; uuid: string }
  /** A group the user picked (`uuid` is its leader); resolved to the current group when the step runs. */
  | { kind: "group"; uuid: string }

export type PlayAction = "play" | "pause" | "toggle"

/** `playing` and `allPlaying` look at what plays when the step runs; `allPlaying` only pauses or toggles. */
export type PlayWhere = "speakers" | "playing" | "allPlaying"

export interface PlayStep {
  type: "play"
  /** `toggle` pauses when the target is playing and starts it otherwise. */
  action: PlayAction
  where: PlayWhere
  /** For `where: "speakers"`; the first one leads the group. */
  speakers: SpeakerVolume[]
  /** What to play. With `keepCurrent` only used when there is nothing to continue. */
  media?: MediaRef
  /** Continue what the speakers have instead of switching to `media`. */
  keepCurrent: boolean
  shuffle: boolean
  loop: boolean
  /** Pause all speakers that are not selected and take them out of the group. */
  pauseOthers: boolean
}

/** One thing a scenario does. Steps run in order. */
export type Step =
  | PlayStep
  /** Adds a speaker to a group; it plays what the group plays. */
  | { type: "join"; speaker: string; target: GroupTarget; volume: number | null }
  | { type: "leave"; speaker: string }
  /** `all` changes every speaker of the target group, a specific speaker ignores the target. */
  | { type: "volume"; target: GroupTarget; speaker: "all" | string; mode: "set" | "change"; value: number }

/** A named, shareable list of steps; Shortcuts and widgets start it by name. */
export interface Scenario {
  /** Globally unique, stays the same when the scenario is shared. */
  id: string
  /** Milliseconds; the newer version wins when something is imported again. */
  updatedAt?: number
  name: string
  steps: Step[]
}

export interface Settings {
  debug: boolean
  onboarded: boolean
  spotifyRedirectUri: string
  sonosManualIps: string[]
  spotifyOnSonos: SpotifyOnSonos | null
  /** Speakers and volumes chosen last; the default for new play steps and quick play. */
  quickSpeakers: SpeakerVolume[]
  /** Spotify accounts found in the Sonos household (refreshed when playing). */
  spotifyAccounts: SpotifyAccountInfo[]
  /** Optional: fall back to Spotify Connect (needs Spotify login) when the local Sonos route fails. */
  spotifyConnectFallback: boolean
  /** Start the Now Playing Live Activity automatically when a scenario or item starts playing. */
  liveActivityOnPlay: boolean
}

export interface NowPlaying {
  coordinatorUuid: string
  coordinatorName: string
  state: string
  title: string
  artist: string
  album: string
  imageUrl?: string
  /** Local copy of the cover (app-group folder), readable by widgets and the Live Activity. */
  coverPath?: string
  /** Visible speakers in the playing group with their current volume. */
  members: { uuid: string; name: string; ip: string; volume: number }[]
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
