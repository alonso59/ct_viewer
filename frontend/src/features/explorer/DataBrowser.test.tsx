// @vitest-environment jsdom
// UI-32 (UX audit 4.3): subjects, their studies and series in linked tables; picked series become
// the Explorer selection that every task can use. Recorded API (TST-04).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

import '../../i18n'
import { DEMO_PID } from '../../api/mock/server'
import { useWorkbench } from '../../shell'
import { DataBrowser, subjectsOf } from './DataBrowser'
import { useExplorer } from './store'

afterEach(() => useWorkbench.setState({ pid: null }))

/** The first data row of a table region, once it is loaded */
async function firstRow(name: string): Promise<HTMLElement> {
  const region = screen.getByRole('region', { name })
  await waitFor(() => expect(within(region).getAllByRole('row').length).toBeGreaterThan(1))
  return within(region).getAllByRole('row')[1]!
}

test('a subject is the DICOM patient, else the case', () => {
  const c = (case_id: string, patient_id: string | null) => ({ case_id, patient_id }) as never
  expect(subjectsOf([c('c1', 'P1'), c('c2', 'P1'), c('c3', null)]).map((s) => [s.id, s.cases.length])).toEqual([['P1', 2], ['c3', 1]])
})

test('subject → study → series, then the picked series go to the Explorer', async () => {
  useWorkbench.setState({ pid: DEMO_PID })
  useExplorer.getState().setItemIds(null)
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DataBrowser /></QueryClientProvider>)
  fireEvent.click(await firstRow('Subjects'))
  fireEvent.click(await firstRow('Studies'))
  const series = screen.getByRole('region', { name: 'Series' })
  const box = (await within(series).findAllByRole('checkbox'))[0]!
  const action = within(series).getByRole('button', { name: /in the Explorer/ })
  expect(action).toBeDisabled()
  fireEvent.click(box)
  fireEvent.click(within(series).getByRole('button', { name: 'Select 1 scan in the Explorer' }))
  expect(useExplorer.getState().filter.itemIds).toHaveLength(1)
})
