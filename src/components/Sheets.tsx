import { hideImg } from '../lib/format'
import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'motion/react'
import {
  Check, CheckCircle2, FolderPlus, FolderClosed, Plus, ClipboardPaste, Download, ExternalLink, Pencil, Play, RotateCcw, Search, Tag, Trash2, Upload, Battery, Eraser, Wrench, ChevronRight, Copy, Link2,
} from 'lucide-react'
import { Clipboard } from '@capacitor/clipboard'
import {
  BUZZ, addCepLinks, clearAppCache, addFolder, addFolderLinks, deleteFolder, folderPacks, updateFolder, type Folder, deleteCepLink, deleteFilter, findLink, resumeAt, getState, monthKey, monthLabel, replaceState, resetProgress, setDone,
  setState, statusOf, toggleInFilter, uid, updateCepLink, upsertFilter, useStore, type Filter, type Link,
} from '../lib/store'
import { fmtTime, norm, thumb } from '../lib/format'
import { parseBulk, parseVideoId, splitTitle } from '../lib/parse'
import { BgAudio, isNative, openExternal, tap } from '../lib/native'
import { WEB_VERSION, applyNow, checkUpdate, useOta } from '../lib/ota'
import { COLORS, Row, Section, Toggle } from './ui/Primitives'
import { Sheet } from './ui/Sheet'
import { ConfirmSheet, toast } from './ui/Motion'
import { clearLog, getLog } from '../lib/diag'
import { copyText as copyClip, formatLink, formatPack } from '../lib/share'

async function readClipboard() {
  try {
    if (isNative) return (await Clipboard.read()).value ?? ''
    return await navigator.clipboard.readText()
  } catch {
    return ''
  }
}

