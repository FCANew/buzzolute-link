// @vitest-environment jsdom
/**
 * The listening position is the one thing users must never lose. These tests pin down how it is
 * saved, merged after a restart (WebView storage vs native backup) and where playback resumes.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const nativeStore = new Map<string, string>()
vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    get: async ({ key }: { key: string }) => ({ value: nativeStore.get(key) ?? null }),
    set: async ({ key, value }: { key: string; value: string }) => void nativeStore.set(key, value),
    remove: async ({ key }: { key: string }) => void nativeStore.delete(key),
  },
}))

const KEY = 'bzl:v1'
const ID = 'p2-2'
const OTHER = 'p2-3'
type Store = typeof import('../store')

/** Fresh module = a fresh app launch reading whatever is in storage. */
async function launch(): Promise<Store> {
  vi.resetModules()
  const s = await import('../store')
  await s.hydrateFromNative()
  return s
}
const saved = (where: 'local' | 'native') => JSON.parse((where === 'local' ? localStorage.getItem(KEY) : nativeStore.get(KEY)) ?? '{}')
const snapshot = (progress: Record<string, unknown>, savedAt: number, extra: object = {}) =>
  JSON.stringify({ progress, savedAt, lastId: Object.keys(progress)[0], ...extra })

beforeEach(() => {
  localStorage.clear()
  nativeStore.clear()
  vi.useRealTimers()
})

describe('resumeAt', async () => {
  const { resumeAt } = await import('../store')
  it('resumes 2 s before the saved minute', () => expect(resumeAt({ t: 840, d: 1800, done: false, at: 1 })).toBe(838))
  it('starts from 0 for new clips and the first seconds', () => {
    expect(resumeAt(undefined)).toBe(0)
    expect(resumeAt({ t: 2, d: 1800, done: false, at: 1 })).toBe(0)
  })
  it('starts over when the clip was played to the end', () => expect(resumeAt({ t: 1780, d: 1800, done: true, at: 1 })).toBe(0))
  it('resumes a clip marked "listened" at its saved minute', () => expect(resumeAt({ t: 600, d: 1800, done: true, at: 1 })).toBe(598))
})

describe('saving a position', () => {
  it('keeps the minute of a clip already marked done (regression: reset to 0 after swiping the app away)', async () => {
    nativeStore.set(KEY, snapshot({ [ID]: { t: 0, d: 1850, done: true, at: 1000 } }, 1000))
    const s = await launch()
    s.saveProgress(ID, 840, 1850)
    expect(s.getState().progress[ID]).toMatchObject({ t: 840, done: true })
    const again = await launch()
    expect(again.resumeAt(again.getState().progress[ID])).toBe(838)
  })

  it('marks a clip done at 95 % but still remembers where it stopped', async () => {
    const s = await launch()
    s.saveProgress(ID, 1760, 1800)
    expect(s.getState().progress[ID]).toMatchObject({ done: true, t: 1760 })
  })

  it('a natural end clears the minute so a replay starts from the top', async () => {
    const s = await launch()
    s.saveProgress(ID, 1800, 1800, true)
    expect(s.getState().progress[ID]).toMatchObject({ done: true, t: 0 })
  })

  it('writes both copies when the app goes to the background', async () => {
    const s = await launch()
    s.saveProgress(ID, 300, 1800)
    s.flushNative()
    await Promise.resolve()
    expect(saved('local').progress[ID].t).toBe(300)
    expect(saved('native').progress[ID].t).toBe(300)
  })

  it('does not write anything before the saved copies were loaded', async () => {
    localStorage.setItem(KEY, snapshot({ [ID]: { t: 900, d: 1800, done: false, at: 5000 } }, 5000))
    vi.resetModules()
    const s = await import('../store')
    s.saveProgress(OTHER, 10, 1800)
    expect(saved('local').progress[ID].t).toBe(900)
  })
})

