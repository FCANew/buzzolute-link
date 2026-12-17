import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import { tap } from '../../lib/native'

export function IconButton({ children, onClick, label, className = '' }: { children: ReactNode; onClick?: () => void; label: string; className?: string }) {
  return (
    <motion.button
      aria-label={label}
      whileTap={{ scale: 0.88 }}
      onClick={() => {
        tap()
        onClick?.()
      }}
      className={`grid h-10 w-10 place-items-center rounded-full bg-fill text-label ${className}`}
    >
      {children}
    </motion.button>
  )
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (b: boolean) => void; label?: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => {
        tap()
        onChange(!on)
      }}
      className={`relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors duration-300 ${on ? 'bg-[#34c759]' : 'bg-fill-2'}`}
    >
      <motion.span
        layout
        transition={{ type: 'spring', stiffness: 600, damping: 35 }}
        className="absolute top-[2px] h-[27px] w-[27px] rounded-full bg-white shadow-[0_3px_8px_rgba(0,0,0,0.15),0_1px_1px_rgba(0,0,0,0.16)]"
        style={{ left: on ? 22 : 2 }}
      />
    </button>
  )
}

export function ProgressRing({ value, size = 22, stroke = 3, color = 'var(--label)' }: { value: number; size?: number; stroke?: number; color?: string }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <svg width={size} height={size} className="-rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--fill-2)" strokeWidth={stroke} fill="none" />
      <motion.circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        stroke={color}
        strokeWidth={stroke}
        fill="none"
        strokeLinecap="round"
        strokeDasharray={c}
        initial={false}
        animate={{ strokeDashoffset: c * (1 - Math.min(1, value)) }}
        transition={{ type: 'spring', stiffness: 120, damping: 20 }}
      />
    </svg>
  )
}

export function Equalizer({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex h-3 items-end gap-[2px] ${className}`}>
      {[0, 0.2, 0.4].map((d) => (
        <span key={d} className="eq-bar block h-full w-[3px] rounded-full bg-current" style={{ animationDelay: `${d}s` }} />
      ))}
    </span>
  )
}

export const COLORS = ['#ff375f', '#ff9f0a', '#ffd60a', '#30d158', '#64d2ff', '#0a84ff', '#5e5ce6', '#bf5af2', '#ac8e68']

export function Section({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  return (
    <div className="mt-5">
      {title && <div className="mb-2 px-1 text-[13px] font-medium uppercase tracking-wide text-label-2">{title}</div>}
      <div className="overflow-hidden rounded-2xl bg-fill/60">{children}</div>
      {footer && <div className="mt-2 px-1 text-[13px] leading-relaxed text-label-2">{footer}</div>}
    </div>
  )
}

export function Row({ children, onClick, danger }: { children: ReactNode; onClick?: () => void; danger?: boolean }) {
  return (
    <button
      onClick={() => {
        tap()
        onClick?.()
      }}
      className={`flex min-h-[50px] w-full items-center gap-3 border-b border-sep px-4 py-3 text-left text-[16px] last:border-0 active:bg-fill ${danger ? 'font-medium text-danger' : ''}`}
    >
      {children}
    </button>
  )
}
