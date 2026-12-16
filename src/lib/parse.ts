export function parseVideoId(input: string): string | null {
  const s = input.trim()
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s
  const m = s.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([A-Za-z0-9_-]{11})/)
  return m ? m[1] : null
}

export function splitTitle(raw: string) {
  const t = raw
    .replace(/^\s*\d+\s*[.)\s]\s*/, '')
    .replace(/\s+/g, ' ')
    .replace(/^[“”"]+|[“”"]+$/g, '')
    .trim()
  const i = t.indexOf(':')
  if (i > 0) return { title: t.slice(0, i).trim(), speaker: t.slice(i + 1).trim() }
  return { title: t, speaker: '' }
}

/**
 * Parse pasted text in the same shape the team shares in chats:
 *   01 Title: Speaker
 *   https://youtu.be/xxxx
 * Titles may also be on the same line as the URL.
 */
export function parseBulk(text: string) {
  const out: { title: string; speaker: string; videoId: string; url: string }[] = []
  let pending = ''
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    if (/^pack\s*\d+$/i.test(line)) continue
    const um = line.match(/https?:\/\/\S+/)
    if (!um) {
      pending = (pending + ' ' + line).trim()
      continue
    }
    const vid = parseVideoId(um[0])
    const before = line.slice(0, um.index).trim()
    const titleSrc = (pending + ' ' + before).trim()
    pending = ''
    if (!vid) continue
    const { title, speaker } = splitTitle(titleSrc || 'ไม่มีชื่อ')
    out.push({ title, speaker, videoId: vid, url: um[0] })
  }
  return out
}
