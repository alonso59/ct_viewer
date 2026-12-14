// @vitest-environment jsdom
// CUR-25, CUR-26: my assignments and assigning the Explorer's cases; agreement per target.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { vi } from 'vitest'

import '../../i18n'
import '../../i18n/lazy'
import { api, type AgreementReport, type CaseSummary } from '../../api'
import { useWorkbench } from '../../shell'
import { useReviewer } from '../../state'
import { AgreementEditor, AssignmentsBlock } from './Observers'

const PID = '01JOBSERVERSPROJECT0000000'
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

afterEach(() => {
  vi.restoreAllMocks()
  useWorkbench.setState({ pid: null })
})

test('my progress shows, and the Explorer cases go to the named reviewer', async () => {
  useReviewer.setState({ name: 'A' })
  vi.spyOn(api, 'assignments').mockResolvedValue({ cases: { A: ['c1', 'c2'] }, decided: { A: 1 } })
  vi.spyOn(api, 'listCases').mockResolvedValue([{ case_id: 'c1' }, { case_id: 'c3' }] as CaseSummary[])
  const assign = vi.spyOn(api, 'assign').mockResolvedValue({ cases: {}, decided: {} })
  render(<QueryClientProvider client={client()}><AssignmentsBlock pid={PID} /></QueryClientProvider>)
  expect(await screen.findByText('Assigned to you: 1 of 2 cases decided')).toBeInTheDocument()
  fireEvent.change(screen.getByRole('textbox', { name: 'Reviewer to assign' }), { target: { value: 'B' } })
  fireEvent.click(await screen.findByRole('button', { name: /Assign the Explorer's 2 cases/ }))
  await waitFor(() => expect(assign).toHaveBeenCalledWith(PID, { reviewer: 'B', case_ids: ['c1', 'c3'], kind: 'assign' }, 'A'))
})

test('the agreement tab lists kappa per target', async () => {
  useWorkbench.setState({ pid: PID })
  const report: AgreementReport = {
    reviewers: ['A', 'B'],
    method: 'cohen',
    overall: { target: 'all', n: 4, observed: 0.75, kappa: 0.5 },
    by_target: [{ target: 'seg', n: 4, observed: 0.75, kappa: 0.5 }],
  }
  vi.spyOn(api, 'agreement').mockResolvedValue(report)
  render(<QueryClientProvider client={client()}><AgreementEditor /></QueryClientProvider>)
  const table = await screen.findByRole('table')
  expect(within(table).getAllByRole('row').map((r) => r.textContent)).toEqual(['TargetTargetsObserved agreementKappa', 'All targets40.750.50', 'seg40.750.50'])
})
