// @vitest-environment jsdom
// UI-13 / UI-14 (AUD-A3-01, AUD-A1-18): the bottom panel follows the active editor type; a case
// tab keeps it closed until a panel tab has content for its item; the default height is ≤ 20 %.
import { GUTTERS, inspectorShown, MIN_EDITOR, panelAutoHeight, panelMaxHeight, PANE_LIMITS, sidebarShown, sidePaneMax, useLayout } from './layout'

const l = () => useLayout.getState()
const stored = (k: string) => JSON.parse(localStorage.getItem(k) ?? 'null') as Record<string, unknown> | null
/** The section rail, as wide as the activity bar: 48 px at the Default and Compact sizes, 56 px at Large */
const RAIL = 48

// UI-13: pane sizes are global per browser; visibility, views and sections stay per project.
beforeEach(() => {
  localStorage.clear()
  useLayout.setState({ autoHidden: { sidebar: false, inspector: false }, viewport: { width: Infinity, height: Infinity }, hasInspector: true })
  useLayout.getState().load('p1')
})

test('a case tab opens the panel only for content, on the first tab that has some', () => {
  l().setEditorType('case')
  expect(l().panelVisible).toBe(false)
  l().setPanelContent('measurements', false)
  l().setPanelContent('problems', true)
  expect(l().panelVisible).toBe(true)
  expect(l().activePanelTab).toBe('problems')
  l().setPanelContent('problems', false)
  expect(l().panelVisible).toBe(false)
  // other editors keep their defaults whatever the content
  l().setPanelContent('measurements', true)
  l().setEditorType('queue')
  expect(l().panelVisible).toBe(true)
  l().setEditorType('run')
  expect(l().panelVisible).toBe(false)
  // back on a case tab the known content applies at once
  l().setEditorType('case')
  expect(l().panelVisible).toBe(true)
})

test("the user's choice for case tabs wins over the content and is remembered", () => {
  l().setEditorType('case')
  l().setPanelContent('measurements', true)
  expect(l().panelVisible).toBe(true)
  l().set({ panelVisible: false })
  l().setPanelContent('problems', true)
  expect(l().panelVisible).toBe(false)
  l().load('p1')
  l().setEditorType('case')
  l().setPanelContent('measurements', true)
  expect(l().panelVisible).toBe(false)
})

test('default height: at most 220 px and about 20 % of the window; the old stored default is automatic', () => {
  expect(panelAutoHeight(800)).toBe(160)
  expect(panelAutoHeight(1440)).toBe(220)
  localStorage.setItem('rw.layout.p2', JSON.stringify({ panelHeight: 220 }))
  useLayout.getState().load('p2')
  expect(useLayout.getState().panelHeight).toBeNull()
  localStorage.removeItem('rw.layout.sizes')
  localStorage.setItem('rw.layout.p3', JSON.stringify({ panelHeight: 300 }))
  useLayout.getState().load('p3')
  expect(useLayout.getState().panelHeight).toBe(300)
})

test('the inspector starts open and retains its section per editor type and its visibility per project', () => {
  expect(l().inspectorVisible).toBe(true)
  l().setEditorType('case')
  l().showInspectorSection('viewer.layers')
  l().setEditorType('queue')
  l().showInspectorSection('general.info')
  expect(l().inspectorActive).toEqual({ case: 'viewer.layers', queue: 'general.info' })
  l().set({ inspectorVisible: false })
  l().load('p2')
  expect([l().inspectorVisible, l().inspectorActive]).toEqual([true, {}])
  l().load('p1')
  expect([l().inspectorVisible, l().inspectorActive]).toEqual([false, { case: 'viewer.layers', queue: 'general.info' }])
})

test('showing a section opens the Inspector, also over an automatic rail-only; selecting one does not', () => {
  l().set({ inspectorVisible: false })
  l().showInspectorSection('viewer.wl')
  expect([l().inspectorVisible, l().inspectorActive]).toEqual([true, { '': 'viewer.wl' }])
  l().fitToWindow(600, 900, true, RAIL)
  expect(inspectorShown(l())).toBe(false)
  // selecting alone keeps the rail-only, and the automatic flag with it
  l().selectInspectorSection('viewer.layers')
  expect([inspectorShown(l()), l().autoHidden.inspector, l().inspectorActive]).toEqual([false, true, { '': 'viewer.layers' }])
  l().showInspectorSection('viewer.info')
  expect([inspectorShown(l()), l().autoHidden.inspector]).toEqual([true, false])
  expect(stored('rw.layout.p1')).toMatchObject({ inspectorVisible: true, inspectorActive: { '': 'viewer.info' } })
})

