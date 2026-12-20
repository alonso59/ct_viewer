// @vitest-environment jsdom
// UI-13 (ADR-0080): the Inspector is a section rail: one section shown at a time, open or rail-only,
// the active section remembered per editor type; a section stays mounted after its first show.
import { act, fireEvent, render, screen } from '@testing-library/react'
import { lazy, useState } from 'react'

import '../i18n'
import { useLayout } from '../state'
import { codicon } from '../theme'
import { Inspector } from './Inspector'
import { registry } from './registry'
import { useWorkbench } from './workbenchStore'
import { ShellProviders } from './Workbench'

function Draft() {
  const [text, setText] = useState('')
  return <input aria-label="Draft" value={text} onChange={(e) => setText(e.target.value)} />
}

const previous = [...registry.inspectorSections]
beforeEach(() => {
  localStorage.clear()
  useLayout.setState({ autoHidden: { sidebar: false, inspector: false }, viewport: { width: Infinity, height: Infinity }, hasInspector: true })
  useLayout.getState().load('inspector-rail')
  registry.inspectorSections.splice(0)
  registry.inspector({ id: 'test.review', title: 'inspector.curation', icon: codicon('checklist'), order: 1, editors: ['case'], writes: true, component: Draft })
  registry.inspector({ id: 'test.layers', title: 'inspector.layers', icon: codicon('layers'), order: 2, editors: ['case'], component: () => <p>Layer list</p> })
  registry.inspector({ id: 'test.info', title: 'inspector.info', icon: codicon('info'), order: 3, editors: ['case', 'task'], component: () => <p>Image info</p> })
  openTab('case')
})
afterEach(() => {
  registry.inspectorSections.splice(0, registry.inspectorSections.length, ...previous)
  registry.setReadOnly(false)
  useWorkbench.setState({ active: null })
})

function openTab(type: string) {
  act(() => {
    useWorkbench.setState({ active: { type } })
    useLayout.getState().setEditorType(type)
  })
}
const show = () => render(<ShellProviders><Inspector /></ShellProviders>)
const tab = (name: string) => screen.getByRole('tab', { name })
const tabNames = () => screen.queryAllByRole('tab').map((t) => t.getAttribute('aria-label'))
const shownSection = () => screen.getByRole('tabpanel')

test("the rail lists the active editor's sections and shows one of them at a time", () => {
  show()
  expect(screen.getByRole('tablist', { name: 'Inspector sections' })).toHaveAttribute('aria-orientation', 'vertical')
  expect(tabNames()).toEqual(['Curation', 'Layers', 'Info'])
  expect(tab('Curation')).toHaveAttribute('aria-selected', 'true')
  expect(shownSection()).toHaveAccessibleName('Curation')
  expect(screen.getByRole('complementary', { name: 'Inspector' })).toHaveTextContent('Curation')
  fireEvent.click(tab('Layers'))
  expect(tab('Layers')).toHaveAttribute('aria-selected', 'true')
  expect(tab('Curation')).toHaveAttribute('aria-selected', 'false')
  expect(screen.getAllByRole('tabpanel')).toHaveLength(1)
  expect(shownSection()).toHaveTextContent('Layer list')
  expect(screen.getByLabelText('Draft')).not.toBeVisible()
})

test('the active tab folds the Inspector to its rail; any tab opens it again on that section', () => {
  const { container } = show()
  expect(tab('Curation')).toHaveAttribute('aria-expanded', 'true')
  expect(tab('Layers')).not.toHaveAttribute('aria-expanded')
  fireEvent.click(tab('Curation'))
  expect(useLayout.getState().inspectorVisible).toBe(false)
  expect(tab('Curation')).toHaveAttribute('aria-expanded', 'false')
  expect(container.querySelector('aside.inspector')).toHaveAttribute('data-state', 'rail')
  expect(screen.queryByRole('tabpanel')).toBeNull()
  expect(screen.queryByRole('separator', { name: 'Resize the inspector' })).toBeNull()
  expect(tabNames()).toEqual(['Curation', 'Layers', 'Info'])
  fireEvent.click(tab('Info'))
  expect(useLayout.getState().inspectorVisible).toBe(true)
  expect(shownSection()).toHaveTextContent('Image info')
  expect(screen.getByRole('separator', { name: 'Resize the inspector' })).toBeInTheDocument()
  // the toggle (Ctrl/Cmd+Alt+B, the Layout menu) goes between open and rail-only too
  act(() => useLayout.getState().toggle('inspectorVisible'))
  expect(screen.queryByRole('tabpanel')).toBeNull()
  act(() => useLayout.getState().toggle('inspectorVisible'))
  expect(shownSection()).toHaveTextContent('Image info')
})

