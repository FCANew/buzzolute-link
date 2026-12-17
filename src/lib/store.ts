import { useSyncExternalStore } from 'react'
import { Preferences } from '@capacitor/preferences'
import buzzPacksRaw from '../data/buzzPacks.json'
import { log } from './diag'

export type Link = {
  id: string
  n: number
  title: string
  speaker: string
  videoId: string
  url: string
  note?: string
}

export type Collection = {
  id: string
  name: string
  kind: 'buzz' | 'cep' | 'folder'
  folderId?: string
  links: Link[]
}

export type Progress = { t: number; d: number; done: boolean; at: number }

export type Folder = { id: string; name: string; color: string }

/** One listening session: a continuous stretch on one link (merged if resumed within 15 min). */
export type Session = {
  id: string
  linkId: string
  start: number // wall-clock ms
  end: number
  from: number // position in the clip (s) where it started
  to: number // position where it ended
  secs: number // seconds of the clip actually played
}

export type Filter = { id: string; name: string; color: string; linkIds: string[] }

export type State = {
  progress: Record<string, Progress>
  lastId?: string
  cep: Collection[]
  folders: Folder[]
  custom: Collection[]
  filters: Filter[]
  autoNext: boolean
  rate: number
  recent: string[]
  history: Session[]
  /** wall-clock ms of the last write – lets the newest of localStorage / native backup win */
  savedAt?: number
  /** last time progress was reset – older native positions are ignored */
  resetAt?: number
}

export const BUZZ: Collection[] = (buzzPacksRaw as Omit<Collection, 'kind'>[]).map((p) => ({
  ...p,
  kind: 'buzz' as const,
}))

const KEY = 'bzl:v1'

const initial: State = {
  progress: {},
  cep: [],
  folders: [],
  custom: [],
  filters: [],
  autoNext: true,
  rate: 1,
  recent: [],
  history: [],
}

function load(): State {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...initial, ...JSON.parse(raw) }
  } catch {
    /* ignore */
  }
  return initial
}

let state: State = load()
let hydrated = false
const subs = new Set<() => void>()
let saveTimer: number | undefined

function persist() {
  // never write before the saved copies were merged – that would overwrite newer data
  if (!hydrated) return
  state = { ...state, savedAt: Date.now() }
  const json = JSON.stringify(state)
  try {
    localStorage.setItem(KEY, json)
  } catch {
    /* ignore */
  }
  // Native backup. Android WebView commits localStorage lazily (and rate-limits it), so a
  // killed app can lose the last minutes there – SharedPreferences wins on launch if newer.
  // Throttled, never debounced: in the background JS timers are throttled hard, and a
  // debounce that keeps getting reset would never fire.
  const now = Date.now()
  if (document.hidden || now - lastFlush > 2000) flushNative(json)
  else if (!saveTimer) saveTimer = window.setTimeout(() => flushNative(), 2000 - (now - lastFlush))
}

let lastFlush = 0
/** Write the native backup now (called when the app goes to the background). */
export function flushNative(json = JSON.stringify(state)) {
  window.clearTimeout(saveTimer)
  saveTimer = undefined
  lastFlush = Date.now()
  Preferences.set({ key: KEY, value: json }).catch((e) => log(`native save FAILED ${e?.message ?? e}`))
}

/** Apply the position the native playback service saved (e.g. when the app was swiped away). */
export function applyNativePosition(r: { id: string; t: number; d: number; at: number }) {
  if (!r.id || r.t <= 1 || !findLink(r.id) || r.at <= (state.resetAt ?? 0)) return
  const prev = state.progress[r.id]
  if (prev && prev.at >= r.at - 1000) return
  const done = !!prev?.done || (r.d > 0 && r.t / r.d >= 0.95)
  log(`native position applied ${r.id}@${Math.round(r.t)}s (was ${Math.round(prev?.t ?? 0)}s)`)
  setState((s) => ({
    progress: { ...s.progress, [r.id]: { t: r.t, d: r.d || prev?.d || 0, done, at: r.at } },
    lastId: r.id,
  }))
}

