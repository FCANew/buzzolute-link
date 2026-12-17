/**
 * Motion primitives in the spirit of 21st.dev / Magic UI (BlurFade, NumberTicker, Toast),
 * written on motion/react + Tailwind. All respect "reduce motion".
 */
import { AnimatePresence, motion, useInView, useMotionValue, useReducedMotion, useSpring } from 'motion/react'
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { RotateCcw } from 'lucide-react'
import { tap } from '../../lib/native'
import { Sheet } from './Sheet'

export const springSoft = { type: 'spring', stiffness: 380, damping: 32 } as const

/** Fade + de-blur + rise in, staggered by index. */
export function BlurFade({ children, i = 0, className = '' }: { children: ReactNode; i?: number; className?: string }) {
  const reduce = useReducedMotion()
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 10, filter: 'blur(6px)' }}
      animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1], delay: Math.min(i, 12) * 0.035 }}
    >
      {children}
    </motion.div>
  )
}

/** Counts up to `value` with a spring when it scrolls into view. */
export function NumberTicker({ value, className = '' }: { value: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const mv = useMotionValue(0)
  const spring = useSpring(mv, { damping: 40, stiffness: 140 })
  const inView = useInView(ref, { once: true })
  useEffect(() => {
    if (inView) mv.set(value)
  }, [inView, value, mv])
  useEffect(
    () =>
      spring.on('change', (v) => {
        if (ref.current) ref.current.textContent = Math.round(v).toLocaleString('th-TH')
      }),
    [spring],
  )
  return (
    <span ref={ref} className={`tabular-nums ${className}`}>
      0
    </span>
  )
}

/* ---------------- toast with optional undo ---------------- */
type Toast = { id: number; text: string; undo?: () => void }
let toasts: Toast[] = []
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())
let seq = 0

export function toast(text: string, undo?: () => void) {
  const t = { id: ++seq, text, undo }
  toasts = [t] // one at a time, newest wins
  emit()
  window.setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== t.id)
    emit()
  }, undo ? 6000 : 3000)
}

export function Toaster() {
  const list = useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => toasts,
  )
  return (
    <div className="pointer-events-none fixed inset-x-0 z-[80] flex justify-center px-4" style={{ bottom: 'calc(var(--safe-bottom) + 92px)' }}>
      <AnimatePresence mode="popLayout">
        {list.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 24, scale: 0.96, filter: 'blur(4px)' }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={springSoft}
            role="status"
            className="pointer-events-auto flex max-w-md items-center gap-3 rounded-full bg-label py-2 pl-5 pr-2 text-[14px] font-medium text-bg shadow-[0_16px_40px_-12px_rgba(0,0,0,0.5)]"
          >
            <span className="py-1.5">{t.text}</span>
            {t.undo && (
              <button
                onClick={() => {
                  tap('medium')
                  t.undo?.()
                  toasts = []
                  emit()
                }}
                className="flex items-center gap-1 rounded-full bg-bg/15 px-3 py-1.5 font-semibold"
              >
                <RotateCcw size={14} /> เลิกทำ
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

/** iOS-style destructive confirmation. */
export function ConfirmSheet({
  open,
  onClose,
  title,
  message,
  action,
  onConfirm,
  icon,
}: {
  open: boolean
  onClose: () => void
  title: string
  message: string
  action: string
  onConfirm: () => void
  icon?: ReactNode
}) {
  return (
    <Sheet open={open} onClose={onClose}>
      <div className="flex flex-col items-center pt-3 text-center">
        {icon && (
          <motion.div
            initial={{ scale: 0.6, rotate: -20, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ ...springSoft, delay: 0.05 }}
            className="mb-3 grid h-14 w-14 place-items-center rounded-[18px] bg-[#ff3b30]/12 text-[#ff3b30]"
          >
            {icon}
          </motion.div>
        )}
        <div className="text-[19px] font-bold tracking-tight">{title}</div>
        <div className="mt-1.5 max-w-xs text-[14px] leading-relaxed text-label-2">{message}</div>
        <motion.button
          whileTap={{ scale: 0.97 }}
          onClick={() => {
            tap('medium')
            onConfirm()
            onClose()
          }}
          className="mt-6 h-[52px] w-full rounded-2xl bg-[#ff3b30] text-[16px] font-semibold text-white"
        >
          {action}
        </motion.button>
        <button onClick={onClose} className="mt-2 h-[48px] w-full rounded-2xl text-[16px] font-semibold text-label-2 active:bg-fill">
          ยกเลิก
        </button>
      </div>
    </Sheet>
  )
}
