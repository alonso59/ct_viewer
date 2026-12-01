// Viewport frame over the engine canvas: header, slice slider, crosshair lines, corner text.
// The pixels underneath come from the engine; the body is transparent.
import { useState, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { useViewerSync, type ViewportId } from '../../state'
import { IconButton } from '../../lib'
import { CtIcon, codicon } from '../../theme'
import { useViewerLocal } from './local'
import { Render3dControls } from './Render3dControls'
import { commandChord } from './Tools'
import { CROSS, ORIENTATION, isPlane } from './model/layouts'
import type { Plane, PlaneView, Vec3 } from './model/types'

export const PLANE_COLOR: Record<ViewportId, string> = {
  axial: 'var(--plane-axial)',
  sagittal: 'var(--plane-sagittal)',
  coronal: 'var(--plane-coronal)',
  '3d': 'var(--plane-3d)',
}
const PLANE_ICON = { axial: 'plane-axial', sagittal: 'plane-sagittal', coronal: 'plane-coronal', '3d': 'view-3d' } as const

export type MeshState = 'idle' | 'building' | 'error'

interface Props {
  id: ViewportId
  active: boolean
  plane: PlaneView | null
  ras?: Vec3
  hasMask: boolean
  canSurface?: boolean
  maximized: boolean
  onMaximize: () => void
  onFit: () => void
  onGoto: (index: number) => void
  /** 1-based slice runs of this plane that hold a mask label */
  maskSlices?: readonly [number, number][]
  /** RAS mm of a slice of this plane, shown on hover */
  sliceMm?: (index: number) => number | null
  meshState: MeshState
  bodyProps: HTMLAttributes<HTMLDivElement>
  /** Probe of this view (only the hovered one), drawn at its bottom-left above the slider */
  probe?: ReactNode
}

export function Viewport({ id, active, plane, ras, hasMask, canSurface = false, maximized, onMaximize, onFit, onGoto, maskSlices = [], sliceMm, meshState, bodyProps, probe }: Props) {
  const { t } = useTranslation()
  const tool = useViewerSync((s) => s.tool)
  const color = PLANE_COLOR[id]
  return (
    <section
      className="vp"
      data-viewport={id}
      aria-label={t(`viewer.plane.${id}`)}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest('.vp-header')) onMaximize()
      }}
    >
      <header className="vp-header">
        <span className="vp-chip" style={{ background: color }} />
        <span style={{ color, display: 'inline-flex' }}>
          <CtIcon name={PLANE_ICON[id]} />
        </span>
        <span className="vp-title">{t(`viewer.plane.${id}`)}</span>
        {plane ? <span className="vp-index">{t('viewer.sliceOf', { index: plane.index, total: plane.total })}</span> : null}
        {id === '3d' ? <Render3dControls active={active} hasMask={hasMask} canSurface={canSurface} meshState={meshState} /> : null}
        <IconButton icon={codicon('layout-centered')} className="vp-fit" label={t('viewer.fit')} shortcut={commandChord('viewer.fit')} onClick={onFit} />
        <IconButton icon={codicon(maximized ? 'screen-normal' : 'screen-full')} className="vp-max" label={t(maximized ? 'viewer.restore' : 'viewer.maximize')} shortcut={maximized ? commandChord('viewer.restore') : undefined} onClick={onMaximize} />
      </header>
      <div className="vp-body" data-tile={id} data-tool={isPlane(id) ? tool : 'orbit'} {...bodyProps}>
        {isPlane(id) ? <PlaneOverlay plane={id} view={plane} /> : <Overlay3d hasMask={hasMask} ras={ras} />}
        {probe}
      </div>
      {isPlane(id) && plane ? (
        <div className="vp-slicebar" style={{ '--vp-plane': color, '--vp-fill': `${sliceFill(plane.index, plane.total)}%` } as CSSProperties}>
          <SliceTrack plane={plane} onGoto={onGoto} sliceMm={sliceMm} />
          <MaskRuns runs={maskSlices} total={plane.total} />
          <SliceMarks plane={id} total={plane.total} onGoto={onGoto} />
          <SliceField index={plane.index} total={plane.total} onGoto={onGoto} />
        </div>
      ) : null}
    </section>
  )
}

/** The slider; hovering it shows the slice under the pointer and its position in mm */
function SliceTrack({ plane, onGoto, sliceMm }: { plane: PlaneView; onGoto: (i: number) => void; sliceMm?: (index: number) => number | null }) {
  const { t } = useTranslation()
  const [hover, setHover] = useState<{ index: number; mm: number } | null>(null)
  return (
    <>
      <input
        className="vp-slider"
        type="range"
        min={1}
        max={plane.total}
        value={plane.index}
        aria-label={t('vw.slice', { index: plane.index, total: plane.total })}
        onChange={(e) => onGoto(+e.target.value)}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          const at = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
          const index = Math.round(1 + at * (plane.total - 1))
          const mm = sliceMm?.(index)
          setHover(mm == null ? null : { index, mm })
        }}
        onPointerLeave={() => setHover(null)}
      />
      {hover ? (
        <span className="vp-slice-hover num" style={{ left: `${sliceFill(hover.index, plane.total)}%` }}>
          {t('viewer.sliceMm', { index: hover.index, mm: hover.mm.toFixed(1) })}
        </span>
      ) : null}
    </>
  )
}

