// Shell layout state: pane sizes are shared by every project of the browser, the rest is per project.
import { create } from 'zustand'

/** Pane sizes, global per browser */
interface Sizes {
  sidebarWidth: number
  inspectorWidth: number
  /** Height set by the user (sash, maximize), shown at most `panelMaxHeight` of the window;
   *  `null` = the automatic default (`panelAutoHeight`) */
  panelHeight: number | null
}
type Size = keyof Sizes

/** Per-project layout */
interface ProjectLayout {
  sidebarVisible: boolean
  panelVisible: boolean
  /** Open (the rail and the active section) or rail-only */
  inspectorVisible: boolean
  /** The Inspector section last shown per editor type */
  inspectorActive: Record<string, string>
  activeView: string
  activePanelTab: string
  /** Bottom panel visibility per editor type; unknown types use `panelDefault` */
  panelByEditor: Record<string, boolean>
  /** The view last opened in each activity-bar group */
  lastViewByGroup: Record<string, string>
}

type LayoutState = Sizes & ProjectLayout
type Pane = 'sidebar' | 'inspector'
/** Panes hidden because the window is too narrow, over the user's saved choice (never persisted);
 *  the Inspector keeps its rail */
type AutoHidden = Record<Pane, boolean>

export const PANE_LIMITS = {
  sidebarWidth: { min: 200, max: 640 },
  inspectorWidth: { min: 240, max: 560 },
  panelHeight: { min: 100 },
} as const
export const panelMaxHeight = (viewportHeight: number) => Math.max(PANE_LIMITS.panelHeight.min, viewportHeight - 200)
/** The editor area never gets narrower than this while a side pane can give way */
export const MIN_EDITOR = 560
/** Horizontal space beside the activity bar that is neither a pane nor the editor: the two region
 *  gutters (a sash on each side of the editor, or a sash and the right margin) */
export const GUTTERS = 2 * 6

/** Editors that fill the height with a form or charts (radiomics settings, a dashboard, a task, project
 *  settings): the panel starts closed there; elsewhere (welcome, queue, tables) it starts open */
const FULL_HEIGHT = new Set(['radiomics', 'run', 'task', 'settings', 'segmentations'])
/** Editors whose panel stays closed until a panel tab has content for them: a case tab
 *  opens it for a feature row or a problem of its item, so the viewer keeps the height otherwise */
const CONTENT_FIRST = new Set(['case'])
const panelDefault = (editorType: string | null) => !FULL_HEIGHT.has(editorType ?? '') && !CONTENT_FIRST.has(editorType ?? '')
/** Default panel height: at most 220 px and about 20 % of the window */
export const panelAutoHeight = (viewport: number) => Math.min(220, Math.round(viewport * 0.2))
/** The former fixed default, which every save stored: read as "automatic" */
const OLD_DEFAULT_HEIGHT = 220

const SIZE_DEFAULTS: Sizes = { sidebarWidth: 300, inspectorWidth: 300, panelHeight: null }
const PROJECT_DEFAULTS: ProjectLayout = {
  sidebarVisible: true,
  panelVisible: true,
  inspectorVisible: true,
  inspectorActive: {},
  activeView: 'project',
  activePanelTab: 'measurements',
  panelByEditor: {},
  lastViewByGroup: {},
}
const SIZE_KEYS = Object.keys(SIZE_DEFAULTS) as Size[]
const PROJECT_KEYS = Object.keys(PROJECT_DEFAULTS) as (keyof ProjectLayout)[]
const NO_AUTO_HIDE: AutoHidden = { sidebar: false, inspector: false }

const key = (pid: string) => `rw.layout.${pid}`
const SIZES_KEY = 'rw.layout.sizes'

export const sidebarShown = (s: { sidebarVisible: boolean; autoHidden: AutoHidden }) => s.sidebarVisible && !s.autoHidden.sidebar
export const inspectorShown = (s: { inspectorVisible: boolean; autoHidden: AutoHidden }) => s.inspectorVisible && !s.autoHidden.inspector

function read<T>(storageKey: string): Partial<T> | null {
  try {
    const raw = localStorage.getItem(storageKey)
    const parsed: unknown = raw === null ? null : JSON.parse(raw)
    return parsed !== null && typeof parsed === 'object' ? (parsed as Partial<T>) : null
  } catch {
    return null
  }
}

function write(storageKey: string, data: object) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(data))
  } catch {
    // session-only layout
  }
}

