// Downloads the current cover into the shared app-group folder, so widgets and the Live Activity can show it
// from a local file (they cannot load images from the speaker's http address).

import { errorMessage, logger } from "./log"

const log = logger("cover")
const KEEP = 6

function dir(): string {
  return `${FileManager.appGroupDocumentsDirectory}/covers`
}

function hash(text: string): string {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  return (h >>> 0).toString(16)
}

/** Decodes a cached cover; null if the file is missing or not a valid image. */
export function loadCover(path?: string): UIImage | null {
  if (!path) return null
  try {
    return UIImage.fromFile(path)
  } catch {
    return null
  }
}

/** Local file path of the cover for `url`, downloading it first if needed. Undefined if it cannot be fetched or is not an image. */
export async function cacheCover(url?: string): Promise<string | undefined> {
  if (!url) return undefined
  const path = `${dir()}/${hash(url)}.jpg`
  try {
    if (await FileManager.exists(path)) {
      if (loadCover(path)) return path
      await FileManager.remove(path).catch(() => {})
    }
    await FileManager.createDirectory(dir(), true)
    const res = await fetch(url, { timeout: 5, allowInsecureRequest: true })
    const type = res.headers.get("content-type") ?? ""
    const data = await res.data()
    log.info(`Cover ${url} → HTTP ${res.status}, ${type || "no content type"}, ${data.size} bytes`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    if (data.size < 200 || (type && !type.startsWith("image/"))) throw new Error(`not an image (${type}, ${data.size} bytes)`)
    await FileManager.writeAsData(path, data)
    if (!loadCover(path)) {
      await FileManager.remove(path).catch(() => {})
      throw new Error("downloaded file cannot be decoded as an image")
    }
    const old = (await FileManager.readDirectory(dir())).filter((f) => f.endsWith(".jpg"))
    if (old.length > KEEP) {
      for (const f of old.filter((x) => x !== `${hash(url)}.jpg`).slice(0, old.length - KEEP)) {
        await FileManager.remove(`${dir()}/${f}`).catch(() => {})
      }
    }
    return path
  } catch (e) {
    log.warn(`Cover download failed for ${url}`, errorMessage(e))
    return undefined
  }
}
