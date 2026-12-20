// Labeling view: the project's label tables with fill progress; New table; each
// card's menu edits or deletes the table; deleted tables can be restored.
import { useTranslation } from 'react-i18next'

import { useDeletedLabelTables, useLabelTables, useProject, type LabelTableInfo } from '../../api'
import { ProblemCard, Progress, Skeleton } from '../../lib'
import { openEditor, registry, useWorkbench } from '../../shell'
import { Icon, codicon } from '../../theme'
import { NewTableDialog } from './NewTableDialog'
import { useNewTable } from './store'
import { DeletedTables, TableMenu } from './TableActions'
import './labeling.css'

function TableCard({ pid, t }: { pid: string; t: LabelTableInfo }) {
  const { t: tr } = useTranslation()
  // progress over the table's own columns; reference columns fill themselves
  const cols = (t.columns ?? []).filter((c) => !c.hidden && !c.ref)
  const filled = (t.progress ?? []).reduce((n, p) => n + p.filled, 0)
  const total = t.n_rows * cols.length
  return (
    <li className="lbl-card-wrap">
      <button type="button" className="card lbl-card" onClick={() => openEditor('labeling', { tableId: t.table_id })}>
        <span className="lbl-card-head">
          <Icon spec={codicon('table')} />
          <strong>{t.name}</strong>
          <span className="badge">{tr(`lbl.level.${t.level}`)}</span>
        </span>
        <span className="muted lbl-small">{tr('lbl.summary', { rows: t.n_rows, cols: cols.length, filled, total })}</span>
        <Progress value={filled} total={total || 1} label={tr('progress.filled')} />
        <span className="lbl-cols">
          {cols.map((c) => {
            const p = t.progress?.find((x) => x.column_id === c.column_id)?.filled ?? 0
            return (
              <span key={c.column_id} className="lbl-small muted" title={c.description ?? ''}>
                {tr('lbl.colProgress', { name: c.name, filled: p, total: t.n_rows })}
              </span>
            )
          })}
        </span>
      </button>
      {registry.readOnly ? null : <TableMenu pid={pid} table={t} />}
    </li>
  )
}

export default function LabelingView() {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const tables = useLabelTables(pid)
  const deleted = useDeletedLabelTables(pid).data ?? []
  const labels = useProject(pid).data?.label_map ?? []
  const creating = useNewTable((s) => s.open)
  const setCreating = useNewTable((s) => s.set)
  return (
    <div className="lbl-view">
      <div className="pane-content lbl-tables">
        {registry.readOnly ? null : (
          <button type="button" className="btn btn-sm" onClick={() => setCreating(true)}>
            <Icon spec={codicon('add')} />
            {t('lbl.newTable')}
          </button>
        )}
        {tables.isLoading ? <Skeleton variant="block" /> : null}
        {tables.error ? <ProblemCard error={tables.error} onRetry={() => void tables.refetch()} /> : null}
        {tables.data && !tables.data.length ? <p className="empty">{t('lbl.empty')}</p> : null}
        <ul className="lbl-list">{(tables.data ?? []).map((x) => <TableCard key={x.table_id} pid={pid} t={x} />)}</ul>
      </div>
      {registry.readOnly ? null : <DeletedTables pid={pid} tables={deleted} />}
      {creating ? <NewTableDialog pid={pid} labels={labels.map((l) => l.name)} onClose={() => setCreating(false)} /> : null}
    </div>
  )
}
