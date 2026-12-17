import { useSyncExternalStore } from 'react'
import { BgAudio, isNative } from './native'
import { loadYT, YTState, type YTPlayer } from './yt'
import { BUZZ, findLink, flushNative, getState, linkAfter, linkBefore, logListen, nextUpIn, resumeAt, saveProgress, setState, subscribe } from './store'
import { thumb } from './format'
import { log, logErr } from './diag'
import { App as CapApp } from '@capacitor/app'

export type PState = {
  id?: string
  playing: boolean
  buffering: boolean
  t: number
  d: number
  expanded: boolean
  error?: string
  sleep?: { at?: number; endOfEpisode?: boolean; label: string }
}

let ps: PState = { playing: false, buffering: false, t: 0, d: 0, expanded: false }
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())
function set(p: Partial<PState>) {
  ps = { ...ps, ...p }
  emit()
}
export function usePlayer<T>(sel: (s: PState) => T): T {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => sel(ps),
  )
}
export const getPlayer = () => ps

let yt: YTPlayer | null = null
let ytReady: Promise<YTPlayer> | null = null
let host: HTMLElement | null = null
let tick: number | undefined
let lastSave = 0
let lastNative = 0
let nativeStarted = false
/** resume point not yet confirmed by the player – nothing is saved until it is */
let pendingStart: number | null = null
let lastLogged = 0

export function attachHost(el: HTMLElement) {
  host = el
}

function ensurePlayer(): Promise<YTPlayer> {
  if (ytReady) return ytReady
  ytReady = loadYT().then(
    () =>
      new Promise<YTPlayer>((resolve) => {
        const mount = document.createElement('div')
        host!.innerHTML = ''
        host!.appendChild(mount)
        const p = new window.YT!.Player(mount, {
          width: '100%',
          height: '100%',
          host: 'https://www.youtube.com',
          playerVars: {
            playsinline: 1,
            controls: 0,
            rel: 0,
            modestbranding: 1,
            iv_load_policy: 3,
            fs: 0,
            disablekb: 1,
            origin: window.location.origin,
            widget_referrer: window.location.origin,
          },
          events: {
            onReady: () => resolve(p),
            onStateChange: (e: { data: number }) => onState(e.data),
            onError: (e: { data: number }) => onError(e.data),
          },
        })
        const iframe = host!.querySelector('iframe')
        iframe?.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin')
        iframe?.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture')
        yt = p
      }),
  )
  ytReady.catch(() => {
    ytReady = null
    set({ error: 'โหลดตัวเล่นไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่', buffering: false })
  })
  return ytReady
}

function onError(code: number) {
  pendingStart = null
  const msg =
    code === 101 || code === 150 || code === 152
      ? 'เจ้าของคลิปไม่อนุญาตให้เล่นนอก YouTube'
      : code === 100
        ? 'ไม่พบวิดีโอ (อาจถูกลบหรือเป็นส่วนตัว)'
        : code === 153
          ? 'YouTube ปฏิเสธการเล่นในแอป'
          : 'เล่นวิดีโอนี้ไม่ได้'
  set({ error: msg, playing: false, buffering: false })
  syncNative(true)
}

function onState(s: number) {
  if (s === YTState.PLAYING) {
    if (pendingStart !== null && yt) {
      const want = pendingStart
      const at = yt.getCurrentTime() || 0
      if (want > 5 && at < want - 5) yt.seekTo(want, true) // YouTube ignored startSeconds
      log(`playing ${ps.id} at ${Math.round(at)}s (wanted ${Math.round(want)}s${want > 5 && at < want - 5 ? ', seeked' : ''})`)
      pendingStart = null
      lis = null
    }
    set({ playing: true, buffering: false, error: undefined })
    applyRate()
    startTick()
  } else if (s === YTState.BUFFERING) {
    set({ buffering: true })
  } else if (s === YTState.PAUSED) {
    set({ playing: false, buffering: false })
    persistNow()
    flushNative()
    stopTick()
  } else if (s === YTState.ENDED) {
    set({ playing: false, buffering: false })
    stopTick()
    onEnded()
  }
  syncNative(true)
}

function onEnded() {
  const id = ps.id
  if (!id) return
  track(ps.d)
  commitListen()
  lis = null
  saveProgress(id, ps.d, ps.d, true)
  if (ps.sleep?.endOfEpisode) {
    set({ sleep: undefined })
    return
  }
  const next = getState().autoNext ? linkAfter(id) : undefined
  if (next) play(next.id)
}

