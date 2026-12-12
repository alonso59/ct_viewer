import { useVirtualizer } from '@tanstack/react-virtual'
import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { useWarnings, type QCWarning } from '../../api'
import { SeverityIcon, itemName, knownPhase } from '../../lib'
import { useWorkbench } from '../../shell'
import { Icon, codicon } from '../../theme'
import i18n from '../../i18n'
import { openInContext } from './navigate'
import './explorer.css'

function groupWarnings(ws: QCWarning[]): [string, QCWarning[]][] {
  const m = new Map<string, QCWarning[]>()
  for (const w of ws) {
    // Warnings without a case (e.g. a file-level parse error) group under ''
    const k = w.case_id ?? ''
    const list = m.get(k)
    if (list) list.push(w)
    else m.set(k, [w])
  }
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b))
}

let cursor = -1
/** F8: open the next problem in case order */
export function nextProblem(ws: QCWarning[]) {
  const flat = groupWarnings(ws).flatMap(([, list]) => list)
  if (!flat.length) return
  cursor = (cursor + 1) % flat.length
  if (flat[cursor]?.case_id) openProblem(flat, cursor)
}

/** Opens a warning's item with the Problems list as navigation context */
function openProblem(flat: QCWarning[], i: number) {
  const withCase = flat.filter((w) => w.case_id)
  const at = withCase.indexOf(flat[i] as QCWarning)
  openInContext(i18n.t('panel.problems'), withCase.map((w) => ({ caseId: w.case_id ?? '', itemId: w.item_id })), at, true)
}

type Row = { kind: 'case'; cid: string; list: QCWarning[] } | { kind: 'warning'; cid: string; w: QCWarning }
/** The row's element id, for the tree's aria-activedescendant (ids stay valid IDREFs) */
const rowDomId = (r: Row) =>
  (r.kind === 'case' ? `pb-case-${r.cid}` : `pb-w-${r.cid}-${r.w.code}-${r.w.item_id ?? ''}-${r.w.field ?? ''}`).replace(/[^\w.-]/g, '_')

/** A tree of one Tab stop: case rows (level 1) open and close with a click, Enter or ←/→; their
 *  warnings (level 2) open the item */
export function ProblemsPanel() {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const { data, isLoading } = useWarnings(pid)
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  const groups = useMemo(() => groupWarnings(data ?? []), [data])
  const flat = useMemo(() => groups.flatMap(([, list]) => list), [groups])
  const rows = useMemo(
    () => groups.flatMap(([cid, list]): Row[] => [{ kind: 'case', cid, list }, ...(closed.has(cid) ? [] : list.map((w): Row => ({ kind: 'warning', cid, w })))]),
    [groups, closed],
  )
  // The cursor follows its row when rows come and go; a row that left puts it back on the first
  const [active, setActive] = useState<string | null>(null)
  const cursor = useMemo(() => Math.max(0, active === null ? 0 : rows.findIndex((r) => rowDomId(r) === active)), [rows, active])
  const scrollRef = useRef<HTMLDivElement>(null)
  // TanStack Virtual is not React-compiler compatible yet; the compiler skips this component, which is fine here
  // eslint-disable-next-line react-hooks/incompatible-library
  const virt = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 24,
    overscan: 8,
  })
  if (isLoading) return <div className="empty">{t('common.loading')}</div>
  if (!data?.length) return <div className="empty">{t('problems.none')}</div>
  const toggle = (cid: string) =>
    setClosed((s) => {
      const next = new Set(s)
      if (!next.delete(cid)) next.add(cid)
      return next
    })
  const activate = (r: Row | undefined) => {
    if (r?.kind === 'case') toggle(r.cid)
    else if (r?.w.case_id) openProblem(flat, flat.indexOf(r.w))
  }
  const onKey = (e: KeyboardEvent) => {
    const r = rows[cursor]
    const move = (i: number) => {
      const n = Math.max(0, Math.min(rows.length - 1, i))
      const to = rows[n]
      if (to) setActive(rowDomId(to))
      virt.scrollToIndex(n)
    }
    if (e.key === 'ArrowDown') move(cursor + 1)
    else if (e.key === 'ArrowUp') move(cursor - 1)
    else if (e.key === 'Home') move(0)
    else if (e.key === 'End') move(rows.length - 1)
    else if (r?.kind === 'case' && ((e.key === 'ArrowRight' && closed.has(r.cid)) || (e.key === 'ArrowLeft' && !closed.has(r.cid)))) toggle(r.cid)
    else if (e.key === 'Enter') activate(r)
    else return
    e.preventDefault()
  }
  return (
    <div
      ref={scrollRef}
      role="tree"
      aria-label={t('panel.problems')}
      aria-activedescendant={rows[cursor] ? rowDomId(rows[cursor]) : undefined}
      tabIndex={0}
      onKeyDown={onKey}
      className="panel-size problems-tree"
    >
      <div style={{ height: virt.getTotalSize(), position: 'relative' }}>
        {virt.getVirtualItems().map((v) => {
          const r = rows[v.index]
          if (!r) return null
          const id = rowDomId(r)
          const common = {
            id,
            ref: virt.measureElement,
            'data-index': v.index,
            'data-focused': v.index === cursor,
            role: 'treeitem',
            className: 'list-row',
            onClick: () => { setActive(id); activate(r) },
          }
          const at = { position: 'absolute' as const, top: 0, left: 0, transform: `translateY(${v.start}px)` }
          if (r.kind === 'case') {
            const open = !closed.has(r.cid)
            return (
              <div key={id} {...common} aria-level={1} aria-expanded={open} style={{ ...at, paddingLeft: 8 }}>
                <Icon spec={codicon(open ? 'chevron-down' : 'chevron-right')} />
                <span className="mono">{r.cid || t('problems.projectLevel')}</span>
                <span className="count">{r.list.length}</span>
              </div>
            )
          }
          const w = r.w
          return (
            <div key={id} {...common} aria-level={2} aria-disabled={!w.case_id || undefined} style={{ ...at, paddingLeft: 32 }}>
              <SeverityIcon severity={w.severity} />
              <span>{t(`warning.${w.code}`)}</span>
              <span className="muted">{w.message}</span>
              <span className="muted problem-where" title={w.item_id ? `${w.code} · ${w.item_id}` : w.code}>
                {w.item_id ? itemName(w.item_id, t, knownPhase(pid, w.item_id)) : null}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function useProblemsBadge(): number | null {
  const pid = useWorkbench((s) => s.pid) ?? ''
  return useWarnings(pid).data?.length ?? null
}
