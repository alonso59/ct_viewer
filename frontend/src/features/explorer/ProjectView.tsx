// Study variables drive the row columns and colour; nothing here knows a field name.
import * as Menu from '@radix-ui/react-dropdown-menu'
import { useVirtualizer } from '@tanstack/react-virtual'
import { useQueries, type UseQueryResult } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'

import {
  api,
  keys,
  useGlossary,
  useImportHistory,
  useProject,
  useVariables,
  type CaseDetail,
  type CaseSummary,
  type ItemRecord,
  type Variable,
} from '../../api'
import { effectiveModality, groupScans, itemLabel, ModalityTag, modalityKey, modalityText, namedComponent, parseItemId, PhaseChip, rollupTitle, scanGroupLabel, SliceThumb, Skeleton, StatusIcon, ProblemCard, problemMessage, useAnnounce, type ScanGroup } from '../../lib'
import { registry, runCommand, useWorkbench } from '../../shell'
import { useLastItem, useSettings, useViewerSync } from '../../state'
import { Icon, codicon, tokenPx } from '../../theme'
import { CaseMenu, useCaseMenu } from './CaseMenu'
import { ActiveFilterChips, FilterFields, PhaseFilter } from './FilterControls'
import { openFromExplorer } from './navigate'
import { useExplorerCases } from './cases'
import { activeFilterCount, useExplorer, useExplorerPrefs, usePrefs } from './store'
import { colorable, columnable, formatValue, levelColor, levelColors } from './vars'
import './explorer.css'

/** The scan the case opens on: the one last viewed in it, else its first */
function CaseThumb({ pid, c }: { pid: string; c: CaseSummary }) {
  const last = parseItemId(useLastItem((s) => s.byCase[`${pid}|${c.case_id}`]) ?? '')
  // only full scans have thumbnails; a scan that is gone or has none gives way to the first
  const itemId = last && `${last.case_id}.${last.scan_idx}.complete.-`
  return <SliceThumb pid={pid} itemId={itemId ?? c.thumb_item_id} fallbackId={c.thumb_item_id} size="var(--thumb-row)" />
}

const varText = (c: CaseSummary, v: Variable) => `${v.name} ${formatValue(v, c.variables[v.name] ?? null)}`

/** `name value` chips for the chosen variable columns */
function VarColumns({ c, columns }: { c: CaseSummary; columns: Variable[] }) {
  return (
    <>
      {columns.map((v) => (
        <span key={v.name} className="var-chip" title={varText(c, v)}>
          <span className="muted">{v.name}</span>
          <span className="num">{formatValue(v, c.variables[v.name] ?? null)}</span>
        </span>
      ))}
    </>
  )
}

type Row =
  | { kind: 'case'; c: CaseSummary }
  /** An exam or series row of an expanded case; `path` names it in the folded set */
  | { kind: 'group'; group: ScanGroup; caseId: string; path: string; level: number }
  | { kind: 'item'; item: ItemRecord; caseId: string; level: number; part: string | null; inSeries: boolean; underScan: boolean }
  | { kind: 'loading'; caseId: string }
  | { kind: 'error'; caseId: string; error: Error; retry: () => void }
/** The row's element id, for the tree's aria-activedescendant (ids stay valid IDREFs) */
const rowDomId = (r: Row) =>
  (r.kind === 'item' ? `pv-item-${r.item.item_id}` : r.kind === 'group' ? `pv-group-${r.path}` : r.kind === 'case' ? `pv-case-${r.c.case_id}` : `pv-${r.kind}-${r.caseId}`).replace(/[^\w.-]/g, '_')
/** Indent of a row below a case, as a CSS variable */
const depth = (level: number) => ({ '--pv-depth': level - 2 }) as CSSProperties

/** The scan's modality, as the viewer shows it: known, or the project default marked as assumed */
function ItemModality({ item, fallback }: { item: ItemRecord; fallback: string | undefined }) {
  const { t } = useTranslation()
  const key = modalityKey(item)
  const override = useViewerSync((s) => s.modalityOverride[key])
  const m = effectiveModality(item, override ? { [key]: override } : {}, fallback)
  return <ModalityTag label={modalityText(t, m.value, m.assumed ? null : namedComponent(item))} assumed={m.assumed} />
}

