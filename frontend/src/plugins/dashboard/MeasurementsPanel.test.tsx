// @vitest-environment jsdom
// UI-14: the z of the active item's features comes from the run's population of the label, not
// from the whole run's feature rows.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'

import '../../i18n'
import { api, type FeatureRow, type Project, type RunSummary } from '../../api'
import { DEMO_PID } from '../../api/mock/server'
import { useWorkbench } from '../../shell'
import { useViewerSync } from '../../state'
import { MeasurementsPanel } from './MeasurementsPanel'

const ITEM = 'case_00001.01.complete.-'
const row = (feature: string, value: number | null): FeatureRow => ({
  item_id: ITEM, case_id: 'case_00001', scan_idx: '01', scope: 'complete', side: '-', phase: 'NP', label: 2,
  image_type: 'original', feature_class: 'firstorder', feature, value, ibsi_code: null, ibsi_status: null,
})

afterEach(() => {
  vi.restoreAllMocks()
  useViewerSync.setState({ activeItemId: null })
})

test('scores the active item against the population of its label', async () => {
  const run = { run_id: 'run1', name: 'NP tumor', status: 'completed', selection: { labels: [2] } }
  vi.spyOn(api, 'listRuns').mockResolvedValue([run] as unknown as RunSummary[])
  vi.spyOn(api, 'getProject').mockResolvedValue({ label_map: [{ value: 2, name: 'tumor' }] } as unknown as Project)
  const features = vi.spyOn(api, 'runFeatures').mockResolvedValue([
    row('original_firstorder_Mean', 10),
    row('original_firstorder_Flat', 7),
    row('original_firstorder_Gone', null),
  ])
  const population = vi.spyOn(api, 'runPopulation').mockResolvedValue({
    original_firstorder_Mean: { median: 4, scale: 1.5 },
    original_firstorder_Flat: { median: 7, scale: 0 },
  })
  useWorkbench.setState({ pid: DEMO_PID })
  useViewerSync.setState({ activeItemId: ITEM })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MeasurementsPanel />
    </QueryClientProvider>,
  )
  const z = (feature: string) => screen.getByRole('row', { name: new RegExp(feature) }).querySelectorAll('td')[3]?.textContent
  await screen.findByText('1 outlier')
  expect(z('firstorder_Mean')).toBe('4') // (10 - 4) / 1.5
  expect(z('firstorder_Flat')).toBe('0') // a zero scale scores 0
  expect(z('firstorder_Gone')).toBe('—')
  expect(population).toHaveBeenCalledWith(DEMO_PID, 'run1', 2)
  expect(features.mock.calls.every(([, , itemId]) => itemId === ITEM)).toBe(true)
})

// UI-13: the runs and then the item's features load behind a skeleton, never behind "no runs"
test('the first loads show a skeleton that the runs and the features replace', async () => {
  let runsDone!: (runs: RunSummary[]) => void
  let featuresDone!: (rows: FeatureRow[]) => void
  vi.spyOn(api, 'listRuns').mockReturnValue(new Promise((r) => { runsDone = r }))
  vi.spyOn(api, 'getProject').mockResolvedValue({ label_map: [{ value: 2, name: 'tumor' }] } as unknown as Project)
  vi.spyOn(api, 'runFeatures').mockReturnValue(new Promise((r) => { featuresDone = r }))
  vi.spyOn(api, 'runPopulation').mockResolvedValue({})
  useWorkbench.setState({ pid: DEMO_PID })
  useViewerSync.setState({ activeItemId: ITEM })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MeasurementsPanel />
    </QueryClientProvider>,
  )
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument()
  expect(screen.queryByText('No completed radiomics run yet')).toBeNull()
  runsDone([{ run_id: 'run1', name: 'NP tumor', status: 'completed', selection: { labels: [2] } }] as unknown as RunSummary[])
  expect(await screen.findByRole('combobox', { name: 'Run' })).toBeInTheDocument()
  expect(screen.getByRole('status', { name: 'Loading…' })).toHaveAttribute('data-row', 'table')
  featuresDone([row('original_firstorder_Mean', 10)])
  expect(await screen.findByRole('table')).toBeInTheDocument()
  expect(screen.queryByRole('status', { name: 'Loading…' })).toBeNull()
})
