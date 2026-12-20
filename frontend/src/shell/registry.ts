// Features register what they add; the shell renders it. Titles are i18n keys. Registration happens
// at bootstrap, before the first render. Every list is keyed by `id`: registering an id again replaces
// the entry, so a re-executed module (Vite HMR, a re-activated plugin) swaps its component.
import type { ComponentType } from 'react'

import type { IconSpec } from '../theme'

/** The route scope of a pathname: `/p/…` project, `/open…` Open mode, else the workspace home */
export function routeScope(pathname: string = typeof location === 'undefined' ? '/' : location.pathname): RouteScope {
  if (pathname.startsWith('/p/') || pathname.startsWith('/v/')) return 'project'
  if (pathname === '/open' || pathname.startsWith('/open/')) return 'open'
  return 'home'
}

export interface ViewContribution {
  id: string
  title: string
  icon: IconSpec
  order: number
  position?: 'top' | 'bottom'
  component: ComponentType
  /** Header actions (icon buttons) rendered right of the view title */
  actions?: ComponentType
  useBadge?: () => number | null
  /** Needs write routes: hidden on a view-only link */
  writes?: boolean
  /** The activity-bar group it is a tab of (e.g. `review`); alone, it has its own icon */
  group?: string
  /** 'self': the view scrolls its own long or virtualized list, so the side bar body does not */
  scroll?: 'self'
}

/** One activity-bar icon for several views, shown as tabs at the top of the side bar */
interface ViewGroupContribution {
  id: string
  title: string
  icon: IconSpec
  order: number
}

/** An activity-bar entry: a view of its own, or a group with its views in order */
export type ActivityEntry = { kind: 'view'; view: ViewContribution } | { kind: 'group'; group: ViewGroupContribution; views: ViewContribution[] }

export interface EditorProps<P> {
  params: P
  panelId: string
  active: boolean
}

interface EditorContribution<P extends object = object> {
  type: string
  component: ComponentType<EditorProps<P>>
  /** Stable tab id: opening the same params again focuses the existing tab */
  id: (params: P) => string
  title: (params: P) => string
  icon: (params: P) => IconSpec
  /** URL for the active tab; omitted = project root */
  path?: (pid: string, params: P) => string
  /** Parse a URL into params, for deep links */
  match?: (pathname: string, search: URLSearchParams) => P | null
  /** Needs write routes: not opened on a view-only link */
  writes?: boolean
}

/** What a task extension's components receive: the task tab's draft settings, to read and change */
export interface TaskSettingsProps {
  pid: string
  values: Record<string, unknown>
  onChange: (values: Record<string, unknown>) => void
  /** The segmentation set chosen in Selection; null = the project default */
  segId: string | null
}

export interface TaskReviewProps extends TaskSettingsProps {
  /** The items the preflight found ready; null until it answers */
  itemIds: readonly string[] | null
}

/** A plugin's own pieces inside the common task tab: a settings form instead of the schema one, a
 *  review step under the preflight (its decisions go into the settings), and a finished run's results */
interface TaskExtension {
  taskId: string
  settings?: ComponentType<TaskSettingsProps>
  review?: ComponentType<TaskReviewProps>
  results?: ComponentType<{ pid: string; runId: string }>
}

export interface PanelTabContribution {
  id: string
  title: string
  order: number
  component: ComponentType
  useBadge?: () => number | null
  /** True when the tab has something for the active item (a case tab opens the panel then) */
  useHasContent?: () => boolean
  /** Hidden on view-only links */
  writes?: boolean
}

/** Title-bar menus, derived from command categories */
export type MenuId = 'file' | 'edit' | 'view' | 'go' | 'tasks' | 'help'

/** Where a command is offered: the workspace home, Open mode, or inside a project */
export type RouteScope = 'home' | 'open' | 'project'

