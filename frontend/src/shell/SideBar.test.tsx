// @vitest-environment jsdom
// UI-02 (UX audit 4.2): one activity-bar icon per group; the group's views are tabs in the side bar.
import * as RTooltip from '@radix-ui/react-tooltip'
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { lazy, useEffect, useState } from 'react'

import { queryClient } from '../api'
import '../i18n'
import { useLayout } from '../state'
import { codicon } from '../theme'
import { ActivityBar } from './ActivityBar'
import { EDITOR_REGION_ID } from './regions'
import { registry } from './registry'
import { SideBar } from './SideBar'

test('a group is one icon; its views are tabs; a view of its own keeps its icon', () => {
  const views = [...registry.views]
  const groups = [...registry.viewGroups]
  registry.views.splice(0)
  registry.viewGroups.splice(0)
  registry.viewGroup({ id: 'review', title: 'view.group.review', icon: codicon('checklist'), order: 30 })
  registry.view({ id: 'curation', group: 'review', title: 'view.curation', icon: codicon('checklist'), order: 30, component: () => <p>Progress</p> })
  registry.view({ id: 'history', group: 'review', title: 'view.history', icon: codicon('history'), order: 50, component: () => <p>Events</p> })
  registry.view({ id: 'tasks', title: 'view.tasks', icon: codicon('run-all'), order: 55, component: () => <p>Tasks list</p> })
  useLayout.getState().load('sidebar-groups')
  try {
    render(<RTooltip.Provider><ActivityBar /><SideBar /></RTooltip.Provider>)
    const bar = screen.getByRole('navigation', { name: 'Activity bar' })
    expect([...bar.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))).toEqual(['Review', 'Tasks'])
    fireEvent.click(screen.getByRole('button', { name: 'Review' }))
    expect(screen.getByText('Progress')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'History' }))
    expect(screen.getByText('Events')).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'History' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Review' })).toHaveAttribute('aria-current', 'true')
  } finally {
    registry.views.splice(0, registry.views.length, ...views)
    registry.viewGroups.splice(0, registry.viewGroups.length, ...groups)
  }
})

/** Puts a review group (Curation, History) and Tasks in the registry; returns the undo */
function testViews() {
  const views = [...registry.views]
  const groups = [...registry.viewGroups]
  registry.views.splice(0)
  registry.viewGroups.splice(0)
  registry.viewGroup({ id: 'review', title: 'view.group.review', icon: codicon('checklist'), order: 30 })
  registry.view({ id: 'curation', group: 'review', title: 'view.curation', icon: codicon('checklist'), order: 30, component: () => <p>Progress</p> })
  registry.view({ id: 'history', group: 'review', title: 'view.history', icon: codicon('history'), order: 50, component: () => <p>Events</p> })
  registry.view({ id: 'tasks', title: 'view.tasks', icon: codicon('run-all'), order: 55, component: () => <p>Tasks list</p> })
  return () => {
    registry.views.splice(0, registry.views.length, ...views)
    registry.viewGroups.splice(0, registry.viewGroups.length, ...groups)
  }
}

function withViews(run: () => void) {
  const restore = testViews()
  try {
    run()
  } finally {
    restore()
  }
}