/** Per-link merge of two saved copies: newest entry wins for each clip; history is unioned. */
function merge(a: State, b: State): State {
  const [base, other] = (a.savedAt ?? 0) >= (b.savedAt ?? 0) ? [a, b] : [b, a]
  const resetAt = Math.max(base.resetAt ?? 0, other.resetAt ?? 0)
  const progress: Record<string, Progress> = { ...base.progress }
  for (const [id, p] of Object.entries(other.progress ?? {})) {
    const cur = progress[id]
    if (cur ? p.at > cur.at : p.at > resetAt) progress[id] = p
  }
  const seen = new Set<string>()
  const history = [...(base.history ?? []), ...(other.history ?? [])]
    .filter((h) => (seen.has(h.id) ? false : (seen.add(h.id), true)))
    .sort((x, y) => y.end - x.end)
    .slice(0, 500)
  const newest = Object.entries(progress).sort((x, y) => y[1].at - x[1].at)[0]
  const lastId = (base.lastId && progress[base.lastId]?.at === newest?.[1].at ? base.lastId : newest?.[0]) ?? base.lastId
  return { ...initial, ...base, progress, history, resetAt, lastId }
}

/** On launch: merge WebView storage with the native backup (call before the first render). */
export async function hydrateFromNative() {
  try {
    const { value } = await Preferences.get({ key: KEY })
    const local = localStorage.getItem(KEY)
    const loc = local ? ({ ...initial, ...JSON.parse(local) } as State) : null
    const nat = value ? ({ ...initial, ...JSON.parse(value) } as State) : null
    const brief = (x: State | null) =>
      x ? `saved ${x.savedAt ? new Date(x.savedAt).toTimeString().slice(0, 8) : '-'} last ${x.lastId ?? '-'}@${Math.round(x.lastId ? (x.progress[x.lastId]?.t ?? 0) : 0)}s` : 'none'
    log(`launch: local[${brief(loc)}] native[${brief(nat)}]`)
    if (loc && nat) state = merge(loc, nat)
    else if (nat) state = nat
    else if (loc) state = loc
    hydrated = true
    log(`using: ${brief(state)}`)
    persist()
    subs.forEach((f) => f())
  } catch (e) {
    hydrated = true
    log(`hydrate error ${(e as Error)?.message}`)
  }
}
export const isHydrated = () => hydrated

export function getState() {
  return state
}

export function setState(fn: (s: State) => Partial<State>) {
  state = { ...state, ...fn(state) }
  persist()
  subs.forEach((f) => f())
}

export function replaceState(next: State) {
  state = { ...initial, ...next }
  persist()
  subs.forEach((f) => f())
}

export function subscribe(f: () => void) {
  subs.add(f)
  return () => subs.delete(f)
}

export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => sel(state))
}

/* ------------------------------------------------------------------ */
/* Derived helpers                                                     */
/* ------------------------------------------------------------------ */

export function allCollections(s: State = state): Collection[] {
  return [...BUZZ, ...s.cep, ...(s.custom ?? [])]
}

export function findLink(id: string | undefined, s: State = state) {
  if (!id) return undefined
  for (const c of allCollections(s)) {
    const l = c.links.find((x) => x.id === id)
    if (l) return { link: l, collection: c }
  }
  return undefined
}

/** Where playback should resume: the saved minute, unless the clip was played to (nearly) the end. */
export function resumeAt(p: Progress | undefined): number {
  if (!p || p.t <= 3) return 0
  if (p.d > 0 && p.t / p.d >= 0.95) return 0
  return Math.max(0, p.t - 2)
}

export type Status = 'done' | 'partial' | 'new'

export function statusOf(p: Progress | undefined): Status {
  if (!p) return 'new'
  if (p.done) return 'done'
  if (p.t > 3) return 'partial'
  return 'new'
}

/** First link not yet finished in a collection (the "next up" card). */
export function nextUpIn(c: Collection, progress: Record<string, Progress>) {
  return c.links.find((l) => !progress[l.id]?.done)
}

/** The collection the listener is currently working through. */
export function currentCollection(list: Collection[], s: State) {
  const last = findLink(s.lastId, s)
  if (last && list.includes(last.collection) && nextUpIn(last.collection, s.progress)) return last.collection
  return list.find((c) => nextUpIn(c, s.progress)) ?? list[list.length - 1]
}

/** The packs that sit next to each other in one tab (Buzz / CEP / a custom folder). */
export function groupOf(c: Collection, s: State = state): Collection[] {
  if (c.kind === 'buzz') return BUZZ
  if (c.kind === 'cep') return s.cep
  return s.custom.filter((x) => x.folderId === c.folderId)
}

