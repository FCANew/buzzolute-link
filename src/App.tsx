import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { Check, CalendarDays, FolderClosed, FolderPlus, History, ListTree, Pencil, Plus, RotateCcw, Search, Settings2, Sparkles } from 'lucide-react'
import { App as CapApp } from '@capacitor/app'
import {
  BUZZ, applyNativePosition, currentCollection, nextUpIn, resetCollections, statusOf, useStore, type Collection, type Link,
} from './lib/store'
import { initNativeBridge, play, usePlayer } from './lib/player'
import { BgAudio, isNative, popBack, tap } from './lib/native'
import { applyNow, checkUpdate, useOta } from './lib/ota'
import { log } from './lib/diag'
import { HeroCard } from './components/HeroCard'
import { HistorySheet } from './components/HistorySheet'
import { ConfirmSheet, Toaster, toast } from './components/ui/Motion'
import { PackRow } from './components/PackRow'
import { Player, MINI_H } from './components/Player'
import { SearchOverlay } from './components/SearchOverlay'
import { AddCepSheet, CardActions, FilterEditor, FolderSheet, SettingsSheet } from './components/Sheets'
import { FolderTabs } from './components/ui/FolderTabs'
import { IconButton } from './components/ui/Primitives'
import { Sheet } from './components/ui/Sheet'

/** 'buzz' | 'cep' | a custom folder id */
type Tab = string