describe('restart: merging WebView storage with the native backup', () => {
  it('uses the native copy when the WebView lost its last write', async () => {
    localStorage.setItem(KEY, snapshot({ [ID]: { t: 0, d: 1800, done: false, at: 1 } }, 1))
    nativeStore.set(KEY, snapshot({ [ID]: { t: 840, d: 1800, done: false, at: 9000 } }, 9000))
    const s = await launch()
    expect(s.getState().progress[ID].t).toBe(840)
  })

  it('uses the native copy when WebView storage was wiped', async () => {
    nativeStore.set(KEY, snapshot({ [ID]: { t: 47, d: 1800, done: false, at: 9000 } }, 9000))
    const s = await launch()
    expect(s.getState().progress[ID].t).toBe(47)
  })

  it('picks the newest entry per clip, not per copy', async () => {
    localStorage.setItem(KEY, snapshot({ [ID]: { t: 100, d: 1800, done: false, at: 9000 }, [OTHER]: { t: 5, d: 900, done: false, at: 1000 } }, 9000))
    nativeStore.set(KEY, snapshot({ [ID]: { t: 50, d: 1800, done: false, at: 2000 }, [OTHER]: { t: 400, d: 900, done: false, at: 8000 } }, 8000))
    const s = await launch()
    expect(s.getState().progress[ID].t).toBe(100)
    expect(s.getState().progress[OTHER].t).toBe(400)
  })

  it('does not bring back progress that was reset', async () => {
    localStorage.setItem(KEY, snapshot({}, 9000, { resetAt: 8000 }))
    nativeStore.set(KEY, snapshot({ [ID]: { t: 700, d: 1800, done: false, at: 5000 } }, 5000))
    const s = await launch()
    expect(s.getState().progress[ID]).toBeUndefined()
  })

  it('unions listening history from both copies', async () => {
    const h = (id: string, end: number) => ({ id, linkId: ID, start: end - 60000, end, from: 0, to: 60, secs: 60 })
    localStorage.setItem(KEY, snapshot({}, 2, { history: [h('a', 2000)] }))
    nativeStore.set(KEY, snapshot({}, 1, { history: [h('b', 1000), h('a', 2000)] }))
    const s = await launch()
    expect(s.getState().history.map((x) => x.id)).toEqual(['a', 'b'])
  })
})

describe('position from the background playback service', () => {
  it('applies a newer position, even for a clip marked done', async () => {
    nativeStore.set(KEY, snapshot({ [ID]: { t: 0, d: 1800, done: true, at: 1000 } }, 1000))
    const s = await launch()
    s.applyNativePosition({ id: ID, t: 1203, d: 1800, at: Date.now() })
    expect(s.getState().progress[ID]).toMatchObject({ t: 1203, done: true })
    expect(s.getState().lastId).toBe(ID)
  })

  it('ignores a position older than what the app saved itself', async () => {
    nativeStore.set(KEY, snapshot({ [ID]: { t: 500, d: 1800, done: false, at: Date.now() } }, Date.now()))
    const s = await launch()
    s.applyNativePosition({ id: ID, t: 100, d: 1800, at: Date.now() - 60000 })
    expect(s.getState().progress[ID].t).toBe(500)
  })

  it('ignores a position from before a reset', async () => {
    const s = await launch()
    s.setDone(ID, false)
    s.applyNativePosition({ id: OTHER, t: 300, d: 1800, at: Date.now() - 5000 })
    expect(s.getState().progress[OTHER]).toBeUndefined()
  })
})

describe('resets and history', () => {
  it('clearing the minute keeps the "listened" mark', async () => {
    const s = await launch()
    s.saveProgress(ID, 600, 1800)
    s.setDone(ID, true)
    s.saveProgress(ID, 600, 1800)
    s.resetProgress(ID)
    expect(s.getState().progress[ID]).toMatchObject({ t: 0, done: true })
  })

  it('folder reset can be undone', async () => {
    const s = await launch()
    s.saveProgress(ID, 600, 1800)
    const undo = s.resetCollections(s.BUZZ)
    expect(s.getState().progress[ID]).toBeUndefined()
    undo()
    expect(s.getState().progress[ID].t).toBe(600)
  })

  it('back-to-back listening of one clip is one history row', async () => {
    const s = await launch()
    s.logListen(ID, 0, 60, 60)
    s.logListen(ID, 60, 120, 60)
    s.logListen(OTHER, 0, 30, 30)
    const h = s.getState().history
    expect(h).toHaveLength(2)
    expect(h[1]).toMatchObject({ linkId: ID, secs: 120, from: 0, to: 120 })
  })
})
