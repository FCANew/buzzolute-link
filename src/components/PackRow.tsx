import { hideImg } from '../lib/format'
import { memo, useEffect, useLayoutEffect, useRef } from 'react'
import { motion } from 'motion/react'
import { Check, MoreHorizontal, Play, Sparkles, TriangleAlert } from 'lucide-react'
import { statusOf, type Collection, type Link, type Progress } from '../lib/store'
import { fmtDur, fmtLeft, thumb } from '../lib/format'
import { Equalizer, ProgressRing } from './ui/Primitives'
import { tap } from '../lib/native'

export const CARD_W = 'min(74vw, 300px)'

type CardProps = {
  link: Link
  p?: Progress
  isNext: boolean
  isPlaying: boolean
  isCurrentRow: boolean
  onPlay: (l: Link) => void
  onMore: (l: Link) => void
}

const LinkCard = memo(function LinkCard({ link, p, isNext, isPlaying, isCurrentRow, onPlay, onMore }: CardProps) {
  const st = statusOf(p)
  const done = st === 'done'
  const pct = p && p.d ? p.t / p.d : 0
  return (
    <div
      data-card
      data-link={link.id}
      className="relative shrink-0 snap-center"
      style={{ width: CARD_W, transformStyle: 'preserve-3d' }}
    >
      <div data-card-inner className="relative will-change-transform" style={{ transition: 'opacity .2s' }}>
        <motion.button
          whileTap={{ scale: 0.97 }}
          onClick={() => {
            tap()
            onPlay(link)
          }}
          className="relative block w-full rounded-[22px] text-left"
        >
          {isNext && isCurrentRow && (
            <>
              <span className="shine-glow" />
              <span className="shine-border" />
            </>
          )}
          <div
            className={`relative aspect-[16/10] overflow-hidden rounded-[22px] bg-fill ${done ? '' : 'shadow-[var(--shadow)]'} ${isNext && !isCurrentRow ? 'ring-2 ring-accent' : ''}`}
          >
            <img
              onError={hideImg}
              src={thumb(link.videoId)}
              loading="lazy"
              decoding="async"
              alt=""
              className={`h-full w-full object-cover transition-[filter,opacity] duration-500 ${done ? 'opacity-30 grayscale' : ''}`}
            />
            {/* bottom scrim */}
            {!done && <div className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />}

            {/* top badges */}
            <div className="absolute inset-x-3 top-3 flex items-center justify-between">
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${done ? 'bg-fill-2 text-label-2' : 'glass text-label'}`}>
                {String(link.n).padStart(2, '0')}
              </span>
              {isNext && !done && !isPlaying && (
                <span className="flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-black shadow">
                  <Sparkles size={11} strokeWidth={2.6} className="text-accent" />
                  ถัดไป
                </span>
              )}
              {isPlaying && (
                <span className="flex items-center gap-1 rounded-full bg-accent px-2 py-1 text-[11px] font-bold text-white">
                  <Equalizer />
                </span>
              )}
            </div>

            {done ? (
              /* "noted" card */
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5">
                <div className="grid h-11 w-11 place-items-center rounded-full bg-[#34c759] text-white shadow-lg">
                  <Check size={24} strokeWidth={3} />
                </div>
                <span className="text-[13px] font-semibold text-label-2">ฟังแล้ว</span>
              </div>
            ) : (
              <div className="absolute inset-x-3 bottom-3 flex items-end justify-between gap-2">
                <div className="min-w-0 text-[12px] font-medium text-white/85">
                  {st === 'partial' && p ? fmtLeft(p.t, p.d) : p?.d ? fmtDur(p.d) : link.note ? (
                    <span className="flex items-center gap-1 text-[#ffd60a]">
                      <TriangleAlert size={12} /> {link.note}
                    </span>
                  ) : null}
                </div>
                <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-black shadow-md">
                  <Play size={16} fill="currentColor" className="ml-0.5" />
                </div>
              </div>
            )}

            {st === 'partial' && (
              <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25">
                <div className="h-full bg-accent" style={{ width: `${pct * 100}%` }} />
              </div>
            )}
          </div>
        </motion.button>

        <div className="mt-2.5 flex items-start gap-2 px-1">
          <div className="min-w-0 flex-1">
            <div className={`line-clamp-2 text-[15px] font-semibold leading-snug tracking-tight ${done ? 'text-label-2 line-through decoration-label-3' : ''}`}>
              {link.title}
            </div>
            {link.speaker && <div className="mt-0.5 line-clamp-1 text-[13px] text-label-2">{link.speaker}</div>}
          </div>
          <button
            aria-label="ตัวเลือก"
            onClick={() => {
              tap()
              onMore(link)
            }}
            className="-mr-1 grid h-8 w-8 shrink-0 place-items-center rounded-full text-label-2 active:bg-fill"
          >
            <MoreHorizontal size={18} />
          </button>
        </div>
      </div>
    </div>
  )
})

/**
 * One pack = one horizontally snapping carousel with a subtle cover-flow.
 * Cards are transformed directly from the scroll position (no React re-render).
 */
export function PackRow({
  collection,
  links,
  progress,
  playingId,
  isCurrent,
  onPlay,
  onMore,
  label,
}: {
  collection: Collection
  links: Link[]
  progress: Record<string, Progress>
  playingId?: string
  isCurrent: boolean
  onPlay: (l: Link) => void
  onMore: (l: Link) => void
  label?: string
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const nextUp = collection.links.find((l) => !progress[l.id]?.done)
  const doneCount = collection.links.filter((l) => progress[l.id]?.done).length
  const total = collection.links.length

  // cover-flow transform
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    let raf = 0
    const update = () => {
      raf = 0
      const cx = el.scrollLeft + el.clientWidth / 2
      el.querySelectorAll<HTMLElement>('[data-card]').forEach((card) => {
        const center = card.offsetLeft + card.offsetWidth / 2
        const o = Math.max(-2, Math.min(2, (center - cx) / card.offsetWidth))
        const a = Math.abs(o)
        const inner = card.firstElementChild as HTMLElement
        inner.style.transform = `perspective(900px) translateZ(${-a * 60}px) rotateY(${-o * 14}deg) scale(${1 - a * 0.06})`
        inner.style.opacity = String(1 - Math.min(a, 1.5) * 0.28)
      })
    }
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update)
    }
    update()
    el.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      el.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      cancelAnimationFrame(raf)
    }
  }, [links.length])

  // On first mount, center the "next up" (or playing) card.
  const centered = useRef(false)
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || centered.current) return
    const target = playingId && links.some((l) => l.id === playingId) ? playingId : nextUp?.id
    const card = target ? el.querySelector<HTMLElement>(`[data-link="${target}"]`) : null
    if (card) el.scrollLeft = card.offsetLeft + card.offsetWidth / 2 - el.clientWidth / 2
    centered.current = true
  }, [links, nextUp?.id, playingId])

  return (
    <section data-row={collection.id} className="relative snap-center snap-always py-4">
      <div data-row-inner className="origin-center will-change-transform" style={{ transition: 'transform .35s var(--ease-ios), opacity .35s' }}>
        <div className="mb-3 flex items-center gap-3 px-6">
          <ProgressRing value={total ? doneCount / total : 0} size={28} stroke={3.5} color={doneCount === total ? '#34c759' : 'var(--accent)'} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-[21px] font-bold tracking-tight">{label ?? collection.name}</h2>
              {isCurrent && <span className="rounded-full bg-accent/12 px-2 py-0.5 text-[11px] font-bold text-accent">กำลังฟัง</span>}
            </div>
            <div className="text-[13px] text-label-2 tabular-nums">
              ฟังแล้ว {doneCount}/{total}
              {doneCount === total ? ' · ครบแล้ว 🎉' : nextUp ? ` · ถัดไป #${nextUp.n}` : ''}
            </div>
          </div>
        </div>
        <div
          ref={scroller}
          className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain pb-2 pt-3"
          style={{ paddingInline: `calc((100vw - ${CARD_W}) / 2)`, scrollBehavior: 'smooth' }}
        >
          {links.map((l) => (
            <LinkCard
              key={l.id}
              link={l}
              p={progress[l.id]}
              isNext={l.id === nextUp?.id}
              isPlaying={l.id === playingId}
              isCurrentRow={isCurrent}
              onPlay={onPlay}
              onMore={onMore}
            />
          ))}
        </div>
      </div>
    </section>
  )
}
