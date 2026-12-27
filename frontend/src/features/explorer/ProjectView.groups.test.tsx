// @vitest-environment jsdom
// ADR-0057 / UI-08 on the recorded API (TST-04): an expanded case lists its scans under exam and
// series rows, which fold with the mouse and ←/→; a phase filter hides a group with no match.
import * as RTooltip from '@radix-ui/react-tooltip'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useMemo } from 'react'

import '../../i18n'
import { api, keys, type CaseDetail, type CaseSummary, type ItemRecord } from '../../api'
import { useLastItem, useSettings } from '../../state'
import { DEMO_PID } from '../../api/mock/server'
import { useWorkbench } from '../../shell'
import { ProjectView } from './ProjectView'
import { useExplorer } from './store'

// Lay out all rows in jsdom; scroll geometry is verified in the browser.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => useMemo(() => ({
    measure: () => {},
    scrollToIndex: () => {},
    getTotalSize: () => count * 22,
    getVirtualItems: () => Array.from({ length: count }, (_, index) => ({ index, size: 22, start: index * 22 })),
  }), [count]),
}))

afterEach(() => {
  vi.restoreAllMocks()
  useWorkbench.setState({ pid: null })
  useExplorer.setState({ filter: {}, expanded: {}, collapsed: {} })
})

async function mountMr(withVois = false) {
  const real = await api.getCase(DEMO_PID, 'case_00001')
  const base = real.items.find((i) => i.scope === 'complete')!
  const mk = (idx: string, extra: Record<string, unknown>, phase: string): ItemRecord => ({
    ...base, item_id: `case_00001.${idx}.complete.-`, scan_idx: idx, extra, phase: { ...base.phase, canonical: phase },
  })
  const items = [
    mk('155', { study_uid: 'S1', days_from_first_scan: '0', series_uid: 'D', series_number: '7', series_description: 'dyn' }, 'NC'),
    mk('203', { study_uid: 'S1', days_from_first_scan: '0', series_uid: 'D#t2', series_number: '7' }, 'LA'),
    mk('144', { study_uid: 'S1', days_from_first_scan: '0', series_uid: 'A', series_number: '10' }, 'NA'),
    mk('301', { study_uid: 'S2', days_from_first_scan: '84', series_uid: 'T', series_number: '3' }, 'NA'),
  ]
  if (withVois) {
    for (const side of ['L', 'R'] as const) {
      items.push({ ...items[1]!, item_id: `case_00001.203.voi.${side}`, scope: 'voi', side, extra: {} })
    }
  }
  vi.spyOn(api, 'getCase').mockResolvedValue({ ...real, items })
  vi.spyOn(api, 'listCases').mockResolvedValue([real.summary])
  useWorkbench.setState({ pid: DEMO_PID })
  useExplorer.setState({ filter: {}, expanded: { case_00001: true }, collapsed: {} })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RTooltip.Provider>
        <ProjectView />
      </RTooltip.Provider>
    </QueryClientProvider>,
  )
}

