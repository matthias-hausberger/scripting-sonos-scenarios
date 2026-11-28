// Minimal XML helpers. Sonos responses are small and predictable, so regexes are enough.

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

export function unescapeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, "&")
}

/** Text content of the first `<tag>` (namespace prefix optional), unescaped once. */
export function tagText(xml: string, tag: string): string | null {
  const re = new RegExp(`<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`)
  const m = re.exec(xml)
  return m ? unescapeXml(m[1]) : null
}

/** Raw inner XML of every `<tag>` element (namespace prefix optional). */
export function allTags(xml: string, tag: string): { attrs: Record<string, string>; inner: string; raw: string }[] {
  const re = new RegExp(`<((?:[\\w-]+:)?${tag})(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</\\1>)`, "g")
  const out: { attrs: Record<string, string>; inner: string; raw: string }[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(xml))) {
    out.push({ attrs: parseAttrs(m[2] ?? ""), inner: m[3] ?? "", raw: m[0] })
  }
  return out
}

export function parseAttrs(text: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /([\w:-]+)="([^"]*)"/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) attrs[m[1]] = unescapeXml(m[2])
  return attrs
}