// UI-02: a group remembers its last tab, per project
test('a group reopens the tab last shown in it after another view', () => {
  withViews(() => {
    useLayout.getState().load('sidebar-last-tab')
    render(<RTooltip.Provider><ActivityBar /><SideBar /></RTooltip.Provider>)
    fireEvent.click(screen.getByRole('button', { name: 'Review' }))
    fireEvent.click(screen.getByRole('tab', { name: 'History' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tasks' }))
    expect(screen.getByText('Tasks list')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Review' }))
    expect(screen.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true')
    expect(useLayout.getState().lastViewByGroup).toEqual({ review: 'history' })
  })
})

// UI-02: the group tabs are a roving tablist like the panel tabs
test('arrow, Home and End keys select and focus the group tabs; one Tab stop', () => {
  withViews(() => {
    useLayout.getState().load('sidebar-tab-keys')
    useLayout.getState().set({ activeView: 'curation', sidebarVisible: true })
    render(<SideBar />)
    const curation = screen.getByRole('tab', { name: 'Curation' })
    expect(curation).toHaveAttribute('tabindex', '0')
    expect(screen.getByRole('tab', { name: 'History' })).toHaveAttribute('tabindex', '-1')
    curation.focus()
    fireEvent.keyDown(curation, { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'History' })).toHaveFocus()
    expect(screen.getByRole('tabpanel', { name: 'History' })).toHaveAttribute('id', 'sidebar-body-history')
    expect(screen.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-controls', 'sidebar-body-history')
    fireEvent.keyDown(screen.getByRole('tab', { name: 'History' }), { key: 'ArrowRight' })
    expect(screen.getByRole('tab', { name: 'Curation' })).toHaveFocus()
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Curation' }), { key: 'End' })
    expect(useLayout.getState().activeView).toBe('history')
  })
})

// UI-13: dragging the side bar's sash past half its minimum hides it as the user's choice
test('a sash drag released below half the minimum hides the side bar and keeps its width', () => {
  withViews(() => {
    useLayout.getState().load('sidebar-snap')
    useLayout.getState().set({ activeView: 'tasks', sidebarVisible: true })
    render(<SideBar />)
    const sash = screen.getByRole('separator', { name: 'Resize the side bar' })
    sash.setPointerCapture = vi.fn()
    fireEvent.pointerDown(sash, { pointerId: 1, clientX: 300 })
    fireEvent.pointerMove(sash, { clientX: 50 })
    fireEvent.pointerUp(sash, { pointerId: 1 })
    expect(screen.queryByRole('complementary')).toBeNull()
    expect(screen.queryByRole('separator')).toBeNull()
    expect(useLayout.getState()).toMatchObject({ sidebarVisible: false, sidebarWidth: 300 })
  })
})

// UI-13 (pane anatomy): a view that owns its scrolling leaves the side bar body unscrolled
test('a view with scroll self is the only scroll container; other views keep the body scrolling', () => {
  const css = (import.meta.glob('./shell.css', { query: '?cssraw', import: 'default', eager: true }) as Record<string, string>)['./shell.css'] ?? ''
  const style = document.head.appendChild(document.createElement('style'))
  style.textContent = css
  try {
    withViews(() => {
      registry.view({ id: 'explorer', title: 'view.explorer', icon: codicon('files'), order: 10, scroll: 'self', component: () => <p>Tree</p> })
      useLayout.getState().load('sidebar-scroll')
      useLayout.getState().set({ activeView: 'explorer', sidebarVisible: true })
      const { unmount } = render(<SideBar />)
      expect(getComputedStyle(screen.getByText('Tree').parentElement as HTMLElement).overflow).toBe('hidden')
      unmount()
      useLayout.getState().set({ activeView: 'tasks' })
      render(<SideBar />)
      expect(getComputedStyle(screen.getByText('Tasks list').parentElement as HTMLElement).overflow).toBe('auto')
    })
  } finally {
    style.remove()
  }
})

// UI-13: a side-bar view stays mounted after its first visit
function Draft({ label }: { label: string }) {
  const [text, setText] = useState('')
  return <input aria-label={label} value={text} onChange={(e) => setText(e.target.value)} />
}

test('a view keeps its state across a tab switch and a group switch; hidden, it leaves the accessibility tree and pauses its effects', () => {
  const on = vi.fn()
  const off = vi.fn()
  function Curation() {
    useEffect(() => {
      on()
      return off
    }, [])
    return <Draft label="Curation filter" />
  }
  withViews(() => {
    registry.views.find((v) => v.id === 'curation')!.component = Curation
    useLayout.getState().load('sidebar-keep-alive')
    render(<RTooltip.Provider><ActivityBar /><SideBar /></RTooltip.Provider>)
    fireEvent.click(screen.getByRole('button', { name: 'Review' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Curation' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Curation filter' }), { target: { value: 'case_7' } })
    expect(on).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('tab', { name: 'History' }))
    expect(screen.queryByRole('textbox', { name: 'Curation filter' })).toBeNull()
    expect(screen.getByDisplayValue('case_7')).not.toBeVisible()
    expect(off).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('tab', { name: 'Curation' }))
    expect(screen.getByRole('textbox', { name: 'Curation filter' })).toHaveValue('case_7')
    expect(on).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: 'Tasks' }))
    expect(screen.queryByRole('textbox', { name: 'Curation filter' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Review' }))
    expect(screen.getByRole('textbox', { name: 'Curation filter' })).toHaveValue('case_7')
    // a hidden side bar keeps its views too
    act(() => useLayout.getState().set({ sidebarVisible: false }))
    expect(screen.queryByRole('complementary')).toBeNull()
    act(() => useLayout.getState().set({ sidebarVisible: true }))
    expect(screen.getByRole('textbox', { name: 'Curation filter' })).toHaveValue('case_7')
  })
})

/** jsdom does not scroll: give an element a scrollTop it keeps until the "browser" resets it */
function scrollable(el: HTMLElement) {
  let top = 0
  Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => (top = v) })
  return el
}

test('a view gets the scroll position of its body and of its own scroll containers back', () => {
  withViews(() => {
    registry.view({ id: 'explorer', title: 'view.explorer', icon: codicon('files'), order: 10, scroll: 'self', component: () => <div data-testid="tree">Tree</div> })
    useLayout.getState().load('sidebar-scroll-restore')
    useLayout.getState().set({ activeView: 'explorer', sidebarVisible: true })
    render(<SideBar />)
    const tree = scrollable(screen.getByTestId('tree'))
    tree.scrollTop = 800
    fireEvent.scroll(tree)
    act(() => useLayout.getState().set({ activeView: 'tasks' }))
    const body = scrollable(screen.getByText('Tasks list').parentElement as HTMLElement)
    body.scrollTop = 120
    fireEvent.scroll(body)
    // display:none resets both
    tree.scrollTop = 0
    act(() => useLayout.getState().set({ activeView: 'explorer' }))
    expect(tree.scrollTop).toBe(800)
    body.scrollTop = 0
    act(() => useLayout.getState().set({ activeView: 'tasks' }))
    expect(body.scrollTop).toBe(120)
  })
})

test('a pane resize does not render the hidden views', () => {
  const renders = vi.fn()
  withViews(() => {
    registry.views.find((v) => v.id === 'curation')!.component = () => {
      renders()
      return <p>Progress</p>
    }
    useLayout.getState().load('sidebar-memo')
    useLayout.getState().set({ activeView: 'curation', sidebarVisible: true })
    render(<SideBar />)
    act(() => useLayout.getState().set({ activeView: 'tasks' }))
    const before = renders.mock.calls.length
    act(() => useLayout.getState().setSize('sidebarWidth', 320))
    act(() => useLayout.getState().setSize('sidebarWidth', 340))
    expect(renders).toHaveBeenCalledTimes(before)
  })
})

test('a view hidden for longer than the default cache time shows its data at once when shown again', async () => {
  vi.useFakeTimers()
  const load = vi.fn(async () => 'case_7')
  function Explorer() {
    const q = useQuery({ queryKey: ['sidebar-kept-data'], queryFn: load })
    return <p>{q.data ?? 'Loading'}</p>
  }
  const restore = testViews()
  try {
    registry.view({ id: 'explorer', title: 'view.explorer', icon: codicon('files'), order: 10, component: Explorer })
    useLayout.getState().load('sidebar-kept-data')
    useLayout.getState().set({ activeView: 'explorer', sidebarVisible: true })
    render(<QueryClientProvider client={queryClient}><SideBar /></QueryClientProvider>)
    await act(() => vi.advanceTimersByTimeAsync(10))
    expect(screen.getByText('case_7')).toBeInTheDocument()
    act(() => useLayout.getState().set({ activeView: 'tasks' }))
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000))
    act(() => useLayout.getState().set({ activeView: 'explorer' }))
    expect(screen.getByText('case_7')).toBeVisible()
  } finally {
    restore()
    queryClient.clear()
    vi.useRealTimers()
  }
})

