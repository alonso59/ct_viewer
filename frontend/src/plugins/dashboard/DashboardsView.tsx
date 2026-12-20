// Left pane Dashboards view: finished analysis tables by kind (radiomics runs, VOI lesions, …) → dashboard tab
import { useTranslation } from 'react-i18next'

import { FINISHED, useTables, type TableSummary } from '../../api'
import { PaneSection, Skeleton, fmtAgo } from '../../lib'
import { openEditor, useWorkbench } from '../../shell'
import { Icon, ct } from '../../theme'

const KNOWN_KINDS = new Set(['radiomics', 'voi_lesions'])

function TableRow({ table }: { table: TableSummary }) {
  const { t } = useTranslation()
  const counts = table.counts ?? { items: 0, columns: 0 }
  const ago = fmtAgo(table.created_at)
  const meta =
    table.grain === 'instance'
      ? t('dashboard.instanceMeta', { count: counts.observations ?? 0, name: table.instance_name ?? '', items: counts.items, columns: counts.columns, ago })
      : t('dashboard.tableMeta', { items: counts.items, columns: counts.columns, ago })
  return (
    <button type="button" className="list-row list-row-2" onClick={() => openEditor('table', { tableId: table.table_id })}>
      <span className="list-row-title">
        <Icon spec={ct('results')} />
        {table.title}
      </span>
      <span className="list-row-meta">{meta}</span>
    </button>
  )
}

export function DashboardsView() {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const query = useTables(pid)
  const tables = (query.data ?? []).filter((r) => FINISHED.includes(r.status))
  if (query.isLoading) return <Skeleton row="row2" header />
  if (!tables.length)
    return (
      <div className="empty">
        <p>{t('dashboard.noRuns')}</p>
        <button type="button" className="btn btn-primary" onClick={() => openEditor('radiomics', {})}>
          <Icon spec={ct('radiomics')} />
          {t('radiomics.newRun')}
        </button>
      </div>
    )
  const kinds = [...new Set(tables.map((r) => r.kind))]
  return (
    <div>
      {kinds.map((kind) => {
        const name = KNOWN_KINDS.has(kind) ? t(`dashboard.kind.${kind}`) : kind
        const rows = tables.filter((r) => r.kind === kind).map((r) => <TableRow key={r.table_id} table={r} />)
        return (
          <section key={kind} aria-label={name}>
            {kinds.length > 1 ? <PaneSection title={name} collapsible={false}>{rows}</PaneSection> : rows}
          </section>
        )
      })}
    </div>
  )
}