test('a stored list of folded sections, or any unknown key, is dropped on load', () => {
  localStorage.setItem('rw.layout.p7', JSON.stringify({ inspectorCollapsed: ['viewer.layers'], inspectorVisible: false, stray: 1 }))
  l().load('p7')
  expect(l()).not.toHaveProperty('inspectorCollapsed')
  expect(l()).not.toHaveProperty('stray')
  expect(l().inspectorVisible).toBe(false)
  l().set({ panelVisible: false })
  expect(Object.keys(stored('rw.layout.p7') ?? {})).not.toContain('inspectorCollapsed')
})


test("sizes migrate from the first project's entry and are shared by every project", () => {
  localStorage.setItem('rw.layout.p2', JSON.stringify({ sidebarWidth: 420, inspectorWidth: 350, panelHeight: 220, sidebarVisible: false }))
  l().load('p2')
  expect([l().sidebarWidth, l().inspectorWidth, l().panelHeight, l().sidebarVisible]).toEqual([420, 350, null, false])
  expect(stored('rw.layout.sizes')).toEqual({ sidebarWidth: 420, inspectorWidth: 350, panelHeight: null })
  l().load('p4')
  expect([l().sidebarWidth, l().inspectorWidth, l().sidebarVisible]).toEqual([420, 350, true])
  // a later project's old sizes no longer apply
  localStorage.setItem('rw.layout.p5', JSON.stringify({ sidebarWidth: 250 }))
  l().load('p5')
  expect(l().sidebarWidth).toBe(420)
})

test('sizes are saved globally, never in the project entry; a live size is saved by persist', () => {
  l().set({ sidebarWidth: 400 })
  expect(stored('rw.layout.p1')).not.toHaveProperty('sidebarWidth')
  expect(stored('rw.layout.sizes')).toMatchObject({ sidebarWidth: 400 })
  l().setSize('inspectorWidth', 500)
  expect(l().inspectorWidth).toBe(500)
  expect(stored('rw.layout.sizes')).toMatchObject({ inspectorWidth: 300 })
  l().persist()
  expect(stored('rw.layout.sizes')).toMatchObject({ inspectorWidth: 500 })
  expect(stored('rw.layout.p1')).not.toHaveProperty('inspectorWidth')
  l().resetSize('inspectorWidth')
  expect(stored('rw.layout.sizes')).toMatchObject({ inspectorWidth: 300 })
  l().load('p2')
  expect(l().sidebarWidth).toBe(400)
})

test('stored sizes are clamped to their limits on load, never to the window', () => {
  l().fitToWindow(2000, 500, true, RAIL)
  localStorage.setItem('rw.layout.sizes', JSON.stringify({ sidebarWidth: 1000, inspectorWidth: 10, panelHeight: 50000 }))
  l().load('p1')
  expect([l().sidebarWidth, l().inspectorWidth, l().panelHeight]).toEqual([640, 240, 50000])
  localStorage.setItem('rw.layout.sizes', JSON.stringify({ panelHeight: 20 }))
  l().load('p1')
  expect([l().sidebarWidth, l().panelHeight]).toEqual([300, 100])
})

test('the last view of each group is remembered per project', () => {
  l().rememberView('data', 'cohort')
  expect(l().lastViewByGroup).toEqual({ data: 'cohort' })
  l().load('p2')
  expect(l().lastViewByGroup).toEqual({})
  l().load('p1')
  expect(l().lastViewByGroup).toEqual({ data: 'cohort' })
})

