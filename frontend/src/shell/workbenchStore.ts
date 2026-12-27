// Workbench controller: editor tabs (dockview), palette state, toasts. No domain logic.
import type { DockviewApi } from 'dockview-react'
import { create } from 'zustand'

import { registry } from './registry'
import { problemButton, problemToastText } from '../lib/problem'

export interface EditorParams {
  type: string
  preview?: boolean
  [k: string]: unknown
}

export interface Toast {
  id: number
  message: string
  tone?: 'info' | 'ok' | 'warn' | 'error'
  action?: { label: string; run: () => void }
  /** Same key → one toast with a count; default: tone + message */
  key?: string
  /** Stays until dismissed; default for errors and warnings */
  sticky?: boolean
  /** How many times this toast was raised */
  count?: number
}

/** At most this many toasts; transient ones make room first */
const MAX_TOASTS = 4

interface WorkbenchState {
  pid: string | null
  dock: DockviewApi | null
  active: EditorParams | null
  palette: null | 'commands' | 'quickopen'
  toasts: Toast[]
  /** Bumped when the active editor's URL inputs change outside its params (e.g. viewer layout) */
  urlToken: number
  /** The active params correct what the tab already named: no history entry of their own */
  correctsUrl: boolean
  setDock: (dock: DockviewApi | null) => void
  setActive: (p: EditorParams | null, correctsUrl?: boolean) => void
  openPalette: (mode: 'commands' | 'quickopen' | null) => void
  toast: (t: Omit<Toast, 'id' | 'count'>) => void
  dismissToast: (id: number) => void
}

let toastId = 0

export const useWorkbench = create<WorkbenchState>()((set) => ({
  pid: null,
  dock: null,
  active: null,
  palette: null,
  toasts: [],
  urlToken: 0,
  correctsUrl: false,
  setDock: (dock) => set({ dock }),
  setActive: (active, correctsUrl = false) => set({ active, correctsUrl }),
  openPalette: (palette) => set({ palette }),
  // Timing (auto-dismiss, pause on hover or focus) lives in the Toasts component
  toast: (t) =>
    set((s) => {
      const key = t.key ?? `${t.tone ?? 'info'}:${t.message}`
      const sticky = t.sticky ?? (t.tone === 'error' || t.tone === 'warn')
      const same = s.toasts.find((x) => x.key === key)
      if (same) return { toasts: s.toasts.map((x) => (x === same ? { ...x, ...t, key, sticky, count: (x.count ?? 1) + 1 } : x)) }
      const toasts = [...s.toasts, { ...t, key, sticky, count: 1, id: ++toastId }]
      while (toasts.length > MAX_TOASTS) {
        const transient = toasts.findIndex((x) => !x.sticky)
        toasts.splice(transient >= 0 ? transient : 0, 1)
      }
      return { toasts }
    }),
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}))

/** An open asked for while the editor area (lazy) is still loading; run once it is ready */
let pendingOpen: { pid: string; args: Parameters<typeof openEditor> } | null = null

/** EditorArea: open what was asked for while it loaded; returns it, so a dock that is disposed
 *  again at once (React StrictMode mounts twice in dev) can hand it back with `requeueOpen` */
export function flushPendingOpen(pid: string): Parameters<typeof openEditor> | null {
  const p = pendingOpen
  pendingOpen = null
  if (!p || p.pid !== pid) return null
  openEditor(...p.args)
  return p.args
}

export function requeueOpen(pid: string, args: Parameters<typeof openEditor>) {
  pendingOpen ??= { pid, args }
}

