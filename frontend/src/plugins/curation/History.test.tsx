// @vitest-environment jsdom
// CUR-22 (UX audit §4.4): imports and scripts are History lines, not reviewer comments; agents are
// marked as agents.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { vi } from 'vitest'

import '../../i18n'
import '../../i18n/lazy'
import { api, type CurationEvent } from '../../api'
import { DEMO_PID } from '../../api/mock/server'
import { useWorkbench } from '../../shell'
import { useViewerSync } from '../../state'
import { HistoryList } from './History'

const CASE = 'case_00001'
const event = (id: string, comment: string, extra: Partial<CurationEvent>): CurationEvent =>
  ({ event_id: id, at: '2026-11-30T08:00:00Z', reviewer: 'R', case_id: CASE, item_id: null, target: 'case', status: 'major', priority: 'medium', comment, context: {}, source: 'ui', ...extra }) as CurationEvent

afterEach(() => {
  vi.restoreAllMocks()
  useWorkbench.setState({ pid: null })
  useViewerSync.setState({ activeCaseId: null, activeItemId: null })
})

function show(commentsOnly: boolean) {
  useWorkbench.setState({ pid: DEMO_PID })
  useViewerSync.setState({ activeCaseId: CASE, activeItemId: null })
  vi.spyOn(api, 'listEvents').mockResolvedValue([
    event('e1', 'Tumour edge missed on slice 40', { context: { actor: 'human' } }),
    event('e2', 'Imported from run 01J8ZZZZZZZZZZZZZZZZZZZZZZ', { source: 'converter_import' }),
    event('e3', 'Reset by script', { context: { actor: 'system' } }),
    event('e4', 'Lesion looks complete', { context: { actor: 'agent' } }),
  ])
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><HistoryList commentsOnly={commentsOnly} /></QueryClientProvider>)
}

test('Comments list what people and agents wrote; agents are marked', async () => {
  show(true)
  const list = await screen.findByRole('list', { name: 'Curation events' })
  expect(await within(list).findByText('Tumour edge missed on slice 40')).toBeInTheDocument()
  expect(within(list).getByText('Lesion looks complete')).toBeInTheDocument()
  expect(within(list).getByText('Agent')).toBeInTheDocument()
  expect(within(list).queryByText(/Imported from run/)).toBeNull()
  expect(within(list).queryByText('Reset by script')).toBeNull()
})

test('History keeps system events as one collapsed line each', async () => {
  show(false)
  const list = await screen.findByRole('list', { name: 'Curation events' })
  await within(list).findByText('Tumour edge missed on slice 40')
  const system = list.querySelectorAll('li.history-system')
  expect(system).toHaveLength(2)
  for (const row of system) expect(row.querySelector('details')).not.toHaveAttribute('open')
})