export interface Command {
  id: string
  /** i18n key; `titleArgs` fill its placeholders (e.g. a task's own title) */
  title: string
  titleArgs?: Record<string, string>
  /** i18n key; it decides the menu and the palette prefix */
  category?: string
  /** Extra palette search words, e.g. `reject`, `fail` for Rejected */
  keywords?: string[]
  /** Default chord, e.g. `mod+shift+p`, `alt+down`, `shift+1` */
  keybinding?: string
  /** `viewer`: only while a viewer is shown (a case tab or Open mode) and focus is not in a
   *  text field, menu or dialog */
  when?: 'viewer'
  /** Routes that offer it (palette, menus, keys); default `['project']` */
  scope?: RouteScope[]
  /** `false`: palette and keys only, not in the title-bar menus */
  menu?: false
  /** Order inside its category's menu section */
  menuGroup?: number
  enabled?: () => boolean
  /** Why it is disabled now (an i18n key); the palette then lists it dimmed with the reason instead of hiding it */
  disabledReason?: () => string | undefined
  /** `arg`: from a caller that names what to act on (e.g. the converter's source folder) */
  run: (arg?: string) => void
  /** Changes data: hidden and disabled on a view-only link */
  writes?: boolean
  /** The task it starts; that task then gets no generic "Run …" command */
  task?: string
}

interface ItemContribution {
  id: string
  order: number
  component: ComponentType
}

interface StatusItemContribution extends ItemContribution {
  align: 'left' | 'right'
}

export interface InspectorSectionContribution extends ItemContribution {
  title: string
  /** Its tab in the Inspector's section rail */
  icon: IconSpec
  writes?: boolean
  /** Editor types it belongs to (e.g. `case`); absent: every editor */
  editors?: string[]
}

/** Modal work windows launched by a button (a plugin's `overlays`, e.g. the converter); rendered
 *  on every route, so the component must render nothing until it is opened. */
interface OverlayContribution {
  id: string
  component: ComponentType
  writes?: boolean
}

/** A server log the Output tab can follow. Contributed at run time (e.g. when a conversion is
 *  shown), so the list notifies subscribers; `label` is display text, not an i18n key. */
export interface OutputChannelContribution {
  id: string
  label: string
  kind: 'source-operation' | 'workspace-run' | 'project-run' | 'script-run'
  ref: string
  /** The project of a `project-run` */
  project?: string
}

/** Quick open (Ctrl/Cmd+P) sources: a component that renders cmdk items for the query */
interface QuickOpenProvider {
  id: string
  order: number
  /** Routes where it lists entries; default `['project']` */
  scope?: RouteScope[]
  component: ComponentType<{ query: string; close: () => void }>
}

/** The plugin that registered a contribution (set while its `activate` runs) */
const owners = new WeakMap<object, string>()
let activating: string | null = null

/** Replace the entry with the same id (or append), then keep the list ordered by `order` (stable) */
function upsert<T extends { id: string; order?: number }>(list: T[], item: T) {
  if (activating) owners.set(item, activating)
  const i = list.findIndex((x) => x.id === item.id)
  if (i >= 0) list[i] = item
  else list.push(item)
  list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
}

/** Mounted once per open project (event listeners, trackers); renders nothing */
interface RuntimeContribution {
  id: string
  component: ComponentType<{ pid: string }>
}

class Registry {
  readonly views: ViewContribution[] = []
  readonly viewGroups: ViewGroupContribution[] = []
  readonly runtimes: RuntimeContribution[] = []
  /** Components a plugin lends to core views by slot name (a chart in the cohort, say) */
  readonly widgets = new Map<string, ComponentType<never>>()
  readonly editors = new Map<string, EditorContribution<never>>()
  readonly panelTabs: PanelTabContribution[] = []
  readonly commands = new Map<string, Command>()
  readonly tools: ItemContribution[] = []
  readonly statusItems: StatusItemContribution[] = []
  readonly inspectorSections: InspectorSectionContribution[] = []
  readonly quickOpen: QuickOpenProvider[] = []
  readonly overlays: OverlayContribution[] = []
  /** Replaced (never mutated) on change, so it is a stable snapshot for `useSyncExternalStore` */
  outputChannels: readonly OutputChannelContribution[] = []
  private readonly channelListeners = new Set<() => void>()
  /** True on a view-only link (the app sets it from the URL on every route); contributions with `writes` are hidden */
  readOnly = false

  /** Plugins switched off in the open project: what they registered is hidden */
  disabled: ReadonlySet<string> = new Set()
  setDisabled(ids: readonly string[]) {
    this.disabled = new Set(ids)
  }
  /** Registers `activate`'s contributions as `plugin`'s */
  as(plugin: string, activate: () => void) {
    activating = plugin
    try {
      activate()
    } finally {
      activating = null
    }
  }
  setReadOnly(on: boolean) {
    this.readOnly = on
  }

