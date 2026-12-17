/**
 * Plain-text formats for copying clips – made to paste cleanly into LINE / Messenger:
 * one clip = title + link, a whole pack = pack heading + numbered list of title + link.
 */
import { Clipboard } from '@capacitor/clipboard'
import { getState, type Collection, type Link } from './store'
import { isNative } from './native'

/** Short, clean link (drops tracking parameters like &feature=youtu.be). */
export function shareUrl(l: Link) {
  return l.videoId ? `https://youtu.be/${l.videoId}` : l.url
}

/** Heading of a pack as people know it: "Buzzolution Pack 2", "CEP ธันวาคม 2026", "ผู้นำ · ชุด 1". */
export function packTitle(c: Collection) {
  if (c.kind === 'buzz') return `Buzzolution ${c.name}`
  if (c.kind === 'folder') {
    const f = getState().folders.find((x) => x.id === c.folderId)
    return f ? `${f.name} · ${c.name}` : c.name
  }
  return c.name
}

export function formatLink(l: Link) {
  return `${l.title}\n${shareUrl(l)}`
}

export function formatPack(c: Collection) {
  const items = c.links.map((l) => `${l.n}. ${l.title}\n${shareUrl(l)}`)
  return `${packTitle(c)} (${c.links.length} คลิป)\n\n${items.join('\n\n')}`
}

export async function copyText(text: string) {
  if (isNative) await Clipboard.write({ string: text })
  else await navigator.clipboard.writeText(text)
}