export function ProjectView() {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const filter = useExplorer((s) => s.filter)
  const expanded = useExplorer((s) => s.expanded)
  const collapsed = useExplorer((s) => s.collapsed)
  const { setFilter, toggle, toggleGroup } = useExplorer.getState()
  const density = useSettings((s) => s.rowDensity)
  const activeItemId = useViewerSync((s) => s.activeItemId)
  const activeCaseId = useViewerSync((s) => s.activeCaseId)
  const project = useProject(pid)
  const glossary = useGlossary()
  const index = useImportHistory(pid).data?.index
  const { query: cases, visible: visibleCases } = useExplorerCases(pid)
  // a filter's result count is a milestone for screen readers
  const filtered = activeFilterCount(filter) > 0 || !!filter.q?.trim()
  useAnnounce(filtered && visibleCases ? t('explorer.caseCount', { count: visibleCases.length }) : null)
  const variables = useVariables(pid).data ?? []
  const prefs = usePrefs(pid)
  const byName = new Map(variables.map((v) => [v.name, v]))
  const columns = prefs.columns.map((n) => byName.get(n)).filter((v): v is Variable => v !== undefined && v.visible)
  const colorVar = prefs.colorBy ? byName.get(prefs.colorBy) : undefined
  const colors = useMemo(() => (colorVar ? levelColors(colorVar) : null), [colorVar])
  const openIds = useMemo(() => Object.keys(expanded).filter((cid) => expanded[cid]), [expanded])
  const byCase = useCallback((results: UseQueryResult<CaseDetail>[]) => Object.fromEntries(results.map((r, i) => [openIds[i], r])), [openIds])
  const expandedCases = useQueries({
    queries: openIds.map((cid) => ({ queryKey: keys.case(pid, cid), queryFn: () => api.getCase(pid, cid), enabled: !!pid })),
    combine: byCase,
  })
  const [cursor, setCursor] = useState(0)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  const { itemIds, phase, showExcluded } = filter
  const rows: Row[] = useMemo(() => {
    const out: Row[] = []
    // Item filter: an expanded case lists only the chosen items
    const only = itemIds ? new Set(itemIds) : null
    for (const c of visibleCases ?? []) {
      out.push({ kind: 'case', c })
      if (expanded[c.case_id]) {
        const detail = expandedCases[c.case_id]
        if (!detail?.data) {
          out.push(detail?.error ? { kind: 'error', caseId: c.case_id, error: detail.error, retry: () => void detail.refetch() } : { kind: 'loading', caseId: c.case_id })
          continue
        }
        const items = detail.data.items
        // Exam and series rows come only before a scan that is shown, so a filter hides empty groups
        let shown: string[] = []
        for (const s of groupScans(items)) {
          const visible = s.items.filter((item) =>
            (showExcluded || item.status !== 'excluded_upstream') && (!only || only.has(item.item_id)) && (!phase || item.phase.canonical === phase))
          if (!visible.length) continue
          const underScan = s.items.some((item) => item.scope === 'voi' && (showExcluded || item.status !== 'excluded_upstream'))
          const groups: ScanGroup[] = underScan
            ? [...s.groups, { kind: 'scan', key: `scan:${s.scanIdx}`, index: s.part ? `${s.scanIdx} ${s.part}` : s.scanIdx }]
            : s.groups
          let path = c.case_id
          let folded = false
          for (const [d, group] of groups.entries()) {
            path = `${path}/${group.key}`
            if (folded) break
            if (shown[d] !== path) {
              shown = [...shown.slice(0, d), path]
              out.push({ kind: 'group', group, caseId: c.case_id, path, level: d + 2 })
            }
            folded = !!collapsed[path]
          }
          if (!folded) for (const item of visible) out.push({ kind: 'item', item, caseId: c.case_id, level: groups.length + 2, part: s.part, inSeries: s.groups.at(-1)?.kind === 'series', underScan })
        }
      }
    }
    return out
  }, [visibleCases, expanded, collapsed, expandedCases, itemIds, phase, showExcluded])

  // Row heights come from the interface-size tokens, read on every render; the fallback, for a
  // document without the tokens, follows the size too
  const uiSize = useSettings((s) => s.uiSize)
  const rowH = tokenPx('--h-row-compact', uiSize === 'compact' ? 22 : 24)
  const thumbH = tokenPx('--h-row-thumb', uiSize === 'compact' ? 56 : 60)
  const caseH = density === 'thumbnails' ? thumbH : rowH
  // TanStack Virtual is not React-compiler compatible yet; the compiler skips this component, which is fine here
  // eslint-disable-next-line react-hooks/incompatible-library
  const virt = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (rows[i]?.kind === 'case' ? caseH : rowH),
    overscan: 8,
  })
  useEffect(() => {
    virt.measure()
  }, [caseH, rowH, virt])

  // Follow the active case (and item, when its case is expanded), like VS Code's
  // "reveal active file": the keyboard cursor moves there and the row scrolls into view
  const revealed = useRef('')
  useEffect(() => {
    if (!activeCaseId) return
    const key = `${activeCaseId}|${activeItemId ?? ''}`
    if (revealed.current === key) return
    const item = activeItemId ? rows.findIndex((r) => r.kind === 'item' && r.item.item_id === activeItemId) : -1
    const i = item >= 0 ? item : rows.findIndex((r) => r.kind === 'case' && r.c.case_id === activeCaseId)
    if (i < 0) return
    revealed.current = key
    setCursor(i)
    virt.scrollToIndex(i, { align: 'auto' })
  }, [activeCaseId, activeItemId, rows, virt])

  const activate = (r: Row | undefined, preview = true) => {
    if (!r) return
    if (r.kind === 'case') openFromExplorer(r.c.case_id, null, preview)
    if (r.kind === 'item') openFromExplorer(r.caseId, r.item.item_id, preview)
    if (r.kind === 'error') r.retry()
  }

  const onKey = (e: KeyboardEvent) => {
    const r = rows[cursor]
    const move = (i: number) => {
      const n = Math.max(0, Math.min(rows.length - 1, i))
      setCursor(n)
      virt.scrollToIndex(n)
    }
    if (e.key === 'ArrowDown') move(cursor + 1)
    else if (e.key === 'ArrowUp') move(cursor - 1)
    else if (e.key === 'ArrowRight' && r?.kind === 'case') toggle(r.c.case_id, true)
    else if (e.key === 'ArrowLeft' && r?.kind === 'case') toggle(r.c.case_id, false)
    else if (e.key === 'ArrowRight' && r?.kind === 'group') toggleGroup(r.path, true)
    else if (e.key === 'ArrowLeft' && r?.kind === 'group') toggleGroup(r.path, false)
    else if ((e.key === 'Enter' || e.key === ' ') && r?.kind === 'group') toggleGroup(r.path)
    else if (e.key === 'Enter') activate(r, false)
    else if (e.key === ' ') activate(r, true)
    else return
    e.preventDefault()
  }

  if (project.isError || cases.isError)
    return <ProblemCard error={cases.error ?? project.error} onRetry={() => { void project.refetch(); void cases.refetch() }} />

  return (
    <div className="fill">
      <div className="pv-filter-toolbar">
        <div className="pv-filter">
          <input
            className="input input-sm"
            placeholder={t('explorer.filterPlaceholder')}
            value={filter.q ?? ''}
            onChange={(e) => setFilter({ q: e.target.value })}
            aria-label={t('explorer.filterPlaceholder')}
          />
          <Icon spec={codicon('search')} />
        </div>
        <button type="button" className="icon-btn" aria-label={t('explorer.filters')} title={t('explorer.filters')} aria-expanded={filtersOpen} aria-controls="project-filter-panel" aria-pressed={filtersOpen} onClick={() => setFiltersOpen((open) => !open)}>
          <Icon spec={codicon('filter')} />
        </button>
      </div>
      <div className="pv-phase-filter"><PhaseFilter /></div>
      {filtersOpen ? (
        <div id="project-filter-panel" className="pv-filter-panel" role="region" aria-label={t('explorer.filters')}>
          <FilterFields />
        </div>
      ) : null}
      <ActiveFilterChips />
      {colorVar && colors ? <ColorLegend name={colorVar.name} colors={colors} /> : null}
      {itemIds ? <ItemFilterChip ids={itemIds} /> : null}
      {activeFilterCount(filter) > 0 ? (
        <div className="muted row pv-active-filters">
          {t('explorer.filtersActive', { count: activeFilterCount(filter) })}
          <button type="button" className="link" onClick={() => useExplorer.getState().clearFilter()}>
            {t('explorer.clearFilters')}
          </button>
        </div>
      ) : null}
      {visibleCases?.length === 0 ? (
        <div className="empty">
          {t(index?.state === 'running' ? 'explorer.indexing' : index?.state === 'ready' || activeFilterCount(filter) || filter.q ? 'explorer.noCases' : 'explorer.emptyProject')}
          {/* an empty project offers its next step (outside the tree: a tree holds only cases) */}
          {index?.state !== 'running' && index?.state !== 'ready' && !activeFilterCount(filter) && !filter.q && registry.allowed({ writes: true }) ? (
            <button type="button" className="btn btn-sm mt-2" onClick={() => runCommand('import.open')}>{t('import.title')}</button>
          ) : null}
        </div>
      ) : null}
      {/* one Tab stop: the cursor row is the active descendant, not a focused child */}
      {/* outside the tree, which holds only tree items */}
      {cases.isLoading ? <Skeleton row={density === 'thumbnails' ? 'thumb' : 'row'} /> : null}
      <div
        ref={scrollRef}
        role="tree"
        aria-label={t('view.project')}
        aria-activedescendant={rows[cursor] ? rowDomId(rows[cursor]) : undefined}
        tabIndex={0}
        onKeyDown={onKey}
        aria-busy={rows.some((r) => r.kind === 'loading') || undefined}
        className="pv-tree"
      >
        <div style={{ height: virt.getTotalSize(), position: 'relative' }}>
          {virt.getVirtualItems().map((v) => {
            const r = rows[v.index]
            if (!r) return null
            const style = { position: 'absolute' as const, top: 0, left: 0, right: 0, height: v.size, transform: `translateY(${v.start}px)` }
            const focused = v.index === cursor
            if (r.kind === 'loading')
              return (
                <div key={`l-${r.caseId}`} style={style} className="pv-loading">
                  <Skeleton count={1} decorative />
                </div>
              )
            if (r.kind === 'error')
              return (
                <div
                  key={`e-${r.caseId}`}
                  id={rowDomId(r)}
                  role="treeitem"
                  aria-level={2}
                  className="list-row pv-loading"
                  data-focused={focused}
                  style={style}
                  onClick={() => { setCursor(v.index); r.retry() }}
                >
                  <span className="text-error"><Icon spec={codicon('error')} /></span>
                  <span className="item-label">{problemMessage(r.error, t('common.error'))}</span>
                  <span className="link">{t('problemAction.retry')}</span>
                </div>
              )
            if (r.kind === 'group') {
              const open = !collapsed[r.path]
              return (
                <div
                  key={r.path}
                  id={rowDomId(r)}
                  role="treeitem"
                  aria-level={r.level}
                  aria-expanded={open}
                  className="list-row pv-group"
                  data-focused={focused}
                  style={{ ...style, ...depth(r.level) }}
                  // the label never shows a UID; the tooltip does (copyable from there)
                  title={'uid' in r.group ? r.group.uid : undefined}
                  onClick={() => { setCursor(v.index); toggleGroup(r.path) }}
                >
                  <Icon spec={codicon(open ? 'chevron-down' : 'chevron-right')} />
                  <span className="item-label">{scanGroupLabel(t, r.group)}</span>
                </div>
              )
            }
            if (r.kind === 'item') {
              const it = r.item
              const excluded = it.status === 'excluded_upstream'
              // The tree handles navigation keys; phase badges are read-only.
              return (
                <div
                  key={it.item_id}
                  id={rowDomId(r)}
                  role="treeitem"
                  aria-level={r.level}
                  aria-selected={activeItemId === it.item_id}
                  aria-disabled={excluded || undefined}
                  className="list-row pv-item"
                  data-focused={focused}
                  data-density={density}
                  data-excluded={excluded || undefined}
                  data-in-series={r.inSeries || undefined}
                  style={{ ...style, ...depth(r.level) }}
                  onClick={() => { if (!excluded) { setCursor(v.index); activate(r) } }}
                  onDoubleClick={() => !excluded && activate(r, false)}
                >
                  <PhaseChip phase={it.phase.canonical} active />
                  {/* the part goes right after the scan number, so a narrow pane cuts the scope first */}
                  <span className="item-label" title={it.scope === 'voi' ? glossary[`VOI ${it.side}`] : undefined}>{itemLabel(r.part ? { ...it, scan_idx: `${it.scan_idx} ${r.part}` } : it, t, r.underScan)}</span>
                  <ItemModality item={it} fallback={project.data?.default_modality} />
                  {it.warning_codes.length ? (
                    <span className="pv-warn pv-end" title={it.warning_codes.join(', ')}>
                      <Icon spec={codicon('warning')} />
                    </span>
                  ) : null}
                  {it.status === 'missing' ? <span className="badge" data-tone="error">{t('explorer.missing')}</span> : null}
                </div>
              )
            }
            const c = r.c
            const open = expanded[c.case_id] === true
            const swatch = colorVar && colors ? levelColor(colors, c.variables[colorVar.name] ?? null) : null
            return (
              <div
                key={c.case_id}
                id={rowDomId(r)}
                role="treeitem"
                aria-level={1}
                aria-expanded={open}
                aria-selected={activeCaseId === c.case_id}
                className="list-row pv-case"
                data-focused={focused}
                data-excluded={c.excluded || undefined}
                data-swatch={swatch ? true : undefined}
                // Colour-by variable: a left stripe in the categorical palette
                style={swatch ? { ...style, '--swatch': swatch } as CSSProperties : style}
                data-color={swatch ? String(c.variables[colorVar?.name ?? '']) : undefined}
                onClick={() => { setCursor(v.index); activate(r) }}
                onDoubleClick={() => activate(r, false)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  useCaseMenu.getState().open(c.case_id, e.clientX, e.clientY)
                }}
              >
                {/* for the mouse; the keyboard uses ←/→ and the row's aria-expanded */}
                <button
                  type="button"
                  className="icon-btn pv-twisty"
                  tabIndex={-1}
                  aria-hidden="true"
                  onClick={(e) => { e.stopPropagation(); toggle(c.case_id) }}
                >
                  <Icon spec={codicon(open ? 'chevron-down' : 'chevron-right')} />
                </button>
                {density === 'thumbnails' ? <CaseThumb pid={pid} c={c} /> : null}
                <span className="pv-case-body">
                  <span className="pv-case-line">
                    <span className="mono panel-size" title={c.case_id}>{c.case_id}</span>
                    {density === 'compact' && columns.length ? <span className="pv-case-vars" title={columns.map((v) => varText(c, v)).join(' · ')}><VarColumns c={c} columns={columns} /></span> : null}
                    <span className="row-1 pv-end">
                      {c.n_warnings ? (
                        <span className="pv-warn small" title={t('explorer.warnings', { count: c.n_warnings })}>
                          <Icon spec={codicon('warning')} />
                          {c.n_warnings}
                        </span>
                      ) : null}
                      <span title={rollupTitle(t, c)}>
                        <StatusIcon status={c.curation_status} named />
                      </span>
                    </span>
                  </span>
                  {density === 'thumbnails' ? (
                    <span className="muted pv-case-meta" title={[...columns.map((v) => varText(c, v)), ...c.phases, ...(c.has_voi_L || c.has_voi_R ? [t('explorer.voi')] : []), ...(c.excluded ? [t('explorer.excluded')] : [])].join(' · ') || undefined}>
                      <VarColumns c={c} columns={columns} />
                      {c.phases.map((p) => (
                        <PhaseChip key={p} phase={p} active />
                      ))}
                      {c.has_voi_L || c.has_voi_R ? <span className="badge">{t('explorer.voi')}</span> : null}
                      {c.excluded ? <span className="badge">{t('explorer.excluded')}</span> : null}
                    </span>
                  ) : null}
                </span>
              </div>
            )
          })}
        </div>
      </div>
      {/* no count before the cases are in: "0 cases" would be wrong while loading */}
      <div className="muted pv-footer">
        {visibleCases ? t('explorer.caseCount', { count: visibleCases.length }) : t('common.loading')}
      </div>
      <CaseMenu />
    </div>
  )
}