export default function App() {
  const progress = useStore((s) => s.progress)
  const cep = useStore((s) => s.cep)
  const custom = useStore((s) => s.custom)
  const folders = useStore((s) => s.folders)
  const filters = useStore((s) => s.filters)
  const lastId = useStore((s) => s.lastId)
  const playingId = usePlayer((s) => s.id)

  const [tab, setTab] = useState<Tab>('buzz')
  const [filter, setFilter] = useState<string>('all')
  const [searchOpen, setSearchOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)
  const [jumpOpen, setJumpOpen] = useState(false)
  const [actionId, setActionId] = useState<string>()
  const [filterEdit, setFilterEdit] = useState<{ open: boolean; id?: string; seed?: string }>({ open: false })
  const [cepEdit, setCepEdit] = useState<{ open: boolean; link?: Link; folderId?: string }>({ open: false })
  const [folderEdit, setFolderEdit] = useState<{ open: boolean; id?: string }>({ open: false })
  const scroller = useRef<HTMLDivElement>(null)

  /* ---------- native wiring ---------- */
  useEffect(() => {
    // the exact spot the playback service saw last (e.g. app swiped away while playing)
    if (isNative)
      BgAudio.lastPosition()
        .then((r) => {
          log(`native last position ${r.id || '-'}@${Math.round(r.t)}s ${r.at ? new Date(r.at).toTimeString().slice(0, 8) : ''}`)
          applyNativePosition(r)
        })
        .catch(() => log('native last position: needs APK 1.8'))
    initNativeBridge()
    if (!isNative) return
    const h = CapApp.addListener('backButton', () => {
      if (!popBack()) CapApp.minimizeApp()
    })
    // look for a free patch update at launch and whenever the app comes back to the front
    const t = window.setTimeout(() => checkUpdate(), 4000)
    const r = CapApp.addListener('resume', () => checkUpdate())
    return () => {
      window.clearTimeout(t)
      h.then((x) => x.remove())
      r.then((x) => x.remove())
    }
  }, [])

  /* ---------- data for current tab/filter ---------- */
  const folder = folders.find((f) => f.id === tab)
  // a deleted folder falls back to Buzz Pack
  useEffect(() => {
    if (tab !== 'buzz' && tab !== 'cep' && !folder) setTab('buzz')
  }, [tab, folder])
  const collections: Collection[] = useMemo(
    () => (tab === 'buzz' ? BUZZ : tab === 'cep' ? [...cep].reverse() : custom.filter((c) => c.folderId === tab)),
    [tab, cep, custom],
  )
  const current = useMemo(
    () => currentCollection(collections, { progress, cep, custom, lastId } as never),
    [collections, progress, cep, custom, lastId],
  )
  const customFilter = filters.find((f) => f.id === filter)
  const rows = useMemo(() => {
    return collections
      .map((c) => {
        let links = c.links
        if (filter === 'partial' || filter === 'new' || filter === 'done') links = links.filter((l) => statusOf(progress[l.id]) === filter)
        else if (customFilter) links = links.filter((l) => customFilter.linkIds.includes(l.id))
        return { c, links }
      })
      .filter((r) => r.links.length > 0)
  }, [collections, filter, customFilter, progress])

  const fallback = nextUpIn(current ?? BUZZ[0], progress) ?? BUZZ[0].links[0]
  // the pack holding the clip that is playing (or was listened to last)
  const listeningId = playingId ?? (lastId && progress[lastId] && (progress[lastId].t > 3 || progress[lastId].done) ? lastId : undefined)
  const tabName = tab === 'buzz' ? 'Buzz Pack' : tab === 'cep' ? 'CEP' : (folder?.name ?? '')

  // center the current pack when the tab changes (and on first load)
  const scrollToRow = useCallback((id: string | undefined, smooth: boolean) => {
    const el = scroller.current
    const row = id ? el?.querySelector<HTMLElement>(`[data-row="${id}"]`) : null
    if (!el || !row) return
    // stop just under the folder tabs + chips, which stay stuck at the top while scrolling
    const sticky = el.querySelector<HTMLElement>('[data-sticky]')
    const bars = sticky ? parseFloat(getComputedStyle(sticky).top) + sticky.offsetHeight : 0
    const top = row.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - bars - 4
    el.scrollTo({ top, behavior: smooth ? 'smooth' : 'instant' })
  }, [])
  const didInit = useRef<Tab | null>(null)
  useLayoutEffect(() => {
    if (didInit.current === tab) return
    didInit.current = tab
    scroller.current?.scrollTo({ top: 0 })
  }, [tab, current, scrollToRow])

  const onPlay = useCallback((l: Link, fromStart?: boolean) => {
    play(l.id, { expand: true, fromStart })
  }, [])
  const onMore = useCallback((l: Link) => setActionId(l.id), [])

  const chips: { id: string; label: string; color?: string }[] = [
    { id: 'all', label: 'ทั้งหมด' },
    { id: 'partial', label: 'ฟังค้าง' },
    { id: 'new', label: 'ยังไม่ฟัง' },
    { id: 'done', label: 'ฟังแล้ว' },
    ...filters.map((f) => ({ id: f.id, label: f.name, color: f.color })),
  ]

  return (
    <MotionConfig reducedMotion="user">
    <div className="relative h-full overflow-hidden">
      <div
        ref={scroller}
        className="no-scrollbar h-full overflow-y-auto overscroll-y-contain"
      >
        {/* ---------- top bar: who am I + the two global actions ---------- */}
        <header className="sticky top-0 z-30 bg-bg px-4 pb-2" style={{ paddingTop: 'calc(var(--safe-top) + 8px)' }}>
          <div className="flex h-11 items-center gap-2">
            <img src="./logo.png" alt="" className="h-8 w-auto object-contain" />
            <h1 className="min-w-0 flex-1 truncate text-[22px] font-extrabold tracking-[-0.03em]">
              Buzzolute<span className="text-gradient">Link</span>
            </h1>
            <IconButton label="ค้นหา" onClick={() => setSearchOpen(true)}>
              <Search size={19} />
            </IconButton>
            <IconButton label="ประวัติการฟัง" onClick={() => setHistoryOpen(true)}>
              <History size={19} />
            </IconButton>
            <IconButton label="ตั้งค่า" onClick={() => setSettingsOpen(true)}>
              <Settings2 size={19} />
            </IconButton>
          </div>
        </header>

        {/* ---------- primary action: continue where I left off ---------- */}
        <section className="pb-5 pt-2" aria-label="ฟังต่อ">
          <HeroCard fallback={fallback} onPlay={(l) => onPlay(l)} />
        </section>

        {/* ---------- folder tabs + panel ---------- */}
        <div>
          {/* folders + filters stay reachable while scrolling through packs */}
          <div data-sticky className="sticky z-20 bg-bg" style={{ top: 'calc(var(--safe-top) + 60px)' }}>
            <div className="px-4">
            <FolderTabs<Tab>
              tabs={[
                { id: 'buzz', label: 'Buzz Pack', icon: <FolderClosed size={18} /> },
                { id: 'cep', label: 'CEP', icon: <CalendarDays size={18} /> },
                ...folders.map((f) => ({
                  id: f.id,
                  label: f.name,
                  icon: <FolderClosed size={18} style={{ color: f.color }} />,
                })),
              ]}
              value={tab}
              onChange={(t) => {
                setTab(t)
                setFilter('all')
              }}
              trailing={
                <motion.button
                  whileTap={{ scale: 0.9 }}
                  aria-label="สร้างโฟลเดอร์"
                  onClick={() => {
                    tap()
                    setFolderEdit({ open: true })
                  }}
                  className="grid h-9 w-9 place-items-center rounded-full bg-fill text-label-2"
                >
                  <FolderPlus size={18} />
                </motion.button>
              }
            />
            </div>
            {/* filter chips sit on the open folder's panel */}
            <div className="flex items-center rounded-t-[26px] bg-card pb-2 pt-4">
            <div className="no-scrollbar flex min-w-0 flex-1 gap-2 overflow-x-auto pl-4 pr-2 [mask-image:linear-gradient(to_right,black_calc(100%-24px),transparent)]">
              {chips.map((c) => {
                const active = filter === c.id
                const custom = !!c.color
                return (
                  <motion.button
                    key={c.id}
                    aria-pressed={active}
                    whileTap={{ scale: 0.94 }}
                    onClick={() => {
                      tap()
                      if (active && custom) setFilterEdit({ open: true, id: c.id })
                      else setFilter(c.id)
                    }}
                    className={`relative flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[14px] font-semibold ${active ? 'text-bg' : 'bg-fill text-label'}`}
                  >
                    {active && (
                      <motion.span
                        layoutId="chip"
                        className="absolute inset-0 rounded-full"
                        style={{ background: c.color ?? 'var(--label)' }}
                        transition={{ type: 'spring', stiffness: 500, damping: 38 }}
                      />
                    )}
                    {custom && !active && <span className="relative h-2.5 w-2.5 rounded-full" style={{ background: c.color }} />}
                    <span className={`relative ${active && custom ? 'text-white' : ''}`}>{c.label}</span>
                    {active && custom && <Pencil size={13} className="relative text-white/85" />}
                  </motion.button>
                )
              })}
              <div aria-hidden className="w-3 shrink-0" />
            </div>
              <motion.button
                whileTap={{ scale: 0.9 }}
                aria-label="สร้างตัวกรอง"
                onClick={() => {
                  tap()
                  setFilterEdit({ open: true })
                }}
                className="mr-4 grid h-9 w-9 shrink-0 place-items-center rounded-full border border-dashed border-label-2 text-label-2"
              >
                <Plus size={17} />
              </motion.button>
            </div>
          </div>
          <div className="min-h-screen bg-card pt-1">

            {tab === 'cep' && (
              <div className="mx-4 mt-4 flex items-center gap-3 rounded-[20px] bg-gradient-to-br from-[#ff9f0a]/15 via-[#ff375f]/10 to-[#bf5af2]/15 p-4">
                <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-[#ff9f0a] via-[#ff375f] to-[#bf5af2] text-white">
                  <Sparkles size={20} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[15px] font-semibold">ลิงก์พิเศษประจำเดือน</div>
                  <div className="text-[12px] leading-snug text-label-2">วางลิงก์เดียวหรือข้อความจากแชททั้งชุดก็ได้</div>
                </div>
                <motion.button
                  whileTap={{ scale: 0.92 }}
                  onClick={() => {
                    tap()
                    setCepEdit({ open: true })
                  }}
                  className="flex h-10 items-center gap-1 rounded-full bg-label px-4 text-[14px] font-semibold text-bg"
                >
                  <Plus size={16} strokeWidth={2.6} /> เพิ่ม
                </motion.button>
              </div>
            )}

            {folder && (
              <div className="mx-4 mt-4 flex items-center gap-3 rounded-[20px] p-4" style={{ background: `color-mix(in srgb, ${folder.color} 13%, transparent)` }}>
                <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-white" style={{ background: folder.color }}>
                  <FolderClosed size={20} />
                </div>
                <button className="min-w-0 flex-1 text-left" onClick={() => setFolderEdit({ open: true, id: folder.id })}>
                  <div className="flex items-center gap-1.5 truncate text-[15px] font-semibold">
                    {folder.name} <Pencil size={13} className="shrink-0 text-label-2" />
                  </div>
                  <div className="text-[12px] leading-snug text-label-2">
                    {collections.length} ชุด · {collections.reduce((a, c) => a + c.links.length, 0)} ลิงก์
                  </div>
                </button>
                <motion.button
                  whileTap={{ scale: 0.92 }}
                  onClick={() => {
                    tap()
                    setCepEdit({ open: true, folderId: folder.id })
                  }}
                  className="flex h-10 items-center gap-1 rounded-full bg-label px-4 text-[14px] font-semibold text-bg"
                >
                  <Plus size={16} strokeWidth={2.6} /> เพิ่ม
                </motion.button>
              </div>
            )}

            <FolderSummary collections={collections} progress={progress} onReset={() => setResetOpen(true)} onJump={rows.length > 3 ? () => setJumpOpen(true) : undefined} />

            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={tab + filter}
                initial={{ opacity: 0, x: tab === 'cep' ? 30 : -30 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0 }}
                transition={{ type: 'spring', damping: 30, stiffness: 300 }}
                className="pt-2"
              >
                {rows.map(({ c, links }) => (
                  <PackRow
                    key={c.id}
                    collection={c}
                    links={links}
                    progress={progress}
                    playingId={playingId}
                    isCurrent={c === current && filter === 'all'}
                    listening={!!listeningId && c.links.some((l) => l.id === listeningId)}
                    onPlay={onPlay}
                    onMore={onMore}
                  />
                ))}
                {rows.length === 0 && (
                  <EmptyState tab={tab} filter={filter} onAdd={() => setCepEdit({ open: true, folderId: folder?.id })} onEditFilter={() => setFilterEdit({ open: true, id: filter })} />
                )}
              </motion.div>
            </AnimatePresence>
            <div style={{ height: `calc(var(--safe-bottom) + ${MINI_H + 40}px)` }} />
          </div>
        </div>
      </div>

      <OtaBanner />

      <Player />

      <SearchOverlay open={searchOpen} onClose={() => setSearchOpen(false)} onPlay={(l) => onPlay(l)} />
      <CardActions
        linkId={actionId}
        onClose={() => setActionId(undefined)}
        onPlay={onPlay}
        onEdit={(l) => setCepEdit({ open: true, link: l })}
        onNewFilter={(id) => setFilterEdit({ open: true, seed: id })}
      />
      <FilterEditor
        open={filterEdit.open}
        filter={filters.find((f) => f.id === filterEdit.id)}
        seedLinkId={filterEdit.seed}
        onClose={() => setFilterEdit({ open: false })}
        onSaved={(id) => setFilter(id)}
      />
      <AddCepSheet
        open={cepEdit.open}
        editing={cepEdit.link}
        folderId={cepEdit.folderId}
        onClose={() => setCepEdit({ open: false })}
        onAdded={(target) => {
          setTab(target)
          setFilter('all')
        }}
      />
      <FolderSheet
        open={folderEdit.open}
        folder={folders.find((f) => f.id === folderEdit.id)}
        onClose={() => setFolderEdit({ open: false })}
        onSaved={(id) => {
          setTab(id ?? 'buzz')
          setFilter('all')
        }}
      />
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <HistorySheet open={historyOpen} onClose={() => setHistoryOpen(false)} onPlay={(l) => onPlay(l)} />
      <ConfirmSheet
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        icon={<RotateCcw size={26} />}
        title={`รีเซ็ต ${tabName} ทั้งหมด?`}
        message={`ทุกคลิปใน ${tabName} จะกลับเป็น “ยังไม่ฟัง” และนาทีที่ฟังค้างจะเริ่มใหม่ ประวัติการฟังยังอยู่ และโฟลเดอร์อื่นไม่ได้รับผลกระทบ`}
        action="รีเซ็ตทั้งหมด"
        onConfirm={() => {
          const undo = resetCollections(collections)
          toast(`รีเซ็ต ${tabName} แล้ว`, undo)
        }}
      />
      <Sheet open={jumpOpen} onClose={() => setJumpOpen(false)} title={`ไปที่ Pack · ${tabName}`}>
        <div className="mt-1 overflow-hidden rounded-2xl bg-fill/60">
          {rows.map(({ c }) => {
            const done = c.links.filter((l) => progress[l.id]?.done).length
            const all = done === c.links.length
            return (
              <button
                key={c.id}
                onClick={() => {
                  tap()
                  setJumpOpen(false)
                  setTimeout(() => scrollToRow(c.id, true), 250)
                }}
                className="flex min-h-[52px] w-full items-center gap-3 border-b border-sep px-4 py-2.5 text-left last:border-0 active:bg-fill"
              >
                <span className="min-w-0 flex-1 truncate text-[16px] font-semibold">{c.name}</span>
                {c === current && <span className="rounded-full bg-accent/12 px-2 py-0.5 text-[12px] font-bold text-accent-ink">ถัดไป</span>}
                <span className="flex items-center gap-1 text-[13px] tabular-nums text-label-2">
                  {all && <Check size={14} strokeWidth={3} className="text-ok" />}
                  {done}/{c.links.length}
                </span>
              </button>
            )
          })}
        </div>
      </Sheet>
      <Toaster />
    </div>
    </MotionConfig>
  )
}

function EmptyState({ tab, filter, onAdd, onEditFilter }: { tab: Tab; filter: string; onAdd: () => void; onEditFilter: () => void }) {
  const isCustom = !['all', 'partial', 'new', 'done'].includes(filter)
  const text =
    tab === 'cep' && filter === 'all'
      ? { h: 'ยังไม่มีลิงก์ CEP', p: 'กด “เพิ่ม” เพื่อใส่ลิงก์พิเศษประจำเดือน ระบบจะจัดเป็นชุดให้เหมือน Buzz Pack' }
      : tab !== 'buzz' && filter === 'all'
        ? { h: 'โฟลเดอร์นี้ยังว่าง', p: 'กด “เพิ่ม” เพื่อใส่ลิงก์ หรือคัดลอกคลิปจาก Pack อื่นผ่านปุ่ม ••• บนการ์ด' }
      : isCustom
        ? { h: 'ตัวกรองนี้ยังว่าง', p: 'เพิ่มคลิปได้จากปุ่ม ••• บนการ์ด หรือแก้ไขตัวกรอง' }
        : { h: 'ไม่มีคลิปในหมวดนี้', p: filter === 'partial' ? 'ยังไม่มีคลิปที่ฟังค้างไว้' : filter === 'done' ? 'ยังไม่มีคลิปที่ฟังจบ' : 'ฟังครบทุกคลิปแล้ว 🎉' }
  return (
    <div className="flex flex-col items-center px-10 py-16 text-center">
      <div className="mb-4 grid h-16 w-16 place-items-center rounded-[22px] bg-fill">
        {tab === 'cep' ? <CalendarDays size={28} className="text-label-2" /> : <FolderClosed size={28} className="text-label-2" />}
      </div>
      <div className="text-[19px] font-bold tracking-tight">{text.h}</div>
      <div className="mt-1 text-[14px] leading-relaxed text-label-2">{text.p}</div>
      {tab !== 'buzz' && filter === 'all' && (
        <button onClick={onAdd} className="mt-5 rounded-full bg-accent-strong px-5 py-2.5 text-[15px] font-semibold text-white">
          เพิ่มลิงก์แรก
        </button>
      )}
      {isCustom && (
        <button onClick={onEditFilter} className="mt-5 rounded-full bg-fill px-5 py-2.5 text-[15px] font-semibold">
          แก้ไขตัวกรอง
        </button>
      )}
    </div>
  )
}

/** "Update ready" banner – its own component so the whole page doesn't re-render with the player. */
function OtaBanner() {
  const ota = useOta()
  const expanded = usePlayer((s) => s.expanded)
  const [otaHidden, setOtaHidden] = useState(false)
  return (
    <AnimatePresence>
        {ota.s === 'ready' && !otaHidden && !expanded && (
          <motion.div
            initial={{ y: -80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -80, opacity: 0 }}
            transition={{ type: 'spring', damping: 28, stiffness: 320 }}
            className="glass hairline fixed inset-x-3 z-[45] flex items-center gap-3 rounded-[20px] p-3 shadow-xl"
            style={{ top: 'calc(var(--safe-top) + 8px)' }}
          >
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent text-white">
              <Sparkles size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-semibold">อัปเดต {ota.version} พร้อมแล้ว</div>
              <div className="truncate text-[12px] text-label-2">{ota.notes || 'จะใช้อัตโนมัติเมื่อเปิดแอปครั้งหน้า'}</div>
            </div>
            <button onClick={() => setOtaHidden(true)} className="px-2 text-[13px] font-medium text-label-2">
              ทีหลัง
            </button>
            <button
              onClick={() => {
                tap('medium')
                applyNow()
              }}
              className="rounded-full bg-label px-3.5 py-2 text-[13px] font-semibold text-bg"
            >
              อัปเดตเลย
            </button>
          </motion.div>
        )}
      </AnimatePresence>
  )
}

/** "12/119 listened" for the open folder, with its reset action. */
function FolderSummary({ collections, progress, onReset, onJump }: { collections: Collection[]; progress: Record<string, { done: boolean; t: number }>; onReset: () => void; onJump?: () => void }) {
  const links = collections.flatMap((c) => c.links)
  if (links.length === 0) return null
  const done = links.filter((l) => progress[l.id]?.done).length
  const partial = links.filter((l) => !progress[l.id]?.done && (progress[l.id]?.t ?? 0) > 0).length
  const touched = done + partial > 0
  return (
    <div className="mx-5 mt-3 flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1.5 text-[13px] tabular-nums text-label-2">
          <span className="text-[15px] font-semibold text-label">ฟังแล้ว {done}</span>จาก {links.length} คลิป
          {partial > 0 && <span>· ค้าง {partial}</span>}
        </div>
        <div className="mt-1.5 h-[4px] overflow-hidden rounded-full bg-fill-2">
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-[#ff9f0a] via-accent to-[#bf5af2]"
            initial={false}
            animate={{ width: `${(done / links.length) * 100}%` }}
            transition={{ type: 'spring', stiffness: 120, damping: 24 }}
          />
        </div>
      </div>
      {onJump && (
        <motion.button
          whileTap={{ scale: 0.92 }}
          onClick={() => {
            tap()
            onJump()
          }}
          className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-fill px-3.5 text-[13px] font-semibold text-label"
        >
          <ListTree size={14} /> ไปที่ Pack
        </motion.button>
      )}
      <motion.button
        whileTap={{ scale: 0.92 }}
        disabled={!touched}
        onClick={() => {
          tap()
          onReset()
        }}
        aria-label="รีเซ็ตโฟลเดอร์นี้"
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-fill text-label-2 disabled:opacity-40"
      >
        <RotateCcw size={14} />
      </motion.button>
    </div>
  )
}
