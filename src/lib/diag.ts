/**
 * Small persistent event log for diagnosing save/restore on real devices.
 * Kept in localStorage + native Preferences (each written on every event), max 80 lines.
 */
import { Preferences } from '@capacitor/preferences'

const KEY = 'bzl:log'
let lines: string[] = []
try {
  lines = JSON.parse(localStorage.getItem(KEY) || '[]')
} catch {
  lines = []
}

export async function loadLog() {
  try {
    const { value } = await Preferences.get({ key: KEY })
    const nat: string[] = value ? JSON.parse(value) : []
    // keep whichever copy is longer/newer (native survives a killed WebView)
    if (nat.length && (nat[nat.length - 1] ?? '') > (lines[lines.length - 1] ?? '')) lines = nat
  } catch {
    /* ignore */
  }
}

export function log(msg: string) {
  const d = new Date()
  const ts = `${d.toISOString().slice(5, 10)} ${d.toTimeString().slice(0, 8)}`
  lines = [...lines, `${ts} ${msg}`].slice(-80)
  const json = JSON.stringify(lines)
  try {
    localStorage.setItem(KEY, json)
  } catch {
    /* ignore */
  }
  Preferences.set({ key: KEY, value: json }).catch(() => {})
}

/** `.catch(logErr('widget'))` – records a failure once instead of swallowing it. */
const seen = new Set<string>()
export const logErr = (what: string) => (e: unknown) => {
  const msg = `${what} failed: ${(e as Error)?.message ?? String(e)}`
  if (seen.has(msg)) return
  seen.add(msg)
  log(msg)
}

export const getLog = () => lines.join('\n')
export function clearLog() {
  lines = []
  localStorage.removeItem(KEY)
  Preferences.remove({ key: KEY }).catch(() => {})
}
