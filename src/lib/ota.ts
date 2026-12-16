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
import { CapacitorUpdater } from '@capgo/capacitor-updater'
import { isNative } from './native'

export const WEB_VERSION = __WEB_VERSION__
const URL_KEY = 'bzl:updateUrl'

export function updateUrl() {
  return localStorage.getItem(URL_KEY) || import.meta.env.VITE_UPDATE_URL || 'https://fcanew.github.io/buzzolute-link/latest.json'
}
export function setUpdateUrl(u: string) {
  if (u.trim()) localStorage.setItem(URL_KEY, u.trim())
  else localStorage.removeItem(URL_KEY)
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

/** Call as early as possible: confirms this bundle works (otherwise the updater rolls back). */
export function markReady() {
  if (isNative) CapacitorUpdater.notifyAppReady().catch(() => {})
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
    const j = (await r.json()) as { version: string; url: string; notes?: string; minNative?: number }
    const cur = await CapacitorUpdater.current().catch(() => null)
    const running = cur && cur.bundle.version !== 'builtin' ? cur.bundle.version : WEB_VERSION
    if (!newer(j.version, running)) {
      set({ s: 'latest' })
      return
    }
    const info = await App.getInfo()
    if (j.minNative && Number(info.build) < j.minNative) {
      set({ s: 'needApk', version: j.version, notes: j.notes })
      return
    }
    // already downloaded earlier?
    const list = await CapacitorUpdater.list().catch(() => ({ bundles: [] as { id: string; version: string; status: string }[] }))
    let bundle = list.bundles.find((b) => b.version === j.version && b.status !== 'error')
    if (!bundle) {
      set({ s: 'downloading', version: j.version })
      bundle = await CapacitorUpdater.download({ url: j.url, version: j.version })
    }
    await CapacitorUpdater.next({ id: bundle.id }) // applies automatically on next app start
    set({ s: 'ready', version: j.version, id: bundle.id, notes: j.notes })
  } catch (e) {
    set(manual ? { s: 'error', msg: (e as Error).message } : { s: 'idle' })
  }
}

/** Switch to the downloaded bundle right now (reloads the UI). */
export async function applyNow() {
  if (st.s !== 'ready') return
  await CapacitorUpdater.set({ id: st.id })
}
