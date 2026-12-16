import { AnimatePresence, motion, useDragControls } from 'motion/react'
import { useEffect, type ReactNode } from 'react'
import { pushBack } from '../../lib/native'

/** iOS-style bottom sheet with drag-to-dismiss and Android back support. */
export function Sheet({
  open,
  onClose,
  children,
  title,
  right,
  full,
}: {
  open: boolean
  onClose: () => void
  children: ReactNode
  title?: ReactNode
  right?: ReactNode
  full?: boolean
}) {
  const drag = useDragControls()
  useEffect(() => (open ? pushBack(onClose) : undefined), [open, onClose])
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50">
          <motion.div
            className="absolute inset-0 bg-black/35"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            className="absolute inset-x-0 bottom-0 flex flex-col rounded-t-[28px] bg-elev shadow-2xl"
            style={{ maxHeight: full ? 'calc(100dvh - var(--safe-top) - 12px)' : '88dvh', height: full ? 'calc(100dvh - var(--safe-top) - 12px)' : undefined }}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 34, stiffness: 380 }}
            drag="y"
            dragListener={false}
            dragControls={drag}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.7 }}
            onDragEnd={(_, i) => {
              if (i.offset.y > 120 || i.velocity.y > 600) onClose()
            }}
          >
            <div className="shrink-0 touch-none pt-2" onPointerDown={(e) => drag.start(e)}>
              <div className="mx-auto h-[5px] w-9 rounded-full bg-fill-2" />
              {(title || right) && (
                <div className="flex items-center justify-between px-5 pb-2 pt-3">
                  <div className="text-[20px] font-semibold tracking-tight">{title}</div>
                  <div className="flex items-center gap-2">{right}</div>
                </div>
              )}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[calc(var(--safe-bottom)+20px)] no-scrollbar">
              {children}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
