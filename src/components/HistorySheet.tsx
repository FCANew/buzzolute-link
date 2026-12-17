import { motion, useMotionValue, useTransform } from 'motion/react'
import { useMemo, useState } from 'react'
import { History, Play, Trash2 } from 'lucide-react'
import { clearHistory, deleteSession, findLink, getState, setState, useStore, type Link, type Session } from '../lib/store'
import { fmtTime, hideImg, thumb } from '../lib/format'
import { tap } from '../lib/native'
import { Sheet } from './ui/Sheet'
import { BlurFade, ConfirmSheet, NumberTicker, toast } from './ui/Motion'

const DAY = 86400000
const startOfDay = (t: number) => {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}
function dayLabel(t: number) {
  const today = startOfDay(Date.now())
  const d = startOfDay(t)
  if (d === today) return 'วันนี้'
  if (d === today - DAY) return 'เมื่อวาน'
  return new Date(t).toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'short' })
}
const clock = (t: number) => new Date(t).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
function mins(secs: number) {
  const m = Math.round(secs / 60)
  if (m < 1) return 'ไม่ถึง 1 นาที'
  if (m >= 60) return `${Math.floor(m / 60)} ชม. ${m % 60} นาที`
  return `${m} นาที`
}

const MIN_ROW_SECS = 30

export function HistorySheet({ open, onClose, onPlay }: { open: boolean; onClose: () => void; onPlay: (l: Link) => void }) {
  const history = useStore((s) => s.history) ?? []
  const progress = useStore((s) => s.progress)
  const [confirm, setConfirm] = useState(false)

  const { groups, today, week, total } = useMemo(() => {
    const now = Date.now()
    const t0 = startOfDay(now)
    let today = 0
    let week = 0
    let total = 0
    const map = new Map<string, Session[]>()
    for (const s of history) {
      total += s.secs
      if (s.end >= t0) today += s.secs
      if (s.end >= t0 - 6 * DAY) week += s.secs
      // a quick tap-and-close is not a listening session worth a row (minutes still count above)
      if (s.secs < MIN_ROW_SECS) continue
      const k = dayLabel(s.end)
      if (!map.has(k)) map.set(k, [])
      map.get(k)!.push(s)
    }
    return { groups: [...map.entries()], today, week, total }
  }, [history])

  let idx = 0
  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        full
        title="ประวัติการฟัง"
        right={
          history.length > 0 && (
            <button onClick={() => setConfirm(true)} className="rounded-full px-3 py-1.5 text-[15px] font-medium text-danger active:bg-fill">
              ล้าง
            </button>
          )
        }
      >
        {/* summary */}
        <div className="mt-1 grid grid-cols-3 gap-2.5">
          {[
            { v: Math.round(today / 60), l: 'นาที · วันนี้' },
            { v: Math.round(week / 60), l: 'นาที · 7 วัน' },
            { v: total >= 3600 ? Math.round(total / 3600) : Math.round(total / 60), l: total >= 3600 ? 'ชั่วโมงทั้งหมด' : 'นาทีทั้งหมด' },
          ].map((x, i) => (
            <BlurFade key={x.l} i={i} className="rounded-2xl bg-fill/70 px-3 py-3.5">
              <NumberTicker value={x.v} className="text-[26px] font-bold leading-none tracking-tight" />
              <div className="mt-1.5 text-[12px] text-label-2">{x.l}</div>
            </BlurFade>
          ))}
        </div>

        {groups.length === 0 ? (
          <BlurFade i={3} className="flex flex-col items-center px-6 py-16 text-center">
            <div className="mb-4 grid h-16 w-16 place-items-center rounded-[22px] bg-fill">
              <History size={28} className="text-label-2" />
            </div>
            <div className="text-[18px] font-bold tracking-tight">ยังไม่มีประวัติ</div>
            <div className="mt-1 text-[14px] leading-relaxed text-label-2">เริ่มฟังคลิปไหนก็ได้ ระบบจะจดว่าฟังวันไหน นาทีที่เท่าไหร่ไว้ให้ที่นี่</div>
          </BlurFade>
        ) : (
          groups.map(([day, items]) => (
            <section key={day} className="mt-6">
              <BlurFade i={idx++}>
                <div className="mb-2 flex items-baseline justify-between px-1">
                  <h3 className="text-[15px] font-semibold">{day}</h3>
                  <span className="text-[12px] tabular-nums text-label-2">{mins(items.reduce((a, s) => a + s.secs, 0))}</span>
                </div>
              </BlurFade>
              <div className="overflow-hidden rounded-2xl bg-fill/50">
                {items.map((s) => (
                  <BlurFade key={s.id} i={idx++}>
                    <HistoryRow
                      s={s}
                      pos={progress[s.linkId]}
                      onPlay={(l) => {
                        onClose()
                        onPlay(l)
                      }}
                    />
                  </BlurFade>
                ))}
              </div>
            </section>
          ))
        )}
        <div className="mt-6 text-center text-[12px] text-label-2">ปัดรายการไปทางซ้ายเพื่อลบ</div>
      </Sheet>

      <ConfirmSheet
        open={confirm}
        onClose={() => setConfirm(false)}
        icon={<Trash2 size={26} />}
        title="ล้างประวัติการฟัง?"
        message="ลบเฉพาะรายการประวัติ นาทีที่ฟังค้างไว้ของแต่ละคลิปยังอยู่ครบ"
        action="ล้างประวัติ"
        onConfirm={() => {
          const undo = clearHistory()
          toast('ล้างประวัติแล้ว', undo)
        }}
      />
    </>
  )
}