/** What should play after `id` finishes. */
export function linkAfter(id: string, s: State = state) {
  const found = findLink(id, s)
  if (!found) return undefined
  const { collection } = found
  const idx = collection.links.findIndex((l) => l.id === id)
  const restInPack = collection.links.slice(idx + 1).find((l) => !s.progress[l.id]?.done)
  if (restInPack) return restInPack
  const group = groupOf(collection, s)
  const ci = group.indexOf(collection)
  for (const c of group.slice(ci + 1)) {
    const n = nextUpIn(c, s.progress)
    if (n) return n
  }
  return undefined
}

export function linkBefore(id: string, s: State = state) {
  const found = findLink(id, s)
  if (!found) return undefined
  const { collection } = found
  const idx = collection.links.findIndex((l) => l.id === id)
  if (idx > 0) return collection.links[idx - 1]
  const group = groupOf(collection, s)
  const prev = group[group.indexOf(collection) - 1]
  return prev?.links[prev.links.length - 1]
}

/* ------------------------------------------------------------------ */
/* Mutations                                                           */
/* ------------------------------------------------------------------ */

export function saveProgress(id: string, t: number, d: number, done?: boolean) {
  setState((s) => {
    const prev = s.progress[id]
    const isDone = done ?? (prev?.done || (d > 0 && t / d >= 0.95))
    // "done" only marks the card as listened – the minute is always kept so a replay can resume
    return {
      progress: { ...s.progress, [id]: { t: done === true ? 0 : t, d: d || prev?.d || 0, done: isDone, at: Date.now() } },
      lastId: id,
    }
  })
}

export function setDone(id: string, done: boolean) {
  setState((s) => {
    const prev = s.progress[id]
    return { progress: { ...s.progress, [id]: { t: 0, d: prev?.d ?? 0, done, at: Date.now() } }, resetAt: Date.now() }
  })
}

/** Forget progress for every link in these collections (one folder). Returns an undo. */
export function resetCollections(cols: Collection[]) {
  const before = getState().progress
  const lastBefore = getState().lastId
  const ids = new Set(cols.flatMap((c) => c.links.map((l) => l.id)))
  setState((s) => {
    const next: Record<string, Progress> = {}
    for (const [k, v] of Object.entries(s.progress)) if (!ids.has(k)) next[k] = v
    return { progress: next, resetAt: Date.now() }
  })
  return () => setState(() => ({ progress: before, lastId: lastBefore }))
}

/* ---------------- listening history ---------------- */
const HISTORY_MAX = 500
const MERGE_GAP = 15 * 60 * 1000

export function logListen(linkId: string, from: number, to: number, secs: number) {
  if (secs < 1) return
  setState((s) => {
    const h = s.history ?? []
    const now = Date.now()
    const last = h[0]
    if (last && last.linkId === linkId && now - last.end < MERGE_GAP) {
      const merged = { ...last, end: now, to, secs: last.secs + secs }
      return { history: [merged, ...h.slice(1)] }
    }
    const sess: Session = { id: Math.random().toString(36).slice(2, 10), linkId, start: now - secs * 1000, end: now, from, to, secs }
    return { history: [sess, ...h].slice(0, HISTORY_MAX) }
  })
}

export function deleteSession(id: string) {
  setState((s) => ({ history: (s.history ?? []).filter((x) => x.id !== id) }))
}

export function clearHistory() {
  const before = getState().history
  setState(() => ({ history: [] }))
  return () => setState(() => ({ history: before }))
}

/** Tidy app data without touching listening positions or history. */
export function clearAppCache() {
  setState((s) => {
    const known = new Set(allCollections(s).flatMap((c) => c.links.map((l) => l.id)))
    const progress: Record<string, Progress> = {}
    for (const [k, v] of Object.entries(s.progress)) if (known.has(k)) progress[k] = v
    return { recent: [], progress }
  })
}

export function resetProgress(id: string) {
  setState((s) => {
    const next = { ...s.progress }
    const prev = next[id]
    // a clip already marked "listened" keeps that mark – only the minute is cleared
    if (prev?.done) next[id] = { ...prev, t: 0, at: Date.now() }
    else delete next[id]
    return { progress: next, resetAt: Date.now() }
  })
}

export const uid = () => Math.random().toString(36).slice(2, 9)

const TH_MONTHS = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
]

export function monthKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function monthLabel(key: string) {
  const [y, m] = key.split('-').map(Number)
  return `${TH_MONTHS[m - 1]} ${y + 543}`
}