/** True while the YouTube player still holds the previous clip (right after loadVideoById). */
function stale() {
  const f = ps.id ? findLink(ps.id) : undefined
  const vd = (yt as unknown as { getVideoData?: () => { video_id?: string } })?.getVideoData?.()
  return !!(f && vd?.video_id && vd.video_id !== f.link.videoId)
}

/* listening tracker: counts seconds of the clip that actually played (seeks don't count) */
let lis: { id: string; from: number; last: number; secs: number } | null = null
function track(t: number) {
  if (!ps.id) return
  if (!lis || lis.id !== ps.id) {
    commitListen()
    lis = { id: ps.id, from: t, last: t, secs: 0 }
    return
  }
  const dt = t - lis.last
  if (dt > 0 && dt <= 6) lis.secs += dt
  lis.last = t
}
function commitListen() {
  if (!lis || lis.secs < 1) return
  logListen(lis.id, lis.from, lis.last, Math.round(lis.secs))
  lis = { ...lis, from: lis.last, secs: 0 }
}

function startTick() {
  stopTick()
  tick = window.setInterval(() => {
    if (!yt || stale() || pendingStart !== null) return
    const t = yt.getCurrentTime() || 0
    const d = yt.getDuration() || ps.d
    set({ t, d })
    if (ps.playing) track(t)
    const now = Date.now()
    if (now - lastSave > 5000) persistNow()
    if (now - lastNative > 4000) syncNative()
    if (ps.sleep?.at && now >= ps.sleep.at) {
      set({ sleep: undefined })
      pause()
    }
  }, 500)
}
function stopTick() {
  window.clearInterval(tick)
}

function persistNow() {
  if (!ps.id || !yt || stale() || pendingStart !== null) return
  lastSave = Date.now()
  const t = yt.getCurrentTime() || ps.t
  const d = yt.getDuration() || ps.d
  if (t > 1) {
    track(t)
    commitListen()
    saveProgress(ps.id, t, d)
    if (Date.now() - lastLogged > 30000 || !ps.playing) {
      lastLogged = Date.now()
      log(`saved ${ps.id}@${Math.round(t)}s${ps.playing ? '' : ' (paused)'}`)
    }
  }
}

/* ---------------- home-screen widget ---------------- */
let lastWidget = ''
function startLink() {
  const s = getState()
  if (s.lastId && findLink(s.lastId)) return s.lastId
  for (const c of BUZZ) {
    const n = nextUpIn(c, s.progress)
    if (n) return n.id
  }
  return BUZZ[0].links[0].id
}
export function pushWidget() {
  if (!isNative) return
  const s = getState()
  const id = ps.id ?? startLink()
  const f = findLink(id)
  if (!f) return
  const p = s.progress[id]
  const live = ps.id === id
  const after = linkAfter(id)
  const af = after && findLink(after.id)
  const payload = {
    id,
    title: f.link.title,
    subtitle: f.link.speaker || f.collection.name,
    pack: `${f.collection.name} · #${f.link.n}`,
    next: af ? `${af.collection.name} #${after!.n} ${after!.title}` : '',
    artwork: thumb(f.link.videoId, 'hq'),
    playing: live && (ps.playing || ps.buffering),
    position: live ? ps.t : (p?.t ?? 0),
    duration: live ? ps.d : (p?.d ?? 0),
  }
  // skip identical pushes (position rounded to 5 s)
  const key = JSON.stringify({ ...payload, position: Math.round(payload.position / 5) })
  if (key === lastWidget) return
  lastWidget = key
  BgAudio.widget(payload).catch(logErr('widget'))
}

function syncNative(force = false) {
  pushWidget()
  if (!isNative || !ps.id) return
  if (!force && !ps.playing) return
  lastNative = Date.now()
  const rate = getState().rate
  const payload = { id: ps.id, playing: ps.playing || ps.buffering, position: ps.t, duration: ps.d, rate }
  if (!nativeStarted) {
    const f = findLink(ps.id)
    if (!f) return
    nativeStarted = true
    BgAudio.start({
      title: f.link.title,
      artist: f.link.speaker || f.collection.name,
      artwork: thumb(f.link.videoId, 'hq'),
      ...payload,
    }).catch(logErr('notification start'))
  } else {
    BgAudio.update(payload).catch(logErr('notification update'))
  }
}

