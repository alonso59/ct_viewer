// NiiVue lives only in ./engine.
import i18n from '../../i18n'
import { keys, queryClient, type CaseDetail, type Project, type SegmentationSet } from '../../api'
import { announce, lazyWithStrings } from '../../lib'
import { openEditor, pinEditor, refreshUrl, registry, toast, updateActiveParams, useWorkbench } from '../../shell'
import { segChoiceFor, shownSegId, useViewerSync, type ViewerTool, type ViewportId } from '../../state'
import { codicon, ct } from '../../theme'
import { CaseEditor, type CaseParams } from './CaseEditor'
import { neighborScan } from './ItemSwitcher'
import { ImageSection } from './ImageSection'
import { LayersSection, WindowSection } from './Inspector'
import { CursorStatus, WindowStatus } from './StatusItems'
import { useViewerRuntime } from './local'
import { cursorParts } from './readout'
import type { ViewerContext, ViewerHandle } from './model/types'
import { isLayoutId, isPlane, visibleViewports } from './model/layouts'
import { shownLabels, shownSet } from './model/labels'
import { isMeasureKind } from './model/measure'
import { LayoutMenu, OverlayToggles, ResetAndSnapshot, screenshot, ToolGroup, WindowPresets } from './Tools'
import { createElement, lazy, Suspense, type ComponentType } from 'react'

// The CT tools beyond the basics load with their strings on first render
const ctTools = () => import('./CtTools')
const lazyTool = (pick: (m: Awaited<ReturnType<typeof ctTools>>) => ComponentType): ComponentType => {
  const C = lazyWithStrings(async () => ({ default: pick(await ctTools()) }))
  return () => createElement(Suspense, { fallback: null }, createElement(C))
}
/** The whole CT tool bar, for Open mode */
export const CtToolbar = lazyTool((m) => m.default)

export { configureViewer } from './budget'
export { DicomTags } from './ImageSection'
export { StandaloneViewer } from './StandaloneViewer'
export { applyProjectDisplay, resetDisplay } from './display'
export type { ViewerContext } from './model/types'

/** Viewer context of the visible case tab, for curation events (`context.viewer`) */
export function getViewerContext(): ViewerContext | null {
  return useViewerRuntime.getState().active?.snapshot() ?? null
}

const segSets = (): SegmentationSet[] => {
  const pid = useWorkbench.getState().pid
  return pid ? (queryClient.getQueryData<SegmentationSet[]>(keys.segmentations(pid)) ?? []) : []
}

/** The Layers section's labels for the 1–9 keys, from the cached project queries */
function layerLabels(pid: string) {
  const project = queryClient.getQueryData<Project>(keys.project(pid))
  const v = useViewerSync.getState()
  return shownLabels(project?.label_map ?? [], shownSet(segSets(), shownSegId(v, pid, project?.default_seg)))
}

const SegmentationPanel = lazy(() => import('./SegmentationPanel'))
const RecycleBinPanel = lazy(() => import('./RecycleBinPanel'))