test('a narrow window hides the Inspector, then the side bar, and restores them in reverse order', () => {
  const both = GUTTERS + RAIL + 300 + 300 + MIN_EDITOR
  const one = GUTTERS + RAIL + 300 + MIN_EDITOR
  expect(l().fitToWindow(both, 900, true, RAIL)).toEqual({ hidden: [], restored: [] })
  expect(l().fitToWindow(both - 1, 900, true, RAIL)).toEqual({ hidden: ['inspector'], restored: [] })
  expect([sidebarShown(l()), inspectorShown(l())]).toEqual([true, false])
  expect(l().fitToWindow(one - 1, 900, true, RAIL)).toEqual({ hidden: ['sidebar'], restored: [] })
  expect([sidebarShown(l()), inspectorShown(l())]).toEqual([false, false])
  // the saved choice is untouched
  expect([l().sidebarVisible, l().inspectorVisible]).toEqual([true, true])
  expect(stored('rw.layout.p1')).toBeNull()
  expect(l().fitToWindow(one, 900, true, RAIL)).toEqual({ hidden: [], restored: ['sidebar'] })
  expect(l().fitToWindow(both, 900, true, RAIL)).toEqual({ hidden: [], restored: ['inspector'] })
  expect(l().fitToWindow(600, 900, true, RAIL)).toEqual({ hidden: ['inspector', 'sidebar'], restored: [] })
  expect(l().fitToWindow(2000, 900, true, RAIL)).toEqual({ hidden: [], restored: ['sidebar', 'inspector'] })
  // a pane the user hid is not counted
  l().set({ inspectorVisible: false })
  expect(l().fitToWindow(one - 1, 900, true, RAIL)).toEqual({ hidden: ['sidebar'], restored: [] })
  // never persisted; reopening a project in the same window keeps the panes hidden without news
  expect(stored('rw.layout.p1')).toMatchObject({ inspectorVisible: false })
  expect(stored('rw.layout.p1')).not.toHaveProperty('autoHidden')
  l().load('p1')
  expect(l().fitToWindow(one - 1, 900, true, RAIL)).toEqual({ hidden: [], restored: [] })
  expect(sidebarShown(l())).toBe(false)
  // a project whose side bar the user hid hears no "shown again"
  localStorage.setItem('rw.layout.p9', JSON.stringify({ sidebarVisible: false }))
  l().load('p9')
  expect(l().fitToWindow(2000, 900, true, RAIL)).toEqual({ hidden: [], restored: [] })
})

// UI-13: the user's choice wins until the window narrows again
test('a pane the user shows on a narrow window stays over resizes that do not narrow it', () => {
  l().fitToWindow(600, 900, true, RAIL)
  l().toggle('sidebarVisible')
  expect(l().fitToWindow(600, 700, true, RAIL)).toEqual({ hidden: [], restored: [] })
  expect(sidebarShown(l())).toBe(true)
  expect(l().fitToWindow(599, 700, true, RAIL)).toEqual({ hidden: ['sidebar'], restored: [] })
})

test('hiding a pane or shrinking it gives the room back to an auto-hidden one', () => {
  const both = GUTTERS + RAIL + 300 + 300 + MIN_EDITOR
  l().fitToWindow(both - 1, 900, true, RAIL)
  expect(inspectorShown(l())).toBe(false)
  l().setSize('sidebarWidth', 299)
  expect(l().fitToWindow(both - 1, 900, true, RAIL)).toEqual({ hidden: [], restored: ['inspector'] })
  l().fitToWindow(both - 2, 900, true, RAIL)
  l().set({ sidebarVisible: false })
  expect(l().fitToWindow(both - 2, 900, true, RAIL)).toEqual({ hidden: [], restored: ['inspector'] })
})

test('an editor without Inspector sections neither counts nor announces the Inspector', () => {
  const both = GUTTERS + RAIL + 300 + 300 + MIN_EDITOR
  expect(l().fitToWindow(both - 1, 900, false, RAIL)).toEqual({ hidden: [], restored: [] })
  // the Inspector appearing (a case tab) on a narrow window gives way at once
  expect(l().fitToWindow(both - 1, 900, true, RAIL)).toEqual({ hidden: ['inspector'], restored: [] })
  // and stays as it is while another editor is active
  expect(l().fitToWindow(2000, 900, false, RAIL)).toEqual({ hidden: [], restored: [] })
  expect(l().autoHidden.inspector).toBe(true)
  expect(l().fitToWindow(2000, 900, true, RAIL)).toEqual({ hidden: [], restored: ['inspector'] })
  // neither its pane nor its rail limits the side bar
  l().fitToWindow(1000, 900, false, RAIL)
  expect(sidePaneMax(l(), 'sidebarWidth')).toBe(1000 - GUTTERS - MIN_EDITOR)
})

