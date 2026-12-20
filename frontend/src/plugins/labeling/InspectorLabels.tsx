// Inspector section "Labels · this case / scan": for every label table, the cells of the row the
// viewer shows (case, its scan or the item, by the table's level), with the table's own cell editors.
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api, keys, useItem, useLabelCells, useLabelTables, type ItemRecord, type LabelColumn, type LabelTableInfo } from '../../api'
import { openEditor, registry, useWorkbench, toastProblem } from '../../shell'
import { requireReviewer, useViewerSync } from '../../state'
import { Icon, codicon } from '../../theme'
import { PaneSection, Skeleton } from '../../lib'
import { CellEditor } from '../../lib/CellEditor'
import { display } from './model'
import './labeling.css'

/** The row a table has for the case on screen; null without an item for scan/item tables */
export function targetOf(level: LabelTableInfo['level'], caseId: string, item: Pick<ItemRecord, 'item_id' | 'scan_idx'> | undefined): string | null {
  if (level === 'case') return caseId
  if (!item) return null
  return level === 'scan' ? `${caseId}.${item.scan_idx}` : item.item_id
}

function Cell({ pid, tid, target, col, value }: { pid: string; tid: string; target: string; col: LabelColumn; value: unknown }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const readOnly = registry.readOnly || Boolean(col.ref)
  const write = async (v: unknown) => {
    setEditing(false)
    const next = v === '' ? null : v
    if (next === (value ?? null) || String(next ?? '') === String(value ?? '')) return
    const reviewer = await requireReviewer()
    if (!reviewer) return
    try {
      await api.writeLabelCells(pid, tid, [{ column_id: col.column_id, target, value: next }], reviewer)
      void qc.invalidateQueries({ queryKey: keys.scope(pid, 'labeling') })
    } catch (e) {
      toastProblem(e, t('common.saveFailed'))
    }
  }
  if (col.type === 'bool' && !col.ref)
    return <input type="checkbox" aria-label={col.name} checked={value === true} disabled={readOnly} onChange={() => void write(!value)} />
  if (editing) return <CellEditor col={col} value={value} onCommit={(v) => void write(v)} onCancel={() => setEditing(false)} />
  const text = display(col, value)
  if (readOnly) return <span className={text ? undefined : 'muted'} title={col.ref ? t('lbl.refOf', { name: col.ref }) : undefined}>{text || t('lbl.empty_value')}</span>
  return (
    <button type="button" className="lbl-icell" aria-label={t('lbl.editCell', { col: col.name })} onClick={() => setEditing(true)}>
      {text || <span className="muted">{t('lbl.empty_value')}</span>}
    </button>
  )
}

function TableCells({ pid, table, target }: { pid: string; table: LabelTableInfo; target: string | null }) {
  const { t } = useTranslation()
  const cells = useLabelCells(pid, table.table_id)
  const row = target ? cells.data?.items.find((r) => r.target === target) : undefined
  const cols = (table.columns ?? []).filter((c) => !c.hidden)
  return (
    <div role="group" aria-label={table.name} aria-busy={cells.isLoading || undefined}>
      <PaneSection
        collapsible={false}
        title={table.name}
        actions={
          <>
            <span className="badge">{t(`lbl.level.${table.level}`)}</span>
            <button type="button" className="icon-btn" aria-label={t('lbl.openTable', { name: table.name })} title={t('lbl.openTable', { name: table.name })} onClick={() => openEditor('labeling', { tableId: table.table_id })}>
              <Icon spec={codicon('table')} />
            </button>
          </>
        }
      >
        {cells.isLoading ? <Skeleton variant="lines" count={cols.length} decorative /> : !row ? (
          <p className="empty">{t('lbl.notARow')}</p>
        ) : (
          <div className="lbl-irows">
            {cols.map((c) => (
              <div key={c.column_id} className="lbl-irow">
                <span className="muted" title={c.description ?? undefined}>{c.name}</span>
                <Cell pid={pid} tid={table.table_id} target={row.target} col={c} value={row.values?.[c.column_id]} />
              </div>
            ))}
          </div>
        )}
      </PaneSection>
    </div>
  )
}

export default function InspectorLabels() {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const caseId = useViewerSync((s) => s.activeCaseId)
  const itemId = useViewerSync((s) => s.activeItemId)
  const itemQ = useItem(pid, itemId)
  const item = itemQ.data
  const tablesQ = useLabelTables(pid)
  const tables = tablesQ.data ?? []
  if (!caseId) return <p className="empty">{t('lbl.inspectorNoCase')}</p>
  // without the item, a scan or item table would say the scan has no row
  if (tablesQ.isLoading || itemQ.isLoading) return <Skeleton variant="lines" />
  if (!tables.length) return <p className="empty">{t('lbl.inspectorNoTables')}</p>
  return (
    <div className="lbl-inspector">
      {tables.map((tb) => (
        <TableCells key={tb.table_id} pid={pid} table={tb} target={targetOf(tb.level, caseId, item)} />
      ))}
    </div>
  )
}