/* ================================================================== */
/* Card action sheet                                                   */
/* ================================================================== */
export function CardActions({ linkId, onClose, onPlay, onEdit, onNewFilter }: {
  linkId?: string
  onClose: () => void
  onPlay: (l: Link, fromStart?: boolean) => void
  onEdit: (l: Link) => void
  onNewFilter: (linkId: string) => void
}) {
  const progress = useStore((s) => s.progress)
  const filters = useStore((s) => s.filters)
  useStore((s) => s.cep)
  useStore((s) => s.custom)
  const folders = useStore((s) => s.folders)
  const found = findLink(linkId)
  const l = found?.link
  const st = statusOf(l ? progress[l.id] : undefined)
  return (
    <Sheet open={!!found} onClose={onClose}>
      {found && l && (
        <>
          <div className="flex gap-3 pt-3">
            <img onError={hideImg} src={thumb(l.videoId)} alt="" className="h-[62px] w-[100px] rounded-xl object-cover" />
            <div className="min-w-0">
              <div className="text-[12px] font-medium text-label-2">{found.collection.name} · #{l.n}</div>
              <div className="line-clamp-2 text-[16px] font-semibold leading-snug">{l.title}</div>
              <div className="line-clamp-1 text-[13px] text-label-2">{l.speaker}</div>
            </div>
          </div>

          <Section>
            <Row onClick={() => (onPlay(l), onClose())}>
              <Play size={20} /> {resumeAt(progress[l.id]) > 0 ? `ฟังต่อจาก ${fmtTime(progress[l.id]?.t ?? 0)}` : st === 'done' ? 'ฟังซ้ำ' : 'เล่น'}
            </Row>
            {resumeAt(progress[l.id]) > 0 && (
              <Row onClick={() => (onPlay(l, true), onClose())}>
                <RotateCcw size={20} /> เล่นตั้งแต่ต้น
              </Row>
            )}
            <Row onClick={() => (setDone(l.id, st !== 'done'), onClose())}>
              <CheckCircle2 size={20} /> {st === 'done' ? 'ทำเครื่องหมายว่ายังไม่ฟัง' : 'ทำเครื่องหมายว่าฟังแล้ว'}
            </Row>
            {resumeAt(progress[l.id]) > 0 && (
              <Row onClick={() => (resetProgress(l.id), onClose())}>
                <RotateCcw size={20} /> ล้างเวลาที่ฟังค้าง
              </Row>
            )}
            <Row onClick={() => openExternal(l.url)}>
              <ExternalLink size={20} /> เปิดใน YouTube
            </Row>
          </Section>

          <Section title="คัดลอกลิงก์">
            <Row
              onClick={async () => {
                await copyOrFail(formatLink(l), 'คัดลอกชื่อคลิปและลิงก์แล้ว')
                onClose()
              }}
            >
              <Link2 size={20} />
              <span className="min-w-0 flex-1">
                คัดลอกลิงก์คลิปนี้
                <span className="block truncate text-[13px] text-label-2">ชื่อคลิป + ลิงก์</span>
              </span>
            </Row>
            <Row
              onClick={async () => {
                await copyOrFail(formatPack(found.collection), `คัดลอก ${found.collection.links.length} ลิงก์ของ ${found.collection.name} แล้ว`)
                onClose()
              }}
            >
              <Copy size={20} />
              <span className="min-w-0 flex-1">
                คัดลอกทั้ง {found.collection.name}
                <span className="block truncate text-[13px] text-label-2">หัวข้อ Pack + {found.collection.links.length} คลิป พร้อมลิงก์</span>
              </span>
            </Row>
          </Section>

          <Section title="เพิ่มลงตัวกรอง">
            {filters.map((f) => {
              const on = f.linkIds.includes(l.id)
              return (
                <Row key={f.id} onClick={() => toggleInFilter(f.id, l.id)}>
                  <span className="h-3 w-3 rounded-full" style={{ background: f.color }} />
                  <span className="flex-1">{f.name}</span>
                  {on && <Check size={20} className="text-accent-ink" />}
                </Row>
              )
            })}
            <Row onClick={() => (onClose(), onNewFilter(l.id))}>
              <Tag size={20} className="text-accent-ink" /> <span className="text-accent-ink">สร้างตัวกรองใหม่…</span>
            </Row>
          </Section>

          {folders.filter((f) => f.id !== found.collection.folderId).length > 0 && (
            <Section title="คัดลอกไปโฟลเดอร์">
              {folders
                .filter((f) => f.id !== found.collection.folderId)
                .map((f) => (
                  <Row
                    key={f.id}
                    onClick={() => {
                      const packs = folderPacks(f.id)
                      addFolderLinks(f.id, packs[packs.length - 1]?.name ?? 'ทั่วไป', [
                        { title: l.title, speaker: l.speaker, videoId: l.videoId, url: l.url },
                      ])
                      tap('medium')
                      onClose()
                    }}
                  >
                    <FolderClosed size={20} style={{ color: f.color }} />
                    <span className="flex-1">{f.name}</span>
                  </Row>
                ))}
            </Section>
          )}

          {found.collection.kind !== 'buzz' && (
            <Section title={found.collection.kind === 'cep' ? 'CEP' : 'ลิงก์ในโฟลเดอร์'}>
              <Row onClick={() => (onClose(), onEdit(l))}>
                <Pencil size={20} /> แก้ไขลิงก์
              </Row>
              <Row danger onClick={() => (deleteCepLink(l.id), onClose())}>
                <Trash2 size={20} /> ลบลิงก์นี้
              </Row>
            </Section>
          )}
        </>
      )}
    </Sheet>
  )
}

