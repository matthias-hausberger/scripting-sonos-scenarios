# Sonos Spotify for Scripting

Start a Spotify playlist on chosen Sonos speakers from an NFC tag or any Shortcut. Runs inside the [Scripting](https://apps.apple.com/app/id6479691128) app on iOS and is written in TypeScript/TSX.

> Not affiliated with Spotify or Sonos.

**Status: untested on real hardware.** The app has a full debug mode (diagnostics, raw consoles, persistent log) so the first real-world run can show what works.

## How it works

| Part | How | Needs |
| --- | --- | --- |
| Find speakers and groups | Local UPnP on port 1400: known IPs → Bonjour (`_sonos._tcp`, if Scripting allows it) → scan of the phone's /24 subnet. Then `ZoneGroupTopology#GetZoneGroupState` lists all speakers and groups. | Same Wi-Fi, iOS Local Network permission for Scripting |
| Group speakers | `SetAVTransportURI x-rincon:<coordinator>` / `BecomeCoordinatorOfStandaloneGroup` | – |
| Play a playlist (default) | **Sonos queue:** `RemoveAllTracksFromQueue` → `AddURIToQueue x-rincon-cpcontainer:1006206cspotify%3aplaylist%3a…?sid=…&sn=…` → `SetAVTransportURI x-rincon-queue:…#0` → `Play`. Sonos streams from Spotify itself; the phone and the Spotify app are not involved. | Spotify linked in the Sonos app; the household's `sid`/`sn` values (detected in the app) |
| Play (alternative 1) | **Sonos favorite:** plays the exact URI and metadata stored in a Sonos favorite. | The playlist saved in My Sonos |
| Play (alternative 2) | **Spotify Connect:** Web API `PUT /me/player/play?device_id=…` on the Sonos device. | Spotify login; the speaker must appear in `/me/player/devices` |
| Add playlists | Share from the Spotify app or paste a link; the name comes from the public oEmbed endpoint | – |
| Search and list playlists (optional) | Spotify Web API (`/me/playlists`, `/search`) | Your own Spotify developer app (Client ID) |

Playback through the Sonos queue needs **no Spotify developer app and no token**. The Web API is used only for searching and for the Connect fallback.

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
3. **Mac, first time only:** `pnpm phone:create` creates the script “Sonos Spotify” on the phone from this repo (no AirDrop needed). Do not create an empty script with that name in the app yourself: sync works both ways, and an empty app-side copy can overwrite files.
4. **iPhone:** run **Sonos Spotify**. The setup guide opens on first launch:
   1. Find speakers. Allow **Local Network** access when iOS asks (otherwise: iOS Settings → Privacy & Security → Local Network → Scripting).
   2. Link Spotify on Sonos: add any Spotify playlist to *My Sonos* in the Sonos app, then tap *Detect*.
   3. Add playlists. For the share sheet, enable it once: in Scripting, open this script's settings → *Intent* inputs → turn on **URLs** and **Text**. Then in Spotify: playlist → ⋯ → Share → More → Scripting → Sonos Spotify. Or copy the link and use *Add from clipboard*.
   4. Create a preset and tap *Play now*.
   5. Set up the NFC automation (below).
5. **Iterate:** edit files in `app/` and they sync to the phone automatically. `pnpm phone:run` runs the script and streams its logs to the terminal, `pnpm phone:status` shows the connection, and `pnpm phone:attach` re-selects the script as the debug script after reconnecting. `pnpm typecheck` uses the declarations the App writes into the workspace; they are copied to `dts/` once the phone has connected.

If the phone reconnects with an older copy and overwrites the workspace, run `pnpm sync` (or save any file). The port defaults to 4400; set `SCRIPTING_PORT` to change it.

### Without the dev server

`pnpm package` creates `dist/Sonos Spotify.scripting`. AirDrop it to the iPhone and open it with Scripting.

## Shortcuts and NFC

Personal automation → *NFC* → scan the tag → action **Scripting › Run Script**, script *Sonos Spotify*, input:

- the preset name as text, e.g. `Kinderzimmer Einschlafen`, or
- JSON: `{"action":"play","preset":"Kinderzimmer Einschlafen","volume":15,"shuffle":true}` (`volume`, `shuffle`, `strategy` override the preset)
- `list` returns all preset names (one per line). In a Shortcut: *Run Script* with `list` → *Split Text* by new lines → *Choose from List* → *Run Script* with the chosen item. New presets show up without editing the Shortcut.
- `{"action":"pause"}` pauses every group; add `"preset"` to pause only that preset's group.

The script returns a text result (`Error: …` on failure). If the run in the Shortcuts extension cannot reach the speakers (Local Network permission), use **Run Script in App** instead. The run URL (`scripting://run_single/Sonos%20Spotify?preset=…`, copyable in the preset editor) also works, but it opens Scripting.

## Debug mode

**Debug** on the home screen:

- **Run full diagnostics** checks environment and IP, Bonjour support, discovery and topology, the Spotify service id, the Spotify account on Sonos, the Spotify login and Connect devices.
- **Log**: persistent, up to 600 entries, filterable. In debug mode it includes every raw SOAP and Spotify request and response. *Copy log* / *Share log* for analysis.
- **Sonos SOAP console**: send any UPnP action to any speaker (with examples).
- **Spotify API console**: send any Web API request.
- Speaker details show the transport state, volume, track URI and source, and have test controls (play/pause/next/volume, queue dump, join/leave group).

## Privacy

- The Spotify Client ID and tokens are stored in the iOS Keychain. Settings, presets and the log are stored in Scripting's script storage.
- Network access: Sonos speakers on the local network, `accounts.spotify.com` and `api.spotify.com`. No other servers.

## Development

```
app/                    the Scripting script (what gets packaged and synced)
  index.tsx             app entry (also handles ?preset=… run URLs)
  intent.tsx            Shortcuts and share sheet entry
  lib/sonos.ts          UPnP/SOAP client, discovery, grouping, queue, favorites
  lib/spotify.ts        links, oEmbed, optional PKCE login and Web API
  lib/play.ts           preset playback and Shortcut commands
  lib/log.ts            debug log
  ui/                   screens (SetupGuide, Home, presets, playlists, speakers, debug)
scripts/dev.mjs         pnpm dev: mirror app/ and run scripting-cli start
scripts/cli.mjs         pnpm cli <args>: scripting-cli inside the dev workspace
scripts/package.sh      pnpm package: build dist/Sonos Spotify.scripting
paseo.json              Paseo workspace scripts (dev, typecheck, package)
```

`pnpm cli` forwards any scripting-cli command, for example `pnpm cli docs search "Keychain" --json` or `pnpm cli api get Bonjour --json` to read the connected App's documentation.

## License

[MIT](LICENSE)
