// @vitest-environment jsdom
// ADR-0060: the Dashboards view lists the finished analysis tables by kind.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'

import '../../i18n'
import { api, keys } from '../../api'
import { DEMO_PID } from '../../api/mock/server'
import { useWorkbench } from '../../shell'
import { DashboardsView } from './DashboardsView'

test('lists radiomics runs and VOI lesions tables in their own groups', async () => {
  useWorkbench.setState({ pid: DEMO_PID })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <DashboardsView />
    </QueryClientProvider>,
  )
  const lesions = await screen.findByRole('region', { name: 'VOI lesions' })
  expect(within(lesions).getByRole('button', { name: /VOI lesions/ })).toHaveTextContent(/3 × lesion · 3 items/)
  const radiomics = screen.getByRole('region', { name: 'Radiomics' })
  expect(within(radiomics).getByRole('button', { name: /NP tumor first-order/ })).toBeInTheDocument()
})

test('a first load shows a skeleton, never the empty state; a refetch keeps the tables', async () => {
  useWorkbench.setState({ pid: DEMO_PID })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <DashboardsView />
    </QueryClientProvider>,
  )
  const loading = () => screen.queryByRole('status', { name: 'Loading…' })
  // two-line rows under a section header bar, as the tables of several kinds are
  expect(loading()).toHaveAttribute('data-row', 'row2')
  expect(loading()?.querySelector('.skeleton-head')).not.toBeNull()
  expect(screen.queryByText('No finished analysis table yet.')).toBeNull()
  await screen.findByRole('region', { name: 'VOI lesions' })
  expect(loading()).toBeNull()
  const refetch = vi.spyOn(api, 'listTables').mockReturnValue(new Promise(() => {}))
  await act(async () => void qc.invalidateQueries({ queryKey: keys.tables(DEMO_PID) }))
  expect(refetch).toHaveBeenCalled()
  expect(loading()).toBeNull()
  expect(screen.getByRole('region', { name: 'VOI lesions' })).toBeInTheDocument()
  refetch.mockRestore()
})
