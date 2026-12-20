// @vitest-environment jsdom
// VAR-04: catalog sections are disclosures; Acquisition starts collapsed and the open state
// lives in the Variables UI store.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react'

import '../../i18n'
import '../../i18n/lazy'
import { api, keys, type Variable } from '../../api'
import { DEMO_PID } from '../../api/mock/server'
import { useWorkbench } from '../../shell'
import { useVariablesUi } from './store'
import { VariablesView } from './VariablesView'

const v = (name: string, group: Variable['group']): Variable => ({
  name, source: 'metadata', type: 'categorical', inferred_type: 'categorical', level: 'case', group, origin: 'metadata', category: null,
  tags: [], visible: true, confidence: 1, review: false, overridden: false, comparable: false,
  profile: { missing_pct: 0, n_distinct: 2, examples: [], levels: [{ value: 'A', count: 3 }] },
})

const CATALOG = [v('grade', 'study'), v('kvp', 'acquisition'), v('slice_thickness', 'acquisition')]

function renderView(data?: Variable[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  if (data) qc.setQueryData(keys.variables(DEMO_PID), data)
  qc.setQueryData(keys.brokenDerived(DEMO_PID), [])
  render(<QueryClientProvider client={qc}><VariablesView /></QueryClientProvider>)
  return qc
}

beforeEach(() => {
  useWorkbench.setState({ pid: DEMO_PID })
  useVariablesUi.setState({ pid: null, byProject: {}, q: '', collapsed: {}, dialog: null })
  useVariablesUi.getState().openProject(DEMO_PID)
})

afterEach(() => vi.restoreAllMocks())

test('a first load shows section-row placeholders that the sections replace; a refetch keeps the sections', async () => {
  let resolve: (data: Variable[]) => void = () => {}
  vi.spyOn(api, 'listVariables').mockImplementation(() => new Promise((r) => { resolve = r }))
  const qc = renderView()
  const skeleton = screen.getByRole('status', { name: 'Loading…' })
  // the summary line keeps its place; a section header bar, then rows as tall as a variable row
  expect(skeleton.previousElementSibling).toHaveClass('var-summary')
  expect(skeleton).toHaveAttribute('data-row', 'action')
  expect(skeleton.firstElementChild?.nextElementSibling).toHaveClass('skeleton-head')
  act(() => resolve(CATALOG))
  expect(await screen.findByRole('listitem', { name: 'Study' })).toBeInTheDocument()
  expect(screen.queryByRole('status', { name: 'Loading…' })).not.toBeInTheDocument()
  // a refetch that never answers: the sections stay
  act(() => void qc.invalidateQueries({ queryKey: keys.variables(DEMO_PID), exact: true }))
  expect(qc.isFetching({ queryKey: keys.variables(DEMO_PID), exact: true })).toBe(1)
  expect(screen.getByRole('listitem', { name: 'Study' })).toBeInTheDocument()
  expect(screen.queryByRole('status', { name: 'Loading…' })).not.toBeInTheDocument()
})

test('sections are named list items with a counted disclosure; Acquisition starts collapsed', () => {
  renderView(CATALOG)
  const study = screen.getByRole('listitem', { name: 'Study' })
  expect(within(study).getByRole('button', { name: /^Study/ })).toHaveAttribute('aria-expanded', 'true')
  expect(within(study).getByText('grade')).toBeVisible()
  const acq = screen.getByRole('listitem', { name: 'Acquisition' })
  const toggle = within(acq).getByRole('button', { name: /^Acquisition/ })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(toggle).toHaveTextContent('2')
  expect(acq.querySelectorAll('.var-item')).toHaveLength(0)
})

test('toggling a section stores its state and keeps the open row while collapsed', () => {
  renderView(CATALOG)
  const study = screen.getByRole('listitem', { name: 'Study' })
  fireEvent.click(within(study).getByRole('button', { name: /^grade/ }))
  expect(within(study).getByRole('combobox', { name: /Type of grade/ })).toBeVisible()
  fireEvent.click(within(study).getByRole('button', { name: /^Study/ }))
  expect(useVariablesUi.getState().collapsed).toEqual({ study: true })
  expect(within(study).getByRole('button', { name: /^Study/ })).toHaveAttribute('aria-expanded', 'false')
  expect(within(study).queryByRole('combobox', { name: /Type of grade/ })).not.toBeInTheDocument()
  fireEvent.click(within(study).getByRole('button', { name: /^Study/ }))
  expect(useVariablesUi.getState().collapsed).toEqual({ study: false })
  expect(within(study).getByRole('combobox', { name: /Type of grade/ })).toBeVisible()
})
