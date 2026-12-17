import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { Haptics, ImpactStyle } from '@capacitor/haptics'
import { AppLauncher } from '@capacitor/app-launcher'

export const isNative = Capacitor.isNativePlatform()

type BgAudioPlugin = {
  start(o: { id?: string; title: string; artist: string; artwork?: string; playing: boolean; position: number; duration: number; rate: number }): Promise<void>
  update(o: { id?: string; playing: boolean; position: number; duration: number; rate: number }): Promise<void>
  stop(): Promise<void>
  otaDownload(o: { url: string; version: string; sig?: string }): Promise<{ path: string }>
  shareFile(o: { name: string; text: string }): Promise<void>
  otaStage(o: { path: string; version: string }): Promise<void>
  otaApply(o: { path: string }): Promise<void>
  otaConfirm(): Promise<{ failed: string; build: number }>
  lastCrash(o?: { clear?: boolean }): Promise<{ text: string }>
  clearCache(): Promise<{ freed: number }>
  lastPosition(): Promise<{ id: string; t: number; d: number; at: number }>
  widget(o: {
    id: string; title: string; subtitle: string; pack: string; next: string; artwork: string
    playing: boolean; position: number; duration: number
  }): Promise<void>
  requestIgnoreBatteryOptimizations(): Promise<{ ignoring: boolean }>
  isIgnoringBatteryOptimizations(): Promise<{ ignoring: boolean }>
  addListener(
    ev: 'action',
    cb: (e: { action: 'play' | 'pause' | 'next' | 'prev' | 'seek' | 'stop'; position?: number }) => void,
  ): Promise<PluginListenerHandle>
}

export const BgAudio = registerPlugin<BgAudioPlugin>('BgAudio')

export function tap(style: 'light' | 'medium' | 'soft' = 'light') {
  if (!isNative) return
  const map = { light: ImpactStyle.Light, medium: ImpactStyle.Medium, soft: ImpactStyle.Light }
  Haptics.impact({ style: map[style] }).catch(() => {})
}

export function openExternal(url: string) {
  if (isNative) AppLauncher.openUrl({ url }).catch(() => window.open(url, '_blank'))
  else window.open(url, '_blank')
}

/* ---- Back-button stack: sheets register a closer, back closes topmost ---- */
const backStack: (() => void)[] = []
export function pushBack(fn: () => void) {
  backStack.push(fn)
  return () => {
    const i = backStack.lastIndexOf(fn)
    if (i >= 0) backStack.splice(i, 1)
  }
}
export function popBack(): boolean {
  const fn = backStack[backStack.length - 1]
  if (!fn) return false
  fn()
  return true
}
