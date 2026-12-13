import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import type { CaseFilter, CaseSummary } from '../../api'

interface ProjectState {
  filter: CaseFilter
  expanded: Record<string, boolean>
  /** Exam and series rows the user folded, by their tree path */
  collapsed: Record<string, boolean>
}

interface ExplorerState extends ProjectState {
  /** The project whose filter and expanded cases these are */
  pid: string | null
  /** Each project's filter and expanded cases, kept across reloads */
  byProject: Record<string, ProjectState>
  /** Case ids in the current filtered order, for Alt+↓ / Alt+↑ */
  order: string[]
  /** Show a project's own filter and expanded cases (none the first time) */
  openProject: (pid: string) => void
  setFilter: (patch: Partial<CaseFilter>) => void
  /** Set one `var.{name}` filter; empty removes it */
  setVarFilter: (name: string, value: string) => void
  clearFilter: () => void
  /** Only these items (and their cases); null clears */
  setItemIds: (ids: string[] | null) => void
  toggle: (cid: string, open?: boolean) => void
  toggleGroup: (path: string, open?: boolean) => void
  setOrder: (ids: string[]) => void
}

export const useExplorer = create<ExplorerState>()(persist((set) => ({
  pid: null,
  byProject: {},
  filter: {},
  expanded: {},
  collapsed: {},
  order: [],
  openProject: (pid) => set((s) => ({ pid, filter: s.byProject[pid]?.filter ?? {}, expanded: s.byProject[pid]?.expanded ?? {}, collapsed: s.byProject[pid]?.collapsed ?? {}, order: [] })),
  setFilter: (patch) => set((s) => ({ filter: { ...s.filter, ...patch } })),
  setVarFilter: (name, value) =>
    set((s) => {
      const vars = { ...s.filter.vars }
      if (value) vars[name] = value
      else delete vars[name]
      return { filter: { ...s.filter, vars } }
    }),
  clearFilter: () => set({ filter: {} }),
  setItemIds: (ids) =>
    set((s) => {
      const { itemIds: _drop, ...rest } = s.filter
      void _drop
      return { filter: ids ? { ...rest, itemIds: [...new Set(ids)] } : rest }
    }),
  // a collapsed case drops its key, so the kept state holds only open cases
  toggle: (cid, open) =>
    set((s) => {
      const { [cid]: was, ...rest } = s.expanded
      return { expanded: (open ?? !was) ? { ...rest, [cid]: true } : rest }
    }),
  toggleGroup: (path, open) =>
    set((s) => {
      const { [path]: was, ...rest } = s.collapsed
      return { collapsed: (open ?? !!was) ? rest : { ...rest, [path]: true } }
    }),
  setOrder: (order) => set({ order }),
}), { name: 'rw.explorer.state', partialize: ({ byProject }) => ({ byProject }) }))

// Every change of the filter, the expanded cases or the folded groups is the open project's to keep
useExplorer.subscribe((s, prev) => {
  if (s.pid && (s.filter !== prev.filter || s.expanded !== prev.expanded || s.collapsed !== prev.collapsed))
    useExplorer.setState({ byProject: { ...s.byProject, [s.pid]: { filter: s.filter, expanded: s.expanded, collapsed: s.collapsed } } })
})

export const activeFilterCount = (f: CaseFilter) =>
  [f.phase, f.status, f.warning, f.voi, f.showExcluded, f.itemIds].filter(Boolean).length +
  Object.values(f.vars ?? {}).filter(Boolean).length

/** The text filter, applied on the client: a substring of the case or patient id, in any letter case */
export const caseMatches = (c: CaseSummary, q: string | undefined) =>
  `${c.case_id}\n${c.patient_id ?? ''}`.toLowerCase().includes((q ?? '').trim().toLowerCase())

interface ViewPrefs {
  columns: string[]
  colorBy: string | null
}
interface ExplorerPrefs {
  byProject: Record<string, ViewPrefs>
  toggleColumn: (pid: string, name: string) => void
  setColorBy: (pid: string, name: string | null) => void
}
const EMPTY: ViewPrefs = { columns: [], colorBy: null }

export const useExplorerPrefs = create<ExplorerPrefs>()(
  persist(
    (set) => ({
      byProject: {},
      toggleColumn: (pid, name) =>
        set((s) => {
          const cur = s.byProject[pid] ?? EMPTY
          const columns = cur.columns.includes(name) ? cur.columns.filter((c) => c !== name) : [...cur.columns, name]
          return { byProject: { ...s.byProject, [pid]: { ...cur, columns } } }
        }),
      setColorBy: (pid, colorBy) =>
        set((s) => ({ byProject: { ...s.byProject, [pid]: { ...(s.byProject[pid] ?? EMPTY), colorBy } } })),
    }),
    { name: 'rw.explorer' },
  ),
)

export const usePrefs = (pid: string): ViewPrefs => useExplorerPrefs((s) => s.byProject[pid] ?? EMPTY)
