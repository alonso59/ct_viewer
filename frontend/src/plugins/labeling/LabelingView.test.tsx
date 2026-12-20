// @vitest-environment jsdom
// UI-13: the label tables load behind a skeleton; a refetch keeps the tables shown.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'

import '../../i18n'
import '../../i18n/lazy'
import { api, keys, type LabelTableInfo } from '../../api'
import { useWorkbench } from '../../shell'
import LabelingView from './LabelingView'

const PID = 'p1'
const table = { table_id: 't1', name: 'Grades', level: 'case', n_rows: 2, columns: [], progress: [] } as unknown as LabelTableInfo
const loading = () => screen.queryByRole('status', { name: 'Loading…' })

afterEach(() => vi.restoreAllMocks())

test('a first load shows a skeleton until the tables arrive; a refetch keeps them', async () => {
  useWorkbench.setState({ pid: PID })
  let resolve: (v: LabelTableInfo[]) => void = () => {}
  vi.spyOn(api, 'listLabelTables').mockImplementation((_pid, deleted) => (deleted ? Promise.resolve([]) : new Promise((r) => { resolve = r })))
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <LabelingView />
    </QueryClientProvider>,
  )
  expect(loading()).toBeInTheDocument()
  await act(async () => resolve([table]))
  expect(await screen.findByText('Grades')).toBeInTheDocument()
  expect(loading()).toBeNull()
  await act(async () => void qc.invalidateQueries({ queryKey: keys.labelTables(PID) }))
  expect(qc.isFetching({ queryKey: keys.labelTables(PID) })).toBe(1)
  expect(loading()).toBeNull()
  expect(screen.getByText('Grades')).toBeInTheDocument()
})
