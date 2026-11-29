// @vitest-environment jsdom
// COH-06, COH-13 with the dashboards plugin: the cohort's column summary and balance check draw the
// plugin's charts; a bar adds a filter and every chart also shows its values as a table.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { useMemo } from 'react'
import { vi } from 'vitest'

import '../../i18n'
import '../../i18n/lazy'
import { keys, type CohortCaseRow, type Project, type Variable } from '../../api'
import { DEMO_PID } from '../../api/mock/server'
import { CohortEditor } from '../../features/cohort/CohortEditor'
import { EMPTY_FILTERS, useCohort } from '../../features/cohort/store'
import { useWorkbench } from '../../shell'
import { registerDashboard } from '.'

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => useMemo(() => ({
    measure: () => {},
    scrollToIndex: () => {},
    getTotalSize: () => count * 22,
    getVirtualItems: () => Array.from({ length: count }, (_, index) => ({ index, key: index, size: 22, start: index * 22 })),
  }), [count]),
}))

// ECharts needs a canvas; the mock lists the bars as buttons so a click can be tested
vi.mock('./Chart', () => ({
  palette: () => [],
  axisStyle: () => ({ axisLabel: {} }),
  chartImage: () => '',
  fontSize: () => 12,
  SYMBOLS: ['circle', 'rect', 'triangle'],
  Chart: ({ option, onClick }: { option: { xAxis: { data?: string[] } }; onClick: (p: { dataIndex: number }) => void }) => (
    <div>{(option.xAxis.data ?? []).map((label, dataIndex) => <button key={label} type="button" onClick={() => onClick({ dataIndex })}>{`bar ${label}`}</button>)}</div>
  ),
}))

const v = (name: string, tags: Variable['tags'] = []): Variable => ({
  name, source: 'metadata', type: 'categorical', inferred_type: 'categorical', level: 'scan', group: 'study', origin: 'metadata', category: 'equipment',
  tags, visible: true, confidence: 1, review: false, overridden: false, comparable: false,
  profile: { missing_pct: 0, n_distinct: 2, examples: [], levels: [{ value: 'B', count: 5 }, { value: 'A', count: 3 }] },
})
const CATALOG = [v('manufacturer'), v('manufacturer_model'), v('patient_id', ['sensitive'])]
const ROW: CohortCaseRow = {
  case_id: 'case-1',
  values: { manufacturer: 'Siemens', manufacturer_model: null, patient_id: 'P1' },
  differs: ['manufacturer_model'],
  scans: [
    { scan_idx: 's1', item_id: 'item-1', phase: 'NC', modality: 'CT', values: { manufacturer: 'Siemens', manufacturer_model: 'Vida', patient_id: 'P1' } },
    { scan_idx: 's2', item_id: 'item-2', phase: 'ART', modality: 'CT', values: { manufacturer: 'Siemens', manufacturer_model: 'Flash', patient_id: 'P1' } },
  ],
}

function renderEditor(seed: (qc: QueryClient) => void) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  qc.setQueryData(keys.project(DEMO_PID), { project_id: DEMO_PID, phase_vocabulary: ['NC', 'ART'], default_seg: 'imported' } as unknown as Project)
  qc.setQueryData(keys.variables(DEMO_PID), CATALOG)
  qc.setQueryData(keys.curationState(DEMO_PID), [])
  qc.setQueryData(keys.cohortRows(DEMO_PID, { columns: ['manufacturer', 'manufacturer_model', 'patient_id'], filters: {}, sort: null, offset: 0, limit: 100 }), { n_cases: 1, n_scans: 2, rows: [ROW] })
  seed(qc)
  return render(<QueryClientProvider client={qc}><CohortEditor /></QueryClientProvider>)
}

beforeAll(() => registerDashboard())

beforeEach(() => {
  useWorkbench.setState({ pid: DEMO_PID })
  useCohort.setState({ pid: null, byProject: {}, group: null, pinned: [], expanded: {}, filters: EMPTY_FILTERS, compareCase: null, summaryColumn: null, tagsItem: null, balance: null, timelineCase: null })
  useCohort.getState().openProject(DEMO_PID)
  useCohort.getState().setGroup({ origin: 'metadata', category: 'equipment' })
})

test('a summary bar adds the filter and the table lists the same rows', async () => {
  useCohort.getState().setSummary('manufacturer')
  renderEditor((qc) => qc.setQueryData(keys.cohortSummary(DEMO_PID, { column: 'manufacturer', filters: {} }), { counts: { Siemens: 4, GE: 1 }, other: 0, missing: 2 }))
  fireEvent.click(await screen.findByRole('button', { name: 'bar Siemens' }))
  expect(useCohort.getState().filters.vars).toEqual({ manufacturer: ['Siemens'] })
  fireEvent.click(screen.getByRole('button', { name: 'Show as table' }))
  const table = within(screen.getByRole('region', { name: 'Chart values' }))
  expect(table.getByText('Siemens')).toBeInTheDocument()
  expect(table.getByText('Missing')).toBeInTheDocument()
})

test('the balance check shows the counts as a table and says which test compared them', async () => {
  useCohort.getState().setBalance({ a: 'manufacturer', b: 'manufacturer_model' })
  renderEditor((qc) =>
    qc.setQueryData(keys.cohortBalance(DEMO_PID, { a: 'manufacturer', b: 'manufacturer_model', filters: {}, test: 'auto' }), {
      unit: 'case', rows: ['GE', 'SIEMENS'], cols: ['A', 'B'], n: 20, missing: 0, excluded_rows: ['PHILIPS'], excluded_cols: [],
      cells: [{ row: 'GE', col: 'A', n: 2, expected: 5 }, { row: 'GE', col: 'B', n: 8, expected: 5 }, { row: 'SIEMENS', col: 'A', n: 8, expected: 5 }, { row: 'SIEMENS', col: 'B', n: 2, expected: 5 }],
      test: 'chi2', reason: 'all expected counts ≥ 5', statistic: 7.2, p: 0.007, cramers_v: 0.6,
    }),
  )
  expect(await screen.findByRole('status')).toHaveTextContent(/χ² test: p = 0\.007.*Left out \(fewer than 5 rows\): PHILIPS/)
  fireEvent.click(screen.getByRole('button', { name: 'Show as table' }))
  const table = within(screen.getByRole('region', { name: 'Chart values' }))
  expect(table.getByText('SIEMENS')).toBeInTheDocument()
})
