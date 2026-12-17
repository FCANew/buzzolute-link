import { hideImg } from '../lib/format'
import { memo, useLayoutEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { Check, ChevronDown, Copy, MoreHorizontal, Play, RotateCcw, Sparkles, TriangleAlert } from 'lucide-react'
import { resumeAt, statusOf, type Collection, type Link, type Progress } from '../lib/store'
import { fmtDur, fmtLeft, fmtTime, thumb } from '../lib/format'
import { Equalizer } from './ui/Primitives'
import { tap } from '../lib/native'
import { formatPack } from '../lib/share'
import { copyOrFail } from './Sheets'

export const CARD_W = 'min(64vw, 270px)'

type CardProps = {
  link: Link
  p?: Progress
  isNext: boolean
  isPlaying: boolean
  isCurrentRow: boolean
  onPlay: (l: Link) => void
  onMore: (l: Link) => void
}

const LinkCard = memo(function LinkCard({ link, p, isNext, isPlaying, onPlay, onMore }: CardProps) {
  const st = statusOf(p)
  const done = st === 'done'
  const pct = p && p.d ? p.t / p.d : 0
  return (
    <div
      data-card
      data-link={link.id}
      className="relative shrink-0 snap-start"
      style={{ width: CARD_W }}
    >
      <div className="relative">
        <motion.button
          whileTap={{ scale: 0.97 }}
          onClick={() => {
            tap()
            onPlay(link)
          }}
          aria-label={`${done ? 'ฟังซ้ำ' : st === 'partial' ? 'ฟังต่อ' : 'เล่น'} #${link.n} ${link.title}`}
          className="relative block w-full rounded-[22px] text-left"
        >
          <div
            className={`relative aspect-[16/10] overflow-hidden rounded-[22px] bg-fill ${done ? '' : 'shadow-[var(--shadow)]'} ${isNext ? 'ring-[2.5px] ring-accent ring-offset-2 ring-offset-card' : ''}`}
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
              <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold tabular-nums ${done ? 'bg-fill-2 text-label-2' : 'glass text-label'}`}>
                #{link.n}
              </span>
              {isNext && !done && !isPlaying && (
                <span className="flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[12px] font-bold text-black shadow">
                  <Sparkles size={11} strokeWidth={2.6} className="text-accent-ink" />
                  ถัดไป
                </span>
              )}
              {isPlaying && (
                <span className="flex items-center gap-1 rounded-full bg-accent px-2 py-1 text-[12px] font-bold text-white">
                  <Equalizer />
                </span>
              )}
            </div>

            {done ? (
              /* "noted" card */
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5">
                <div className="grid h-11 w-11 place-items-center rounded-full bg-ok text-white shadow-lg">
                  <Check size={24} strokeWidth={3} />
                </div>
                <span className="text-[13px] font-semibold text-label-2">ฟังแล้ว</span>
                <span className="flex items-center gap-1 rounded-full bg-fill-2 px-2.5 py-0.5 text-[12px] font-semibold text-label">
                  {resumeAt(p) > 0 ? (
                    <>
                      <Play size={11} fill="currentColor" /> ฟังต่อ {fmtTime(p?.t ?? 0)}
                    </>
                  ) : (
                    <>
                      <RotateCcw size={11} strokeWidth={2.6} /> ฟังซ้ำ
                    </>
                  )}
                </span>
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
            aria-label={`ตัวเลือกของ ${link.title}`}
            onClick={() => {
              tap()
              onMore(link)
            }}
            className="-mr-2.5 -mt-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-label-2 active:bg-fill"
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
  listening,
  onPlay,
  onMore,
  label,
}: {
  collection: Collection
  links: Link[]
  progress: Record<string, Progress>
  playingId?: string
  isCurrent: boolean
  /** the clip being played / last listened is in this pack */
  listening: boolean
  onPlay: (l: Link) => void
  onMore: (l: Link) => void
  label?: string
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const nextUp = collection.links.find((l) => !progress[l.id]?.done)
  const doneCount = collection.links.filter((l) => progress[l.id]?.done).length
  const total = collection.links.length
  const finished = total > 0 && doneCount === total
  // finished packs fold to one line so the page stays short; tap to open
  const [open, setOpen] = useState(!finished || listening)

  // On first mount, bring the "next up" (or playing) card to the start of the row.
  const centered = useRef(false)
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el || centered.current) return
    const target = playingId && links.some((l) => l.id === playingId) ? playingId : nextUp?.id
    const card = target ? el.querySelector<HTMLElement>(`[data-link="${target}"]`) : null
    if (card) el.scrollLeft = card.offsetLeft - 20
    centered.current = true
  }, [links, nextUp?.id, playingId, open])

  return (
    <section data-row={collection.id} className="relative py-3">
      <div>
        <div className="mb-1 flex items-center gap-1 pl-5 pr-3">
          <button className="min-w-0 flex-1 text-left" aria-expanded={open} onClick={() => {
            tap()
            setOpen((o) => !o)
          }}>
            <div className="flex items-center gap-2">
              <h2 className={`truncate text-[21px] font-bold tracking-tight ${finished && !open ? 'text-label-2' : ''}`}>{label ?? collection.name}</h2>
              {listening && <span className="shrink-0 rounded-full bg-accent/12 px-2 py-0.5 text-[12px] font-bold text-accent-ink">กำลังฟัง</span>}
            </div>
            <div className="flex items-center gap-1 text-[13px] text-label-2 tabular-nums">
              {finished ? (
                <>
                  <Check size={14} strokeWidth={3} className="text-ok" /> ฟังครบ {total} คลิปแล้ว
                </>
              ) : (
                <>
                  ฟังแล้ว {doneCount} จาก {total}
                  {nextUp ? ` · ถัดไป #${nextUp.n}` : ''}
                </>
              )}
            </div>
          </button>
          <button
            aria-label={`คัดลอกลิงก์ทั้ง ${collection.name}`}
            onClick={() => copyOrFail(formatPack(collection), `คัดลอก ${total} ลิงก์ของ ${collection.name} แล้ว`)}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-label-2 active:bg-fill"
          >
            <Copy size={18} />
          </button>
          <button
            aria-label={open ? `พับ ${collection.name}` : `แสดง ${collection.name}`}
            aria-expanded={open}
            onClick={() => {
            tap()
            setOpen((o) => !o)
          }}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-label-2 active:bg-fill"
          >
            <ChevronDown size={20} className={`transition-transform duration-300 ${open ? '' : '-rotate-90'}`} />
          </button>
        </div>
        {open && (
          <div
            ref={scroller}
            className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain px-5 pb-2 pt-3"
            style={{ scrollPaddingInline: 20 }}
          >
            {links.map((l) => (
              <LinkCard
                key={l.id}
                link={l}
                p={progress[l.id]}
                isNext={isCurrent && l.id === nextUp?.id}
                isPlaying={l.id === playingId}
                isCurrentRow={isCurrent}
                onPlay={onPlay}
                onMore={onMore}
              />
            ))}
            <div aria-hidden className="w-2 shrink-0" />
          </div>
        )}
      </div>
    </section>
  )
}
