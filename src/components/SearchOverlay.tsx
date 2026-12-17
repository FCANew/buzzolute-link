import { hideImg } from '../lib/format'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, Clock, Search, X } from 'lucide-react'
import { allCollections, setState, statusOf, useStore, type Link } from '../lib/store'
import { fmtLeft, norm, thumb } from '../lib/format'
import { pushBack, tap } from '../lib/native'

function Highlight({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>
  const i = text.toLowerCase().indexOf(q.toLowerCase())
  if (i < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, i)}
      <mark className="rounded bg-[#ffd60a]/60 px-0.5 text-inherit">{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  )
}

/** Spotlight-style full-screen search across Buzz Packs and CEP. */
export function SearchOverlay({ open, onClose, onPlay }: { open: boolean; onClose: () => void; onPlay: (l: Link) => void }) {
  const [q, setQ] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const cep = useStore((s) => s.cep)
  const custom = useStore((s) => s.custom)
  const progress = useStore((s) => s.progress)
  const recent = useStore((s) => s.recent)
  const filters = useStore((s) => s.filters)

  useEffect(() => (open ? pushBack(onClose) : undefined), [open, onClose])
  useEffect(() => {
    if (open) {
      setQ('')
      setTimeout(() => input.current?.focus(), 250)
    }
  }, [open])

  const results = useMemo(() => {
    const nq = norm(q)
    if (!nq) return []
    const terms = nq.split(' ')
    const out: { coll: string; items: Link[] }[] = []
    for (const c of allCollections({ cep, custom } as never)) {
      const items = c.links.filter((l) => {
        const tags = filters.filter((f) => f.linkIds.includes(l.id)).map((f) => f.name).join(' ')
        const hay = norm(`${l.title} ${l.speaker} ${c.name} ${tags}`)
        return terms.every((t) => hay.includes(t))
      })
      if (items.length) out.push({ coll: c.name, items })
    }
    return out
  }, [q, cep, custom, filters])

  const count = results.reduce((a, r) => a + r.items.length, 0)
  const commit = () => {
    const v = q.trim()
    if (v) setState((s) => ({ recent: [v, ...s.recent.filter((x) => x !== v)].slice(0, 8) }))
  }
  const suggestions = ['เชวง', 'Rally', 'Diamond', 'Nutrilite', 'ผู้นำ', 'Buzz Pride', 'eSpring']

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex flex-col bg-bg/95 backdrop-blur-2xl"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          <motion.div
            initial={{ y: -16, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -16, opacity: 0 }}
            transition={{ type: 'spring', damping: 30, stiffness: 400 }}
            className="flex items-center gap-3 px-4 pb-3"
            style={{ paddingTop: 'calc(var(--safe-top) + 12px)' }}
          >
            <div className="flex h-11 flex-1 items-center gap-2 rounded-2xl bg-fill px-3">
              <Search size={18} className="text-label-2" />
              <input
                ref={input}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (commit(), input.current?.blur())}
                placeholder="ค้นหาชื่อคลิป วิทยากร หรือ Pack"
                className="h-full min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-label-3"
              />
              {q && (
                <button aria-label="ล้าง" onClick={() => setQ('')} className="grid h-5 w-5 place-items-center rounded-full bg-label-3 text-bg">
                  <X size={13} strokeWidth={3} />
                </button>
              )}
            </div>
            <button onClick={onClose} className="text-[17px] font-medium text-accent-ink">
              ยกเลิก
            </button>
          </motion.div>

          <div className="no-scrollbar flex-1 overflow-y-auto px-4 pb-[calc(var(--safe-bottom)+24px)]">
            {!q && (
              <div className="pt-2">
                {recent.length > 0 && (
                  <>
                    <div className="mb-2 flex items-center justify-between">
                      <div className="text-[13px] font-semibold uppercase tracking-wide text-label-2">ค้นหาล่าสุด</div>
                      <button className="text-[13px] text-accent-ink" onClick={() => setState(() => ({ recent: [] }))}>
                        ล้าง
                      </button>
                    </div>
                    {recent.map((r) => (
                      <button key={r} onClick={() => setQ(r)} className="flex w-full items-center gap-3 border-b border-sep py-3 text-left text-[16px]">
                        <Clock size={16} className="text-label-2" /> {r}
                      </button>
                    ))}
                  </>
                )}
                <div className="mb-2 mt-6 text-[13px] font-semibold uppercase tracking-wide text-label-2">ลองค้นหา</div>
                <div className="flex flex-wrap gap-2">
                  {suggestions.map((s) => (
                    <button key={s} onClick={() => setQ(s)} className="rounded-full bg-fill px-3.5 py-2 text-[14px] font-medium">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {q && count === 0 && <div className="pt-20 text-center text-[15px] text-label-2">ไม่พบ “{q}”</div>}
            {q && count > 0 && <div className="pb-1 text-[13px] text-label-2">พบ {count} คลิป</div>}

            {results.map((g) => (
              <div key={g.coll} className="mt-4">
                <div className="sticky top-0 z-10 -mx-4 bg-bg/80 px-4 py-1.5 text-[13px] font-bold backdrop-blur">{g.coll}</div>
                {g.items.map((l, i) => {
                  const p = progress[l.id]
                  const st = statusOf(p)
                  return (
                    <motion.button
                      key={l.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: Math.min(i, 8) * 0.025 }}
                      onClick={() => {
                        tap()
                        commit()
                        onPlay(l)
                        onClose()
                      }}
                      className="flex w-full items-center gap-3 border-b border-sep py-2.5 text-left active:opacity-60"
                    >
                      <div className="relative h-[54px] w-[86px] shrink-0 overflow-hidden rounded-xl bg-fill">
                        <img onError={hideImg} src={thumb(l.videoId)} alt="" loading="lazy" className={`h-full w-full object-cover ${st === 'done' ? 'opacity-40 grayscale' : ''}`} />
                        {st === 'done' && (
                          <span className="absolute inset-0 grid place-items-center">
                            <span className="grid h-6 w-6 place-items-center rounded-full bg-ok text-white">
                              <Check size={14} strokeWidth={3} />
                            </span>
                          </span>
                        )}
                        {st === 'partial' && p && (
                          <span className="absolute inset-x-0 bottom-0 h-[3px] bg-black/30">
                            <span className="block h-full bg-accent" style={{ width: `${(p.t / (p.d || 1)) * 100}%` }} />
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="line-clamp-2 text-[15px] font-semibold leading-snug">
                          <span className="mr-1 text-label-2">#{l.n}</span>
                          <Highlight text={l.title} q={q.trim()} />
                        </div>
                        <div className="line-clamp-1 text-[13px] text-label-2">
                          {st === 'partial' && p ? <span className="text-accent-ink">{fmtLeft(p.t, p.d)} · </span> : null}
                          <Highlight text={l.speaker} q={q.trim()} />
                        </div>
                      </div>
                    </motion.button>
                  )
                })}
              </div>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