function applyRate() {
  try {
    yt?.setPlaybackRate(getState().rate)
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ */
/* Public controls                                                     */
/* ------------------------------------------------------------------ */

export async function play(id: string, opts: { expand?: boolean; fromStart?: boolean } = {}) {
  const f = findLink(id)
  if (!f) return
  if (ps.id && ps.id !== id) persistNow()
  const prog = getState().progress[id]
  const start = opts.fromStart ? 0 : resumeAt(prog)
  const same = ps.id === id
  set({
    id,
    t: same ? ps.t : start,
    d: prog?.d ?? 0,
    error: undefined,
    buffering: true,
    expanded: opts.expand ?? ps.expanded,
  })
  setState(() => ({ lastId: id }))
  // start() is idempotent natively: it just swaps metadata when already running
  if (!same) nativeStarted = false
  try {
    const p = await ensurePlayer()
    if (same && !opts.fromStart) p.playVideo()
    else {
      pendingStart = start
      log(`play ${id} from ${Math.round(start)}s (saved ${Math.round(prog?.t ?? 0)}s${prog?.done ? ', done' : ''})`)
      p.loadVideoById({ videoId: f.link.videoId, startSeconds: start })
    }
  } catch {
    /* error state set in ensurePlayer */
  }
}

export function toggle() {
  if (!yt || !ps.id) return
  if (ps.playing) pause()
  else resume()
}
export function pause() {
  yt?.pauseVideo()
}
export function resume() {
  if (!ps.id) {
    play(startLink())
    return
  }
  if (!yt) {
    play(ps.id)
    return
  }
  yt.playVideo()
}
export function seek(t: number) {
  if (!yt) return
  const d = ps.d || yt.getDuration()
  const nt = Math.max(0, Math.min(d ? d - 1 : t, t))
  yt.seekTo(nt, true)
  set({ t: nt })
  syncNative(true)
}
export function skip(delta: number) {
  seek((yt?.getCurrentTime() ?? ps.t) + delta)
}
export function next() {
  if (!ps.id) {
    const n = linkAfter(startLink())
    if (n) play(n.id)
    return
  }
  persistNow()
  const n = linkAfter(ps.id)
  if (n) play(n.id)
}
export function prev() {
  if (!ps.id) {
    play(startLink(), { fromStart: true })
    return
  }
  if (ps.t > 8) {
    seek(0)
    return
  }
  const p = linkBefore(ps.id)
  if (p) play(p.id, { fromStart: true })
}
export function setRate(r: number) {
  setState(() => ({ rate: r }))
  applyRate()
  syncNative(true)
}
export function setExpanded(b: boolean) {
  set({ expanded: b })
}
export function setSleep(min: number | 'end' | null) {
  if (min === null) set({ sleep: undefined })
  else if (min === 'end') set({ sleep: { endOfEpisode: true, label: 'จบตอนนี้' } })
  else set({ sleep: { at: Date.now() + min * 60000, label: `${min} นาที` } })
}
export function closePlayer(): string | undefined {
  const id = ps.id
  persistNow()
  yt?.pauseVideo()
  stopTick()
  set({ id: undefined, playing: false, expanded: false, error: undefined })
  if (isNative) BgAudio.stop().catch(logErr('notification stop'))
  nativeStarted = false
  pushWidget()
  return id
}

export function initNativeBridge() {
  if (!isNative) return
  BgAudio.addListener('action', (e) => {
    if (e.action === 'play') resume()
    else if (e.action === 'pause') pause()
    else if (e.action === 'next') next()
    else if (e.action === 'prev') prev()
    else if (e.action === 'seek' && e.position != null) seek(e.position)
    else if (e.action === 'stop') closePlayer()
  })
  const save = () => {
    persistNow()
    flushNative()
    log(`to background ${ps.id ?? '-'}@${Math.round(ps.t)}s`)
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) save()
  })
  window.addEventListener('pagehide', save)
  CapApp.addListener('pause', save).catch(logErr('pause listener'))
  // keep the widget in step with progress / CEP / folder edits
  let t: number | undefined
  subscribe(() => {
    window.clearTimeout(t)
    t = window.setTimeout(pushWidget, 600)
  })
  setTimeout(pushWidget, 1500)
}
