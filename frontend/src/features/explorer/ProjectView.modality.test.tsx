// @vitest-environment jsdom
// VW-05 on the recorded API (TST-04): every scan row of the explorer names its modality; an item
// without one shows the project default, marked as assumed.
import * as RTooltip from '@radix-ui/react-tooltip'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useMemo } from 'react'

import '../../i18n'
import { api } from '../../api'
import { DEMO_PID } from '../../api/mock/server'
import { useWorkbench } from '../../shell'
import { ProjectView } from './ProjectView'
import { useExplorer } from './store'

// The real API, as far as the filter controls can tell: none of them depends on the mock
vi.mock('../../api', async (original) => ({ ...(await original<typeof import('../../api')>()), API_MODE: 'http' }))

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
  useWorkbench.setState({ pid: null })
  useExplorer.setState({ filter: {}, expanded: {}, order: [] })
})

test('every scan row shows its modality badge', async () => {
  useWorkbench.setState({ pid: DEMO_PID })
  useExplorer.setState({ filter: { q: 'case_00061' }, expanded: { case_00061: true }, order: [] })
  const { items } = await api.getCase(DEMO_PID, 'case_00061')
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RTooltip.Provider>
        <ProjectView />
      </RTooltip.Provider>
    </QueryClientProvider>,
  )
  await screen.findAllByText(/^Scan \d+ · /, {}, { timeout: 3_000 })
  const rows = screen.getAllByRole('treeitem').filter((r) => r.classList.contains('pv-item'))
  expect(rows).toHaveLength(items.length)
  const mr = items.find((i) => i.modality === 'MR')!
  const mrRow = rows.find((r) => r.textContent?.includes(`Scan ${mr.scan_idx} · `))!
  expect(within(mrRow).getByText('MR')).toHaveAttribute('title', 'Modality from the image metadata')
  for (const [row, item] of rows.map((r, i) => [r, items[i]!] as const)) {
    const tag = row.querySelector('.badge:not([data-phase])')
    expect(tag?.textContent).toBe(item.modality ?? 'CT (assumed)')
    if (!item.modality) expect(tag).toHaveAttribute('data-tone', 'warn')
  }
})

test('scans left out upstream stay hidden until "show excluded" is on', async () => {
  useWorkbench.setState({ pid: DEMO_PID })
  useExplorer.setState({ filter: { q: 'case_00061' }, expanded: { case_00061: true }, order: [] })
  const real = await api.getCase(DEMO_PID, 'case_00061')
  const skipped = { ...real.items[0]!, item_id: 'case_00061.99.complete.-', scan_idx: '99', status: 'excluded_upstream' as const }
  vi.spyOn(api, 'getCase').mockResolvedValue({ ...real, items: [...real.items, skipped] })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RTooltip.Provider>
        <ProjectView />
      </RTooltip.Provider>
    </QueryClientProvider>,
  )
  const scans = () => screen.getAllByRole('treeitem').filter((r) => r.classList.contains('pv-item'))
  await screen.findAllByText(/^Scan \d+ · /, {}, { timeout: 3_000 })
  expect(scans()).toHaveLength(real.items.length)
  fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Show items excluded upstream' }))
  await waitFor(() => expect(scans()).toHaveLength(real.items.length + 1))
  fireEvent.click(screen.getByRole('button', { name: 'Remove filter: Show items excluded upstream' }))
  await waitFor(() => expect(scans()).toHaveLength(real.items.length))
})