test('Up, Down, Home and End move the selection and the focus along the rail', () => {
  show()
  expect(tab('Curation')).toHaveAttribute('tabindex', '0')
  expect(tab('Layers')).toHaveAttribute('tabindex', '-1')
  fireEvent.keyDown(tab('Curation'), { key: 'ArrowDown' })
  expect(tab('Layers')).toHaveFocus()
  expect(tab('Layers')).toHaveAttribute('aria-selected', 'true')
  fireEvent.keyDown(tab('Layers'), { key: 'End' })
  expect(tab('Info')).toHaveFocus()
  fireEvent.keyDown(tab('Info'), { key: 'ArrowDown' })
  expect(tab('Curation')).toHaveFocus()
  fireEvent.keyDown(tab('Curation'), { key: 'ArrowUp' })
  expect(tab('Info')).toHaveFocus()
  fireEvent.keyDown(tab('Info'), { key: 'Home' })
  expect(tab('Curation')).toHaveAttribute('aria-selected', 'true')
  expect(shownSection()).toHaveAccessibleName('Curation')
})

test('on the rail alone the arrows move the selection and the focus without opening the Inspector', () => {
  show()
  act(() => void useLayout.getState().fitToWindow(1000, 900, true, 48))
  expect(useLayout.getState().autoHidden.inspector).toBe(true)
  fireEvent.keyDown(tab('Curation'), { key: 'ArrowDown' })
  expect(tab('Layers')).toHaveFocus()
  expect(tab('Layers')).toHaveAttribute('aria-selected', 'true')
  expect(useLayout.getState()).toMatchObject({ inspectorVisible: true, autoHidden: { inspector: true } })
  expect(screen.queryByRole('tabpanel')).toBeNull()
  // Enter or Space (a click) opens it on that section
  fireEvent.click(tab('Layers'))
  expect(shownSection()).toHaveTextContent('Layer list')
})

test('folding the Inspector while its pane holds the focus moves the focus to the selected tab', () => {
  show()
  screen.getByRole('textbox', { name: 'Draft' }).focus()
  act(() => useLayout.getState().toggle('inspectorVisible'))
  expect(tab('Curation')).toHaveFocus()
})

test('a draft survives a section switch, an editor without sections and rail-only', () => {
  const { container } = show()
  fireEvent.change(screen.getByRole('textbox', { name: 'Draft' }), { target: { value: 'keep this edit' } })
  fireEvent.click(tab('Layers'))
  fireEvent.click(tab('Curation'))
  expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('keep this edit')
  // Settings has no section: the Inspector is hidden, rail included, and its sections stay mounted
  openTab('settings')
  expect(screen.queryByRole('complementary', { name: 'Inspector' })).toBeNull()
  expect(container.querySelector('aside.inspector')).not.toBeVisible()
  expect(screen.queryByRole('tab')).toBeNull()
  openTab('case')
  expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('keep this edit')
  // another editor type with its own sections
  openTab('task')
  expect(tabNames()).toEqual(['Info'])
  openTab('case')
  expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('keep this edit')
  fireEvent.click(tab('Curation'))
  expect(screen.queryByRole('textbox', { name: 'Draft' })).toBeNull()
  fireEvent.click(tab('Curation'))
  expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('keep this edit')
})

