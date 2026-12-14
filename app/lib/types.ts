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

/** What a speaker joins: whatever plays, found by scanning the speakers, or the group a speaker is in when the step runs. */
export type GroupTarget = { kind: "playing" } | { kind: "speaker"; uuid: string }

export type PlayAction = "play" | "pause" | "toggle" | "magic"

/** `playing` and `allPlaying` look at what plays when the step runs; `allPlaying` only pauses or toggles. */
export type PlayWhere = "speakers" | "playing" | "allPlaying"

/** Music for the time of day, from this hour (0–23) until the next entry. */
export interface ScheduleEntry {
  from: number
  /** Single item; also mirrors `items[0]` when several items are configured. */
  media?: MediaRef
  /** When several items are set, one of them is chosen at random each time. */
  items?: MediaRef[]
  /** Unset means as the step says. */
  shuffle?: boolean
  loop?: boolean
}

/** Music by time of day that several scenarios share. */
export interface Schedule {
  id: string
  /** Milliseconds; the newer version wins when something is imported again. */
  updatedAt?: number
  name: string
  entries: ScheduleEntry[]
}

export interface PlayStep {
  type: "play"
  /**
   * `toggle` pauses when the target is playing and starts it otherwise. `magic` makes the chosen speakers silent
   * when all of them play, and makes all of them play otherwise.
   */
  action: PlayAction
  where: PlayWhere
  /** For `where: "speakers"`; the first one leads the group. */
  speakers: SpeakerVolume[]
  /** What to play. With `keepCurrent` only used when there is nothing to continue. Mirrors `items[0]` when several items are set. */
  media?: MediaRef
  /** When several items are set (non-schedule), one of them is chosen at random each time. */
  items?: MediaRef[]
  /** Continue what the speakers have instead of switching to `media`. */
  keepCurrent: boolean
  shuffle: boolean
  loop: boolean
  /** Pause all speakers that are not selected and take them out of the group. */
  pauseOthers: boolean
  /**
   * For pausing chosen speakers. Unless false, their whole group pauses. With false only they fall silent:
   * they leave the group and the others keep playing.
   */
  wholeGroup?: boolean
  /** `magic`: unless false, silent speakers join music that already plays elsewhere. */
  join?: boolean
  /** Start the entry of `schedule` for the current hour instead of `media`. */
  bySchedule?: boolean
  schedule?: ScheduleEntry[]
  /** The global schedule used; `schedule` is then a copy of its entries. Empty while none is chosen. */
  scheduleId?: string
}

export interface VolumeStep {
  type: "volume"
  where: PlayWhere
  mode: "set" | "change"
  /** For `playing`, `allPlaying` and `wholeGroup`: the volume to set, or the amount to change by. */
  value: number
  /** For `where: "speakers"`: each speaker with its own volume or amount. */
  speakers: { uuid: string; value: number }[]
  /** Applies `value` to the whole group of the speaker. Only in steps saved earlier. */
  wholeGroup?: boolean
}

/** One thing a scenario does. Steps run in order. */
export type Step =
  | PlayStep
  /** Adds a speaker to a group; it plays what the group plays. */
  | { type: "join"; speaker: string; target: GroupTarget; volume: number | null }
  | { type: "leave"; speaker: string }
  | VolumeStep

/** A named, shareable list of steps; Shortcuts and widgets start it by name. */
export interface Scenario {
  /** Globally unique, stays the same when the scenario is shared. */
  id: string
  /** Milliseconds; the newer version wins when something is imported again. */
  updatedAt?: number
  name: string
  steps: Step[]
  /** Unless false, widgets offer it as a button. */
  showInWidgets?: boolean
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
