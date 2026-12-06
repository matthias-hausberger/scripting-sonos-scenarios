import { Button, List, Menu, Picker, Section, Text, TextField, useState } from "scripting"
import { errorMessage, logger } from "../lib/log"
import * as sonos from "../lib/sonos"
import { setFavorites, updateSettings, useStore } from "../lib/store"
import { SpotifyOnSonos } from "../lib/types"
import { BusyRow, KeyValue, useBusy, useToast } from "./common"

const log = logger("sonos")

/** Finds and edits the sid/sn/serviceType Sonos needs to play Spotify containers. */
export function SpotifyOnSonosScreen() {
  const s = useStore()
  const { busy, run } = useBusy()
  const { toast, show } = useToast()
  const current = s.settings.spotifyOnSonos
  const visible = s.speakers.filter((x) => !x.invisible && x.coordinator === x.uuid)
  const [speakerUuid, setSpeakerUuid] = useState(visible[0]?.uuid ?? "")
  const [candidates, setCandidates] = useState<SpotifyOnSonos[]>([])
  const [sid, setSid] = useState(current?.sid ?? "")
  const [sn, setSn] = useState(current?.sn ?? "")
  const [serviceType, setServiceType] = useState(current?.serviceType ?? "")
  const speaker = s.speakers.find((x) => x.uuid === speakerUuid)

  function apply(acc: SpotifyOnSonos) {
    updateSettings({ spotifyOnSonos: acc })
    setSid(acc.sid)
    setSn(acc.sn)
    setServiceType(acc.serviceType)
    show(`Saved sid ${acc.sid} · sn ${acc.sn} · ${acc.serviceType}`)
  }

  async function detect() {
    if (!speaker) return
    await run("Detecting", async () => {
      const { found, favorites } = await sonos.detectSpotifyAccount(speaker.ip)
      setFavorites(favorites)
      setCandidates(found)
      if (found.length === 0) {
        await Dialog.alert({
          title: "Nothing found",
          message: "No Spotify item in Sonos favorites or now playing. In the Sonos app, add any Spotify playlist to My Sonos (or play a Spotify song from the Sonos app on this speaker), then try again.",
        })
      } else if (!current || current.source.startsWith("default") || current.source === "manual") {
        apply(found[0])
      }
    })
  }

  async function lookupSid() {
    if (!speaker) return
    await run("Looking up service id", async () => {
      const id = await sonos.spotifyServiceId(speaker.ip)
      if (!id) throw new Error("Spotify is not in the list of available services")
      setSid(id)
      setServiceType(String(Number(id) * 256 + 7))
      show(`Spotify sid is ${id}`)
    })
  }

  /** Tries account serial numbers by queueing a playlist. Clears the speaker's queue. */
  async function probe() {
    if (!speaker) return
    const input = await Dialog.prompt({ title: "Probe with playlist", message: "A Spotify playlist URI you can access (spotify:playlist:…). This clears the queue on the selected speaker.", placeholder: "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M" })
    if (!input?.trim()) return
    await run("Probing", async (status) => {
      const sids = sid ? [sid] : ["12", "9"]
      const results: string[] = []
      for (const id of sids) {
        for (let n = 1; n <= 8; n++) {
          const acc: SpotifyOnSonos = { sid: id, sn: String(n), serviceType: String(Number(id) * 256 + 7), source: "probe" }
          status(`Probing sid ${id} sn ${n}…`)
          try {
            await sonos.removeAllTracksFromQueue(speaker.ip)
            const item = sonos.spotifyQueueItem(input.trim(), "Probe", acc)
            const r = await sonos.addURIToQueue(speaker.ip, item.uri, item.metadata)
            results.push(`✓ sid ${id} sn ${n}: ${r.added} tracks`)
            log.info(`Probe success sid ${id} sn ${n}`, r)
            if (r.added > 0) {
              apply(acc)
              await Dialog.alert({ title: "Found working values", message: results.join("\n") })
              return
            }
          } catch (e) {
            results.push(`✕ sid ${id} sn ${n}: ${errorMessage(e)}`)
          }
        }
      }
      log.warn("Probe found no working combination", results)
      await Dialog.alert({ title: "No combination worked", message: results.join("\n") })
    })
  }

  return (
    <List navigationTitle="Spotify on Sonos" navigationBarTitleDisplayMode="inline" toast={toast}>
      <Section
        footer={
          <Text>
            To play a Spotify playlist locally, Sonos needs the service id (sid), the account serial number (sn) and a service type used in the metadata. They differ per household. The most reliable source is an existing Spotify favorite in the Sonos app.
          </Text>
        }
      >
        <KeyValue label="Current" value={current ? `sid ${current.sid} · sn ${current.sn} · ${current.serviceType}` : "not set (defaults)"} />
        <KeyValue label="Source" value={current?.source ?? sonos.DEFAULT_SPOTIFY.source} />
      </Section>

      <Section header={<Text>Detect</Text>}>
        {visible.length === 0 ? (
          <Text foregroundStyle="secondaryLabel">Discover speakers first.</Text>
        ) : (
          <Picker title="Speaker" pickerStyle="menu" value={speakerUuid} onChanged={(v: string) => setSpeakerUuid(v)}>
            {visible.map((v) => (
              <Text key={v.uuid} tag={v.uuid}>{v.name}</Text>
            ))}
          </Picker>
        )}
        <BusyRow text={busy} />
        <Button title="Detect from favorites / now playing" systemImage="wand.and.stars" action={detect} />
        <Button title="Look up Spotify service id" systemImage="magnifyingglass" action={lookupSid} />
        <Button title="Probe sn with a playlist (clears queue)" systemImage="testtube.2" action={probe} />
      </Section>

      <Section header={<Text>{`Accounts (${s.settings.spotifyAccounts.length})`}</Text>} footer={<Text>Playing tries the first account and switches to the next if an item cannot be played. A preset can pick an account.</Text>}>
        {s.settings.spotifyAccounts.map((a) => (
          <Text key={a.sn}>{a.label}</Text>
        ))}
        <Button
          title="Refresh accounts"
          systemImage="arrow.clockwise"
          action={() =>
            run("Reading accounts", async () => {
              if (!speaker) throw new Error("Discover speakers first.")
              const found = await sonos.listSpotifyAccounts(speaker.ip, (current ?? sonos.DEFAULT_SPOTIFY).serviceType)
              updateSettings({ spotifyAccounts: found })
              show(`${found.length} account${found.length === 1 ? "" : "s"} found`)
            })
          }
        />
      </Section>

      {candidates.length ? (
        <Section header={<Text>Candidates</Text>}>
          {candidates.map((c, i) => (
            <Button key={String(i)} title={`sid ${c.sid} · sn ${c.sn} · ${c.serviceType} — ${c.source}`} action={() => apply(c)} />
          ))}
        </Section>
      ) : null}

      <Section header={<Text>Manual</Text>} footer={<Text>Service type is normally sid × 256 + 7 (sid 12 → 3079, sid 9 → 2311).</Text>}>
        <TextField title="sid" value={sid} onChanged={setSid} prompt="12" />
        <TextField title="sn" value={sn} onChanged={setSn} prompt="1" />
        <TextField title="Service type" value={serviceType} onChanged={setServiceType} prompt="3079" />
        <Menu title="Presets" systemImage="list.bullet">
          <Button title="sid 12 · 3079" action={() => { setSid("12"); setServiceType("3079") }} />
          <Button title="sid 9 · 2311" action={() => { setSid("9"); setServiceType("2311") }} />
        </Menu>
        <Button
          title="Save manual values"
          systemImage="checkmark"
          action={() => {
            if (!sid.trim() || !sn.trim()) return
            apply({ sid: sid.trim(), sn: sn.trim(), serviceType: serviceType.trim() || String(Number(sid) * 256 + 7), source: "manual" })
          }}
        />
        {current ? <Button title="Reset to defaults" role="destructive" action={() => updateSettings({ spotifyOnSonos: null })} /> : null}
      </Section>

      {s.favorites.length ? (
        <Section header={<Text>{`Sonos favorites (${s.favorites.length})`}</Text>}>
          {s.favorites.map((f, i) => (
            <KeyValue key={String(i)} label={f.title} value={f.spotifyUri ?? (f.isContainer ? "container" : "stream")} />
          ))}
        </Section>
      ) : null}
    </List>
  )
}