test("each section gets its scroll position back when it is shown again", () => {
  show()
  const panel = shownSection()
  // jsdom does not scroll: a writable scrollTop stands in, and hiding resets it as a browser does
  Object.defineProperty(panel, 'scrollTop', { configurable: true, writable: true, value: 120 })
  fireEvent.scroll(panel)
  fireEvent.click(tab('Layers'))
  panel.scrollTop = 0
  fireEvent.click(tab('Curation'))
  expect(panel.scrollTop).toBe(120)
  fireEvent.click(tab('Curation'))
  panel.scrollTop = 0
  fireEvent.click(tab('Curation'))
  expect(panel.scrollTop).toBe(120)
})

test('a section that changes data is left out on a view-only link', () => {
  registry.setReadOnly(true)
  show()
  expect(tabNames()).toEqual(['Layers', 'Info'])
  expect(shownSection()).toHaveTextContent('Layer list')
})

test('the active section is remembered per editor type and across a reload', () => {
  const { unmount } = show()
  fireEvent.click(tab('Info'))
  openTab('task')
  expect(tab('Info')).toHaveAttribute('aria-selected', 'true')
  openTab('case')
  expect(tab('Info')).toHaveAttribute('aria-selected', 'true')
  unmount()
  act(() => useLayout.getState().load('inspector-rail'))
  openTab('case')
  const { rerender } = show()
  expect(shownSection()).toHaveTextContent('Image info')
  // a remembered section that no longer applies falls back to the first one
  registry.inspectorSections.splice(2)
  rerender(<ShellProviders><Inspector /></ShellProviders>)
  expect(shownSection()).toHaveAccessibleName('Curation')
})

// UI-13: the Inspector gives way first on a narrow window; its sash snaps it to the rail
test('a narrow window folds the Inspector to its rail until it widens; a sash drag past half the minimum too', () => {
  const { container } = show()
  const aside = container.querySelector('aside.inspector')
  let fit: unknown
  act(() => void (fit = useLayout.getState().fitToWindow(1000, 900, true, 48)))
  expect(fit).toEqual({ hidden: ['inspector'], restored: [] })
  expect(aside).toHaveAttribute('data-state', 'rail')
  expect(tabNames()).toEqual(['Curation', 'Layers', 'Info'])
  act(() => void (fit = useLayout.getState().fitToWindow(1400, 900, true, 48)))
  expect(fit).toEqual({ hidden: [], restored: ['inspector'] })
  const sash = screen.getByRole('separator', { name: 'Resize the inspector' })
  sash.setPointerCapture = vi.fn()
  fireEvent.pointerDown(sash, { pointerId: 1, clientX: 1000 })
  fireEvent.pointerMove(sash, { clientX: 1200 })
  fireEvent.pointerUp(sash, { pointerId: 1 })
  expect(aside).toHaveAttribute('data-state', 'rail')
  expect(useLayout.getState()).toMatchObject({ inspectorVisible: false, inspectorWidth: 300 })
  // rail-only for lack of room: a tab opens it on that section
  act(() => {
    useLayout.getState().set({ inspectorVisible: true })
    useLayout.getState().fitToWindow(1000, 900, true, 48)
  })
  expect(useLayout.getState().autoHidden.inspector).toBe(true)
  fireEvent.click(tab('Layers'))
  expect(useLayout.getState().autoHidden.inspector).toBe(false)
  expect(shownSection()).toHaveTextContent('Layer list')
})

test('a section that is still loading shows line placeholders until it arrives', async () => {
  let arrive: (m: { default: () => React.JSX.Element }) => void = () => {}
  registry.inspectorSections.splice(0)
  registry.inspector({
    id: 'test.late', title: 'inspector.info', icon: codicon('info'), order: 1, editors: ['case'],
    component: lazy(() => new Promise<{ default: () => React.JSX.Element }>((r) => { arrive = r })),
  })
  show()
  const loading = screen.getByRole('status', { name: 'Loading…' })
  expect(loading).toHaveAttribute('data-variant', 'lines')
  expect(shownSection()).toContainElement(loading)
  await act(async () => arrive({ default: () => <p>Late info</p> }))
  expect(shownSection()).toHaveTextContent('Late info')
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})
