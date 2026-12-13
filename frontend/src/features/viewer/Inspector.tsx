import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'

import { useProject, useSegmentations } from '../../api'
import { openEditor, useWorkbench } from '../../shell'
import { shownSegId, useViewerSync } from '../../state'
import { shownLabels, shownSet } from './model/labels'
import { usePresetChoices, useShown, WindowFields } from './Tools'

function AllLabels({ checked, mixed, onChange, label }: { checked: boolean; mixed: boolean; onChange: (checked: boolean) => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed
  }, [mixed])
  return <input ref={ref} type="checkbox" aria-label={label} checked={checked} onChange={(event) => onChange(event.target.checked)} />
}

/** Layers and Window/level act on a viewer; on other tabs they are one line saying so */
function NeedsViewer() {
  const { t } = useTranslation()
  return <div className="muted panel-size">{t('inspector.needsViewer')}</div>
}

export function LayersSection() {
  return useShown() ? <Layers /> : <NeedsViewer />
}

function Layers() {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const project = useProject(pid).data
  const sets = useSegmentations(pid).data ?? []
  const v = useViewerSync(useShallow(({ shownSeg, segChoice, activeItemScope, labelVisibility, labelOpacity, overlay, overlayOpacity, set, chooseSeg, toggleLabel }) => ({ shownSeg, segChoice, activeItemScope, labelVisibility, labelOpacity, overlay, overlayOpacity, set, chooseSeg, toggleLabel })))
  const segmentation = shownSet(sets, shownSegId(v, pid, project?.default_seg))
  const active = segmentation?.seg_id ?? ''
  const labels = shownLabels(project?.label_map ?? [], segmentation)
  const visible = labels.filter((label) => v.labelVisibility[label.value] ?? label.visible).length
  const setAll = (show: boolean) => v.set({
    labelVisibility: {
      ...v.labelVisibility,
      ...Object.fromEntries(labels.map((label) => [label.value, show])),
    },
  })
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 'var(--fs-panel)' }}>
      {sets.length ? (
        <label className="field">
          <span className="field-label">{t('layers.segSet')}</span>
          <select className="select input-sm" value={active} onChange={(e) => v.chooseSeg(pid, e.target.value)}>
            {sets.map((s) => (
              <option key={s.seg_id} value={s.seg_id}>
                {t('layers.segOption', { name: s.name || s.seg_id, n: s.n_items })}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="check">
        <input type="checkbox" checked={v.overlay} onChange={(e) => v.set({ overlay: e.target.checked })} />
        {t('viewer.overlay')}
      </label>
      {labels.length ? (
        <label className="check">
          <AllLabels checked={visible === labels.length} mixed={visible > 0 && visible < labels.length} onChange={setAll} label={t('layers.toggleAll')} />
          {t(visible === labels.length ? 'layers.hideAll' : 'layers.showAll')}
        </label>
      ) : null}
      <label className="field">
        <span className="field-label">{t('layers.globalOpacity', { v: Math.round(v.overlayOpacity * 100) })}</span>
        <input type="range" min={0} max={1} step={0.05} value={v.overlayOpacity} onChange={(e) => v.set({ overlayOpacity: +e.target.value })} />
      </label>
      {labels.map((l, i) => {
        const visible = v.labelVisibility[l.value] ?? l.visible
        // stored on the label map's scale, where 0.5 draws fully opaque
        const pct = Math.round(Math.min(1, (v.labelOpacity[l.value] ?? l.opacity) * 2) * 100)
        return (
          <div key={l.value} style={{ display: 'grid', gridTemplateColumns: 'auto auto 1fr 80px 4ch', gap: 6, alignItems: 'center' }}>
            <input type="checkbox" aria-label={l.name} checked={visible} onChange={() => v.toggleLabel(l.value, l.visible)} />
            <span className="dot" style={{ background: l.color }} />
            <span>
              {l.name} {i < 9 ? <kbd className="key">{i + 1}</kbd> : null}
            </span>
            <input
              type="range"
              aria-label={t('layers.opacity', { name: l.name })}
              aria-valuetext={t('layers.percent', { v: pct })}
              min={0}
              max={100}
              step={1}
              value={pct}
              onChange={(e) => v.set({ labelOpacity: { ...v.labelOpacity, [l.value]: +e.target.value / 200 } })}
            />
            <span className="num muted" aria-hidden="true">{t('layers.percent', { v: pct })}</span>
          </div>
        )
      })}
      {!project?.read_only ? (
        <button type="button" className="btn btn-sm" onClick={() => openEditor('segmentations', {})}>{t('segmentation.manage')}</button>
      ) : null}
    </div>
  )
}

export function WindowSection() {
  return useShown() ? <WindowLevel /> : <NeedsViewer />
}

function WindowLevel() {
  const { t } = useTranslation()
  const choices = usePresetChoices()
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 8 }}>
        <WindowFields />
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {choices.map((c) => (
          <button key={c.key} type="button" className="badge" title={c.title} aria-pressed={c.on} data-tone={c.on ? 'accent' : undefined} onClick={c.apply}>
            {c.label}
          </button>
        ))}
      </div>
      <span className="muted small">{t('viewer.wlHint')}</span>
    </div>
  )
}
