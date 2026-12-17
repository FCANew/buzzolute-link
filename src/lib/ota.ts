/**
 * Free over-the-air ("patch") updates.
 *
 * The app downloads a new web bundle (all screens, logic, Pack data) from a static
 * `latest.json` you host for free (GitHub Pages / any static host). No APK reinstall.
 * Native changes (widgets, background service, permissions, icon) still need a new APK –
 * `minNative` in latest.json makes the app ask for that instead of breaking.
 *
 * latest.json: { "version": "1.5.1", "url": "https://…/bundle-1.5.1.zip", "notes": "…", "minNative": 7 }
 */
import { useSyncExternalStore } from 'react'
import { App } from '@capacitor/app'
import { BgAudio, isNative } from './native'
import { log, logErr } from './diag'

export const WEB_VERSION = __WEB_VERSION__
/** Fixed update source – no longer user-editable (an edited URL could point the app at foreign code). */
export function updateUrl() {
  localStorage.removeItem('bzl:updateUrl') // drop overrides saved by older versions
  return import.meta.env.VITE_UPDATE_URL || 'https://fcanew.github.io/buzzolute-link/latest.json'
}

export type OtaState =
  | { s: 'idle' }
  | { s: 'checking' }
  | { s: 'latest' }
  | { s: 'downloading'; version: string }
  | { s: 'ready'; version: string; id: string; notes?: string }
  | { s: 'needApk'; version: string; notes?: string }
  | { s: 'error'; msg: string }
  | { s: 'off' }

let st: OtaState = { s: 'idle' }
const subs = new Set<() => void>()
const set = (n: OtaState) => {
  st = n
  subs.forEach((f) => f())
}
export const useOta = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => st,
  )

function newer(a: string, b: string) {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0)
  return false
}

/** Call as early as possible: confirms this bundle works (otherwise it is rolled back after 2 failed launches). */
let failed = ''
export function markReady() {
  if (isNative) BgAudio.otaConfirm().then((r) => (failed = r.failed || '')).catch(logErr('update confirm'))
}

export async function checkUpdate(manual = false) {
  const url = updateUrl()
  if (!isNative || !url) {
    if (manual) set({ s: 'off' })
    return
  }
  if (st.s === 'downloading' || st.s === 'ready') return
  set({ s: 'checking' })
  try {
    const r = await fetch(`${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`, { cache: 'no-store' })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    const j = (await r.json()) as { version: string; url: string; sig?: string; notes?: string; minNative?: number }
    if (!newer(j.version, WEB_VERSION) || j.version === failed) {
      set({ s: 'latest' })
      return
    }
    const info = await App.getInfo()
    if (j.minNative && Number(info.build) < j.minNative) {
      set({ s: 'needApk', version: j.version, notes: j.notes })
      return
    }
    set({ s: 'downloading', version: j.version })
    const { path } = await BgAudio.otaDownload({ url: j.url, version: j.version, sig: j.sig ?? '' })
    await BgAudio.otaStage({ path, version: j.version }) // used automatically from the next launch
    set({ s: 'ready', version: j.version, id: path, notes: j.notes })
  } catch (e) {
    log(`update check failed: ${(e as Error).message}`)
    set(manual ? { s: 'error', msg: (e as Error).message } : { s: 'idle' })
  }
}

/** Switch to the downloaded bundle right now (reloads the UI). */
export async function applyNow() {
  if (st.s !== 'ready') return
  await BgAudio.otaApply({ path: st.id })
}
