// @vitest-environment jsdom
// UI-13: window resizes, pane toggles and sizes reach the fit; each change is
// announced once; focus in a pane that gives way moves to the editor; the panel max follows the window
import { act, render, screen } from '@testing-library/react'
import { lazy } from 'react'

import '../i18n'
import { useAnnouncer } from '../lib/announce'
import { useLayout } from '../state'
import { codicon } from '../theme'
import { Inspector } from './Inspector'
import { Panel } from './Panel'
import { registry } from './registry'
import { EDITOR_REGION_ID } from './regions'
import { ShellProviders, useFitToWindow } from './Workbench'

function Harness() {
  useFitToWindow(true)
  return (
    <ShellProviders>
      <main id={EDITOR_REGION_ID} tabIndex={-1} />
      <Panel />
      <Inspector />
    </ShellProviders>
  )
}

function resize(width: number, height = 900) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height })
  // the fit runs on the next frame; React commits before the frames and timers after it
  act(() => {
    window.dispatchEvent(new Event('resize'))
    vi.advanceTimersToNextFrame()
  })
  act(() => vi.advanceTimersByTime(4000))
}

const previous = [...registry.inspectorSections]
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  useLayout.setState({ autoHidden: { sidebar: false, inspector: false }, viewport: { width: Infinity, height: Infinity } })
  useLayout.getState().load('wb-fit')
  registry.inspectorSections.splice(0)
  registry.inspector({ id: 'test.general', title: 'inspector.info', icon: codicon('info'), order: 1, component: () => <p>General</p> })
})
afterEach(() => {
  registry.inspectorSections.splice(0, registry.inspectorSections.length, ...previous)
  vi.useRealTimers()
})

test('a narrow window folds the Inspector to its rail once, rescues the focus, and opens it again', () => {
  resize(1400)
  const { container, unmount } = render(<Harness />)
  const aside = container.querySelector('aside.inspector')
  screen.getByRole('separator', { name: 'Resize the inspector' }).focus()
  resize(1000)
  expect(aside).toHaveAttribute('data-state', 'rail')
  expect(document.activeElement?.id).toBe(EDITOR_REGION_ID)
  expect(useAnnouncer.getState().text).toBe('Inspector collapsed to its rail to make room for the editor')
  resize(1000, 700)
  expect(useAnnouncer.getState().text).toBe('Inspector collapsed to its rail to make room for the editor')
  resize(1400)
  expect(aside).toHaveAttribute('data-state', 'open')
  expect(useAnnouncer.getState().text).toBe('Inspector opened again')
  // focus in a section that folds to the rail moves to the section's tab, which stays on screen
  screen.getByRole('tabpanel', { name: 'Info' }).focus()
  resize(1000)
  expect(document.activeElement?.id).toBe('inspector-tab-test.general')
  resize(1400)
  // hiding the side bar gives its room to the Inspector at once
  resize(1000)
  act(() => {
    useLayout.getState().set({ sidebarVisible: false })
    vi.advanceTimersByTime(4000)
  })
  expect(aside).toHaveAttribute('data-state', 'open')
  unmount()
  resize(700)
  expect(useLayout.getState().autoHidden.inspector).toBe(false)
})

test('the panel bound follows the window height and leaves the saved height alone', () => {
  useLayout.getState().set({ panelHeight: 500 })
  resize(1400, 600)
  render(<Harness />)
  const sash = screen.getByRole('separator', { name: 'Resize the panel' })
  expect(sash).toHaveAttribute('aria-valuemax', '400')
  expect(sash).toHaveAttribute('aria-valuenow', '400')
  resize(1400, 1000)
  expect(sash).toHaveAttribute('aria-valuemax', '800')
  expect(sash).toHaveAttribute('aria-valuenow', '500')
  resize(1400, 260)
  expect(sash).toHaveAttribute('aria-valuemax', '100')
  expect(useLayout.getState().panelHeight).toBe(500)
})

test('the rail is counted at the width of the activity bar, which follows the interface size', () => {
  const bar = document.body.appendChild(document.createElement('nav'))
  bar.className = 'activitybar'
  bar.getBoundingClientRect = () => ({ width: 56 }) as DOMRect
  try {
    resize(1400)
    render(<Harness />)
    expect(useLayout.getState()).toMatchObject({ railWidth: 56, viewport: { width: 1400 - 56 } })
  } finally {
    bar.remove()
  }
})

test('a panel tab that is still loading shows row placeholders until it arrives', async () => {
  let arrive: (m: { default: () => React.JSX.Element }) => void = () => {}
  const tabs = [...registry.panelTabs]
  registry.panelTabs.splice(0)
  registry.panelTab({ id: 'test.late', title: 'panel.problems', order: 1, component: lazy(() => new Promise<{ default: () => React.JSX.Element }>((r) => { arrive = r })) })
  try {
    useLayout.getState().set({ panelVisible: true, activePanelTab: 'test.late' })
    render(<ShellProviders><Panel /></ShellProviders>)
    const body = screen.getByRole('tabpanel')
    expect(screen.getByRole('status', { name: 'Loading…' })).toHaveAttribute('data-row', 'row')
    await act(async () => arrive({ default: () => <p>Late rows</p> }))
    expect(body).toHaveTextContent('Late rows')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  } finally {
    registry.panelTabs.splice(0, registry.panelTabs.length, ...tabs)
  }
})