function HistoryRow({ s, pos, onPlay }: { s: Session; pos?: { t: number; d: number; done: boolean }; onPlay: (l: Link) => void }) {
  const f = findLink(s.linkId)
  const x = useMotionValue(0)
  const bin = useTransform(x, [-110, -30, 0], [1, 0.4, 0])
  if (!f) return null
  const { link, collection } = f
  const pct = pos?.done ? 1 : pos?.d ? pos.t / pos.d : 0

  const remove = () => {
    const before = getState().history
    deleteSession(s.id)
    toast('ลบรายการแล้ว', () => setState(() => ({ history: before })))
  }

  return (
    <div className="relative border-b border-sep last:border-0">
      <motion.div style={{ opacity: bin }} className="absolute inset-y-0 right-0 flex w-28 items-center justify-end bg-danger-fill pr-6 text-white">
        <Trash2 size={20} />
      </motion.div>
      <motion.button
        style={{ x }}
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={{ left: 0.55, right: 0 }}
        onDragEnd={(_, i) => {
          if (i.offset.x < -100) {
            tap('medium')
            remove()
          }
        }}
        whileTap={{ scale: 0.985 }}
        onTap={() => {
          tap()
          onPlay(link)
        }}
        className="relative flex w-full items-center gap-3 bg-elev px-3 py-3 text-left"
      >
        <div className="relative h-[46px] w-[80px] shrink-0 overflow-hidden rounded-[10px] bg-fill">
          <img onError={hideImg} src={thumb(link.videoId)} alt="" loading="lazy" className="h-full w-full object-cover" />
          <div className="absolute inset-0 grid place-items-center bg-black/20 opacity-0 transition-opacity [button:active_&]:opacity-100">
            <Play size={16} fill="white" className="text-white" />
          </div>
          {pct > 0 && (
            <div className="absolute inset-x-0 bottom-0 h-[3px] bg-black/30">
              <div className={`h-full ${pos?.done ? 'bg-ok' : 'bg-accent'}`} style={{ width: `${pct * 100}%` }} />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold tracking-tight">{link.title}</div>
          <div className="truncate text-[12px] text-label-2">
            {collection.name} · #{link.n}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[12px] tabular-nums">
            <span className="font-semibold text-accent-ink">ฟัง {mins(s.secs)}</span>
            <span className="text-label-2">·</span>
            <span className="text-label-2">
              นาทีที่ {fmtTime(s.from)} → {fmtTime(s.to)}
            </span>
          </div>
        </div>
        <div className="shrink-0 self-start pt-0.5 text-[12px] tabular-nums text-label-2">{clock(s.end)}</div>
      </motion.button>
    </div>
  )
}