interface Store extends LayoutState {
  pid: string | null
  autoHidden: AutoHidden
  /** Window space at the last fit: the width beside the activity bar and the height. The width is
   *  unbounded until a project's first fit, which may then hide panes (not persisted) */
  viewport: { width: number; height: number }
  /** Whether the active editor has Inspector sections, as of the last fit (not persisted) */
  hasInspector: boolean
  /** Width of the Inspector's section rail, as of the last fit (not persisted) */
  railWidth: number
  /** Type of the active editor tab (not persisted) */
  editorType: string | null
  setEditorType: (type: string | null) => void
  /** Which panel tabs have content for the active item (not persisted) */
  panelContent: Record<string, boolean>
  /** A panel tab reports whether it has content; a content-first editor (a case tab) opens its
   *  panel on the first tab with content and closes it when none has, unless the user chose */
  setPanelContent: (tab: string, has: boolean) => void
  load: (pid: string) => void
  set: (patch: Partial<LayoutState>) => void
  /** Writes the layout to storage; a sash drag changes the size unsaved and persists once at its end */
  persist: () => void
  /** A side pane's toggle acts on what is shown: an auto-hidden pane comes back */
  toggle: (k: 'sidebarVisible' | 'panelVisible' | 'inspectorVisible') => void
  showView: (id: string) => void
  showPanelTab: (id: string) => void
  /** Selects a section, remembered for the active editor type; the Inspector stays open or rail-only */
  selectInspectorSection: (id: string) => void
  /** Opens the Inspector on a section */
  showInspectorSection: (id: string) => void
  rememberView: (group: string, viewId: string) => void
  /** Unsaved, for a live sash drag (the sash keeps it within its bounds) */
  setSize: (k: Size, px: number) => void
  /** Back to the default size (a sash's Enter) */
  resetSize: (k: Size) => void
  /** Hides side panes the window has no room for (the Inspector to its rail first) and brings them back
   *  when it has. `width` excludes the activity bar; the Inspector's `rail` always takes its width while the
   *  editor has sections. Returns the panes whose shown state changed, for an announcement */
  fitToWindow: (width: number, height: number, hasInspector: boolean, rail: number) => { hidden: Pane[]; restored: Pane[] }
}

function saveProject(s: Store) {
  if (!s.pid) return
  write(key(s.pid), Object.fromEntries(PROJECT_KEYS.map((k) => [k, s[k]])))
}

function saveSizes(s: Store) {
  write(SIZES_KEY, Object.fromEntries(SIZE_KEYS.map((k) => [k, s[k]])))
}

/** Stored sizes within their limits; anything missing or invalid is the default. The window bounds
 *  the panel height only where it is shown, so a short window never shrinks the saved height */
function sizesFrom(stored: Partial<Sizes>): Sizes {
  const width = (k: 'sidebarWidth' | 'inspectorWidth', px: unknown) =>
    typeof px === 'number' ? Math.max(PANE_LIMITS[k].min, Math.min(PANE_LIMITS[k].max, px)) : SIZE_DEFAULTS[k]
  return {
    sidebarWidth: width('sidebarWidth', stored.sidebarWidth),
    inspectorWidth: width('inspectorWidth', stored.inspectorWidth),
    panelHeight: typeof stored.panelHeight === 'number' ? Math.max(PANE_LIMITS.panelHeight.min, stored.panelHeight) : null,
  }
}

/** A side pane grows until the editor keeps `MIN_EDITOR`, within its own limits */
export function sidePaneMax(s: Store, k: 'sidebarWidth' | 'inspectorWidth') {
  const other = k === 'sidebarWidth' ? (s.hasInspector && inspectorShown(s) ? s.inspectorWidth : 0) : sidebarShown(s) ? s.sidebarWidth : 0
  const rail = s.hasInspector ? s.railWidth : 0
  const { min, max } = PANE_LIMITS[k]
  return Math.max(min, Math.min(max, s.viewport.width - GUTTERS - MIN_EDITOR - rail - other))
}

/** The panel of a content-first editor follows its content (never remembered) */
function followContent() {
  const s = useLayout.getState()
  const type = s.editorType ?? ''
  if (!CONTENT_FIRST.has(type) || s.panelByEditor[type] !== undefined) return
  const tab = Object.keys(s.panelContent).find((k) => s.panelContent[k])
  if (!tab) {
    if (s.panelVisible) useLayout.setState({ panelVisible: false })
  } else if (!s.panelVisible) useLayout.setState({ panelVisible: true, activePanelTab: s.panelContent[s.activePanelTab] ? s.activePanelTab : tab })
}