/* ================================================================== */
/* Filter editor                                                       */
/* ================================================================== */
export function FilterEditor({ open, filter, seedLinkId, onClose, onSaved }: {
  open: boolean
  filter?: Filter
  seedLinkId?: string
  onClose: () => void
  onSaved: (id: string) => void
}) {
  const cep = useStore((s) => s.cep)
  const custom = useStore((s) => s.custom)
  const [name, setName] = useState('')
  const [color, setColor] = useState(COLORS[0])
  const [ids, setIds] = useState<string[]>([])
  const [q, setQ] = useState('')

  useEffect(() => {
    if (!open) return
    setName(filter?.name ?? '')
    setColor(filter?.color ?? COLORS[getState().filters.length % COLORS.length])
    setIds(filter?.linkIds ?? (seedLinkId ? [seedLinkId] : []))
    setQ('')
  }, [open, filter, seedLinkId])

  const groups = useMemo(() => {
    const nq = norm(q)
    return [...BUZZ, ...cep, ...custom]
      .map((c) => ({ c, items: c.links.filter((l) => !nq || norm(`${l.title} ${l.speaker} ${c.name}`).includes(nq)) }))
      .filter((g) => g.items.length)
  }, [q, cep, custom])

  const save = () => {
    const id = filter?.id ?? `f-${uid()}`
    upsertFilter({ id, name: name.trim() || 'ตัวกรองใหม่', color, linkIds: ids })
    onSaved(id)
    onClose()
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      full
      title={filter ? 'แก้ไขตัวกรอง' : 'สร้างตัวกรอง'}
      right={
        <button onClick={save} disabled={!name.trim()} className="rounded-full bg-accent-strong px-4 py-1.5 text-[15px] font-semibold text-white disabled:opacity-40">
          บันทึก
        </button>
      }
    >
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="ชื่อหมวด เช่น “ฟังซ้ำ”, “ผู้นำ”, “สินค้า”"
        className="mt-2 h-12 w-full rounded-2xl bg-fill px-4 text-[17px] outline-none placeholder:text-label-3"
      />
      <div className="mt-3 flex gap-2.5">
        {COLORS.map((c) => (
          <button key={c} aria-label={c} onClick={() => setColor(c)} className="grid h-8 w-8 place-items-center rounded-full" style={{ background: c }}>
            {c === color && <Check size={16} strokeWidth={3} className="text-white" />}
          </button>
        ))}
      </div>

      <div className="sticky top-0 z-10 -mx-5 mt-4 bg-elev px-5 pb-2 pt-1">
        <div className="flex h-10 items-center gap-2 rounded-xl bg-fill px-3">
          <Search size={16} className="text-label-2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาคลิปเพื่อเพิ่ม" className="min-w-0 flex-1 bg-transparent text-[15px] outline-none" />
        </div>
        <div className="mt-2 text-[13px] text-label-2">เลือกแล้ว {ids.length} คลิป</div>
      </div>

      {groups.map((g) => (
        <div key={g.c.id} className="mt-3">
          <div className="mb-1 text-[13px] font-bold text-label-2">{g.c.name}</div>
          {g.items.map((l) => {
            const on = ids.includes(l.id)
            return (
              <button
                key={l.id}
                onClick={() => {
                  tap()
                  setIds((x) => (on ? x.filter((i) => i !== l.id) : [...x, l.id]))
                }}
                className="flex w-full items-center gap-3 py-2 text-left"
              >
                <span
                  className="grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition-colors"
                  style={{ borderColor: on ? color : 'var(--label-3)', background: on ? color : 'transparent' }}
                >
                  {on && <Check size={14} strokeWidth={3.5} className="text-white" />}
                </span>
                <img onError={hideImg} src={thumb(l.videoId)} alt="" loading="lazy" className="h-9 w-14 rounded-md object-cover" />
                <span className="line-clamp-2 flex-1 text-[14px] leading-snug">
                  {l.title}
                  {l.speaker && <span className="text-label-2"> · {l.speaker}</span>}
                </span>
              </button>
            )
          })}
        </div>
      ))}

      {filter && (
        <button
          onClick={() => {
            deleteFilter(filter.id)
            onSaved('all')
            onClose()
          }}
          className="mt-6 w-full rounded-2xl bg-danger/10 py-3.5 text-[16px] font-semibold text-danger"
        >
          ลบตัวกรองนี้
        </button>
      )}
    </Sheet>
  )
}