  allowed(c: { writes?: boolean }): boolean {
    const owner = owners.get(c)
    return !(this.readOnly && c.writes) && !(owner && this.disabled.has(owner))
  }

  /** Allowed and offered on the current route */
  available(c: { writes?: boolean; scope?: RouteScope[] }, scope: RouteScope = routeScope()): boolean {
    return this.allowed(c) && (c.scope ?? ['project']).includes(scope)
  }

  /** Named key contexts (`Command.when`); features register the predicate */
  readonly contexts = new Map<string, () => boolean>()
  context(name: string, test: () => boolean) {
    this.contexts.set(name, test)
  }
  inContext(name: string): boolean {
    return this.contexts.get(name)?.() ?? false
  }

  view(v: ViewContribution) {
    upsert(this.views, v)
  }
  viewGroup(g: ViewGroupContribution) {
    upsert(this.viewGroups, g)
  }
  /** The views of `position` as activity-bar entries; a group without an allowed view is left out */
  activityEntries(position: 'top' | 'bottom'): ActivityEntry[] {
    const views = this.views.filter((v) => (v.position ?? 'top') === position && this.allowed(v))
    const entries: ActivityEntry[] = views
      .filter((v) => !v.group || !this.viewGroups.some((g) => g.id === v.group))
      .map((view) => ({ kind: 'view', view }))
    for (const group of this.viewGroups) {
      const members = views.filter((v) => v.group === group.id)
      if (members.length) entries.push({ kind: 'group', group, views: members })
    }
    const order = (e: ActivityEntry) => (e.kind === 'view' ? e.view.order : e.group.order)
    return entries.sort((a, b) => order(a) - order(b))
  }
  runtime(r: RuntimeContribution) {
    upsert(this.runtimes, r)
  }
  widget<P>(slot: string, component: ComponentType<P>) {
    this.widgets.set(slot, component as unknown as ComponentType<never>)
  }
  getWidget<P>(slot: string): ComponentType<P> | undefined {
    return this.widgets.get(slot) as unknown as ComponentType<P> | undefined
  }
  editor<P extends object>(e: EditorContribution<P>) {
    if (activating) owners.set(e, activating)
    this.editors.set(e.type, e as unknown as EditorContribution<never>)
  }
  readonly taskExtensions = new Map<string, TaskExtension>()
  taskExtension(e: TaskExtension) {
    this.taskExtensions.set(e.taskId, e)
  }
  panelTab(p: PanelTabContribution) {
    upsert(this.panelTabs, p)
  }
  command(c: Command) {
    if (activating) owners.set(c, activating)
    this.commands.set(c.id, c)
  }
  tool(t: ItemContribution) {
    upsert(this.tools, t)
  }
  status(s: StatusItemContribution) {
    upsert(this.statusItems, s)
  }
  inspector(s: InspectorSectionContribution) {
    upsert(this.inspectorSections, s)
  }
  quickOpenProvider(p: QuickOpenProvider) {
    upsert(this.quickOpen, p)
  }
  /** Overlays keep registration order (no `order` field) */
  overlay(o: OverlayContribution) {
    upsert(this.overlays, o)
  }
  outputChannel(c: OutputChannelContribution) {
    const i = this.outputChannels.findIndex((x) => x.id === c.id)
    this.setChannels(i >= 0 ? this.outputChannels.map((x, j) => (j === i ? c : x)) : [...this.outputChannels, c])
  }
  removeOutputChannel(id: string) {
    this.setChannels(this.outputChannels.filter((c) => c.id !== id))
  }
  subscribeOutputChannels = (listener: () => void) => {
    this.channelListeners.add(listener)
    return () => void this.channelListeners.delete(listener)
  }
  private setChannels(list: readonly OutputChannelContribution[]) {
    this.outputChannels = list
    this.channelListeners.forEach((l) => l())
  }
  getEditor<P extends object>(type: string): EditorContribution<P> | undefined {
    return this.editors.get(type) as unknown as EditorContribution<P> | undefined
  }
}

export const registry = new Registry()
export type { Registry }
