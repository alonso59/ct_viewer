// @vitest-environment jsdom
// UI-08 / UI-09: the Problems tree is one Tab stop; ↑ ↓ Home End move its cursor, ←/→ and Enter
// fold a case, Enter on a warning opens its item.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useMemo } from 'react'

import '../../i18n'
import { api, keys, type QCWarning } from '../../api'
import { DEMO_PID } from '../../api/mock/server'
import { useWorkbench } from '../../shell'
import * as navigate from './navigate'
import { ProblemsPanel } from './ProblemsPanel'

// Lay out all rows in jsdom; scroll geometry is verified in the browser.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => useMemo(() => ({
    measureElement: () => {},
    scrollToIndex: () => {},
    getTotalSize: () => count * 22,
    getVirtualItems: () => Array.from({ length: count }, (_, index) => ({ index, size: 22, start: index * 22 })),
  }), [count]),
}))

const warning = (case_id: string, item_id: string, code: string): QCWarning =>
  ({ code, severity: 'warning', case_id, item_id, seg_id: null, field: null, path_ref: null, message: `${code} on ${item_id}`, detected_at: '' }) as QCWarning

afterEach(() => {
  vi.restoreAllMocks()
  useWorkbench.setState({ pid: null })
})

test('keyboard moves the active row, folds a case and opens a warning', async () => {
  vi.spyOn(api, 'listWarnings').mockResolvedValue([
    warning('case_00002', 'case_00002.01.complete.-', 'missing_path'),
    warning('case_00001', 'case_00001.01.complete.-', 'missing_path'),
    warning('case_00001', 'case_00001.02.complete.-', 'missing_path'),
  ])
  const open = vi.spyOn(navigate, 'openInContext').mockImplementation(() => {})
  useWorkbench.setState({ pid: DEMO_PID })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProblemsPanel />
    </QueryClientProvider>,
  )
  const tree = await screen.findByRole('tree')
  expect(tree).toHaveAttribute('tabindex', '0')
  const items = () => screen.getAllByRole('treeitem')
  const current = () => document.getElementById(tree.getAttribute('aria-activedescendant') ?? '')
  // cases in order, each open on its warnings
  expect(items().map((r) => r.getAttribute('aria-level'))).toEqual(['1', '2', '2', '1', '2'])
  expect(current()).toBe(items()[0])
  expect(current()).toHaveTextContent('case_00001')

  fireEvent.keyDown(tree, { key: 'ArrowLeft' })
  expect(items()[0]).toHaveAttribute('aria-expanded', 'false')
  expect(items()).toHaveLength(3)
  fireEvent.keyDown(tree, { key: 'ArrowRight' })
  expect(items()).toHaveLength(5)

  fireEvent.keyDown(tree, { key: 'End' })
  expect(current()).toBe(items()[4])
  fireEvent.keyDown(tree, { key: 'Home' })
  fireEvent.keyDown(tree, { key: 'ArrowDown' })
  fireEvent.keyDown(tree, { key: 'ArrowDown' })
  expect(current()).toBe(items()[2])
  fireEvent.keyDown(tree, { key: 'Enter' })
  expect(open).toHaveBeenCalledWith(expect.any(String), [
    { caseId: 'case_00001', itemId: 'case_00001.01.complete.-' },
    { caseId: 'case_00001', itemId: 'case_00001.02.complete.-' },
    { caseId: 'case_00002', itemId: 'case_00002.01.complete.-' },
  ], 1, true)

  // a click moves the cursor there; folding keeps it on its row
  fireEvent.click(items()[3]!)
  expect(current()).toHaveTextContent('case_00002')
  expect(items()[3]).toHaveAttribute('aria-expanded', 'false')
})

// UI-13: a skeleton only on the first load; a refetch keeps the rows on screen
test('the first load shows a skeleton, the rows replace it and a refetch keeps them', async () => {
  let resolve!: (w: QCWarning[]) => void
  const list = vi.spyOn(api, 'listWarnings').mockReturnValue(new Promise((r) => { resolve = r }))
  useWorkbench.setState({ pid: DEMO_PID })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><ProblemsPanel /></QueryClientProvider>)
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument()
  resolve([warning('case_00001', 'case_00001.01.complete.-', 'missing_path')])
  expect(await screen.findByRole('tree')).toBeInTheDocument()
  expect(screen.queryByRole('status', { name: 'Loading…' })).toBeNull()
  const calls = list.mock.calls.length
  list.mockReturnValue(new Promise(() => {}))
  void qc.invalidateQueries({ queryKey: keys.warnings(DEMO_PID) })
  await waitFor(() => expect(list).toHaveBeenCalledTimes(calls + 1))
  expect(screen.getByRole('tree')).toBeInTheDocument()
  expect(screen.queryByRole('status', { name: 'Loading…' })).toBeNull()
})