export const useLayout = create<Store>()((set, get) => ({
  ...SIZE_DEFAULTS,
  ...PROJECT_DEFAULTS,
  pid: null,
  autoHidden: NO_AUTO_HIDE,
  viewport: { width: Infinity, height: Infinity },
  hasInspector: true,
  railWidth: 0,
  editorType: null,
  setEditorType: (type) => {
    const s = get()
    if (s.editorType === type) return
    set({ editorType: type, panelVisible: s.panelByEditor[type ?? ''] ?? panelDefault(type) })
    followContent()
  },
  panelContent: {},
  setPanelContent: (tab, has) => {
    const cur = get().panelContent
    if (tab in cur && cur[tab] === has) return
    set((s) => ({ panelContent: { ...s.panelContent, [tab]: has } }))
    followContent()
  },
  load: (pid) => {
    const stored = read<LayoutState>(key(pid)) ?? {}
    let global = read<Sizes>(SIZES_KEY)
    // sizes used to be stored per project: the first project that has some hands them over
    if (!global && SIZE_KEYS.some((k) => k in stored)) {
      global = { sidebarWidth: stored.sidebarWidth, inspectorWidth: stored.inspectorWidth, panelHeight: stored.panelHeight === OLD_DEFAULT_HEIGHT ? null : stored.panelHeight }
      write(SIZES_KEY, sizesFrom(global))
    }
    // only the known keys: anything else stored (e.g. old sizes or folded sections) is dropped
    const project = Object.fromEntries(PROJECT_KEYS.filter((k) => k in stored).map((k) => [k, stored[k]]))
    // panes the window hides stay hidden: the next fit announces only what changes
    set((s) => ({ ...PROJECT_DEFAULTS, ...project, ...sizesFrom(global ?? {}), pid, editorType: null, panelContent: {}, viewport: { ...s.viewport, width: Infinity } }))
  },
  set: (patch) => {
    // a panel shown or hidden by the user is remembered for the active editor type
    const s = get()
    const extra: Partial<Store> = {}
    if (patch.panelVisible !== undefined) extra.panelByEditor = { ...s.panelByEditor, [s.editorType ?? '']: patch.panelVisible }
    // the user's choice wins over an automatic hide
    if (patch.sidebarVisible !== undefined || patch.inspectorVisible !== undefined) {
      extra.autoHidden = {
        sidebar: patch.sidebarVisible === undefined && s.autoHidden.sidebar,
        inspector: patch.inspectorVisible === undefined && s.autoHidden.inspector,
      }
    }
    set({ ...patch, ...extra })
    saveProject(get())
    if (SIZE_KEYS.some((k) => k in patch)) saveSizes(get())
  },
  persist: () => {
    saveProject(get())
    saveSizes(get())
  },
  toggle: (k) => {
    const s = get()
    const shown = k === 'sidebarVisible' ? sidebarShown(s) : k === 'inspectorVisible' ? inspectorShown(s) : s.panelVisible
    s.set({ [k]: !shown })
  },
  // Clicking the active view's icon collapses the side bar, like VS Code
  showView: (id) => {
    const s = get()
    if (s.activeView === id && sidebarShown(s)) s.set({ sidebarVisible: false })
    else s.set({ activeView: id, sidebarVisible: true })
  },
  showPanelTab: (id) => get().set({ activePanelTab: id, panelVisible: true }),
  selectInspectorSection: (id) => {
    const s = get()
    s.set({ inspectorActive: { ...s.inspectorActive, [s.editorType ?? '']: id } })
  },
  showInspectorSection: (id) => {
    get().selectInspectorSection(id)
    get().set({ inspectorVisible: true })
  },
  rememberView: (group, viewId) => {
    const s = get()
    if (s.lastViewByGroup[group] !== viewId) s.set({ lastViewByGroup: { ...s.lastViewByGroup, [group]: viewId } })
  },
  setSize: (k, px) => set({ [k]: px }),
  resetSize: (k) => get().set({ [k]: SIZE_DEFAULTS[k] }),
  fitToWindow: (width, height, hasInspector, rail) => {
    const s = get()
    const room = width - GUTTERS - (hasInspector ? rail : 0)
    const fits = (sidebar: boolean, inspector: boolean) => room - (sidebar ? s.sidebarWidth : 0) - (inspector ? s.inspectorWidth : 0) >= MIN_EDITOR
    // A pane is hidden only when the window narrows or the Inspector appears, so one the user shows on a
    // narrow window stays until it narrows again; a hidden pane comes back as soon as it fits
    const narrowed = width < s.viewport.width
    const hide = (p: Pane, may: boolean, fit: boolean) => !fit && (may || s.autoHidden[p])
    // an Inspector with nothing for the active editor takes no room, not even its rail, and keeps its state
    const inspector = s.inspectorVisible && (hasInspector ? hide('inspector', narrowed || !s.hasInspector, fits(s.sidebarVisible, true)) : s.autoHidden.inspector)
    const sidebar = s.sidebarVisible && hide('sidebar', narrowed, fits(true, hasInspector && s.inspectorVisible && !inspector))
    const autoHidden = { inspector, sidebar }
    const shown = { inspector: s.inspectorVisible && hasInspector, sidebar: s.sidebarVisible }
    const panes: Pane[] = ['inspector', 'sidebar']
    const hidden = panes.filter((p) => autoHidden[p] && !s.autoHidden[p])
    const restored = panes.filter((p) => !autoHidden[p] && s.autoHidden[p] && shown[p]).reverse()
    const changed = inspector !== s.autoHidden.inspector || sidebar !== s.autoHidden.sidebar
    set({ viewport: { width, height }, hasInspector, railWidth: rail, ...(changed ? { autoHidden } : {}) })
    return { hidden, restored }
  },
}))
