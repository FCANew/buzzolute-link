import { motion } from 'motion/react'
import { useEffect, useRef, type ReactNode } from 'react'
import { tap } from '../../lib/native'

/**
 * Folder-style tabs (from the sketch): the active tab is a raised "folder tab"
 * that flows into the panel under it. The tab body slides with a shared layout.
 */
export function FolderTabs<T extends string>({
  tabs,
  value,
  onChange,
  trailing,
}: {
  tabs: { id: T; label: string; icon: ReactNode; badge?: string }[]
  value: T
  onChange: (v: T) => void
  trailing?: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  // keep the active folder tab in view when there are many folders
  useEffect(() => {
    const box = ref.current
    const el = box?.querySelector<HTMLElement>(`[data-tab="${value}"]`)
    if (box && el) box.scrollTo({ left: el.offsetLeft - box.clientWidth / 2 + el.offsetWidth / 2, behavior: 'smooth' })
  }, [value])
  const few = tabs.length <= 2
  return (
    <div ref={ref} role="tablist" className="no-scrollbar relative flex h-[54px] items-end overflow-x-auto overflow-y-hidden px-4">
      {tabs.map((t) => {
        const active = t.id === value
        return (
          <button
            key={t.id}
            data-tab={t.id}
            role="tab"
            aria-selected={active}
            onClick={() => {
              if (!active) tap()
              onChange(t.id)
            }}
            className={`relative flex h-[46px] items-center justify-center gap-2 ${few ? 'min-w-[150px] flex-1' : 'shrink-0 px-5'}`}
          >
            {active && (
              <motion.div
                layoutId="folder-tab"
                transition={{ type: 'spring', stiffness: 420, damping: 36 }}
                className="absolute inset-0 rounded-t-[18px] bg-card"
              >
                {/* inverted corners that blend the tab into the panel */}
                <svg className="absolute -left-[16px] bottom-0" width="16" height="16" viewBox="0 0 16 16">
                  <path d="M16 0v16H0c8.8 0 16-7.2 16-16z" fill="var(--card)" />
                </svg>
                <svg className="absolute -right-[16px] bottom-0" width="16" height="16" viewBox="0 0 16 16">
                  <path d="M0 0v16h16C7.2 16 0 8.8 0 0z" fill="var(--card)" />
                </svg>
              </motion.div>
            )}
            <span className={`relative z-10 flex items-center gap-2 text-[16px] font-semibold tracking-tight transition-colors ${active ? 'text-label' : 'text-label-2'}`}>
              {t.icon}
              <span className="max-w-[9rem] truncate">{t.label}</span>
              {t.badge && (
                <span className={`rounded-full px-1.5 py-px text-[12px] font-semibold tabular-nums ${active ? 'bg-label text-bg' : 'bg-fill-2 text-label-2'}`}>{t.badge}</span>
              )}
            </span>
          </button>
        )
      })}
      {trailing && <div className="flex h-[46px] shrink-0 items-center pl-3">{trailing}</div>}
    </div>
  )
}
