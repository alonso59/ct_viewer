// Features of the active item from the selected run, with a robust z against the run's items of the same label.
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api, FINISHED, keys, useFeatures, useProject, useRuns } from '../../api'
import { ItemName, Skeleton, featureUnit, fmt1, fmtValue } from '../../lib'
import { useWorkbench } from '../../shell'
import { useViewerSync } from '../../state'
import { Icon, codicon } from '../../theme'
import '../../i18n/lazy'

const OUTLIER_Z = 3.5

export function MeasurementsPanel() {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const iid = useViewerSync((s) => s.activeItemId)
  const runsQ = useRuns(pid)
  const runs = (runsQ.data ?? []).filter((r) => FINISHED.includes(r.status))
  const [runId, setRunId] = useState<string | null>(null)
  const run = runs.find((r) => r.run_id === runId) ?? runs[0]
  const rid = run?.run_id ?? null
  const mine = useFeatures(pid, rid, iid)
  // Without an item the hook's key equals the full-run query's, so its cached rows must be ignored
  const itemRows = iid ? mine.data : undefined
  const project = useProject(pid).data
  const labels = project?.label_map ?? []
  const runLabels = labels.filter((l) => !run || run.selection.labels.includes(l.value))
  const [wantedLabel, setLabel] = useState<number | null>(null)
  const labelOfItem = (itemRows ?? []).map((f) => f.label)
  const label = wantedLabel ?? runLabels.find((l) => labelOfItem.includes(l.value))?.value ?? runLabels[0]?.value ?? null
  // Per feature, the run's median and scale of the label's values
  const population = useQuery({
    queryKey: keys.population(pid, rid ?? '', label ?? 0),
    queryFn: () => api.runPopulation(pid, rid ?? '', label ?? 0),
    enabled: !!pid && !!rid && label !== null,
  }).data
  const zOf = (feature: string, value: number) => {
    const s = population?.[feature]
    return s && s.scale > 0 ? (value - s.median) / s.scale : 0
  }
  const rows = (itemRows ?? [])
    .filter((f) => f.label === label)
    .map((f) => ({ ...f, z: f.value === null ? null : zOf(f.feature, f.value) }))
    .sort((a, b) => a.feature.localeCompare(b.feature))

  if (runsQ.isLoading) return <Skeleton row="table" />
  if (!runs.length) return <div className="empty">{t('measurements.noRuns')}</div>
  const nOut = rows.filter((r) => r.z !== null && Math.abs(r.z) >= OUTLIER_Z).length
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '4px 8px', fontSize: 'var(--fs-panel)' }}>
        <span className="muted">{t('measurements.run')}</span>
        <select className="select input-sm" value={rid ?? ''} onChange={(e) => setRunId(e.target.value)} aria-label={t('measurements.run')}>
          {runs.map((r) => (
            <option key={r.run_id} value={r.run_id}>{r.name}</option>
          ))}
        </select>
        <span className="muted">{t('dashboard.label')}</span>
        <select className="select input-sm" value={label ?? ''} onChange={(e) => setLabel(+e.target.value)} aria-label={t('dashboard.label')}>
          {runLabels.map((l) => (
            <option key={l.value} value={l.value}>{l.name}</option>
          ))}
        </select>
        {nOut ? <span className="badge" data-tone="warn">{t('measurements.outliers', { count: nOut })}</span> : null}
        {iid ? <ItemName id={iid} pid={pid} className="muted ml-auto" /> : null}
      </div>
      {!iid ? <div className="empty">{t('measurements.noItem')}</div> : null}
      {iid && mine.isLoading ? <Skeleton row="table" /> : null}
      {iid && mine.error ? <div className="error-card">{t('common.error')}</div> : null}
      {iid && itemRows && rows.length === 0 ? <div className="empty">{t('measurements.none')}</div> : null}
      {rows.length ? (
        <div style={{ overflow: 'auto', flex: 1 }}>
          <table className="table" aria-label={t('panel.measurements')}>
            <thead>
              <tr>
                <th>{t('dashboard.feature')}</th>
                <th>{t('measurements.class')}</th>
                <th className="num">{t('measurements.value')}</th>
                <th className="num">{t('dashboard.z')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const out = r.z !== null && Math.abs(r.z) >= OUTLIER_Z
                const unit = featureUnit(r.feature, project?.default_modality)
                return (
                  <tr key={r.feature}>
                    <td className="mono truncate" title={r.feature}>{r.feature.replace(/^original_/, '')}</td>
                    <td className="muted">{r.feature_class}</td>
                    <td className="num">{r.value === null ? t('measurements.invalid') : fmtValue(r.value)}
                      {unit && r.value !== null ? <span className="muted"> {unit}</span> : null}
                    </td>
                    <td className="num" style={{ color: out ? 'var(--warn)' : undefined }}>{r.z === null ? '—' : fmt1(r.z)}</td>
                    <td className="text-warn">{out ? <Icon spec={codicon('warning')} title={t('measurements.outlier')} /> : null}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  )
}
