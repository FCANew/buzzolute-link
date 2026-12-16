export function fmtTime(sec: number) {
  if (!isFinite(sec) || sec < 0) sec = 0
  const s = Math.floor(sec % 60)
  const m = Math.floor((sec / 60) % 60)
  const h = Math.floor(sec / 3600)
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

export function fmtLeft(t: number, d: number) {
  const left = Math.max(0, d - t)
  const m = Math.round(left / 60)
  if (m >= 60) return `เหลือ ${Math.floor(m / 60)} ชม. ${m % 60} นาที`
  if (m < 1) return 'ใกล้จบแล้ว'
  return `เหลือ ${m} นาที`
}

export function fmtDur(d: number) {
  const m = Math.round(d / 60)
  if (m >= 60) return `${Math.floor(m / 60)} ชม. ${m % 60} น.`
  return `${m} นาที`
}

export const thumb = (id: string, q: 'mq' | 'hq' | 'sd' = 'mq') => `https://i.ytimg.com/vi/${id}/${q}default.jpg`

export function norm(s: string) {
  return s.toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim()
}

export const hideImg = (e: { currentTarget: HTMLImageElement }) => {
  e.currentTarget.style.visibility = 'hidden'
}