/* ================================================================== */
/* Add / edit CEP links                                                */
/* ================================================================== */
async function fetchTitle(url: string) {
  try {
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`)
    if (!r.ok) return null
    const j = await r.json()
    return j.title as string
  } catch {
    return null
  }
}

function monthOptions(existing: string[]) {
  const now = new Date()
  const set = new Set(existing)
  for (let i = -1; i <= 2; i++) set.add(monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)))
  return [...set].sort().reverse()
}

export function AddCepSheet({ open, onClose, editing, onAdded, folderId }: {
  open: boolean
  onClose: () => void
  editing?: Link
  onAdded: (target: string) => void
  /** add into a custom folder instead of CEP */
  folderId?: string
}) {
  const cep = useStore((s) => s.cep)
  const custom = useStore((s) => s.custom)
  const folders = useStore((s) => s.folders)
  const folder = folders.find((f) => f.id === folderId)
  const packs = folderId ? custom.filter((c) => c.folderId === folderId).map((c) => c.name) : []
  const [pack, setPack] = useState('')
  const [newPack, setNewPack] = useState(false)
  const [mode, setMode] = useState<'one' | 'bulk'>('one')
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [speaker, setSpeaker] = useState('')
  const [bulk, setBulk] = useState('')
  const [month, setMonth] = useState(monthKey())
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    setMode('one')
    setUrl(editing?.url ?? '')
    setTitle(editing?.title ?? '')
    setSpeaker(editing?.speaker ?? '')
    setBulk('')
    setMonth(monthKey())
    const ps = folderId ? folderPacks(folderId) : []
    setPack(ps[ps.length - 1]?.name ?? 'ชุดที่ 1')
    setNewPack(ps.length === 0)
  }, [open, editing, folderId])

  const vid = parseVideoId(url)
  const parsed = useMemo(() => parseBulk(bulk), [bulk])
  const months = monthOptions(cep.map((c) => c.id.replace('cep-', '')))

  const onUrl = async (v: string) => {
    setUrl(v)
    const id = parseVideoId(v)
    if (id && !title) {
      setLoading(true)
      const t = await fetchTitle(v.startsWith('http') ? v : `https://youtu.be/${id}`)
      setLoading(false)
      if (t) {
        const s = splitTitle(t)
        setTitle((x) => x || s.title)
        setSpeaker((x) => x || s.speaker)
      }
    }
  }

  const save = () => {
    if (editing) {
      if (!vid) return
      updateCepLink(editing.id, { url, videoId: vid, title: title.trim() || 'ไม่มีชื่อ', speaker: speaker.trim() })
      onClose()
      return
    }
    const add = (links: Omit<Link, 'id' | 'n'>[]) =>
      folderId ? addFolderLinks(folderId, pack, links) : addCepLinks(month, links)
    if (mode === 'one') {
      if (!vid) return
      add([{ url: url.startsWith('http') ? url : `https://youtu.be/${vid}`, videoId: vid, title: title.trim() || 'ไม่มีชื่อ', speaker: speaker.trim() }])
    } else {
      if (!parsed.length) return
      add(parsed)
    }
    tap('medium')
    onAdded(folderId ?? 'cep')
    onClose()
  }
  const canSave = editing || mode === 'one' ? !!vid : parsed.length > 0

  return (
    <Sheet
      open={open}
      onClose={onClose}
      full
      title={editing ? 'แก้ไขลิงก์' : folder ? `เพิ่มลงใน ${folder.name}` : 'เพิ่มลิงก์ CEP'}
      right={
        <button onClick={save} disabled={!canSave} className="rounded-full bg-accent-strong px-4 py-1.5 text-[15px] font-semibold text-white disabled:opacity-40">
          {editing ? 'บันทึก' : mode === 'bulk' && parsed.length ? `เพิ่ม ${parsed.length}` : 'เพิ่ม'}
        </button>
      }
    >
      {!editing && folderId && (
        <>
          <div className="mt-1 text-[13px] font-medium text-label-2">ชุด (Pack) ในโฟลเดอร์</div>
          <div className="no-scrollbar -mx-5 mt-2 flex gap-2 overflow-x-auto px-5">
            {packs.map((m) => (
              <button
                key={m}
                onClick={() => (setPack(m), setNewPack(false))}
                className={`shrink-0 rounded-full px-3.5 py-2 text-[14px] font-medium transition-colors ${!newPack && m === pack ? 'bg-label text-bg' : 'bg-fill'}`}
              >
                {m}
              </button>
            ))}
            <button
              onClick={() => (setNewPack(true), setPack(`ชุดที่ ${packs.length + 1}`))}
              className={`flex shrink-0 items-center gap-1 rounded-full border border-dashed px-3.5 py-2 text-[14px] font-medium ${newPack ? 'border-label bg-label text-bg' : 'border-label-3 text-label-2'}`}
            >
              <Plus size={14} /> ชุดใหม่
            </button>
          </div>
          {newPack && (
            <input
              value={pack}
              onChange={(e) => setPack(e.target.value)}
              placeholder="ชื่อชุด เช่น “ชุดที่ 1”, “ผู้นำ”"
              className="mt-3 h-11 w-full rounded-2xl bg-fill px-4 text-[16px] outline-none placeholder:text-label-3"
            />
          )}
        </>
      )}
      {!editing && !folderId && (
        <>
          <div className="mt-1 text-[13px] font-medium text-label-2">เดือน</div>
          <div className="no-scrollbar -mx-5 mt-2 flex gap-2 overflow-x-auto px-5">
            {months.map((m) => (
              <button
                key={m}
                onClick={() => setMonth(m)}
                className={`shrink-0 rounded-full px-3.5 py-2 text-[14px] font-medium transition-colors ${m === month ? 'bg-label text-bg' : 'bg-fill'}`}
              >
                {monthLabel(m)}
              </button>
            ))}
          </div>
        </>
      )}
      {!editing && (
        <>
          <div className="relative mt-5 grid grid-cols-2 rounded-xl bg-fill p-[3px]">
            {(['one', 'bulk'] as const).map((m) => (
              <button key={m} onClick={() => setMode(m)} className="relative z-10 py-2 text-[14px] font-semibold">
                {mode === m && <motion.span layoutId="seg" className="absolute inset-0 -z-10 rounded-[9px] bg-elev shadow" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
                {m === 'one' ? 'ทีละลิงก์' : 'วางหลายลิงก์'}
              </button>
            ))}
          </div>
        </>
      )}

      {(editing || mode === 'one') && (
        <div className="mt-5 space-y-3">
          <div className="flex h-12 items-center gap-2 rounded-2xl bg-fill pl-4 pr-1.5">
            <input
              value={url}
              onChange={(e) => onUrl(e.target.value)}
              placeholder="วางลิงก์ YouTube"
              inputMode="url"
              className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-label-3"
            />
            <button onClick={async () => onUrl(await readClipboard())} className="flex items-center gap-1 rounded-xl bg-elev px-3 py-2 text-[13px] font-semibold shadow-sm">
              <ClipboardPaste size={15} /> วาง
            </button>
          </div>
          {vid && (
            <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} className="overflow-hidden rounded-2xl">
              <img onError={hideImg} src={thumb(vid, 'hq')} alt="" className="aspect-video w-full object-cover" />
            </motion.div>
          )}
          {url && !vid && <div className="text-[13px] text-danger">ลิงก์นี้ไม่ใช่ลิงก์ YouTube</div>}
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={loading ? 'กำลังดึงชื่อคลิป…' : 'ชื่อคลิป'}
            className="h-12 w-full rounded-2xl bg-fill px-4 text-[16px] outline-none placeholder:text-label-3"
          />
          <input
            value={speaker}
            onChange={(e) => setSpeaker(e.target.value)}
            placeholder="วิทยากร (ไม่บังคับ)"
            className="h-12 w-full rounded-2xl bg-fill px-4 text-[16px] outline-none placeholder:text-label-3"
          />
        </div>
      )}

      {!editing && mode === 'bulk' && (
        <div className="mt-5">
          <div className="relative">
            <textarea
              value={bulk}
              onChange={(e) => setBulk(e.target.value)}
              rows={8}
              placeholder={'วางข้อความจากแชทได้เลย เช่น\n01 Blueprint Part 1: เชวง คุณชยางกูร\nhttps://youtu.be/kfZIiZBMLPM\n02 ...'}
              className="w-full rounded-2xl bg-fill p-4 text-[15px] leading-relaxed outline-none placeholder:text-label-3"
            />
            <button
              onClick={async () => setBulk(await readClipboard())}
              className="absolute bottom-3 right-3 flex items-center gap-1 rounded-xl bg-elev px-3 py-2 text-[13px] font-semibold shadow-sm"
            >
              <ClipboardPaste size={15} /> วาง
            </button>
          </div>
          {parsed.length > 0 && (
            <div className="mt-4">
              <div className="mb-2 text-[13px] font-medium text-label-2">ตัวอย่าง {parsed.length} ลิงก์</div>
              {parsed.map((p, i) => (
                <div key={i} className="flex items-center gap-3 border-b border-sep py-2">
                  <img onError={hideImg} src={thumb(p.videoId)} alt="" className="h-9 w-14 rounded-md object-cover" />
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-1 text-[14px] font-semibold">{p.title}</div>
                    <div className="line-clamp-1 text-[12px] text-label-2">{p.speaker}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Sheet>
  )
}

/* ================================================================== */
/* Settings                                                            */
/* ================================================================== */
export function SettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const autoNext = useStore((s) => s.autoNext)
  const [battery, setBattery] = useState<boolean | null>(null)
  const [advanced, setAdvanced] = useState(false)
  useEffect(() => {
    if (open && isNative) BgAudio.isIgnoringBatteryOptimizations().then((r) => setBattery(r.ignoring)).catch(() => setBattery(null))
    if (!open) setAdvanced(false)
  }, [open])

  const [wipe, setWipe] = useState(false)
  const [busy, setBusy] = useState(false)
  const clearCache = async () => {
    if (busy) return
    setBusy(true)
    clearAppCache() // search history + orphaned entries; positions & history untouched
    let freed = 0
    try {
      if ('caches' in window) for (const k of await caches.keys()) await caches.delete(k)
      sessionStorage.clear()
      if (isNative) freed = (await BgAudio.clearCache()).freed
      toast(freed > 0 ? `ล้างแคชแล้ว · คืนพื้นที่ ${(freed / 1048576).toFixed(1)} MB` : 'ล้างแคชแล้ว')
    } catch {
      toast('ล้างแคชในแอปแล้ว · ติดตั้ง APK 1.7 ขึ้นไปเพื่อล้างรูปปกด้วย')
    } finally {
      setBusy(false)
    }
  }

  const backupName = () => `buzzolutelink-backup-${new Date().toISOString().slice(0, 10)}.json`
  const backupText = () => JSON.stringify({ app: 'buzzolute-link', v: 1, at: Date.now(), data: getState() })
  const exportFile = async () => {
    const name = backupName()
    const text = backupText()
    try {
      if (isNative) await BgAudio.shareFile({ name, text })
      else {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
        a.download = name
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 5000)
      }
    } catch {
      // APK older than 1.9 has no file sharing – fall back to the clipboard
      await copyText(text)
      toast('คัดลอกข้อมูลสำรองแล้ว · ติดตั้ง APK 1.9 เพื่อบันทึกเป็นไฟล์')
    }
  }
  const restore = (txt: string, from: string) => {
    try {
      const j = JSON.parse(txt)
      if (j.app !== 'buzzolute-link' || typeof j.data !== 'object' || !j.data) throw new Error()
      const before = getState()
      replaceState(j.data)
      toast(`กู้คืนข้อมูลจาก${from}แล้ว`, () => replaceState(before))
    } catch {
      toast(from === 'ไฟล์' ? 'ไฟล์นี้ไม่ใช่ไฟล์สำรองของแอป' : 'ไม่พบข้อมูลสำรองในคลิปบอร์ด')
    }
  }
  const fileInput = useRef<HTMLInputElement>(null)

  return (
    <Sheet open={open} onClose={onClose} title="ตั้งค่า">
      <Section title="การเล่น">
        <div className="flex min-h-[50px] items-center justify-between gap-3 border-b border-sep px-4 py-2">
          <div>
            <div className="text-[16px]">เล่นตอนถัดไปอัตโนมัติ</div>
            <div className="text-[13px] text-label-2">จบคลิปแล้วไปคลิปถัดไปที่ยังไม่ฟัง</div>
          </div>
          <Toggle label="เล่นตอนถัดไปอัตโนมัติ" on={autoNext} onChange={(b) => setState(() => ({ autoNext: b }))} />
        </div>
        {isNative && (
          <Row
            onClick={async () => {
              const r = await BgAudio.requestIgnoreBatteryOptimizations().catch(() => ({ ignoring: false }))
              setBattery(r.ignoring)
            }}
          >
            <Battery size={20} />
            <span className="flex-1">
              ให้เล่นเบื้องหลังได้ไม่สะดุด
              <span className="block text-[13px] text-label-2">ปิดการประหยัดแบตเตอรี่สำหรับแอปนี้</span>
            </span>
            <span className={`text-[13px] font-semibold ${battery ? 'text-ok' : 'text-accent-ink'}`}>{battery ? 'เปิดแล้ว' : 'ตั้งค่า'}</span>
          </Row>
        )}
      </Section>

      <Section title="ข้อมูลของฉัน" footer="ข้อมูลทั้งหมดเก็บในเครื่องนี้เท่านั้น บันทึกไฟล์สำรองไว้ใน Drive หรือ LINE เผื่อเปลี่ยนเครื่องหรือลบแอป">
        <Row onClick={exportFile}>
          <Upload size={20} />
          <span className="flex-1">
            บันทึกไฟล์สำรอง
            <span className="block text-[13px] text-label-2">นาทีที่ฟัง ประวัติ CEP โฟลเดอร์ และตัวกรอง</span>
          </span>
        </Row>
        <Row onClick={() => fileInput.current?.click()}>
          <Download size={20} /> กู้คืนจากไฟล์สำรอง
        </Row>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json,text/plain"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) restore(await f.text(), 'ไฟล์')
          }}
        />
        <Row onClick={clearCache}>
          <Eraser size={20} />
          <span className="flex-1">
            ล้างแคช
            <span className="block text-[13px] text-label-2">ลบรูปปกและไฟล์ชั่วคราว · นาทีที่ฟังและประวัติยังอยู่ครบ</span>
          </span>
          {busy && <span className="h-4 w-4 animate-spin rounded-full border-2 border-label-3 border-t-label" />}
        </Row>
      </Section>

      <UpdateSection />

      <Section>
        <Row onClick={() => setAdvanced((a) => !a)}>
          <Wrench size={20} />
          <span className="flex-1">ขั้นสูง</span>
          <ChevronRight size={18} className={`text-label-2 transition-transform ${advanced ? 'rotate-90' : ''}`} />
        </Row>
      </Section>
      {advanced && (
        <>
          <DiagSection />
          <Section title="อื่น ๆ">
            <Row onClick={async () => restore(await readClipboard(), 'คลิปบอร์ด')}>
              <ClipboardPaste size={20} />
              <span className="flex-1">
                กู้คืนจากคลิปบอร์ด
                <span className="block text-[13px] text-label-2">สำหรับข้อมูลสำรองแบบคัดลอกจากเวอร์ชันก่อน</span>
              </span>
            </Row>
          </Section>
          <Section title="โซนอันตราย">
            <Row danger onClick={() => setWipe(true)}>
              <Trash2 size={20} /> รีเซ็ตความคืบหน้าทุกโฟลเดอร์
            </Row>
          </Section>
        </>
      )}
      <ConfirmSheet
        open={wipe}
        onClose={() => setWipe(false)}
        icon={<Trash2 size={26} />}
        title="รีเซ็ตทุกโฟลเดอร์?"
        message="ทุกคลิปจะกลับเป็น “ยังไม่ฟัง” ประวัติการฟัง CEP โฟลเดอร์ และตัวกรองยังอยู่"
        action="รีเซ็ตทั้งหมด"
        onConfirm={() => {
          const before = getState()
          setState(() => ({ progress: {}, lastId: undefined, resetAt: Date.now() }))
          toast('รีเซ็ตแล้ว', () => setState(() => ({ progress: before.progress, lastId: before.lastId })))
        }}
      />
      <div className="mt-6 text-center text-[13px] text-label-2">BuzzoluteLink {WEB_VERSION} · คลิปทั้งหมดเล่นผ่าน YouTube</div>
    </Sheet>
  )
}

async function copyText(text: string) {
  await copyClip(text).catch(() => undefined)
}

/** Copy and confirm with a toast (or say it failed). */
export async function copyOrFail(text: string, ok: string) {
  try {
    await copyClip(text)
    tap('medium')
    toast(ok)
  } catch {
    toast('คัดลอกไม่สำเร็จ ลองอีกครั้ง')
  }
}

/* ================================================================== */
/* Folder editor                                                       */
/* ================================================================== */
export function FolderSheet({ open, folder, onClose, onSaved }: {
  open: boolean
  folder?: Folder
  onClose: () => void
  onSaved: (id: string | null) => void
}) {
  const folders = useStore((s) => s.folders)
  const custom = useStore((s) => s.custom)
  const [name, setName] = useState('')
  const [color, setColor] = useState(COLORS[5])
  const [confirmDel, setConfirmDel] = useState(false)
  useEffect(() => {
    if (!open) return
    setName(folder?.name ?? '')
    setColor(folder?.color ?? COLORS[(folders.length + 5) % COLORS.length])
    setConfirmDel(false)
  }, [open, folder, folders.length])
  const count = folder ? custom.filter((c) => c.folderId === folder.id).reduce((a, c) => a + c.links.length, 0) : 0

  const save = () => {
    const n = name.trim()
    if (!n) return
    if (folder) {
      updateFolder(folder.id, { name: n, color })
      onSaved(folder.id)
    } else onSaved(addFolder(n, color))
    tap('medium')
    onClose()
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={folder ? 'แก้ไขโฟลเดอร์' : 'โฟลเดอร์ใหม่'}
      right={
        <button onClick={save} disabled={!name.trim()} className="rounded-full bg-accent-strong px-4 py-1.5 text-[15px] font-semibold text-white disabled:opacity-40">
          {folder ? 'บันทึก' : 'สร้าง'}
        </button>
      }
    >
      <div className="mt-2 flex items-center gap-3">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-white" style={{ background: color }}>
          <FolderPlus size={22} />
        </div>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          placeholder="ชื่อโฟลเดอร์ เช่น “ผู้นำ”, “สินค้า”, “ฟังซ้ำ”"
          className="h-12 min-w-0 flex-1 rounded-2xl bg-fill px-4 text-[17px] outline-none placeholder:text-label-3"
        />
      </div>
      <div className="mt-4 flex flex-wrap gap-2.5">
        {COLORS.map((c) => (
          <button key={c} aria-label={c} onClick={() => setColor(c)} className="grid h-9 w-9 place-items-center rounded-full" style={{ background: c }}>
            {c === color && <Check size={17} strokeWidth={3} className="text-white" />}
          </button>
        ))}
      </div>
      <p className="mt-4 text-[13px] leading-relaxed text-label-2">
        โฟลเดอร์จะเป็นแท็บใหม่ถัดจาก CEP ข้างในแบ่งเป็นชุด (Pack) ได้ และทำงานเหมือน Buzz Pack ทุกอย่าง
        ทั้งจำเวลาที่ฟังค้าง, ไฮไลต์คลิปถัดไป และเล่นต่ออัตโนมัติ
      </p>
      {folder && (
        <button
          onClick={() => {
            if (!confirmDel) return setConfirmDel(true)
            deleteFolder(folder.id)
            onSaved(null)
            onClose()
          }}
          className="mt-6 w-full rounded-2xl bg-danger/10 py-3.5 text-[16px] font-semibold text-danger"
        >
          {confirmDel ? `แตะอีกครั้งเพื่อลบ (${count} ลิงก์จะหายไป)` : 'ลบโฟลเดอร์นี้'}
        </button>
      )}
    </Sheet>
  )
}

function UpdateSection() {
  const ota = useOta()
  const [crash, setCrash] = useState('')
  useEffect(() => {
    if (isNative) BgAudio.lastCrash().then((r) => setCrash(r.text)).catch(() => setCrash(''))
  }, [])
  const status =
    ota.s === 'checking' ? 'กำลังตรวจ…'
    : ota.s === 'latest' ? 'เป็นเวอร์ชันล่าสุดแล้ว ✓'
    : ota.s === 'downloading' ? `กำลังดาวน์โหลด ${ota.version}…`
    : ota.s === 'ready' ? `${ota.version} พร้อมแล้ว`
    : ota.s === 'needApk' ? `${ota.version} ต้องติดตั้ง APK ใหม่`
    : ota.s === 'error' ? `ตรวจไม่สำเร็จ (${ota.msg})`
    : ota.s === 'off' ? 'อัปเดตได้เฉพาะในแอปที่ติดตั้ง'
    : ''
  return (
    <Section title="อัปเดตแอป">
      <Row onClick={() => (ota.s === 'ready' ? applyNow() : checkUpdate(true))}>
        <Download size={20} />
        <span className="flex-1">
          {ota.s === 'ready' ? 'ใช้อัปเดตตอนนี้' : 'ตรวจหาอัปเดต'}
          <span className="block text-[13px] text-label-2">เวอร์ชัน {WEB_VERSION}{status ? ` · ${status}` : ''}</span>
        </span>
      </Row>
      {crash && (
        <Row
          onClick={async () => {
            await copyText(crash)
            await BgAudio.lastCrash({ clear: true })
            setCrash('')
            toast('คัดลอกรายงานแล้ว · ส่งให้คนดูแลแอปได้เลย')
          }}
        >
          <ClipboardPaste size={20} className="text-danger" />
          <span className="flex-1">
            คัดลอกรายงานแอปปิดตัวเอง
            <span className="block text-[13px] text-label-2">ส่งให้คนดูแลแอปเพื่อแก้ไข</span>
          </span>
        </Row>
      )}
    </Section>
  )
}

/** Save/restore log – copy & send to the developer when something is off. */
function DiagSection() {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  useEffect(() => {
    if (open) setText(getLog())
  }, [open])
  return (
    <Section title="ช่วยแก้บั๊ก">
      <Row onClick={() => setOpen((o) => !o)}>
        <Search size={20} />
        <span className="flex-1">
          บันทึกการบันทึกนาที
          <span className="block text-[12px] text-label-2">ดูว่าแอปบันทึก/โหลดนาทีที่ฟังอย่างไร</span>
        </span>
      </Row>
      {open && (
        <div className="px-4 pb-3">
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-xl bg-fill p-3 font-mono text-[12px] leading-relaxed text-label-2">
            {text || '(ยังไม่มีบันทึก)'}
          </pre>
          <div className="mt-2 flex gap-2">
            <button
              onClick={async () => {
                await copyText(`BuzzoluteLink ${WEB_VERSION}\n${getLog()}`)
                toast('คัดลอกบันทึกแล้ว · วางส่งให้คนดูแลแอปได้เลย')
              }}
              className="h-10 flex-1 rounded-xl bg-label text-[14px] font-semibold text-bg"
            >
              คัดลอกบันทึก
            </button>
            <button
              onClick={() => {
                clearLog()
                setText('')
              }}
              className="h-10 rounded-xl bg-fill px-4 text-[14px] font-semibold text-label-2"
            >
              ล้าง
            </button>
          </div>
        </div>
      )}
    </Section>
  )
}
