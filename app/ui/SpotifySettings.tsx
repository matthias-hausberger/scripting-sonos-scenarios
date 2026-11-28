import { Button, List, Section, Text, TextField, useState } from "scripting"
import { errorMessage, logger } from "../lib/log"
import * as spotify from "../lib/spotify"
import { DEFAULT_REDIRECT_URI, setSpotifyConnected, updateSettings, useStore } from "../lib/store"
import { BusyRow, KeyValue, copy, useBusy, useToast } from "./common"

const log = logger("spotify")

export function SpotifySettings() {
  const s = useStore()
  const { busy, run } = useBusy()
  const { toast, show } = useToast()
  const [clientId, setClientIdText] = useState(spotify.getClientId() ?? "")
  const [redirect, setRedirect] = useState(s.settings.spotifyRedirectUri)
  const [me, setMe] = useState<string | null>(null)
  const savedClientId = spotify.getClientId()

  function saveClientId() {
    if (!clientId.trim()) return
    spotify.setClientId(clientId)
    log.info("Client ID saved", clientId.trim().slice(0, 6) + "…")
    show("Client ID saved")
  }

  function saveRedirect() {
    const value = redirect.trim() || DEFAULT_REDIRECT_URI
    setRedirect(value)
    updateSettings({ spotifyRedirectUri: value })
    show("Redirect URI saved")
  }

  async function testConnection() {
    await run("Testing Spotify", async () => {
      const user = await spotify.getMe()
      setMe(`${user.display_name ?? ""} (${user.id})`)
      show(`Connected as ${user.display_name ?? user.id}`)
    })
  }

  return (
    <List navigationTitle="Spotify" navigationBarTitleDisplayMode="inline" toast={toast}>
      <Section
        header={<Text>1 · Create a Spotify app</Text>}
        footer={
          <Text>
            developer.spotify.com/dashboard → Create app. Select “Web API”. Add the redirect URI below exactly as shown. Development mode needs Spotify Premium on the account that owns the app, and allows up to 5 users (add them under User Management).
          </Text>
        }
      >
        <Button title="Open Spotify Dashboard" systemImage="safari" action={() => Safari.openURL("https://developer.spotify.com/dashboard")} />
        <TextField title="Redirect URI" value={redirect} onChanged={setRedirect} prompt={DEFAULT_REDIRECT_URI} />
        <Button title="Save Redirect URI" systemImage="checkmark" action={saveRedirect} />
        <Button title="Copy Redirect URI" systemImage="doc.on.doc" action={async () => { await copy(s.settings.spotifyRedirectUri); show("Copied") }} />
      </Section>

      <Section header={<Text>2 · Client ID</Text>} footer={<Text>Only the Client ID is needed (PKCE login, no client secret). Stored in the iOS Keychain.</Text>}>
        <TextField title="Client ID" value={clientId} onChanged={setClientIdText} prompt="32 hex characters" />
        <Button title="Save Client ID" systemImage="key" action={saveClientId} />
      </Section>

      <Section
        header={<Text>3 · Log in</Text>}
        footer={
          <Text>
            “Log in” opens Spotify inside the app and catches the redirect. If that does not work, use “Log in with Safari”: after you approve, Safari shows an error page for 127.0.0.1. Copy that address, come back, and tap “Paste redirect URL”.
          </Text>
        }
      >
        <KeyValue label="Status" value={s.spotifyConnected ? "Connected" : "Not connected"} />
        {me ? <KeyValue label="Account" value={me} /> : null}
        <BusyRow text={busy} />
        <Button
          title="Log in"
          systemImage="person.crop.circle.badge.checkmark"
          action={() =>
            run("Spotify login", async () => {
              if (!savedClientId) throw new Error("Save the Client ID first")
              const ok = await spotify.loginWithWebView(s.settings.spotifyRedirectUri)
              setSpotifyConnected(spotify.isConnected())
              if (ok) {
                show("Logged in")
                await testConnection()
              }
            })
          }
        />
        <Button
          title="Log in with Safari"
          systemImage="safari"
          action={() =>
            run("Spotify login", async () => {
              if (!savedClientId) throw new Error("Save the Client ID first")
              await Safari.openURL(spotify.startAuth(s.settings.spotifyRedirectUri))
            })
          }
        />
        <Button
          title="Paste redirect URL"
          systemImage="doc.on.clipboard"
          action={() =>
            run("Spotify login", async () => {
              const clip = (await Pasteboard.getString()) ?? ""
              const url = clip.includes("code=") ? clip : await Dialog.prompt({ title: "Redirect URL", message: "Paste the full 127.0.0.1 URL", placeholder: "http://127.0.0.1:8888/callback?code=…" })
              if (!url) return
              await spotify.completeAuth(url)
              setSpotifyConnected(spotify.isConnected())
              show("Logged in")
              await testConnection()
            })
          }
        />
        {s.spotifyConnected ? <Button title="Test connection" systemImage="checkmark.circle" action={testConnection} /> : null}
      </Section>

      {s.spotifyConnected || savedClientId ? (
        <Section header={<Text>Reset</Text>}>
          {s.spotifyConnected ? (
            <Button title="Log out" role="destructive" systemImage="rectangle.portrait.and.arrow.right" action={() => { spotify.disconnect(); setSpotifyConnected(false); setMe(null) }} />
          ) : null}
          <Button
            title="Forget Client ID and tokens"
            role="destructive"
            systemImage="trash"
            action={async () => {
              if (!(await Dialog.confirm({ title: "Forget Spotify setup?", message: "Removes the Client ID and tokens from the Keychain." }))) return
              try {
                spotify.forgetClientId()
              } catch (e) {
                log.warn("Forget failed", errorMessage(e))
              }
              setClientIdText("")
              setSpotifyConnected(false)
              setMe(null)
            }}
          />
        </Section>
      ) : null}
    </List>
  )
}