export function registerViewer() {
  registry.editor({
    type: 'segmentations', writes: true,
    component: SegmentationPanel,
    id: () => 'segmentations', title: () => i18n.t('segmentation.title'), icon: () => codicon('layers'),
    path: (pid) => `/p/${pid}/segmentations`,
    match: (path) => path === '/segmentations' ? {} : null,
  })
  registry.command({ id: 'viewer.segmentations', writes: true, title: 'segmentation.manage', category: 'cat.project', menuGroup: 3, run: () => openEditor('segmentations', {}) })
  registry.editor({
    type: 'recycle-bin', writes: true,
    component: RecycleBinPanel,
    id: () => 'recycle-bin', title: () => i18n.t('recycleBin.title'), icon: () => codicon('trash'),
    path: (pid) => `/p/${pid}/recycle-bin`,
    match: (path) => path === '/recycle-bin' ? {} : null,
  })
  registry.command({ id: 'viewer.recycleBin', writes: true, title: 'recycleBin.open', category: 'cat.project', menuGroup: 3, run: () => openEditor('recycle-bin', {}) })
  registry.editor<CaseParams>({
    type: 'case',
    component: CaseEditor,
    id: (p) => `case:${p.caseId}`,
    title: (p) => p.caseId,
    icon: () => ct('layout-four-up'),
    path: (pid, p) => {
      const sp = new URLSearchParams()
      if (p.itemId) sp.set('item', p.itemId)
      sp.set('layout', useViewerSync.getState().layout)
      return `/p/${pid}/case/${p.caseId}?${sp.toString()}`
    },
    match: (path, sp) => {
      const m = /^\/case\/([^/]+)$/.exec(path)
      if (!m?.[1]) return null
      const layout = sp.get('layout')
      if (isLayoutId(layout)) useViewerSync.setState({ layout })
      return { caseId: m[1], itemId: sp.get('item') }
    },
  })

  const atScan = (d: 1 | -1) => {
    const { pid, active } = useWorkbench.getState()
    const { activeCaseId, activeItemId } = useViewerSync.getState()
    if (!pid || !activeCaseId || active?.type !== 'case') return
    const items = (queryClient.getQueryData<CaseDetail>(keys.case(pid, activeCaseId))?.items ?? []).filter((i) => i.status !== 'excluded_upstream')
    const current = items.find((i) => i.item_id === activeItemId)
    return current && neighborScan(items, current, d)
  }
  for (const [id, d, keybinding] of [['viewer.nextScan', 1, 'alt+pagedown'], ['viewer.prevScan', -1, 'alt+pageup']] as const)
    registry.command({
      id,
      title: d > 0 ? 'viewer.scanNext' : 'viewer.scanPrev',
      category: 'cat.navigate',
      keybinding,
      when: 'viewer',
      menuGroup: 1,
      enabled: () => !!atScan(d),
      run: () => {
        const to = atScan(d)
        const tab = useWorkbench.getState().dock?.activePanel?.id
        if (!to || !tab) return
        updateActiveParams(tab, { itemId: to.item_id })
        pinEditor(tab)
      },
    })

  registry.tool({ id: 'viewer.tools', order: 10, component: ToolGroup })
  registry.tool({ id: 'viewer.measure', order: 15, component: lazyTool((m) => m.MeasureTools) })
  registry.tool({ id: 'viewer.layout', order: 20, component: LayoutMenu })
  registry.tool({ id: 'viewer.overlay', order: 30, component: OverlayToggles })
  registry.tool({ id: 'viewer.wl', order: 40, component: WindowPresets })
  registry.tool({ id: 'viewer.wlInputs', order: 45, component: lazyTool((m) => m.WindowInputs) })
  registry.tool({ id: 'viewer.slab', order: 50, component: lazyTool((m) => m.SlabControls) })
  registry.tool({ id: 'viewer.header', order: 85, component: lazyTool((m) => m.HeaderInfo) })
  registry.tool({ id: 'viewer.reset', order: 90, component: () => createElement(ResetAndSnapshot) })

  registry.inspector({ id: 'viewer.layers', title: 'inspector.layers', icon: ct('label-overlay'), order: 20, component: LayersSection, editors: ['case'] })
  registry.inspector({ id: 'viewer.wl', title: 'inspector.window', icon: ct('window-level'), order: 30, component: WindowSection, editors: ['case'] })
  registry.inspector({ id: 'viewer.info', title: 'inspector.info', icon: codicon('info'), order: 40, component: ImageSection, editors: ['case'] })
  registry.status({ id: 'viewer.cursor', align: 'right', order: 10, component: CursorStatus })
  registry.status({ id: 'viewer.wl', align: 'right', order: 20, component: WindowStatus })

  // A viewer is visible: a case tab or Open mode (shortcuts work in both)
  const isCase = () => useViewerRuntime.getState().active !== null
  // `when: 'viewer'` keys need a shown viewer, not DOM focus inside it
  registry.context('viewer', () => useWorkbench.getState().active?.type === 'case' || isCase())
  const both = ['project', 'open'] as const
  const tools: [ViewerTool, string][] = [['pan', 'm'], ['window', 'w'], ['crosshair', 'c'], ['zoom', 'z']]
  for (const [tool, key] of tools)
    registry.command({
      id: `viewer.tool.${tool}`,
      title: `viewer.tool.${tool}`,
      category: 'cat.viewer',
      keybinding: key,
      when: 'viewer',
      scope: [...both],
      menuGroup: 2,
      run: () => useViewerSync.setState({ tool }),
    })
  registry.command({ id: 'viewer.cycleLayout', title: 'cmd.cycleLayout', category: 'cat.viewer', keybinding: 'l', when: 'viewer', scope: [...both], menuGroup: 1, enabled: isCase, run: () => useViewerSync.getState().cycleLayout() })
  registry.command({ id: 'viewer.reset', title: 'viewer.reset', category: 'cat.viewer', keybinding: 'r', when: 'viewer', scope: [...both], menuGroup: 1, enabled: isCase, run: () => useViewerSync.getState().reset() })
  // Keys act on the view under the pointer, else the view holding focus, else the maximized one;
  // with none of these, Fit fits every visible view and the other keys act on the first one
  const focusedView = () => (document.activeElement?.closest<HTMLElement>('[data-viewport]')?.dataset.viewport ?? null) as ViewportId | null
  const target = () => useViewerRuntime.getState().hovered ?? focusedView() ?? useViewerSync.getState().maximized
  const keyTarget = () => {
    const s = useViewerSync.getState()
    return target() ?? visibleViewports(s.layout, s.maximized)[0]
  }
  const fit = () => {
    const h = useViewerRuntime.getState().active
    const tile = target()
    if (!h) return
    if (tile) h.fitView(tile)
    else {
      const s = useViewerSync.getState()
      for (const vp of visibleViewports(s.layout, s.maximized)) h.fitView(vp)
    }
  }
  registry.command({ id: 'viewer.fit', title: 'viewer.fit', category: 'cat.viewer', keybinding: 'f', when: 'viewer', scope: [...both], keywords: ['kw.zoom'], menuGroup: 1, enabled: isCase, run: fit })
  // The keyboard way to do what the pointer does: a key moves like a drag in its direction
  const ZOOM = 1.25
  const PAN_PX = 40
  const ORBIT_DEG = 15
  const step = (delta: number) => (h: ViewerHandle, tile: ViewportId) => {
    if (isPlane(tile)) h.step(tile, delta)
  }
  // [command, default key, also in the View menu (the directions are palette and keys only), action]
  const pointerKeys: [string, string, boolean, (h: ViewerHandle, tile: ViewportId) => void][] = [
    ['zoomIn', '=', true, (h, tile) => h.zoom(tile, ZOOM)],
    ['zoomOut', '-', true, (h, tile) => h.zoom(tile, 1 / ZOOM)],
    ['centerCrosshair', 'shift+c', true, (h) => h.centerCrosshair()],
    ['nextSlice', '.', false, step(1)],
    ['previousSlice', ',', false, step(-1)],
    ['panLeft', 'shift+left', false, (h, tile) => h.pan(tile, -PAN_PX, 0)],
    ['panRight', 'shift+right', false, (h, tile) => h.pan(tile, PAN_PX, 0)],
    ['panUp', 'shift+up', false, (h, tile) => h.pan(tile, 0, -PAN_PX)],
    ['panDown', 'shift+down', false, (h, tile) => h.pan(tile, 0, PAN_PX)],
    ['orbitLeft', 'mod+shift+left', false, (h) => h.orbit(-ORBIT_DEG, 0)],
    ['orbitRight', 'mod+shift+right', false, (h) => h.orbit(ORBIT_DEG, 0)],
    ['orbitUp', 'mod+shift+up', false, (h) => h.orbit(0, -ORBIT_DEG)],
    ['orbitDown', 'mod+shift+down', false, (h) => h.orbit(0, ORBIT_DEG)],
  ]
  for (const [name, keybinding, inMenu, run] of pointerKeys)
    registry.command({
      id: `viewer.${name}`,
      title: `cmd.viewer.${name}`,
      category: 'cat.viewer',
      keybinding,
      when: 'viewer',
      scope: [...both],
      ...(inMenu ? { menuGroup: 1 } : { menu: false }),
      enabled: isCase,
      run: () => {
        const h = useViewerRuntime.getState().active
        const tile = keyTarget()
        if (h && tile) run(h, tile)
      },
    })
  // A measure tool's point at the crosshair; the slice keys of the other views move it
  registry.command({
    id: 'viewer.measurePoint',
    title: 'cmd.viewer.measurePoint',
    category: 'cat.viewer',
    keybinding: 'p',
    when: 'viewer',
    scope: [...both],
    menu: false,
    enabled: () => isCase() && isMeasureKind(useViewerSync.getState().tool),
    run: () => {
      const tile = keyTarget()
      if (tile && isPlane(tile)) useViewerRuntime.setState({ pointAt: { tile } })
    },
  })
  registry.command({ id: 'viewer.restore', title: 'viewer.restore', category: 'cat.viewer', keybinding: 'esc', when: 'viewer', scope: [...both], menu: false, enabled: () => useViewerSync.getState().maximized !== null, run: () => useViewerSync.setState({ maximized: null }) })
  // The probe is not a live region; this reads the value under the cursor on request
  registry.command({
    id: 'viewer.readProbe',
    title: 'cmd.readProbe',
    category: 'cat.viewer',
    keybinding: 'h',
    when: 'viewer',
    scope: [...both],
    keywords: ['kw.hu'],
    menuGroup: 4,
    run: () => {
      const { cursor } = useViewerRuntime.getState()
      announce(cursor ? cursorParts(cursor, { modality: useViewerSync.getState().activeModality?.value }, i18n.t).join(' · ') : i18n.t('status.cursorIdle'))
    },
  })
  registry.command({ id: 'viewer.screenshot', title: 'viewer.screenshot', category: 'cat.viewer', scope: [...both], menuGroup: 1, enabled: isCase, run: () => void screenshot() })
  registry.command({ id: 'viewer.toggleOverlay', title: 'viewer.overlay', category: 'cat.viewer', scope: [...both], keywords: ['kw.mask'], menuGroup: 3, enabled: isCase, run: () => useViewerSync.setState((s) => ({ overlay: !s.overlay })) })
  registry.command({ id: 'viewer.toggleOutline', title: 'viewer.outline', category: 'cat.viewer', scope: [...both], keywords: ['kw.mask'], menuGroup: 3, enabled: isCase, run: () => useViewerSync.setState((s) => ({ outline: !s.outline })) })
  // Switch the segmentation set shown (the Layers section's choice)
  registry.command({
    id: 'viewer.nextSegSet',
    title: 'cmd.nextSegSet',
    category: 'cat.viewer',
    keywords: ['kw.segmentation', 'kw.mask'],
    menuGroup: 3,
    enabled: () => segSets().length > 1,
    run: () => {
      const pid = useWorkbench.getState().pid
      const sets = segSets()
      if (!pid || sets.length < 2) return
      const v = useViewerSync.getState()
      const cur = segChoiceFor(v.segChoice, pid, v.activeItemScope) ?? v.shownSeg ?? queryClient.getQueryData<Project>(keys.project(pid))?.default_seg ?? 'imported'
      const next = sets[(sets.findIndex((x) => x.seg_id === cur) + 1) % sets.length]
      if (!next) return
      v.chooseSeg(pid, next.seg_id)
      toast({ message: i18n.t('viewer.segShown', { set: next.name || next.seg_id }) })
    },
  })
  for (let n = 1; n <= 9; n++)
    registry.command({
      id: `viewer.toggleLabel.${n}`,
      title: 'cmd.toggleLabel',
      titleArgs: { n: String(n) },
      category: 'cat.viewer',
      keybinding: String(n),
      when: 'viewer',
      menu: false,
      run: () => {
        const pid = useWorkbench.getState().pid
        const label = pid ? layerLabels(pid)[n - 1] : undefined
        if (label) useViewerSync.getState().toggleLabel(label.value, label.visible)
      },
    })

  // The layout is part of the case URL
  useViewerSync.subscribe((s, prev) => {
    if (s.layout !== prev.layout) refreshUrl()
  })
}
