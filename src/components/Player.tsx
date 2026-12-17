import { hideImg } from '../lib/format'
import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, animate, motion, useDragControls, useMotionValue, useTransform } from 'motion/react'
import {
  ChevronDown, ExternalLink, Maximize2, Minimize2, Moon, Pause, Play, Repeat, RotateCcw, RotateCw, SkipBack, SkipForward, X,
} from 'lucide-react'
import {
  attachHost, closePlayer, next, play, prev, seek, setExpanded, setRate, setSleep, skip, toggle, usePlayer,
} from '../lib/player'
import { findLink, setState, useStore } from '../lib/store'
import { fmtTime, thumb } from '../lib/format'
import { isNative, openExternal, pushBack, tap } from '../lib/native'
import { SystemBars, SystemBarsStyle } from '@capacitor/core'
import { toast } from './ui/Motion'

const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2]
const SLEEPS: (number | 'end' | null)[] = [null, 15, 30, 60, 'end']

function useSafe() {
  const [safe, setSafe] = useState({ top: 0, bottom: 0 })
  useEffect(() => {
    const probe = document.createElement('div')
    probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-top:var(--safe-top);padding-bottom:var(--safe-bottom)'
    document.body.appendChild(probe)
    const read = () => {
      const cs = getComputedStyle(probe)
      const top = parseFloat(cs.paddingTop) || 0
      const bottom = parseFloat(cs.paddingBottom) || 0
      setSafe((s) => (s.top === top && s.bottom === bottom ? s : { top, bottom }))
    }
    read()
    // Capacitor injects the inset variables after load / on rotation
    const mo = new MutationObserver(read)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
    window.addEventListener('resize', read)
    const t = window.setTimeout(read, 800)
    return () => {
      mo.disconnect()
      window.removeEventListener('resize', read)
      window.clearTimeout(t)
      probe.remove()
    }
  }, [])
  return safe
}