test('the rail always takes its width, at every interface size; the pane only while open', () => {
  for (const rail of [48, 56]) {
    l().load('p1')
    l().set({ inspectorVisible: true })
    const both = GUTTERS + rail + 300 + 300 + MIN_EDITOR
    l().fitToWindow(4000, 900, true, rail)
    expect(l().fitToWindow(both, 900, true, rail)).toEqual({ hidden: [], restored: [] })
    // collapsing to the rail is the automatic step: the rail stays and counts
    expect(l().fitToWindow(both - 1, 900, true, rail)).toEqual({ hidden: ['inspector'], restored: [] })
    expect(sidePaneMax(l(), 'sidebarWidth')).toBe(both - 1 - GUTTERS - MIN_EDITOR - rail)
    expect(l().fitToWindow(GUTTERS + rail + 300 + MIN_EDITOR - 1, 900, true, rail)).toEqual({ hidden: ['sidebar'], restored: [] })
    // a rail-only Inspector by choice leaves the side bar the room beside its rail
    l().fitToWindow(4000, 900, true, rail)
    l().set({ inspectorVisible: false })
    expect(l().fitToWindow(GUTTERS + rail + 300 + MIN_EDITOR, 900, true, rail)).toEqual({ hidden: [], restored: [] })
    expect(sidebarShown(l())).toBe(true)
  }
})

test('a side pane may grow only until the editor keeps its minimum, never below its own', () => {
  l().fitToWindow(1280 - 48, 900, true, RAIL)
  expect(sidePaneMax(l(), 'sidebarWidth')).toBe(1280 - 48 - GUTTERS - MIN_EDITOR - RAIL - 300)
  expect(sidePaneMax(l(), 'inspectorWidth')).toBe(1280 - 48 - GUTTERS - MIN_EDITOR - RAIL - 300)
  l().fitToWindow(4000, 900, true, RAIL)
  expect(sidePaneMax(l(), 'sidebarWidth')).toBe(PANE_LIMITS.sidebarWidth.max)
  l().set({ sidebarWidth: 640 })
  l().fitToWindow(1000, 900, true, RAIL)
  l().set({ sidebarVisible: true, inspectorVisible: true })
  expect(sidePaneMax(l(), 'inspectorWidth')).toBe(PANE_LIMITS.inspectorWidth.min)
})

test('toggle, showView and set on an auto-hidden pane show it', () => {
  l().fitToWindow(600, 900, true, RAIL)
  l().toggle('inspectorVisible')
  expect([l().inspectorVisible, inspectorShown(l())]).toEqual([true, true])
  l().showView('project')
  expect([l().activeView, sidebarShown(l())]).toEqual(['project', true])
  // a narrower window hides them again
  l().fitToWindow(599, 900, true, RAIL)
  l().toggle('sidebarVisible')
  expect(sidebarShown(l())).toBe(true)
  l().fitToWindow(598, 900, true, RAIL)
  l().set({ sidebarVisible: true })
  expect(sidebarShown(l())).toBe(true)
  expect(inspectorShown(l())).toBe(false)
  l().set({ inspectorVisible: true })
  expect(inspectorShown(l())).toBe(true)
  // a shown pane still toggles off as before
  l().toggle('sidebarVisible')
  expect(l().sidebarVisible).toBe(false)
})

test('a short window bounds the shown panel height but keeps the saved one', () => {
  l().set({ panelHeight: 500 })
  l().fitToWindow(2000, 600, true, RAIL)
  expect([l().panelHeight, l().viewport.height]).toEqual([500, 600])
  l().set({ sidebarWidth: 320 })
  expect(stored('rw.layout.sizes')).toMatchObject({ panelHeight: 500 })
  expect(panelMaxHeight(600)).toBe(400)
  // never below the minimum, however short the window
  expect(panelMaxHeight(260)).toBe(PANE_LIMITS.panelHeight.min)
})