/** The Explorer shows only the items sent from a dashboard selection; clearable */
function ItemFilterChip({ ids }: { ids: string[] }) {
  const { t } = useTranslation()
  return (
    <div className="pv-chip-row">
      <span className="badge item-filter-chip" data-tone="accent" title={ids.join('\n')}>
        <Icon spec={codicon('filter')} />
        {t('explorer.itemFilter', { count: ids.length })}
        <button
          type="button"
          className="icon-btn pv-chip-close"
          aria-label={t('explorer.clearItemFilter')}
          title={t('explorer.clearItemFilter')}
          onClick={() => useExplorer.getState().setItemIds(null)}
        >
          <Icon spec={codicon('close')} />
        </button>
      </span>
    </div>
  )
}

/** Header menu: which case-level variables show as columns, and which one colours the rows */
function ColumnsMenu() {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const vars = useVariables(pid).data ?? []
  const prefs = usePrefs(pid)
  const { toggleColumn, setColorBy } = useExplorerPrefs.getState()
  const cols = columnable(vars)
  const colors = colorable(vars)
  return (
    <Menu.Root>
      <Menu.Trigger className="icon-btn" aria-label={t('explorer.columns')} title={t('explorer.columns')}>
        <Icon spec={codicon('symbol-variable')} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="overlay menu" align="end" sideOffset={2}>
          <Menu.Label className="menu-label">{t('explorer.showColumns')}</Menu.Label>
          {cols.length === 0 ? <Menu.Item className="menu-item" disabled>{t('explorer.noVariables')}</Menu.Item> : null}
          {cols.map((v) => (
            <Menu.CheckboxItem key={v.name} className="menu-item" checked={prefs.columns.includes(v.name)} onSelect={(e) => e.preventDefault()} onCheckedChange={() => toggleColumn(pid, v.name)}>
              <Icon spec={codicon(prefs.columns.includes(v.name) ? 'check' : 'blank')} />
              {v.name}
            </Menu.CheckboxItem>
          ))}
          <Menu.Separator className="menu-sep" />
          <Menu.Label className="menu-label">{t('explorer.colorBy')}</Menu.Label>
          <Menu.RadioGroup value={prefs.colorBy ?? ''} onValueChange={(v) => setColorBy(pid, v || null)}>
            <Menu.RadioItem value="" className="menu-item">
              <Icon spec={codicon(prefs.colorBy ? 'blank' : 'check')} />
              {t('common.none')}
            </Menu.RadioItem>
            {colors.map((v) => (
              <Menu.RadioItem key={v.name} value={v.name} className="menu-item">
                <Icon spec={codicon(prefs.colorBy === v.name ? 'check' : 'blank')} />
                {v.name}
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}

/** Legend for the colour-by variable, under the filter box */
function ColorLegend({ name, colors }: { name: string; colors: Map<string, string> }) {
  return (
    <div className="color-legend" aria-label={name}>
      <span className="muted">{name}</span>
      {[...colors].map(([value, color]) => (
        <span key={value} className="color-legend-item">
          <span className="dot" style={{ background: color }} />
          {value}
        </span>
      ))}
    </div>
  )
}

export function ProjectViewActions() {
  const { t } = useTranslation()
  const density = useSettings((s) => s.rowDensity)
  const set = useSettings((s) => s.set)
  const anyExpanded = useExplorer((s) => Object.values(s.expanded).some(Boolean))
  return (
    <>
      <ColumnsMenu />
      <button
        type="button"
        className="icon-btn"
        aria-label={t(density === 'thumbnails' ? 'explorer.compactRows' : 'explorer.thumbnailRows')}
        title={t(density === 'thumbnails' ? 'explorer.compactRows' : 'explorer.thumbnailRows')}
        onClick={() => set({ rowDensity: density === 'thumbnails' ? 'compact' : 'thumbnails' })}
      >
        <Icon spec={codicon(density === 'thumbnails' ? 'list-flat' : 'list-tree')} />
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label={t('explorer.collapseAll')}
        title={t('explorer.collapseAll')}
        disabled={!anyExpanded}
        onClick={() => useExplorer.setState({ expanded: {} })}
      >
        <Icon spec={codicon('collapse-all')} />
      </button>
    </>
  )
}