test('focus in a view that a switch or the hidden side bar hides moves to the shown view or the editor', () => {
  withViews(() => {
    registry.views.find((v) => v.id === 'curation')!.component = () => <Draft label="Curation filter" />
    registry.views.find((v) => v.id === 'tasks')!.component = () => <Draft label="Tasks filter" />
    useLayout.getState().load('sidebar-focus')
    useLayout.getState().set({ activeView: 'curation', sidebarVisible: true })
    const editor = document.body.appendChild(Object.assign(document.createElement('div'), { id: EDITOR_REGION_ID, tabIndex: -1 }))
    try {
      render(<SideBar />)
      screen.getByRole('textbox', { name: 'Curation filter' }).focus()
      act(() => useLayout.getState().set({ activeView: 'history' }))
      expect(screen.getByRole('tab', { name: 'History' })).toHaveFocus()
      act(() => useLayout.getState().set({ activeView: 'curation' }))
      screen.getByRole('textbox', { name: 'Curation filter' }).focus()
      act(() => useLayout.getState().set({ activeView: 'tasks' }))
      expect(screen.getByRole('complementary', { name: 'Tasks' })).toHaveFocus()
      screen.getByRole('textbox', { name: 'Tasks filter' }).focus()
      act(() => useLayout.getState().set({ sidebarVisible: false }))
      expect(editor).toHaveFocus()
    } finally {
      editor.remove()
    }
  })
})

