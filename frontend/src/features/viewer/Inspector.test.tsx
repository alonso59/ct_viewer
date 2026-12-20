// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'

import '../../i18n'
import { api } from '../../api'
import { DEMO_PID } from '../../api/mock/server'
import { useWorkbench } from '../../shell'
import { useViewerSync } from '../../state'
import { ImageSection } from './ImageSection'
import { LayersSection, WindowSection } from './Inspector'

afterEach(() => {
  vi.restoreAllMocks()
  useWorkbench.setState({ pid: null, active: null })
  useViewerSync.setState({ labelVisibility: {}, segChoice: {} })
})

test('the Layers panel can show and hide every label at once', async () => {
  // Layers needs a viewer: a case tab is active
  useWorkbench.setState({ pid: DEMO_PID, active: { type: 'case', caseId: 'case_00001' } })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><LayersSection /></QueryClientProvider>)

  const all = await screen.findByRole('checkbox', { name: 'Toggle all segmentation labels' })
  expect(all).not.toBeChecked()
  fireEvent.click(all)
  expect(all).toBeChecked()
  expect(screen.getByText('Hide all labels')).toBeInTheDocument()
  fireEvent.click(all)
  expect(all).not.toBeChecked()
  expect(screen.getByText('Show all labels')).toBeInTheDocument()
})

// UI-13: without a viewer, the Layers and Window/level sections are one line saying what they need
test('without a viewer the Layers and Window sections say what they need', () => {
  useWorkbench.setState({ pid: DEMO_PID, active: { type: 'welcome' } })
  render(<><LayersSection /><WindowSection /></>)
  const lines = screen.getAllByText('Open a case or a file to use these controls.')
  expect(lines).toHaveLength(2)
  for (const line of lines) expect(line).toHaveClass('empty')
  expect(screen.queryByRole('checkbox')).toBeNull()
})


// UI-13 (ADR-0080): a kept section renders hidden after its case tab has gone
test('with no case on screen the Info section says what it needs', () => {
  useWorkbench.setState({ pid: DEMO_PID, active: { type: 'welcome' } })
  useViewerSync.setState({ activeCaseId: null, activeItemId: null })
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ImageSection /></QueryClientProvider>)
  expect(screen.getByText('Open a case to see image properties.')).toHaveClass('empty')
})

// UI-13: a case tab picks its item only once the viewer has loaded it; meanwhile Info is loading
test('with a case on screen but no item yet the Info section shows a skeleton', () => {
  useWorkbench.setState({ pid: DEMO_PID, active: { type: 'case', caseId: 'case_00001' } })
  useViewerSync.setState({ activeCaseId: 'case_00001', activeItemId: null })
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ImageSection /></QueryClientProvider>)
  expect(screen.getByRole('status', { name: 'Loading…' })).toHaveAttribute('data-variant', 'props')
  expect(screen.queryByText('Open a case to see image properties.')).toBeNull()
})

// A case that failed to load never picks an item: Info reports the problem with a retry, not loading
test('with a case that failed to load the Info section reports it with a retry', async () => {
  useWorkbench.setState({ pid: DEMO_PID, active: { type: 'case', caseId: 'case_00001' } })
  useViewerSync.setState({ activeCaseId: 'case_00001', activeItemId: null })
  let fail!: (e: Error) => void
  const getCase = vi.spyOn(api, 'getCase').mockReturnValue(new Promise((_, reject) => { fail = reject }))
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ImageSection /></QueryClientProvider>)
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument()
  fail(new Error('boom'))
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  expect(screen.queryByRole('status', { name: 'Loading…' })).toBeNull()
  expect(screen.queryByText('Open a case to see image properties.')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(getCase).toHaveBeenCalledTimes(2)
})

test('with a case that holds no image the Info section says so', async () => {
  useWorkbench.setState({ pid: DEMO_PID, active: { type: 'case', caseId: 'case_00001' } })
  useViewerSync.setState({ activeCaseId: 'case_00001', activeItemId: null })
  const real = await api.getCase(DEMO_PID, 'case_00001')
  vi.spyOn(api, 'getCase').mockResolvedValue({ ...real, items: [] })
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ImageSection /></QueryClientProvider>)
  expect(await screen.findByText('Case has no images')).toHaveClass('empty')
  expect(screen.queryByRole('status', { name: 'Loading…' })).toBeNull()
})

test('the Info section reports a failed item load with a retry, not "open a case"', async () => {
  useWorkbench.setState({ pid: DEMO_PID, active: { type: 'case', caseId: 'case_00001' } })
  useViewerSync.setState({ activeCaseId: 'case_00001', activeItemId: 'case_00001.01.complete.-' })
  vi.spyOn(api, 'getItem').mockRejectedValue(new Error('boom'))
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ImageSection /></QueryClientProvider>)
  expect(await screen.findByRole('alert')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  expect(screen.queryByText('Open a case to see image properties.')).toBeNull()
})

// The item's paths are a disclosure: closed at first, with one name whether open or closed
test('the Info section shows the paths on demand', async () => {
  useWorkbench.setState({ pid: DEMO_PID, active: { type: 'case', caseId: 'case_00001' } })
  useViewerSync.setState({ activeCaseId: 'case_00001', activeItemId: 'case_00001.01.complete.-' })
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ImageSection /></QueryClientProvider>)
  const toggle = await screen.findByRole('button', { name: 'Paths (advanced)' })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByText('Absolute')).toBeNull()
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(document.getElementById(toggle.getAttribute('aria-controls') ?? '')).toBeVisible()
})

// UI-13: Info and Layers load behind a skeleton, never behind "open a case"
test('the Info and Layers sections show a skeleton on their first load', async () => {
  useWorkbench.setState({ pid: DEMO_PID, active: { type: 'case', caseId: 'case_00001' } })
  useViewerSync.setState({ activeCaseId: 'case_00001', activeItemId: 'case_00001.01.complete.-' })
  const item = await api.getItem(DEMO_PID, 'case_00001.01.complete.-')
  const sets = await api.listSegmentations(DEMO_PID)
  let itemDone!: (i: typeof item) => void
  let setsDone!: (s: typeof sets) => void
  vi.spyOn(api, 'getItem').mockReturnValue(new Promise((r) => { itemDone = r }))
  vi.spyOn(api, 'listSegmentations').mockReturnValue(new Promise((r) => { setsDone = r }))
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ImageSection /><LayersSection /></QueryClientProvider>)
  expect(screen.getAllByRole('status', { name: 'Loading…' })).toHaveLength(2)
  expect(screen.queryByText('Open a case to see image properties.')).toBeNull()
  itemDone(item)
  setsDone(sets)
  expect(await screen.findByRole('button', { name: 'Paths (advanced)' })).toBeInTheDocument()
  expect(await screen.findByRole('checkbox', { name: 'Toggle all segmentation labels' })).toBeInTheDocument()
  expect(screen.queryByRole('status', { name: 'Loading…' })).toBeNull()
})