test('a first load shows case-row placeholders, an opening case a one-row placeholder; a refetch keeps the rows', async () => {
  const real = await api.getCase(DEMO_PID, 'case_00001')
  let listed: (c: CaseSummary[]) => void = () => {}
  let opened: (c: CaseDetail) => void = () => {}
  const list = vi.spyOn(api, 'listCases').mockImplementation(() => new Promise((r) => { listed = r }))
  vi.spyOn(api, 'getCase').mockImplementation(() => new Promise((r) => { opened = r }))
  useWorkbench.setState({ pid: DEMO_PID })
  useExplorer.setState({ filter: {}, expanded: { case_00001: true }, collapsed: {} })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <RTooltip.Provider>
        <ProjectView />
      </RTooltip.Provider>
    </QueryClientProvider>,
  )
  const loading = () => screen.queryAllByRole('status', { name: 'Loading…' })
  expect(loading().map((s) => s.dataset.row)).toEqual([useSettings.getState().rowDensity === 'thumbnails' ? 'thumb' : 'row'])
  // a tree holds only tree items: the status sits outside it
  expect(within(screen.getByRole('tree')).queryByRole('status')).toBeNull()
  // no count while the cases load
  expect(screen.queryByText(/^\d+ cases?$/)).not.toBeInTheDocument()

  act(() => listed([real.summary]))
  expect(await screen.findByText('1 case')).toBeInTheDocument()
  expect(screen.getAllByRole('treeitem')).toHaveLength(1)
  // the opening case's placeholder row is silent; the tree is busy instead
  expect(loading()).toHaveLength(0)
  expect(screen.getByRole('tree')).toHaveAttribute('aria-busy', 'true')

  act(() => opened(real))
  await waitFor(() => expect(screen.getByRole('tree')).not.toHaveAttribute('aria-busy'))
  const rows = screen.getAllByRole('treeitem').length
  expect(rows).toBeGreaterThan(1)

  act(() => void qc.invalidateQueries({ queryKey: keys.cases(DEMO_PID, {}) }))
  expect(list).toHaveBeenCalledTimes(2)
  expect(screen.getAllByRole('treeitem')).toHaveLength(rows)
  expect(loading()).toHaveLength(0)
})

test('switching project is a first load: the previous project\'s cases never stand in', async () => {
  const real = await api.getCase(DEMO_PID, 'case_00001')
  vi.spyOn(api, 'listCases').mockImplementation((pid) => (pid === DEMO_PID ? Promise.resolve([real.summary]) : new Promise(() => {})))
  useWorkbench.setState({ pid: DEMO_PID })
  useExplorer.setState({ filter: {}, expanded: {}, collapsed: {} })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RTooltip.Provider>
        <ProjectView />
      </RTooltip.Provider>
    </QueryClientProvider>,
  )
  expect(await screen.findByText('1 case')).toBeInTheDocument()
  act(() => useWorkbench.setState({ pid: 'other_project' }))
  expect(screen.queryAllByRole('treeitem')).toHaveLength(0)
  expect(screen.queryByText('1 case')).toBeNull()
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument()
})

test('an expanded case that fails to load shows an error row that retries, not an endless placeholder', async () => {
  const real = await api.getCase(DEMO_PID, 'case_00001')
  vi.spyOn(api, 'listCases').mockResolvedValue([real.summary])
  const get = vi.spyOn(api, 'getCase').mockRejectedValueOnce(new Error('gone')).mockResolvedValue(real)
  useWorkbench.setState({ pid: DEMO_PID })
  useExplorer.setState({ filter: {}, expanded: { case_00001: true }, collapsed: {} })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RTooltip.Provider>
        <ProjectView />
      </RTooltip.Provider>
    </QueryClientProvider>,
  )
  const failed = await screen.findByRole('treeitem', { name: /Something went wrong/ })
  expect(screen.getByRole('tree')).not.toHaveAttribute('aria-busy')
  fireEvent.click(failed)
  await waitFor(() => expect(screen.getAllByRole('treeitem').length).toBeGreaterThan(2))
  expect(screen.queryByRole('treeitem', { name: /Something went wrong/ })).toBeNull()
  expect(get).toHaveBeenCalledTimes(2)
})

test('exam, series and part rows, in reading order; UIDs only in the tooltip', async () => {
  await mountMr()
  await screen.findByText('Exam · day 84', {}, { timeout: 3_000 })
  // case · exam day 0 · series 7 · 155 · 203 · 144 (one-part series: no row) · exam day 84 · 301
  expect(screen.getAllByRole('treeitem').map((r) => r.getAttribute('aria-level'))).toEqual(['1', '2', '3', '4', '4', '3', '2', '3'])
  expect(screen.getByText('Series 7 · dyn').closest('[role="treeitem"]')).toHaveAttribute('title', 'D')
  expect(screen.getByText('Exam · day 0').closest('[role="treeitem"]')).toHaveAttribute('title', 'S1')
  const scans = screen.getAllByRole('treeitem').filter((r) => r.classList.contains('pv-item')).map((r) => /Scan (\d+)/.exec(r.textContent ?? '')?.[1])
  expect(scans).toEqual(['155', '203', '144', '301'])
  expect(screen.getByText('Scan 203 t2 · Full scan')).toBeInTheDocument()
})

