import { type PointerEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { rescueFocus } from './regions'

/** Pixels an arrow key moves a sash */
export const SASH_STEP = 16

/** Drag handle that resizes the pane beside it. `grow` is 1 when moving the sash right or down enlarges
 *  the pane, -1 when it shrinks it. `onResize` gets the live, clamped size; `onCommit` runs once the
 *  drag or key action ends. Releasing a drag below half the minimum calls `onCollapse` instead. */
export function Sash({ direction, label, value, min, max, grow, onResize, onCommit, onReset, onCollapse }: {
  direction: 'v' | 'h'
  label: string
  /** Size of the pane it resizes, in px */
  value: number
  min: number
  max: number
  grow: 1 | -1
  onResize: (size: number) => void
  onCommit: () => void
  onReset: () => void
  onCollapse?: () => void
}) {
  const { t } = useTranslation()
  const drag = useRef({ origin: 0, start: 0, raw: 0 })
  const [dragging, setDragging] = useState(false)
  const clamp = (size: number) => Math.min(max, Math.max(min, size))
  const keys: Record<string, number> = direction === 'v' ? { ArrowLeft: -SASH_STEP, ArrowRight: SASH_STEP } : { ArrowUp: -SASH_STEP, ArrowDown: SASH_STEP }
  const position = (e: PointerEvent) => (direction === 'v' ? e.clientX : e.clientY)
  const px = Math.round(value)
  return (
    <div
      className={`sash sash-${direction}`}
      data-dragging={dragging}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={direction === 'v' ? 'vertical' : 'horizontal'}
      aria-valuenow={px}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(max)}
      aria-valuetext={t('shell.sashValue', { px })}
      onKeyDown={(e) => {
        const delta = keys[e.key]
        let size: number
        if (delta !== undefined) size = clamp(value + grow * delta)
        else if (e.key === 'Home') size = min
        else if (e.key === 'End') size = max
        else {
          if (e.key === 'Enter') {
            e.preventDefault()
            onReset()
          }
          return
        }
        e.preventDefault()
        onResize(size)
        onCommit()
      }}
      onDoubleClick={onReset}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { origin: position(e), start: value, raw: value }
        setDragging(true)
      }}
      onPointerMove={(e) => {
        if (!dragging) return
        const d = drag.current
        d.raw = d.start + grow * (position(e) - d.origin)
        onResize(clamp(d.raw))
      }}
      onPointerUp={() => {
        if (!dragging) return
        setDragging(false)
        const { start, raw } = drag.current
        if (onCollapse && raw < min / 2) {
          onResize(start)
          const focused = document.activeElement
          onCollapse()
          rescueFocus(focused)
        } else onCommit()
      }}
    />
  )
}
