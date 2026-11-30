import { api, fetchSettled, keys, queryClient, useItem, type CaseFilter, type CaseSummary, type QCWarning } from '../../api'
import i18n from '../../i18n'
import { createElement, lazy, Suspense } from 'react'

import { openEditor, registry, toast, useWorkbench } from '../../shell'
import { navPosition, useLayout, useNavContext, useViewerSync } from '../../state'
import { codicon } from '../../theme'
import { nextProblem, ProblemsPanel, useProblemsBadge } from './ProblemsPanel'
import { openItem } from './navigate'
import { ProjectView, ProjectViewActions } from './ProjectView'
import { QuickOpenCases } from './QuickOpen'
import { SearchView } from './SearchView'
import { activeFilterCount, useExplorer } from './store'

const DataBrowser = lazy(() => import('./DataBrowser').then((m) => ({ default: m.DataBrowser })))
const DataBrowserEditor = () => createElement(Suspense, { fallback: null }, createElement(DataBrowser))

export { openItem, openInContext, openFromExplorer, showItemsInExplorer } from './navigate'
export { explorerSelection, type ExplorerSelection } from './selection'

export const useExplorerFilter = (): Readonly<CaseFilter> => useExplorer((s) => s.filter)


/** Apply variable, phase and text filters to the Explorer and show the Project view */
export function showFiltersInExplorer(f: { vars: Record<string, string>; phase: string; q: string }) {
  useExplorer.getState().setFilter({ vars: f.vars, phase: f.phase, q: f.q })
  useLayout.getState().showView('project')
}

function useProblemsContent() {
  const pid = useWorkbench((s) => s.pid) ?? ''
  const iid = useViewerSync((s) => s.activeItemId)
  return (useItem(pid, iid).data?.warning_codes.length ?? 0) > 0
}

function stepCase(delta: 1 | -1) {
  const { activeCaseId: cur, activeItemId } = useViewerSync.getState()
  const nav = useNavContext.getState()
  const pos = navPosition(nav, cur, activeItemId)
  if (pos !== null) {
    const next = nav.entries[pos + delta]
    if (!next) {
      toast({ message: i18n.t(delta > 0 ? 'nav.endOf' : 'nav.startOf', { list: nav.label }) })
      return
    }
    nav.setIndex(pos + delta)
    openItem(next.caseId, next.itemId, true)
    return
  }
  const order = useExplorer.getState().order
  if (!order.length) return
  const i = cur ? order.indexOf(cur) : -1
  const next = order[Math.max(0, Math.min(order.length - 1, i + delta))]
  if (next && next !== cur) openItem(next, null, true)
}

/** The next case in Explorer order that is not fully reviewed, after the active one, wrapping around */
async function nextUnreviewed() {
  const pid = useWorkbench.getState().pid
  if (!pid) return
  const filter = useExplorer.getState().filter
  const cases = await fetchSettled(queryClient, keys.cases(pid, filter), () => api.listCases(pid, filter))
  const cur = useViewerSync.getState().activeCaseId
  const next = pickNextUnreviewed(cases, cur)
  if (!next) {
    toast({ message: i18n.t('nav.allReviewed'), tone: 'ok' })
    return
  }
  useNavContext.getState().clear()
  openItem(next.case_id, null, true)
}

export function pickNextUnreviewed(cases: CaseSummary[], current: string | null): CaseSummary | undefined {
  const i = current ? cases.findIndex((c) => c.case_id === current) : -1
  const rest = [...cases.slice(i + 1), ...cases.slice(0, i + 1)]
  return rest.find((c) => c.review_state !== 'reviewed' && c.case_id !== current && !c.excluded)
}

export function registerExplorer() {
  registry.editor({
    type: 'data-browser',
    component: DataBrowserEditor,
    id: () => 'data-browser',
    title: () => i18n.t('browser.title'),
    icon: () => codicon('list-tree'),
    path: (pid) => `/p/${pid}/browser`,
    match: (path) => (path === '/browser' ? {} : null),
  })
  registry.command({
    id: 'explorer.dataBrowser',
    title: 'browser.open',
    category: 'cat.navigate',
    menuGroup: 3,
    enabled: () => useWorkbench.getState().pid !== null,
    run: () => openEditor('data-browser', {}),
  })
  // Opening a project shows its own filter and expanded cases
  useWorkbench.subscribe((s, prev) => {
    if (s.pid && s.pid !== prev.pid) useExplorer.getState().openProject(s.pid)
  })
  registry.view({
    id: 'project', group: 'explorer',
    title: 'view.project',
    icon: codicon('files'),
    order: 10,
    component: ProjectView,
    actions: ProjectViewActions,
  })
  registry.view({
    id: 'search', group: 'explorer',
    title: 'view.search',
    icon: codicon('search'),
    order: 80,
    component: SearchView,
    useBadge: () => {
      const f = useExplorer((s) => s.filter)
      return activeFilterCount(f) || null
    },
  })
  registry.panelTab({ id: 'problems', title: 'panel.problems', order: 20, component: ProblemsPanel, useBadge: useProblemsBadge, useHasContent: useProblemsContent })
  registry.quickOpenProvider({ id: 'cases', order: 10, component: QuickOpenCases })
  registry.command({ id: 'explorer.nextCase', title: 'cmd.nextCase', category: 'cat.navigate', keybinding: 'alt+down', menuGroup: 1, run: () => stepCase(1) })
  registry.command({ id: 'explorer.prevCase', title: 'cmd.prevCase', category: 'cat.navigate', keybinding: 'alt+up', menuGroup: 1, run: () => stepCase(-1) })
  registry.command({ id: 'explorer.nextUnreviewed', title: 'cmd.nextUnreviewed', category: 'cat.navigate', keybinding: 'alt+shift+down', keywords: ['kw.review', 'kw.todo'], menuGroup: 1, run: () => void nextUnreviewed() })
  registry.command({
    id: 'explorer.nextProblem',
    title: 'cmd.nextProblem',
    category: 'cat.navigate',
    keybinding: 'f8',
    keywords: ['kw.warning'],
    menuGroup: 1,
    run: () => {
      const pid = useWorkbench.getState().pid
      if (!pid) return
      void fetchSettled(queryClient, keys.warnings(pid), () => api.listWarnings(pid)).then((ws: QCWarning[]) => nextProblem(ws))
    },
  })
  registry.command({ id: 'explorer.clearNavContext', title: 'nav.clear', category: 'cat.navigate', menuGroup: 2, enabled: () => useNavContext.getState().label !== null, run: () => useNavContext.getState().clear() })
  registry.command({
    id: 'explorer.clearFilters',
    title: 'explorer.clearFilters',
    category: 'cat.navigate',
    menuGroup: 2,
    run: () => useExplorer.getState().clearFilter(),
  })
}
