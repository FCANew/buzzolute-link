import { hideImg } from '../lib/format'
import { motion } from 'motion/react'
import { Pause, Play } from 'lucide-react'
import { findLink, resumeAt, useStore, type Link } from '../lib/store'
import { fmtLeft, thumb } from '../lib/format'
import { usePlayer, toggle } from '../lib/player'
import { tap } from '../lib/native'
import { Equalizer } from './ui/Primitives'

/** "ล่าสุดที่ฟัง" — the big resume card at the top (from the sketch). */
export function HeroCard({ fallback, onPlay }: { fallback?: Link; onPlay: (l: Link) => void }) {
  const lastId = useStore((s) => s.lastId)
  const progress = useStore((s) => s.progress)
  const playerId = usePlayer((s) => s.id)
  const playing = usePlayer((s) => s.playing)
  const liveT = usePlayer((s) => s.t)
  const liveD = usePlayer((s) => s.d)

  const found = findLink(playerId ?? lastId)
  const link = found?.link ?? fallback
  if (!link) return null
  const coll = found?.collection
  const isLive = playerId === link.id
  const p = progress[link.id]
  const t = isLive ? liveT : (p?.t ?? 0)
  const d = isLive ? liveD : (p?.d ?? 0)
  const pct = d ? Math.min(1, t / d) : 0
  const label = !found ? 'เริ่มฟังเลย' : isLive && playing ? 'กำลังเล่น' : p?.done && !resumeAt(p) ? 'ฟังจบแล้ว' : 'ฟังต่อจากเดิม'

  return (
    <motion.div
      layout
      whileTap={{ scale: 0.985 }}
      onClick={() => {
        tap()
        if (isLive) toggle()
        else onPlay(link)
      }}
      className="relative mx-4 overflow-hidden rounded-[28px] bg-black text-white shadow-[0_20px_50px_-20px_rgba(0,0,0,0.5)] dark:ring-1 dark:ring-white/12"
    >
      <img onError={hideImg} src={thumb(link.videoId, 'hq')} alt="" className="absolute inset-0 h-full w-full scale-125 object-cover opacity-80 blur-2xl" />
      <div className="absolute inset-0 bg-gradient-to-br from-black/30 via-black/20 to-black/60" />
      <div className="relative flex gap-4 p-4">
        <div className="relative aspect-square w-[92px] shrink-0 overflow-hidden rounded-[18px] shadow-xl">
          <img onError={hideImg} src={thumb(link.videoId, 'mq')} alt="" className="h-full w-full object-cover" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-white/70">
            {isLive && playing && <Equalizer className="text-[#ff9f0a]" />}
            {label}
            {coll && <span className="truncate font-medium normal-case text-white/55">· {coll.name} #{link.n}</span>}
          </div>
          <div className="mt-1 line-clamp-2 text-[17px] font-semibold leading-snug tracking-tight">{link.title}</div>
          {link.speaker && <div className="mt-0.5 line-clamp-1 text-[13px] text-white/70">{link.speaker}</div>}
        </div>
      </div>
      <div className="relative flex items-center gap-3 px-4 pb-4">
        <div className="h-[5px] flex-1 overflow-hidden rounded-full bg-white/20">
          <motion.div className="h-full rounded-full bg-white" animate={{ width: `${pct * 100}%` }} transition={{ ease: 'linear' }} />
        </div>
        <div className="min-w-[72px] text-right text-[12px] font-medium tabular-nums text-white/75">{d ? fmtLeft(t, d) : '—'}</div>
        <div className="grid h-11 w-11 place-items-center rounded-full bg-white text-black">
          {isLive && playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" className="ml-0.5" />}
        </div>
      </div>
    </motion.div>
  )
}
