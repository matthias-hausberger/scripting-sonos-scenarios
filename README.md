# Sonos Scenarios for Scripting

Start a Spotify playlist on chosen Sonos speakers from an NFC tag or any Shortcut. Runs inside the [Scripting](https://apps.apple.com/app/id6479691128) app on iOS and is written in TypeScript/TSX.

> Not affiliated with Spotify or Sonos.

**Status: untested on real hardware.** The app has a full debug mode (diagnostics, raw consoles, persistent log) so the first real-world run can show what works.

## Installation

1. Install the [Scripting](https://apps.apple.com/app/id6479691128) app on your iPhone.
2. On the iPhone tap **[Install Sonos Scenarios](https://matthias-hausberger.github.io/scripting-sonos-scenarios/)**. The page opens Scripting, which asks to import the script.

Alternatively, download the latest release file yourself and open it with Scripting: [Sonos-Scenarios.scripting](https://github.com/matthias-hausberger/scripting-sonos-scenarios/releases/latest/download/Sonos-Scenarios.scripting). Open it with Scripting.

Raw link (always the latest release):

```
https://github.com/matthias-hausberger/scripting-sonos-scenarios/releases/latest/download/Sonos-Scenarios.scripting
```

Import link:

```
scripting://import_scripts?urls=%5B%22https%3A%2F%2Fgithub.com%2Fmatthias-hausberger%2Fscripting-sonos-scenarios%2Freleases%2Flatest%2Fdownload%2FSonos-Scenarios.scripting%22%5D
```

Releases are built from a tag such as `v1.0.0` (see `.github/workflows/release.yml`). Tag only `main`, after merging: the workflow fails for a tag that is not on `main`.

## How it works

| Part | How | Needs |
| --- | --- | --- |
| Find speakers and groups | Local UPnP on port 1400: known IPs → Bonjour (`_sonos._tcp`, if Scripting allows it) → scan of the phone's /24 subnet. Then `ZoneGroupTopology#GetZoneGroupState` lists all speakers and groups. | Same Wi-Fi, iOS Local Network permission for Scripting |
| Group speakers | `SetAVTransportURI x-rincon:<coordinator>` / `BecomeCoordinatorOfStandaloneGroup` | – |
| Play a playlist, album or song (default) | **Sonos queue:** `RemoveAllTracksFromQueue` → `AddURIToQueue x-rincon-cpcontainer:1006206cspotify%3aplaylist%3a…?sid=…&sn=…` → `SetAVTransportURI x-rincon-queue:…#0` → `Play`. Sonos streams from Spotify itself; the phone and the Spotify app are not involved. | Spotify linked in the Sonos app; the household's `sid`/`sn` values (detected in the app) |
| Optional fallback | **Spotify Connect:** Web API `PUT /me/player/play?device_id=…` on the Sonos device. Off by default; enable it in Settings after logging in. | Spotify login; the speaker must appear in `/me/player/devices` |
| Add to the library | Share from the Spotify app or paste a link (playlist, album or song); the name comes from the public oEmbed endpoint | – |
| Search and list playlists (optional) | Spotify Web API (`/me/playlists`, `/search`) | Your own Spotify developer app (Client ID) |

Playback through the Sonos queue needs **no Spotify developer app and no token**. The Web API is used only for searching and for the Connect fallback. The Spotify login is hidden in Settings for now (untested); `ui/SpotifySettings.tsx` still contains it.

### Research notes (Nov 2026)

- **Spotify Development Mode** (since Feb/Mar 2026): the app owner needs **Premium**, at most **5 users**, `/search` returns at most **10 results per page**, `/users/{id}/playlists` and `/playlists/{id}/tracks` are gone (now `/playlists/{id}/items`, only for your own playlists), and playlist `tracks` was renamed `items`. Spotify-owned editorial playlists are not returned to new apps, but Sonos can still play them via their URI. See the [migration guide](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide).
- **Redirect URIs** must be HTTPS or a loopback IP (`http://127.0.0.1:PORT`); `localhost` and probably custom schemes such as `scripting://` are rejected ([docs](https://developer.spotify.com/documentation/web-api/concepts/redirect_uri)). The app uses `http://127.0.0.1:8888/callback` and catches the redirect in an in-app web view, so nothing has to listen on that port. Fallback: log in with Safari and paste the resulting URL.
- **Sonos UPnP** is unofficial but still works on S2 firmware according to recent reports. The `sid`/`sn` values identify the linked Spotify account and differ per household. The service type in the metadata is `sid × 256 + 7` (sid 12 → 3079, sid 9 → 2311).

## What you need

- Sonos speakers (S2) on the same Wi-Fi as the iPhone.
- Spotify added to the Sonos app (Sonos app → Settings → Services & Voice → Spotify). Premium is recommended.
- The Scripting app on the iPhone.
- **Optional:** a Spotify developer app. It is only needed to search Spotify inside the app, list your own playlists, or use the Spotify Connect method. Playing on Sonos works without it: playlists are added by sharing them from the Spotify app or pasting a link, and their names come from Spotify's public oEmbed endpoint.

## First run (development)

Deployment to other phones comes later. For now the script is loaded from this repo through the Scripting dev server.

1. **Mac:** `pnpm install` once, then start the dev server: in Paseo, start the workspace script **dev**, or run `pnpm dev`. It mirrors `app/` into `.scripting-dev/` (git-ignored), keeps it in sync on every save, and prints the server addresses and a QR code.
2. **iPhone:** open Scripting and connect to the dev server. Pick the Mac from the list (Bonjour), or scan the QR code / enter an address from the `pnpm dev` output. Bonjour does not cross VPNs such as Tailscale; enter the address manually in that case.
3. **Mac, first time only:** `pnpm phone:create` creates the script “[DEV] Sonos Scenarios” on the phone from this repo (no AirDrop needed). The development copy has its own name and its own data, so it sits next to an installed “Sonos Scenarios”; to bring your setup over, use Settings → *Share my setup* there and import it here. Do not create an empty script with that name in the app yourself: sync works both ways, and an empty app-side copy can overwrite files.
4. **iPhone:** run **[DEV] Sonos Scenarios**. Home guides you with prompts: tap *Find speakers* (allow **Local Network** access when iOS asks; otherwise iOS Settings → Privacy & Security → Local Network → Scripting), add a playlist (*Add from Spotify*), then Shortcuts tab → **Configure shortcut**. Settings → *Help and diagnostics* → *Help* explains sharing from Spotify and Shortcuts/NFC; Settings → *Add Sonos Scenarios to Home Screen* shows how to get an app icon through a shortcut. The Spotify account values Sonos needs (`sid`, `sn`) are detected automatically on the first play; Settings → *Help and diagnostics* → *Spotify on Sonos* shows and overrides them.
5. **Iterate:** edit files in `app/` and they sync to the phone automatically. `pnpm phone:run` runs the script and streams its logs to the terminal, `pnpm phone:status` shows the connection, and `pnpm phone:attach` re-selects the script as the debug script after reconnecting. `pnpm typecheck` uses the declarations the App writes into the workspace; they are copied to `dts/` once the phone has connected.

If the phone reconnects with an older copy and overwrites the workspace, run `pnpm sync` (or save any file). The port defaults to 4400; set `SCRIPTING_PORT` to change it.

### Without the dev server

`pnpm package` creates `dist/Sonos Scenarios.scripting`. AirDrop it to the iPhone and open it with Scripting.

## Concepts

- **Library:** saved Spotify playlists, albums and songs (Home tab, *+* in the toolbar or *Add from Spotify* to add), the last played first. *Add from Spotify* shows in two steps with screenshots how to copy the link in Spotify (share button → *Copy link*) and paste it: with *Paste link from Spotify*, or into the field, which uses a complete Spotify link as soon as it is pasted (no need to tap *Use link*). Home shows 10 per shelf; a shelf title opens the full, searchable list.
- **Schedule:** what a shortcut plays (Shortcuts tab → *Schedules*: the 5 most used, by runs in the last 30 days, and *Show all* when there are more). With one time it shows **Always** and plays the same all day. *Play something else from a certain time* adds a time: the first then reads “Before 18:00”, the new one “From 18:00”, and both pickers move the same boundary; more times show as “12:00 – 18:00”. With more than one time the editor explains this at the top and says what the schedule would play right now; with one, the button’s note explains what adding a time does. Each time holds one item or several (one is picked at random each time) and says whether it shuffles and loops; shortcuts made in the flow carry no shuffle or loop of their own. Deleting a schedule asks first: shortcuts that use it stop playing music until they are configured again. Every shortcut that plays music uses a schedule (in its JSON `"globalSchedule":"<id>"`), so changing a schedule changes all of them without touching the shortcuts. Schedules made before with a first time later than 00:00 keep working as before: the last time then also covers the night (“From 22:00 until 06:00”).
- **Shortcut:** one action, configured step by step under Shortcuts tab → **Configure shortcut** (see [Shortcuts and NFC](#shortcuts-and-nfc)). Actions:
  - **Play**, **Play or pause** (toggle: pause when the target is playing, otherwise start) and **Pause**.
    - *Where*: chosen speakers (first = leader, volume per speaker or “keep”), whatever is playing now, or all speakers that are playing (pause and toggle). With nothing playing, what was paused last is started again.
    - *What*: a new schedule, or one set up before for other shortcuts. Under *Advanced options*: *Continue current music if there is any* (music the speakers still have loaded, for example paused earlier, resumes instead; the schedule only starts when there is nothing to resume, and may then be left out) and, for chosen speakers, *Pause other speakers* (pauses everything not selected and takes it out of the group).
    - For chosen speakers, *when it pauses* (pause, toggle): “Pause the whole group” (on by default) pauses every speaker of the group a chosen speaker plays in. Off, only the chosen speakers go silent: they leave the group and the others keep playing. Starting again does not put them back into that group.
  - **Magic**: one button for one or more chosen speakers.

    | Situation | Result |
    | --- | --- |
    | All chosen speakers play | They go silent (they leave a shared group; the others keep playing) |
    | Some of them play | The silent ones join that music |
    | Only other speakers play | The chosen speakers join that music |
    | Nothing plays | The schedule starts, also right after a pause |

    Options: *Join music playing elsewhere* (on; off, the speakers start their own music) and *Pause the whole group* (off).
  - **Add a speaker to a group**: the speaker plays what the group plays, optionally at a set volume.
  - **Remove a speaker from its group**.
  - **Change the volume**: set 0–100 or change by ±N. *Where*: chosen speakers (each with its own value), the group that is playing, or all speakers that are playing.
- **Scenarios (old):** named lists of steps from earlier versions. They are no longer shown, shared or offered in the widget, but stay stored and keep working from the Shortcuts that start them by id. The Shortcuts tab says “Scenarios have moved to iOS Shortcuts” while any exist. Removing a library item leaves them alone: their steps keep their own copy of the item.

  *Add speaker to a group* joins whatever is playing, or the group another speaker is in at that moment. “Whatever is playing now” is found by scanning all speakers, so it also works when the music was started in the Sonos or Spotify app.

A **song** started on speakers that are playing from their queue is inserted after the current track and played at once; the queue then continues, with its shuffle and repeat setting unchanged. Otherwise (nothing plays, radio, TV, Spotify Connect, or a shortcut’s own song on a speaker that follows a leader not chosen) it replaces the queue.

**One scenario at a time:** old scenarios started from Shortcuts run one after another. Starting one that is already waiting or running, or finished less than 5 seconds ago, does nothing.

When you **pick something** (share screen, or a link passed by a Shortcut) and a chosen speaker is playing, its whole group gets it, including speakers you did not choose. Otherwise it plays on exactly the chosen speakers. A scenario run without a link keeps its configured speakers.

Opening an item on Home, or sharing a playlist, album or song from Spotify to the script, shows the same player-style screen: cover and title, a row with a large round green *Play* button between round *Shuffle* and *Loop* buttons (green when on, with a line saying what is on), then *Play on* with the speakers (the first playing speaker or group is preselected). Playing saves the item to the library; a shared item can also be saved without playing it. The speaker selection (also used by the play step) lists the currently playing speakers and groups first, then all speakers to combine freely.

The **Now playing** block at the top of the Home tab shows one card per playing speaker or group, each with its own controls: play/pause, next, and volume ±1 per speaker, with haptic feedback. The optional Live Activity (Settings → Live Activity) shows the same buttons on the Lock Screen and Dynamic Island.

## Shortcuts and NFC

Shortcuts tab → **Configure shortcut** walks through up to six screens. Each is pushed like any iOS screen (back button and swipe back work); there is no close button, going back to the first screen leads to *Cancel*. Swiping the sheet down cannot be stopped in Scripting, so it closes and then asks “Close this shortcut?”: *Keep going* reopens it on the same screen with everything chosen so far. On the first and last screen it closes without asking. Nothing is chosen in advance: no trigger, action or speaker is preselected (only speakers chosen on an item’s screen are carried over).

1. **New or existing shortcut.**
2. **When it runs** (new shortcuts only): NFC tag, at a time of day, or custom (you start it: Home Screen, Siri, Action button, your own automation).
3. **What happens:** one of the actions above.
4. **Which speakers**, chosen right on the screen (playing groups first, then every speaker, with a volume or “keep” each).
5. **What music:** first a schedule set up before (the 3 most used, *Show all* for the rest), or else *Create a new schedule*; plus *Advanced options*. For volume, how much.
6. **Set it up.** For a new shortcut, *Create shortcut* copies the config and opens a prepared iCloud shortcut for the trigger ([NFC](https://www.icloud.com/shortcuts/7b3251adcae74b35bc898076189f15ca), [time](https://www.icloud.com/shortcuts/ca46fe00865e4cc69eb2f66d8a20748a), [custom](https://www.icloud.com/shortcuts/fc43ee6878564ccc9ab338111152b13e)); cropped screenshots (`app/assets/tutorial/`) show each step in Shortcuts: *Set Up Shortcut*, scan the tag or pick the time, switch “Enabled” and “Notify” ON (both are off in the prepared shortcut and the automation does not run otherwise) and tap *Next* on each, paste the config, *Add Shortcut*, then run it once with its play button and tap *Allow* so it may run Scripting actions, and optionally rename it (long-press → *Rename*) to keep several apart. For an existing shortcut it only shows the config to paste; its comment leaves out the trigger.

The config starts with a two-line comment, the trigger (for a new shortcut) and what it does, followed by the JSON. Music is named by its schedule only, since what the schedule plays can change later:

```
/*
Sonos Scenarios – NFC tag
Play schedule “Everyday” on Kitchen 20, Bath
*/
{
  "shortcut": "k7m2qa",
  "action": "play",
  "speakers": [{ "uuid": "RINCON_…", "name": "Kitchen", "volume": 20 }, …],
  "globalSchedule": "sched-…",
  …
}
```

`"shortcut"` is a random 6-character id made for each configured shortcut. Each time a shortcut plays a schedule, the app notes its id (configs made before ids existed are told apart by a fingerprint of their JSON). Under each schedule’s name (in the list and at the top of its editor, also when it was never used) the app shows “Used by 2 shortcuts 14 times in the last 30 days”, in the list also when it was played last; the delete warning shows the same. Only the last 30 days count (fewer right after counting started); older runs are dropped.

The script skips a leading `/* … */` block or `//` lines, so configs without a comment work as before. To build your own shortcut use **Scripting › Run Intent Script**, script *Sonos Scenarios*, with the config in **Texts** (the “Parameter” slot expects a file). Turn off “Open When Run” and “Show When Run” to keep the app closed. Inputs:

- JSON with the scenario **id**, which is what *Create shortcut* / *Copy shortcut info* produce: `{"action":"play","id":"sc-…"}`. The id survives renaming.
- `{"action":"play","scenario":"<id>"}` (or just the id as text); `"shuffle"` and `"loop"` (true/false) override the scenario
- Scenario with a different item: `{"action":"play","id":"sc-…","media":"https://open.spotify.com/album/…"}`. The link replaces what the scenario plays, for this run only, and is always started: a toggle or magic step does not pause. `"playNow"` means the same.
- Without a scenario: `{"action":"play","media":"https://open.spotify.com/album/…","speakers":[{"name":"Kids","volume":15},{"name":"Bath","volume":20}],"shuffle":false,"loop":false}`. A speaker is a name or `{"name"/"uuid","volume"}`; without `volume` it stays as it is. Instead of `speakers`, `"on":"playing"` takes whatever plays (`"on":"all"` for pause and toggle). Without `media` the current music continues. With `toggle`, `media` is what starts when nothing plays; to start a link in any case, pass it as `"playNow"` instead. `action` can also be `pause` or `toggle`; with `"wholeGroup":false` they silence only the named speakers (these leave their group, the others keep playing).
- Commands without a scenario (names are speaker names, `to` / `on` default to `playing`): `{"action":"join","speaker":"Terrace","to":"playing","volume":20}`, `{"action":"leave","speaker":"Terrace"}`, `{"action":"volume","on":"playing","change":-10}` (`"on":"all"` for everything that plays), `{"action":"volume","speakers":[{"name":"Kitchen","set":30},{"name":"Bath","set":15}]}`. The older `{"action":"volume","speaker":"all","change":-10}` still works.
- Magic without a scenario: `{"action":"magic","speakers":["Pool Porch","Terrace"],"schedule":[{"from":6,"media":"https://open.spotify.com/playlist/…"},{"from":18,"media":["…","…"],"shuffle":true,"loop":true}]}`. `media` in an entry can be a single link or an array of links (picked at random). `shuffle` and `loop` go into each entry, or next to `speakers` as the default. Use `"media"` instead of `schedule` for always the same item (`"media"` wins when both are there). `"join":false` and `"wholeGroup":true` change the options. `"playNow":"<link>"` starts that link on the speakers instead, whatever plays; empty, magic works as usual.
- Magic scenario with overrides, for this run only: `{"action":"play","id":"sc-…","media":"<copied link>"}`; also `speakers`, `join`, `wholeGroup`, `shuffle`, `loop`. `shuffle` and `loop` apply to every item; for single schedule entries use their start hour, e.g. `"schedule":[{"from":18,"shuffle":false}]`, which wins over the outer value. An empty `"media"` is ignored. A link is always started, without pausing: on the whole group of a chosen speaker that is playing, otherwise on exactly the chosen speakers (they do not join music elsewhere).
- `list` returns the scenarios as JSON, `[{"id":"…","name":"…"}]`.
- `{"action":"status","speaker":"Pool Porch"}` (name or uuid) or `status` for everything returns the live state as JSON, see [Status and if-then Shortcuts](#status-and-if-then-shortcuts).
- `pause`, `toggle`, `next`, `previous`, `volume_up` and `volume_down` act on **one group only**: the one Now Playing shows (the playing group, preferring the one the app started last). Other groups keep playing. `{"action":"pause","scenario":"Name"}` pauses that scenario's group, `{"action":"pause","all":true}` pauses every group that is playing. Volume changes each speaker of the group by 1. The buttons of the widget and the Live Activity pass the group they were drawn for, so a press never reaches another group.

The script returns a text result (`Error: …` on failure). If the run in the Shortcuts extension cannot reach the speakers (Local Network permission), use **Run Intent in App** instead.

## Status and if-then Shortcuts

Shortcuts tab → *Configure shortcut* → the small link **Advanced: status info for if-then Shortcuts** at the bottom of the first screen writes the config and can show the current answer. For one speaker:

```json
{"name":"Pool Porch","uuid":"RINCON_…","situation":"elsewhere","state":"stopped","volume":20,
 "grouped":false,"role":"alone","coordinator":"Pool Porch","members":["Pool Porch"],
 "title":"","artist":"","album":"","anythingPlaying":true,"playingSpeakers":["Kitchen"]}
```

| Key | Meaning |
| --- | --- |
| `situation` | `playing` (this speaker plays), `elsewhere` (it does not, but another group does), `idle` (nothing plays) |
| `state` | `playing`, `paused` or `stopped`, of the speaker's group |
| `volume` | 0–100 of this speaker, `null` if it could not be read |
| `grouped`, `role` | whether it is in a group; `alone`, `leader` or `member` |
| `coordinator`, `members` | names of the group leader and of all speakers in the group |
| `title`, `artist`, `album` | what the group has loaded |
| `anythingPlaying`, `playingSpeakers` | the whole household |

Without `speaker` the answer has `anythingPlaying`, `playingSpeakers`, `groups` and `speakers`, a dictionary by speaker name with the entries above (in Shortcuts, key `speakers.Pool Porch.volume`).

Example, one button for a pool speaker. Use **Scripting › Run Intent Script** with the config in **Texts**, then **Get Dictionary from Input** and **Get Dictionary Value**:

1. Run `{"action":"status","speaker":"Pool Porch"}`.
2. If `situation` is `playing`: `{"action":"pause","speakers":["Pool Porch"],"wholeGroup":false}`
3. Otherwise, if `situation` is `elsewhere`: `{"action":"join","speaker":"Pool Porch","to":"playing"}`
4. Otherwise: `{"action":"play","speakers":["Pool Porch"],"media":"https://open.spotify.com/playlist/…"}`

Without `"wholeGroup":false`, pausing a grouped speaker also pauses the others. On failure the answer is a text starting with `Error:` instead of JSON.

## Widget and Live Activity

Both show **where music plays** and how loud, and give you **previous, play/pause, next and volume buttons**. Tapping the widget anywhere else opens the app: on Now Playing of that group while music plays, otherwise on Home. Where there is room, the widget shows an *Open Sonos Scenarios* button for this. iOS decides when the widget is redrawn, so a state can show up late. They deliberately do not show the song or the cover: iOS only lets them update while the script runs, and keeping Scripting alive in the background (BackgroundKeeper) is a Scripting PRO feature, so the information would go stale.

- **Home Screen / Lock Screen widget** (`widget.tsx`): add Scripting’s widget and choose this script. The buttons are App Intents, so they work without opening the app, and every press targets the group the widget was drawn for. When nothing plays it says so and offers to open the app. Volume is shown as one number, the average of the group. In the medium and large widget, tapping the title of a group (up to 3 or 5 speakers) lists the speakers with their own volume buttons; the large widget shows them below the playback buttons, the medium one instead of them. Tapping the title again collapses it. After a tap the widget can draw from the recent state without waiting for another Sonos scan. On later refreshes it falls back to the last known state if Sonos does not answer within 4 seconds.
- **Live Activity** (`live_activity.tsx`, `app_intents.tsx`): the same buttons on the Lock Screen and in the Dynamic Island. Starting it automatically when something is played from the app is off by default (Settings → *Live Activity* → *Show when music starts*); it can also be started by hand with *Start Live Activity now* below it and is refreshed after each button press. It ends once nothing has played, or Sonos has not answered, for 5 minutes. iOS runs no code on its own for this, so it goes away the next time the app is open, a button is pressed or the widget refreshes after that time, which can be much later.
- **Volume and play/pause** (app, widget, Live Activity) show the requested state while Sonos processes the change, then reconcile with the speakers without an error message. Each volume tap the script receives sends a relative step. iOS controls when it delivers widget actions and redraws the widget.
- **In the app**, the Now playing block on Home polls Sonos every few seconds while it is open and shows song, cover and per-speaker volume.

## Sharing between devices

Library items and schedules have globally unique ids; schedules carry an `updatedAt` stamp. Settings → *Share my setup* exports the library and all schedules as a link (`scripting://run_single/Sonos%20Scenarios?import=…`, e.g. via AirDrop or Messages) or as a JSON file; *Import from clipboard / file* imports. The import screen marks every item as new, update, already there, or older than your copy, and saves only new and newer items. Scenarios are no longer exported, and scenarios in shares from older versions are skipped. Deleting an item is not shared. Speaker ids are stable per speaker, so shortcut configs work on any phone in the same Sonos household (the schedules they name must be imported there too).

## Home Screen icon

Settings → **Add Sonos Scenarios to Home Screen** links a [shortcut](https://www.icloud.com/shortcuts/90abc918770348a191c7976f6e02b2bf) (“Sonos Automations”) that opens the script and shows, with screenshots, how to put it on the Home Screen (ⓘ → *Add to Home Screen* → check mark). Scripting itself can then be removed from the Home Screen, but must stay installed. Optional further steps set the same shortcut up as a share-sheet action (Spotify share → swipe to *More* → *View More* → *Edit Actions* → + next to “Sonos Automations” → check mark), so sharing a Spotify item opens its play screen. Contact names and photos in these screenshots are blurred. When the app is started or resumed with a Spotify link anywhere in its query parameters (for example by a shortcut that receives a link from the share sheet and runs the script with it, or `scripting://run_single/Sonos%20Scenarios?media=<link>`), it opens the play screen for that item on top of Home. The log records what the app was started or resumed with.

## Reporting a problem

Settings → *Help and diagnostics* → *Report a problem* scans the network, the Sonos speakers, the Spotify accounts linked in Sonos, the Spotify login and the app data, optionally runs a short playback test, and writes one text file. The file starts with a summary in plain language (what is wrong and what to try) followed by every check and the log, with tokens removed. The share sheet opens right away, so a user can send the file without understanding it.

## Debug mode

Debug mode is off on a new installation. **Debug** on the home screen:

- **Run full diagnostics** checks environment and IP, Bonjour support, discovery and topology, the Spotify service id, the Spotify account on Sonos, the Spotify login and Connect devices.
- **Log**: persistent, keeps the last 3 days (up to 20 MB), filterable. In debug mode it includes every raw SOAP and Spotify request and response. *Copy log* (as text) / *Share log* (as a .txt file) for analysis.
- **Sonos SOAP console**: send any UPnP action to any speaker (with examples).
- **Spotify API console**: send any Web API request.
- Speaker details show the transport state, volume, track URI and source, and have test controls (play/pause/next/volume, queue dump, join/leave group).

## Privacy

- The Spotify Client ID and tokens are stored in the iOS Keychain. Settings, library, schedules, scenarios and the log are stored in Scripting's script storage.
- Network access: Sonos speakers on the local network, `accounts.spotify.com` and `api.spotify.com`. No other servers.

## Development

```
app/                    the Scripting script (what gets packaged and synced)
  index.tsx             app entry (safe mode after a failed start; also handles ?scenario=… run URLs)
  intent.tsx            Shortcuts and share sheet entry
  app_intents.tsx       Live Activity button intents
  live_activity.tsx     Now Playing Live Activity UI
  lib/sonos.ts          UPnP/SOAP client, discovery, grouping, queue, now playing
  lib/spotify.ts        links, oEmbed, optional PKCE login and Web API
  lib/play.ts           playback, now playing, volume and Shortcut commands
  lib/log.ts            debug log
  lib/queue.ts          runs one (old) scenario at a time
  ui/                   screens (Home and Shortcuts tabs, Configure shortcut flow, schedules, speaker picker, Now Playing, Settings, Guide and tutorials, speakers, debug)
  assets/tutorial/      cropped, highlighted screenshots (WebP) for the Shortcuts and Home Screen tutorials
scripts/dev.mjs         pnpm dev: mirror app/ and run scripting-cli start
scripts/cli.mjs         pnpm cli <args>: scripting-cli inside the dev workspace
scripts/package.sh      pnpm package: build dist/Sonos Scenarios.scripting
paseo.json              Paseo workspace scripts (dev, typecheck, package)
```

`pnpm cli` forwards any scripting-cli command, for example `pnpm cli docs search "Keychain" --json` or `pnpm cli api get Bonjour --json` to read the connected App's documentation.

## License

[MIT](LICENSE)