/** Where the mask has voxels: a band under the track per run of slices */
function MaskRuns({ runs, total }: { runs: readonly [number, number][]; total: number }) {
  if (!runs.length) return null
  return (
    <div className="vp-slice-marks" aria-hidden="true">
      {runs.map(([first, last]) => (
        <span key={first} className="vp-mask-run" style={{ left: `${sliceFill(first, total)}%`, width: `${sliceFill(last, total) - sliceFill(first, total)}%` }} />
      ))}
    </div>
  )
}

/** Marks on the slice bar (pinned comments): one button per marked slice */
function SliceMarks({ plane, total, onGoto }: { plane: ViewportId; total: number; onGoto: (i: number) => void }) {
  const { t } = useTranslation()
  const marks = useViewerSync((s) => (isPlane(plane) ? s.sliceMarks[plane] : undefined))
  if (!marks?.length) return null
  return (
    <div className="vp-slice-marks">
      {marks.map((m) => (
        <button key={m} type="button" className="vp-slice-mark" style={{ left: `${sliceFill(m, total)}%` }} aria-label={t('viewer.markAt', { slice: m })} title={t('viewer.markAt', { slice: m })} onClick={() => onGoto(m)} />
      ))}
    </div>
  )
}

/** How far the track is filled, in percent: the first slice is empty, the last full */
export const sliceFill = (index: number, total: number) => (total > 1 ? ((index - 1) / (total - 1)) * 100 : 100)

/** The slice number, editable: Enter or leaving the field goes there (clamped); Escape restores */
export function SliceField({ index, total, onGoto }: { index: number; total: number; onGoto: (i: number) => void }) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    const n = Math.round(Number(draft))
    if (draft !== null && Number.isFinite(n) && draft.trim() !== '') onGoto(Math.min(total, Math.max(1, n)))
    setDraft(null)
  }
  return (
    <input
      className="vp-slice-field num"
      type="text"
      inputMode="numeric"
      aria-label={t('vw.sliceGo', { total })}
      value={draft ?? String(index)}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
        else if (e.key === 'Escape') setDraft(null)
        e.stopPropagation() // digits and arrows edit the field, not the viewer
      }}
    />
  )
}

function PlaneOverlay({ plane, view }: { plane: Plane; view: PlaneView | null }) {
  const { t } = useTranslation()
  const ww = useViewerSync((s) => s.ww)
  const wl = useViewerSync((s) => s.wl)
  const crosshair = useViewerSync((s) => s.crosshair)
  const annotations = useViewerLocal((s) => s.scene3d.annotations)
  const [left, right, top, bottom] = ORIENTATION[plane]
  const [vLine, hLine] = CROSS[plane]
  return (
    <div className="vp-overlay">
      {crosshair && view?.cross ? (
        <>
          <span className="vp-cross-v" style={{ left: view.cross[0], background: PLANE_COLOR[vLine] }} />
          <span className="vp-cross-h" style={{ top: view.cross[1], background: PLANE_COLOR[hLine] }} />
        </>
      ) : null}
      {annotations !== 'none' ? <>
      <span className="vp-orient vp-orient-l">{left}</span>
      <span className="vp-orient vp-orient-r">{right}</span>
      <span className="vp-orient vp-orient-t">{top}</span>
      <span className="vp-orient vp-orient-b">{bottom}</span>
      <span className="vp-corner vp-corner-tl num">{t('viewer.wlShort', { ww, wl })}</span>
      </> : null}
      {annotations !== 'none' && view && Math.abs(view.zoom - 1) > 0.01 ? <span className="vp-corner vp-corner-tr num">{t('viewer.zoom', { zoom: Math.round(view.zoom * 100) })}</span> : null}
    </div>
  )
}

function Overlay3d({ hasMask, ras }: { hasMask: boolean; ras?: Vec3 }) {
  const { t } = useTranslation()
  const annotations = useViewerLocal((s) => s.scene3d.annotations)
  const background = useViewerLocal((s) => s.scene3d.background)
  if (annotations === 'none') return null
  return (
    <div className="vp-overlay" data-3d-background={background}>
      {annotations === 'full' && ras ? <span className="vp-corner vp-corner-tl">{t('vw.render.ras', { value: ras.map((n) => n.toFixed(1)).join(', ') })}</span> : null}
      {!hasMask ? <span className="vp-corner vp-corner-bl">{t('viewer.noSegmentation')}</span> : null}
    </div>
  )
}