export function addCepLinks(month: string, links: Omit<Link, 'id' | 'n'>[]) {
  setState((s) => {
    const cep = [...s.cep]
    let c = cep.find((x) => x.id === `cep-${month}`)
    if (!c) {
      c = { id: `cep-${month}`, name: `CEP ${monthLabel(month)}`, kind: 'cep', links: [] }
      cep.push(c)
    } else {
      c = { ...c, links: [...c.links] }
      cep[cep.findIndex((x) => x.id === c!.id)] = c
    }
    for (const l of links) c.links.push({ ...l, id: `cep-${uid()}`, n: c.links.length + 1 })
    cep.sort((a, b) => a.id.localeCompare(b.id))
    return { cep }
  })
}

/** Edit a user-added link (CEP or custom folder). */
export function updateCepLink(id: string, patch: Partial<Link>) {
  const upd = (list: Collection[]) => list.map((c) => ({ ...c, links: c.links.map((l) => (l.id === id ? { ...l, ...patch } : l)) }))
  setState((s) => ({ cep: upd(s.cep), custom: upd(s.custom) }))
}

/** Delete a user-added link (CEP or custom folder). Empty packs disappear. */
export function deleteCepLink(id: string) {
  const del = (list: Collection[]) =>
    list
      .map((c) => ({ ...c, links: c.links.filter((l) => l.id !== id).map((l, i) => ({ ...l, n: i + 1 })) }))
      .filter((c) => c.links.length > 0)
  setState((s) => ({
    cep: del(s.cep),
    custom: del(s.custom),
    filters: s.filters.map((f) => ({ ...f, linkIds: f.linkIds.filter((x) => x !== id) })),
  }))
}

/* ---------------- custom folders ---------------- */

export function addFolder(name: string, color: string) {
  const id = `fd-${uid()}`
  setState((s) => ({ folders: [...s.folders, { id, name, color }] }))
  return id
}

export function updateFolder(id: string, patch: Partial<Folder>) {
  setState((s) => ({ folders: s.folders.map((f) => (f.id === id ? { ...f, ...patch } : f)) }))
}

export function deleteFolder(id: string) {
  setState((s) => {
    const gone = new Set(s.custom.filter((c) => c.folderId === id).flatMap((c) => c.links.map((l) => l.id)))
    return {
      folders: s.folders.filter((f) => f.id !== id),
      custom: s.custom.filter((c) => c.folderId !== id),
      filters: s.filters.map((f) => ({ ...f, linkIds: f.linkIds.filter((x) => !gone.has(x)) })),
    }
  })
}

export function folderPacks(folderId: string, s: State = state) {
  return s.custom.filter((c) => c.folderId === folderId)
}

export function addFolderLinks(folderId: string, packName: string, links: Omit<Link, 'id' | 'n'>[]) {
  const name = packName.trim() || 'ทั่วไป'
  setState((s) => {
    const custom = [...s.custom]
    const i = custom.findIndex((c) => c.folderId === folderId && c.name === name)
    const c: Collection =
      i >= 0 ? { ...custom[i], links: [...custom[i].links] } : { id: `fc-${uid()}`, name, kind: 'folder', folderId, links: [] }
    for (const l of links) c.links.push({ ...l, id: `fl-${uid()}`, n: c.links.length + 1 })
    if (i >= 0) custom[i] = c
    else custom.push(c)
    return { custom }
  })
}

export function renamePack(collectionId: string, name: string) {
  setState((s) => ({ custom: s.custom.map((c) => (c.id === collectionId ? { ...c, name } : c)) }))
}

export function upsertFilter(f: Filter) {
  setState((s) => {
    const exists = s.filters.some((x) => x.id === f.id)
    return { filters: exists ? s.filters.map((x) => (x.id === f.id ? f : x)) : [...s.filters, f] }
  })
}

export function deleteFilter(id: string) {
  setState((s) => ({ filters: s.filters.filter((f) => f.id !== id) }))
}

export function toggleInFilter(filterId: string, linkId: string) {
  setState((s) => ({
    filters: s.filters.map((f) =>
      f.id !== filterId
        ? f
        : { ...f, linkIds: f.linkIds.includes(linkId) ? f.linkIds.filter((x) => x !== linkId) : [...f.linkIds, linkId] },
    ),
  }))
}