test('a group folds with a click and with ←/→, and stays folded for the project', async () => {
  await mountMr()
  const exam = (await screen.findByText('Exam · day 0', {}, { timeout: 3_000 })).closest('[role="treeitem"]')!
  fireEvent.click(exam)
  expect(exam).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByText(/Scan 155/)).not.toBeInTheDocument()
  expect(useExplorer.getState().collapsed).toEqual({ 'case_00001/exam:S1': true })
  const tree = screen.getByRole('tree')
  // cursor on the exam row (the click put it there), → opens it again
  fireEvent.keyDown(tree, { key: 'ArrowRight' })
  await waitFor(() => expect(screen.getByText(/Scan 155/)).toBeInTheDocument())
  fireEvent.keyDown(tree, { key: 'ArrowLeft' })
  await waitFor(() => expect(screen.queryByText(/Scan 155/)).not.toBeInTheDocument())
})

test('the phase filter hides groups without a matching scan', async () => {
  await mountMr()
  await screen.findByText('Exam · day 84', {}, { timeout: 3_000 })
  act(() => useExplorer.getState().setFilter({ phase: 'LA' }))
  await waitFor(() => expect(screen.queryByText('Exam · day 84')).not.toBeInTheDocument())
  expect(screen.getByText('Series 7 · dyn')).toBeInTheDocument()
  expect(screen.getAllByRole('treeitem').filter((r) => r.classList.contains('pv-item'))).toHaveLength(1)
})


test('UI-08 both VOIs are children of their own scan under the exam and series', async () => {
  await mountMr(true)
  const scan = (await screen.findByText('Scan 203 t2')).closest('[role="treeitem"]')!
  const left = screen.getByText('VOI L').closest('[role="treeitem"]')!
  const right = screen.getByText('VOI R').closest('[role="treeitem"]')!
  expect(scan).toHaveAttribute('aria-level', '4')
  expect(left).toHaveAttribute('aria-level', '5')
  expect(right).toHaveAttribute('aria-level', '5')
  expect(screen.getByText('Scan 155 · Full scan')).toBeInTheDocument()
  fireEvent.click(scan)
  expect(screen.queryByText('VOI L')).not.toBeInTheDocument()
  expect(screen.queryByText('VOI R')).not.toBeInTheDocument()
  expect(screen.getByText('Scan 155 · Full scan')).toBeInTheDocument()
})

test('VW-15: the case thumbnail shows the scan the case opens on: its first, then the one last viewed', async () => {
  const real = await api.getCase(DEMO_PID, 'case_00001')
  vi.spyOn(api, 'thumbnailUrl').mockImplementation((_, iid) => `/thumb/${iid}`) // the mock serves none
  vi.spyOn(api, 'listCases').mockResolvedValue([{ ...real.summary, thumb_item_id: 'case_00001.01.complete.-' }])
  useSettings.setState({ rowDensity: 'thumbnails' })
  useLastItem.setState({ byCase: {} })
  useWorkbench.setState({ pid: DEMO_PID })
  render(<QueryClientProvider client={new QueryClient()}><RTooltip.Provider><ProjectView /></RTooltip.Provider></QueryClientProvider>)
  const row = await screen.findByRole('treeitem', { name: /case_00001/ })
  const src = () => row.querySelector('.thumb img')?.getAttribute('src')
  expect(src()).toContain('case_00001.01.complete.-')
  // a VOI has no thumbnail of its own: its scan stands for it
  act(() => useLastItem.getState().viewed(`${DEMO_PID}|case_00001`, 'case_00001.03.voi.L'))
  expect(src()).toContain('case_00001.03.complete.-')
})