function useViewport() {
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight })
  useEffect(() => {
    const f = () => setVp({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', f)
    return () => window.removeEventListener('resize', f)
  }, [])
  return vp
}

/** Stop playback and hide the player – an undo toast brings it back at the same minute. */
function stopWithUndo() {
  const id = closePlayer()
  if (id) toast('ปิดตัวเล่นแล้ว', () => play(id))
}

export const MINI_H = 64

export function Player() {
  const id = usePlayer((s) => s.id)
  const playing = usePlayer((s) => s.playing)
  const buffering = usePlayer((s) => s.buffering)
  const t = usePlayer((s) => s.t)
  const d = usePlayer((s) => s.d)
  const expanded = usePlayer((s) => s.expanded)
  const error = usePlayer((s) => s.error)
  const sleep = usePlayer((s) => s.sleep)
  const rate = useStore((s) => s.rate)
  const autoNext = useStore((s) => s.autoNext)
  useStore((s) => s.cep) // re-render on CEP edits
  const mountRef = useRef<HTMLDivElement>(null)
  const safe = useSafe()
  const vp = useViewport()
  const [scrub, setScrub] = useState<number | null>(null)
  const dragCtl = useDragControls()

  useEffect(() => {
    if (mountRef.current) attachHost(mountRef.current)
  }, [])
  useEffect(() => (expanded ? pushBack(() => setExpanded(false)) : undefined), [expanded])
  useEffect(() => {
    if (!isNative) return
    const dark = window.matchMedia('(prefers-color-scheme: dark)').matches
    SystemBars.setStyle({ style: expanded || dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {})
  }, [expanded])
  const [fs, setFs] = useState(false)
  const [chrome, setChrome] = useState(true)
  useEffect(() => {
    if (!fs) return
    const off = pushBack(() => setFs(false))
    if (isNative) SystemBars.hide({}).catch(() => {})
    return () => {
      off()
      if (isNative) SystemBars.show({}).catch(() => {})
    }
  }, [fs])
  useEffect(() => {
    if (!id || !expanded) setFs(false)
  }, [id, expanded])
  // auto-hide fullscreen controls while playing
  useEffect(() => {
    if (!fs || !chrome || !playing) return
    const t = window.setTimeout(() => setChrome(false), 3200)
    return () => window.clearTimeout(t)
  }, [fs, chrome, playing])

  const found = findLink(id)
  const visible = !!id && !!found

  // geometry of the single, never-reparented iframe host
  const fullW = Math.min(vp.w - 40, 560)
  const fullRect = { left: (vp.w - fullW) / 2, top: safe.top + 64, width: fullW, height: (fullW * 9) / 16 }
  const miniTop = vp.h - safe.bottom - 12 - MINI_H
  const miniRect = { left: 20, top: miniTop + 8, width: 85, height: 48 }
  const landscape = vp.w > vp.h
  // fullscreen: fill the screen; in portrait rotate the video 90° so it plays landscape
  const fsRect = landscape
    ? { left: 0, top: 0, width: vp.w, height: vp.h, rotate: 0 }
    : { left: (vp.w - vp.h) / 2, top: (vp.h - vp.w) / 2, width: vp.h, height: vp.w, rotate: 90 }

  const shown = scrub ?? t
  const pct = d ? (shown / d) * 100 : 0

  /*
   * The sheet position (sheetY: 0 = open, vp.h = closed) drives everything, so the video
   * follows the sheet frame-by-frame (also while dragging). The video only uses GPU
   * transforms (translate + scale) – never width/height – so it stays smooth on Android.
   */
  const sheetY = useMotionValue(expanded ? 0 : vp.h)
  const hx = useMotionValue(0)
  const hy = useMotionValue(0)
  const hs = useMotionValue(1)
  const hr = useMotionValue(20)
  // how far the mini player is being swiped down (the video thumbnail moves with it)
  const miniDown = useMotionValue(0)
  const panned = useRef(false)
  const miniBottom = useTransform(miniDown, (d) => safe.bottom + 12 - d)
  const geo = useRef({ fullRect, miniRect, h: vp.h })
  geo.current = { fullRect, miniRect, h: vp.h }
  const hz = useTransform(sheetY, (v) => (v < geo.current.h - 1 ? 62 : 42))
  useEffect(() => {
    const apply = (v: number) => {
      const { fullRect: f, miniRect: m } = geo.current
      // The video is glued to its slot in the sheet: it moves 1:1 with the sheet and only
      // shrinks/slides sideways on the way, so it lands on the mini player exactly when the
      // slot reaches it. (A separate path made it lag behind the sheet.)
      const span = Math.max(1, m.top - f.top)
      const q = Math.min(1, Math.max(0, v / span)) // 0 = in the sheet, 1 = in the mini player
      const s0 = m.width / f.width
      hx.set((m.left - f.left) * q)
      hy.set(Math.min(v, span) + miniDown.get() * q)
      hs.set(1 + (s0 - 1) * q)
      hr.set(20 * (1 - q) + (12 / s0) * q)
    }
    apply(sheetY.get())
    const a = sheetY.on('change', apply)
    const b = miniDown.on('change', () => apply(sheetY.get()))
    return () => {
      a()
      b()
    }
  }, [sheetY, miniDown, hx, hy, hs, hr, vp.w, vp.h, safe.top, safe.bottom])
  const sheetAnim = useRef<ReturnType<typeof animate> | null>(null)
  const animateSheet = (to: number) => {
    sheetAnim.current?.stop()
    sheetAnim.current = animate(sheetY, to, { type: 'spring', damping: 36, stiffness: 330, restDelta: 0.5 })
  }
  useEffect(() => {
    animateSheet(expanded ? 0 : vp.h)
    return () => sheetAnim.current?.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded, vp.h, sheetY])

  return (
    <>
      {/* iframe host – always mounted, never re-parented */}
      <motion.div
        className="pointer-events-none fixed overflow-hidden bg-black"
        style={
          fs
            ? { left: fsRect.left, top: fsRect.top, width: fsRect.width, height: fsRect.height, x: 0, y: 0, scale: 1, rotate: fsRect.rotate, borderRadius: 0, transformOrigin: '50% 50%', zIndex: 71, opacity: visible ? 1 : 0 }
            : { left: fullRect.left, top: fullRect.top, width: fullRect.width, height: fullRect.height, x: hx, y: hy, scale: hs, rotate: 0, borderRadius: hr, transformOrigin: '0 0', zIndex: hz, opacity: visible ? 1 : 0 }
        }
      >
        <div ref={mountRef} className="absolute inset-0 [&_iframe]:h-full [&_iframe]:w-full" />
        {/* our own artwork while paused – hides YouTube's title/share/logo overlay */}
        {found && !playing && !error && (
          <div className="absolute inset-0">
            <img onError={hideImg} src={thumb(found.link.videoId, 'hq')} alt="" className="h-full w-full object-cover" />
            <div className="absolute inset-0 grid place-items-center bg-black/30">
              {buffering ? (
                <span className="h-10 w-10 animate-spin rounded-full border-[3px] border-white/30 border-t-white" />
              ) : (
                <span className="grid h-16 w-16 place-items-center rounded-full bg-white/25 text-white backdrop-blur-md">
                  <Play size={30} fill="currentColor" className="ml-1" />
                </span>
              )}
            </div>
          </div>
        )}
      </motion.div>

      {/* ---------------- mini player ---------------- */}
      <AnimatePresence>
        {visible && !expanded && (
          <motion.div
            key="mini"
            initial={{ y: 120, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 120, opacity: 0 }}
            transition={{ type: 'spring', damping: 30, stiffness: 340 }}
            className="glass hairline fixed inset-x-3 z-40 overflow-hidden rounded-[22px] shadow-[0_12px_40px_-12px_rgba(0,0,0,0.35)]"
            style={{ bottom: miniBottom, height: MINI_H, touchAction: 'none' }}
            /* swipe up pulls the real player sheet up under the finger (the video rides in
               its slot); swipe down slides the mini player away to stop */
            onPanStart={() => {
              panned.current = true
              sheetAnim.current?.stop()
            }}
            onPan={(_, i) => {
              sheetY.set(Math.min(vp.h, Math.max(0, vp.h + Math.min(0, i.offset.y))))
              miniDown.set(Math.max(0, i.offset.y))
            }}
            onPanEnd={(_, i) => {
              if (i.offset.y < -60 || i.velocity.y < -400) {
                setExpanded(true)
                animateSheet(0)
              } else {
                animateSheet(vp.h)
                if (i.offset.y > 50 || i.velocity.y > 400) stopWithUndo()
              }
              animate(miniDown, 0, { type: 'spring', damping: 30, stiffness: 400 })
              setTimeout(() => (panned.current = false), 50)
            }}
          >
            <div className="flex h-full items-center gap-3 pl-[104px] pr-2" onClick={() => !panned.current && setExpanded(true)}>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[15px] font-semibold tracking-tight">{found.link.title}</div>
                <div className={`truncate text-[12px] ${error ? 'text-danger' : 'text-label-2'}`}>
                  {error ?? (found.link.speaker || found.collection.name)}
                </div>
              </div>
              <button
                aria-label={playing ? 'หยุด' : 'เล่น'}
                onClick={(e) => {
                  e.stopPropagation()
                  tap()
                  toggle()
                }}
                className="grid h-11 w-11 place-items-center rounded-full active:bg-fill"
              >
                {buffering && !playing ? (
                  <span className="h-5 w-5 animate-spin rounded-full border-2 border-label-3 border-t-label" />
                ) : playing ? (
                  <Pause size={24} fill="currentColor" />
                ) : (
                  <Play size={24} fill="currentColor" />
                )}
              </button>
              <button
                aria-label="ถัดไป"
                onClick={(e) => {
                  e.stopPropagation()
                  tap()
                  next()
                }}
                className="grid h-11 w-11 place-items-center rounded-full active:bg-fill"
              >
                <SkipForward size={22} fill="currentColor" />
              </button>
              <button
                aria-label="หยุดและปิดตัวเล่น"
                onClick={(e) => {
                  e.stopPropagation()
                  tap()
                  stopWithUndo()
                }}
                className="-ml-1 grid h-11 w-9 place-items-center rounded-full text-label-2 active:bg-fill"
              >
                <X size={19} />
              </button>
            </div>
            <div className="absolute inset-x-4 bottom-0 h-[2px] overflow-hidden rounded-full bg-fill-2">
              <div className="h-full bg-label" style={{ width: `${pct}%` }} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ---------------- full player ---------------- */}
      {visible && (
          <motion.div
            className="fixed inset-0 z-[60] overflow-hidden bg-black text-white"
            style={{ y: sheetY, pointerEvents: expanded ? 'auto' : 'none' }}
            aria-hidden={!expanded}
            drag="y"
            dragListener={false}
            dragControls={dragCtl}
            dragConstraints={{ top: 0 }}
            dragElastic={0}
            dragMomentum={false}
            onDragEnd={(_, i) => {
              if (i.offset.y > 90 || i.velocity.y > 450) setExpanded(false)
              else animate(sheetY, 0, { type: 'spring', damping: 36, stiffness: 330 })
            }}
          >
            <img onError={hideImg} src={thumb(found.link.videoId, 'mq')} alt="" className="absolute left-0 top-0 h-1/4 w-1/4 origin-top-left scale-[4.5] object-cover opacity-70 blur-md" />
            <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-black/55 to-black/85" />

            <div
              className="relative flex h-full touch-none flex-col"
              style={{ paddingTop: safe.top, paddingBottom: safe.bottom + 16 }}
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest('input,[data-nodrag]')) return
                dragCtl.start(e)
              }}
            >
              <div className="flex h-14 items-center justify-between px-4">
                <button aria-label="ย่อ" onClick={() => setExpanded(false)} className="grid h-10 w-10 place-items-center rounded-full bg-white/12">
                  <ChevronDown size={24} />
                </button>
                <div className="mx-auto h-[5px] w-10 rounded-full bg-white/35" />
                {/* keeps the grabber centred; stopping lives on the mini player (with undo) */}
                <div aria-hidden className="h-10 w-10" />
              </div>

              {/* video slot (the iframe host floats above this) */}
              <div className="relative mx-auto" style={{ width: fullRect.width, height: fullRect.height, marginTop: 8 }}>
                <button aria-label="เล่น/หยุด" className="absolute inset-0 z-[63]" style={{ position: 'fixed', ...fullRect }} onClick={() => toggle()} />

              </div>

              <div className="mt-7 px-6">
                <div className="text-[13px] font-medium text-white/60">
                  {found.collection.name} · #{found.link.n} จาก {found.collection.links.length}
                </div>
                <div className="mt-1 line-clamp-2 text-[22px] font-bold leading-tight tracking-tight">{found.link.title}</div>
                {found.link.speaker && <div className="mt-1 line-clamp-2 text-[16px] text-white/70">{found.link.speaker}</div>}
              </div>

              <div className="mt-auto px-6">
                <input
                  type="range"
                  className="scrubber"
                  min={0}
                  max={d || 1}
                  step={1}
                  value={shown}
                  style={{ ['--p' as string]: `${pct}%`, ['--label' as string]: '#fff', ['--fill-2' as string]: 'rgba(255,255,255,.25)' }}
                  onChange={(e) => setScrub(Number(e.target.value))}
                  onPointerUp={() => {
                    if (scrub != null) seek(scrub)
                    setScrub(null)
                  }}
                  onTouchEnd={() => {
                    if (scrub != null) seek(scrub)
                    setScrub(null)
                  }}
                />
                <div className="-mt-1 flex justify-between text-[12px] font-medium tabular-nums text-white/60">
                  <span>{fmtTime(shown)}</span>
                  <span>-{fmtTime(Math.max(0, d - shown))}</span>
                </div>

                <div className="mt-5 flex items-center justify-between">
                  <Ctl label="ย้อน 15 วิ" onClick={() => skip(-15)}>
                    <RotateCcw size={26} />
                    <span className="absolute text-[9px] font-bold">15</span>
                  </Ctl>
                  <Ctl label="ก่อนหน้า" onClick={prev}>
                    <SkipBack size={30} fill="currentColor" />
                  </Ctl>
                  <motion.button
                    whileTap={{ scale: 0.9 }}
                    aria-label={playing ? 'หยุด' : 'เล่น'}
                    onClick={() => {
                      tap('medium')
                      toggle()
                    }}
                    className="grid h-[76px] w-[76px] place-items-center rounded-full bg-white text-black shadow-2xl"
                  >
                    {buffering && !playing ? (
                      <span className="h-7 w-7 animate-spin rounded-full border-[3px] border-black/20 border-t-black" />
                    ) : playing ? (
                      <Pause size={34} fill="currentColor" />
                    ) : (
                      <Play size={34} fill="currentColor" className="ml-1" />
                    )}
                  </motion.button>
                  <Ctl label="ถัดไป" onClick={next}>
                    <SkipForward size={30} fill="currentColor" />
                  </Ctl>
                  <Ctl label="ข้าม 30 วิ" onClick={() => skip(30)}>
                    <RotateCw size={26} />
                    <span className="absolute text-[9px] font-bold">30</span>
                  </Ctl>
                </div>

                <div className="mt-7 grid grid-cols-4 gap-2">
                  <Pill
                    onClick={() => setRate(RATES[(RATES.indexOf(rate) + 1) % RATES.length] ?? 1)}
                    active={rate !== 1}
                    top={`${rate}×`}
                    bottom="ความเร็ว"
                  />
                  <Pill
                    onClick={() => {
                      const cur = sleep ? (sleep.endOfEpisode ? 'end' : Number(sleep.label.split(' ')[0])) : null
                      setSleep(SLEEPS[(SLEEPS.indexOf(cur) + 1) % SLEEPS.length])
                    }}
                    active={!!sleep}
                    top={<Moon size={18} />}
                    bottom={sleep ? sleep.label : 'ตั้งเวลาปิด'}
                  />
                  <Pill
                    onClick={() => setState((s) => ({ autoNext: !s.autoNext }))}
                    active={autoNext}
                    top={<Repeat size={18} />}
                    bottom={autoNext ? 'เล่นต่ออัตโนมัติ' : 'เล่นทีละตอน'}
                  />
                  <Pill onClick={() => openExternal(found.link.url)} top={<ExternalLink size={18} />} bottom="YouTube" />
                </div>
              </div>
            </div>
          </motion.div>
      )}

      {/* overlays above the floating video (outside the sheet's stacking context) */}
      {visible && expanded && !fs && (
        <motion.div className="pointer-events-none fixed inset-0 z-[63] [&>*]:pointer-events-auto" style={{ y: sheetY }}>
                <button
                  aria-label="เต็มจอ"
                  onClick={() => {
                    tap()
                    setChrome(true)
                    setFs(true)
                  }}
                  className="fixed z-[63] grid h-10 w-10 place-items-center rounded-full bg-black/55 text-white backdrop-blur"
                  style={{ left: fullRect.left + fullRect.width - 50, top: fullRect.top + fullRect.height - 50 }}
                >
                  <Maximize2 size={18} />
                </button>
                {error && (
                  <div className="fixed z-[63] flex flex-col items-center justify-center gap-3 rounded-[20px] bg-black/85 p-4 text-center" style={fullRect}>
                    <div className="text-[15px] font-medium">{error}</div>
                    <button
                      onClick={() => openExternal(found.link.url)}
                      className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-[14px] font-semibold text-black"
                    >
                      <ExternalLink size={16} /> เปิดใน YouTube
                    </button>
                  </div>
                )}
        </motion.div>
      )}

      {/* ---------------- fullscreen video ---------------- */}
      <AnimatePresence>
        {visible && fs && (
          <>
            <motion.div key="fs-bg" className="fixed inset-0 z-[70] bg-black" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
            <motion.div
              key="fs-ui"
              className="fixed z-[72] text-white"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, ...fsRect }}
              exit={{ opacity: 0 }}
              transition={{ type: 'spring', damping: 34, stiffness: 320 }}
              onClick={() => setChrome((c) => !c)}
            >
              <AnimatePresence>
                {(chrome || !playing) && (
                  <motion.div
                    className="absolute inset-0 flex flex-col bg-gradient-to-b from-black/60 via-transparent to-black/70"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    style={{ padding: landscape ? `12px ${Math.max(24, safe.top)}px` : '16px 28px' }}
                  >
                    <div className="flex items-center gap-3">
                      <button
                        aria-label="ออกจากเต็มจอ"
                        onClick={(e) => {
                          e.stopPropagation()
                          tap()
                          setFs(false)
                        }}
                        className="grid h-11 w-11 place-items-center rounded-full bg-white/15 backdrop-blur"
                      >
                        <Minimize2 size={20} />
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[16px] font-semibold">{found.link.title}</div>
                        <div className="truncate text-[12px] text-white/70">{found.link.speaker || found.collection.name}</div>
                      </div>
                    </div>
                    <div className="flex flex-1 items-center justify-center gap-10">
                      <Ctl label="ย้อน 15 วิ" onClick={() => skip(-15)}>
                        <RotateCcw size={30} />
                        <span className="absolute text-[12px] font-bold">15</span>
                      </Ctl>
                      <motion.button
                        whileTap={{ scale: 0.9 }}
                        aria-label={playing ? 'หยุด' : 'เล่น'}
                        onClick={(e) => {
                          e.stopPropagation()
                          tap('medium')
                          toggle()
                        }}
                        className="grid h-[72px] w-[72px] place-items-center rounded-full bg-white/20 backdrop-blur"
                      >
                        {playing ? <Pause size={34} fill="currentColor" /> : <Play size={34} fill="currentColor" className="ml-1" />}
                      </motion.button>
                      <Ctl label="ข้าม 30 วิ" onClick={() => skip(30)}>
                        <RotateCw size={30} />
                        <span className="absolute text-[12px] font-bold">30</span>
                      </Ctl>
                    </div>
                    <div onClick={(e) => e.stopPropagation()}>
                      <input
                        type="range"
                        className="scrubber"
                        min={0}
                        max={d || 1}
                        step={1}
                        value={shown}
                        style={{ ['--p' as string]: `${pct}%`, ['--label' as string]: '#fff', ['--fill-2' as string]: 'rgba(255,255,255,.3)' }}
                        onChange={(e) => setScrub(Number(e.target.value))}
                        onPointerUp={() => {
                          if (scrub != null) seek(scrub)
                          setScrub(null)
                        }}
                        onTouchEnd={() => {
                          if (scrub != null) seek(scrub)
                          setScrub(null)
                        }}
                      />
                      <div className="-mt-1 flex justify-between text-[12px] font-medium tabular-nums text-white/75">
                        <span>{fmtTime(shown)}</span>
                        <span>-{fmtTime(Math.max(0, d - shown))}</span>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  )
}

function Ctl({ children, onClick, label }: { children: React.ReactNode; onClick: () => void; label: string }) {
  return (
    <motion.button
      whileTap={{ scale: 0.85 }}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation()
        tap()
        onClick()
      }}
      className="relative grid h-14 w-14 place-items-center rounded-full text-white active:bg-white/10"
    >
      {children}
    </motion.button>
  )
}

function Pill({ top, bottom, onClick, active }: { top: React.ReactNode; bottom: string; onClick: () => void; active?: boolean }) {
  return (
    <motion.button
      whileTap={{ scale: 0.94 }}
      onClick={() => {
        tap()
        onClick()
      }}
      className={`flex h-[62px] flex-col items-center justify-center gap-1 rounded-2xl text-[12px] font-medium transition-colors ${active ? 'bg-white text-black' : 'bg-white/12 text-white/85'}`}
    >
      <span className="flex h-5 items-center text-[15px] font-bold">{top}</span>
      <span className="line-clamp-1 px-1">{bottom}</span>
    </motion.button>
  )
}