/** Open (or focus) an editor tab. Preview tabs reuse one slot until pinned. */
export function openEditor(type: string, params: Record<string, unknown> = {}, opts: { preview?: boolean } = {}) {
  const dock = useWorkbench.getState().dock
  const contrib = registry.getEditor<Record<string, unknown>>(type)
  if (!contrib || !registry.allowed(contrib)) return
  if (!dock) {
    // the last request wins, like a click that replaces the preview tab
    const pid = useWorkbench.getState().pid
    if (pid) pendingOpen = { pid, args: [type, params, opts] }
    return
  }
  const id = contrib.id(params)
  const existing = dock.getPanel(id)
  if (existing) {
    const patch = opts.preview ? params : { ...params, preview: false }
    if (JSON.stringify({ ...existing.params, ...patch }) !== JSON.stringify(existing.params)) updateActiveParams(id, patch)
    existing.api.setActive()
    return
  }
  const preview = opts.preview ?? false
  const previewPanel = preview ? dock.panels.find((p) => (p.params as EditorParams | undefined)?.preview) : undefined
  const position = previewPanel
    ? { referencePanel: previewPanel.id, direction: 'within' as const }
    : dock.activePanel
      ? { referencePanel: dock.activePanel.id, direction: 'within' as const }
      : undefined
  dock.addPanel({
    id,
    component: 'editor',
    tabComponent: 'editorTab',
    title: contrib.title(params),
    params: { type, ...params, preview },
    position,
  })
  previewPanel?.api.close()
}

export function pinEditor(panelId: string) {
  const p = useWorkbench.getState().dock?.getPanel(panelId)
  if (p && (p.params as EditorParams | undefined)?.preview) p.api.updateParameters({ ...p.params, preview: false })
}

export function closeActiveEditor() {
  useWorkbench.getState().dock?.activePanel?.api.close()
}

export function closeOtherEditors() {
  const dock = useWorkbench.getState().dock
  const active = dock?.activePanel
  if (!dock || !active) return
  for (const p of [...dock.panels]) if (p.id !== active.id && p.group === active.group) p.api.close()
}

export function splitActiveEditor() {
  const dock = useWorkbench.getState().dock
  const active = dock?.activePanel
  if (!dock || !active) return
  const params = active.params as EditorParams
  const contrib = registry.getEditor<Record<string, unknown>>(params.type)
  if (!contrib) return
  dock.addPanel({
    id: `${active.id}#${Date.now().toString(36)}`,
    component: 'editor',
    tabComponent: 'editorTab',
    title: active.title ?? '',
    params: { ...params, preview: false },
    position: { referencePanel: active.id, direction: 'right' },
  })
}

/** Update the active tab's params (and so the URL), e.g. after switching items in a case tab;
 *  `corrects` when the tab only puts right what it named (no step for browser Back) */
export function updateActiveParams(panelId: string, patch: Record<string, unknown>, corrects = false) {
  const { dock, setActive } = useWorkbench.getState()
  const panel = dock?.getPanel(panelId)
  if (!panel) return
  const next = { ...(panel.params as EditorParams), ...patch }
  panel.api.updateParameters(next)
  if (dock?.activePanel?.id === panelId) setActive(next, corrects)
}

export const refreshUrl = () => useWorkbench.setState((s) => ({ urlToken: s.urlToken + 1 }))

export const toast = (t: Omit<Toast, 'id' | 'count'>) => useWorkbench.getState().toast(t)
/** Copy to the clipboard and say `done`. Plain-http hosts have no clipboard API and a browser may
 *  refuse the write: then `manual` (default: the text itself) shows so it can be copied by hand. */
export function copyText(text: string, done: string, manual = text) {
  if (navigator.clipboard) void navigator.clipboard.writeText(text).then(() => toast({ message: done, tone: 'ok' }), () => toast({ message: manual }))
  else toast({ message: manual, sticky: true })
}
/** One event, one primary channel: when the active tab shows the object (`shownBy`), its own
 *  inline state says it and no toast repeats it; otherwise a toast. The Activity log keeps its line
 *  either way. */
export function notify(t: Omit<Toast, 'id' | 'count'>, shownBy: (active: EditorParams) => boolean) {
  const active = useWorkbench.getState().active
  if (active && shownBy(active)) return
  toast(t)
}
/** An error toast with the problem's cause and next steps; a next step the caller handles
 *  (`handlers` by action name) becomes the toast's button */
export function toastProblem(e: unknown, fallback?: string, handlers: Record<string, () => void> = {}) {
  const action = problemButton(e, handlers)
  toast({ message: problemToastText(e, fallback), tone: 'error', ...(action ? { action } : {}) })
}