test('only the active view renders its header actions', () => {
  withViews(() => {
    registry.views.find((v) => v.id === 'curation')!.actions = () => <button type="button">Refresh progress</button>
    registry.views.find((v) => v.id === 'history')!.actions = () => <button type="button">Refresh events</button>
    useLayout.getState().load('sidebar-actions')
    useLayout.getState().set({ activeView: 'curation', sidebarVisible: true })
    render(<SideBar />)
    expect(screen.getByRole('button', { name: 'Refresh progress' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'History' }))
    expect(screen.getByRole('button', { name: 'Refresh events' })).toBeInTheDocument()
    expect(screen.queryByText('Refresh progress')).toBeNull()
  })
})

test('a mounted view that is no longer allowed is dropped', () => {
  withViews(() => {
    registry.views.find((v) => v.id === 'tasks')!.writes = true
    useLayout.getState().load('sidebar-drop')
    useLayout.getState().set({ activeView: 'tasks', sidebarVisible: true })
    render(<SideBar />)
    act(() => useLayout.getState().set({ activeView: 'curation' }))
    expect(screen.getByText('Tasks list')).not.toBeVisible()
    registry.setReadOnly(true)
    try {
      act(() => useLayout.getState().set({ activeView: 'history' }))
      expect(screen.queryByText('Tasks list')).toBeNull()
    } finally {
      registry.setReadOnly(false)
    }
  })
})

test('a view that is still loading shows row placeholders in its body until it arrives', async () => {
  let arrive: (m: { default: () => React.JSX.Element }) => void = () => {}
  const Late = lazy(() => new Promise<{ default: () => React.JSX.Element }>((r) => { arrive = r }))
  const restore = testViews()
  try {
    registry.views.find((v) => v.id === 'tasks')!.component = Late
    useLayout.getState().load('sidebar-loading')
    useLayout.getState().set({ activeView: 'tasks', sidebarVisible: true })
    render(<SideBar />)
    const loading = screen.getByRole('status', { name: 'Loading…' })
    expect(loading).toHaveAttribute('data-row', 'row')
    expect(loading.closest('.sidebar-body')).toHaveAttribute('id', 'sidebar-body-tasks')
    await act(async () => arrive({ default: () => <p>Late tasks</p> }))
    expect(screen.getByText('Late tasks')).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  } finally {
    restore()
  }
})
