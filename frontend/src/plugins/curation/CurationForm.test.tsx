// @vitest-environment jsdom
// CUR-14: the curation panel shows previous and current comments from every reviewer of the case.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react'

import '../../i18n'
import '../../i18n/lazy'
import { api, type CurationEvent } from '../../api'
import { DEMO_PID } from '../../api/mock/server'
import { useWorkbench } from '../../shell'
import { useViewerSync } from '../../state'
import { CurationForm } from './CurationForm'
import { useDraft } from './decision'

afterEach(() => {
  vi.restoreAllMocks()
  useWorkbench.setState({ pid: null })
  useViewerSync.setState({ activeCaseId: null, activeItemId: null })
})

test('CUR-14 the panel shows a physician and Agent GPT comment on the same target', async () => {
  const cid = 'case_00001'
  useWorkbench.setState({ pid: DEMO_PID })
  useViewerSync.setState({ activeCaseId: cid, activeItemId: cid + '.01.complete.-' })
  const event: CurationEvent = {
    case_id: cid, item_id: null, target: 'case', status: 'accepted', priority: 'medium',
    reviewer: 'Dr. AP', event_id: 'latest', at: '2026-11-20T12:00:00Z', comment: 'Human review',
    schema_version: 1, session_id: null, seg_id: null, add_to_queue: false, proposed_side: null, context: {}, source: 'ui',
  }
  const history = vi.spyOn(api, 'listEvents').mockResolvedValue([
    event,
    { ...event, event_id: 'earlier', reviewer: 'Agent GPT', comment: 'Check axial 42–50', status: 'needs_major_correction' },
  ])
  render(<QueryClientProvider client={new QueryClient()}><CurationForm /></QueryClientProvider>)
  expect(await screen.findByText('Check axial 42–50')).toBeVisible()
  expect(screen.getByText(/Agent GPT/)).toBeVisible()
  expect(screen.getByText('Human review')).toBeVisible()
  expect(screen.getByRole('option', { name: 'Whole scan' })).toBeInTheDocument()
  expect(history).toHaveBeenCalledWith(DEMO_PID, { case_id: cid }, undefined) // no reviewer name set
})

test('D9 (CUR-19): a decision made on earlier content carries a badge and still counts', async () => {
  const cid = 'case_00001'
  const iid = cid + '.01.complete.-'
  useWorkbench.setState({ pid: DEMO_PID })
  useViewerSync.setState({ activeCaseId: cid, activeItemId: iid })
  const row = {
    item_id: iid, case_id: cid, target: 'seg', status: 'accepted', priority: 'medium', comment: '', reviewer: 'Dr. AP',
    at: '2026-11-20T12:00:00Z', add_to_queue: false, proposed_side: null, seg_id: 'imported',
  } as const
  vi.spyOn(api, 'listEvents').mockResolvedValue([])
  vi.spyOn(api, 'curationState').mockResolvedValue([{ ...row, event_id: 'E1' }, { ...row, target: 'side', seg_id: null, event_id: 'E2' }])
  vi.spyOn(api, 'curationBinding').mockResolvedValue({
    n_decisions: 2, counts: { current: 1, 'earlier-content': 1, 'legacy-unverified': 0 }, by_actor: { human: 2 },
    earlier_content: [{ case_id: cid, item_id: iid, target: 'seg', seg_id: 'imported', status: 'accepted', reviewer: 'Dr. AP', at: row.at, event_id: 'E1' }],
  })
  render(<QueryClientProvider client={new QueryClient()}><CurationForm /></QueryClientProvider>)
  const list = await screen.findByRole('list', { name: 'Current decisions' })
  expect(await within(list).findByText('Earlier content')).toBeVisible()
  expect(within(list).getAllByText('Earlier content')).toHaveLength(1)
  expect(screen.getByRole('heading', { name: 'Current decisions' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Reviewer comments/ })).toHaveAttribute('aria-expanded', 'true')
})

test('PHS-01: the phase of the scan on screen comes first, then the decision', async () => {
  useWorkbench.setState({ pid: DEMO_PID })
  useViewerSync.setState({ activeCaseId: 'case_00002', activeItemId: 'case_00002.02.complete.-' })
  render(<QueryClientProvider client={new QueryClient()}><CurationForm /></QueryClientProvider>)
  // the section stands before its scan has loaded, so the buttons below it do not move
  expect(screen.getByRole('heading', { name: 'Phase · scan 02' })).toBeInTheDocument()
  const phase = await screen.findByRole('combobox', { name: 'Phase of case_00002 · 02' })
  expect(screen.getByRole('button', { name: 'Phase history' })).toBeInTheDocument()
  const follows = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
  const decision = screen.getByRole('heading', { name: 'Decision' })
  expect(follows(phase, decision)).toBe(true)
  expect(follows(decision, screen.getByRole('button', { name: /^Accept(?! guess)/ }))).toBe(true)
  // between two cases no scan is active: the section keeps its place
  act(() => useViewerSync.setState({ activeItemId: null }))
  expect(screen.getByRole('heading', { name: 'Phase' })).toBeInTheDocument()
  expect(screen.queryByRole('combobox', { name: /^Phase of/ })).toBeNull()
  expect(screen.queryAllByRole('img')).toHaveLength(0) // nor is any task done or open
})

test('CUR-08, PHS-01: each task says whether it is done for the item on screen', async () => {
  const cid = 'case_00002'
  const iid = `${cid}.02.complete.-`
  useWorkbench.setState({ pid: DEMO_PID })
  useViewerSync.setState({ activeCaseId: cid, activeItemId: iid })
  const real = await api.getItem(DEMO_PID, iid)
  const shown = (canonical: string, source: string) => ({ ...real, phase: { ...real.phase, canonical, source } })
  const getItem = vi.spyOn(api, 'getItem').mockResolvedValue(shown('UNK', 'none'))
  const state = vi.spyOn(api, 'curationState').mockResolvedValue([])
  const qc = new QueryClient()
  render(<QueryClientProvider client={qc}><CurationForm /></QueryClientProvider>)
  expect(await screen.findByRole('img', { name: 'Phase not known yet' })).toBeInTheDocument()
  expect(await screen.findByRole('img', { name: 'No decision yet on this item or its scan' })).toBeInTheDocument()
  getItem.mockResolvedValue(shown('NP', 'phase_guess'))
  state.mockResolvedValue([{
    item_id: null, case_id: cid, scan_idx: '02', target: 'scan', status: 'rejected', priority: 'medium', comment: '', reviewer: 'Dr. AP',
    at: '2026-11-20T12:00:00Z', add_to_queue: false, proposed_side: null, seg_id: null, event_id: 'E1',
  }])
  await act(() => qc.invalidateQueries())
  const guess = 'The phase is a guess: accept it or choose another'
  expect(await screen.findByRole('img', { name: guess })).toBeInTheDocument()
  expect(await screen.findByRole('img', { name: 'Decided' })).toBeInTheDocument()
  // an analyzer's guess stays one while the project uses another run, or none
  getItem.mockResolvedValue(shown('CMP', 'analyzer:R1'))
  await act(() => qc.invalidateQueries())
  expect(await screen.findByRole('combobox', { name: /^Phase of/ })).toHaveValue('CMP')
  expect(screen.getByRole('img', { name: guess })).toBeInTheDocument()
  getItem.mockResolvedValue(shown('NP', 'manual'))
  await act(() => qc.invalidateQueries())
  expect(await screen.findByRole('img', { name: 'Phase set' })).toBeInTheDocument()
})

test('the priority is one choice of a radio group', async () => {
  useWorkbench.setState({ pid: DEMO_PID })
  useViewerSync.setState({ activeCaseId: 'case_00001', activeItemId: null })
  render(<QueryClientProvider client={new QueryClient()}><CurationForm /></QueryClientProvider>)
  const priority = await screen.findByRole('radiogroup', { name: 'Priority' })
  expect(within(priority).getByRole('radio', { name: 'Medium' })).toHaveAttribute('aria-checked', 'true')
  fireEvent.click(within(priority).getByRole('radio', { name: 'High' }))
  expect(useDraft.getState().priority).toBe('high')
  expect(within(priority).getByRole('radio', { name: 'High' })).toHaveAttribute('aria-checked', 'true')
  act(() => useDraft.getState().set({ priority: 'medium' }))
})
