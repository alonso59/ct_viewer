// @vitest-environment jsdom
// CUR-22 (UX audit §4.4): imports and scripts are History lines, not reviewer comments; agents are
// marked as agents.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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
  for (const row of system) expect(within(row as HTMLElement).getByRole('button')).toHaveAttribute('aria-expanded', 'false')
  expect(within(list).queryByText('Reset by script')).toBeNull()
  fireEvent.click(within(system[1] as HTMLElement).getByRole('button'))
  expect(within(list).getByText('Reset by script')).toBeVisible()
  // no open item: the case is chosen and the item option is shown disabled
  const scope = screen.getByRole('radiogroup', { name: 'History scope' })
  expect(within(scope).getAllByRole('radio').map((r) => [r.textContent, r.getAttribute('aria-checked'), (r as HTMLButtonElement).disabled])).toEqual([
    [`Case ${CASE}`, 'true', false],
    ['This item', 'false', true],
  ])
})

test('the Inspector shows the newest comments first and expands to all of them', async () => {
  useWorkbench.setState({ pid: DEMO_PID })
  useViewerSync.setState({ activeCaseId: CASE, activeItemId: null })
  vi.spyOn(api, 'listEvents').mockResolvedValue(['5', '4', '3', '2', '1'].map((n) => event(`e${n}`, `Comment ${n}`, { context: { actor: 'human' } })))
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><HistoryList commentsOnly limit={3} /></QueryClientProvider>)
  const list = await screen.findByRole('list', { name: 'Curation events' })
  await within(list).findByText('Comment 5')
  expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringContaining('Comment 5'), expect.stringContaining('Comment 4'), expect.stringContaining('Comment 3')])
  fireEvent.click(screen.getByRole('button', { name: 'Show all (5)' }))
  expect(within(list).getAllByRole('listitem')).toHaveLength(5)
  fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }))
  expect(within(list).getAllByRole('listitem')).toHaveLength(3)
  // the section stays mounted from case to case: the next case starts clipped again
  fireEvent.click(screen.getByRole('button', { name: 'Show all (5)' }))
  act(() => useViewerSync.setState({ activeCaseId: 'case_00002' }))
  expect(await screen.findByRole('button', { name: 'Show all (5)' })).toHaveAttribute('aria-expanded', 'false')
  expect(within(screen.getByRole('list', { name: 'Curation events' })).getAllByRole('listitem')).toHaveLength(3)
})

test('without a limit every comment shows and there is no toggle', async () => {
  show(true)
  const list = await screen.findByRole('list', { name: 'Curation events' })
  await within(list).findByText('Tumour edge missed on slice 40')
  expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull()
})

test('the first load shows a skeleton, not the empty message; the events replace it', async () => {
  show(false)
  // rows at the height of a one-line entry
  expect(screen.getByRole('status', { name: 'Loading…' })).toHaveAttribute('data-row', 'row')
  expect(screen.queryByText('No decisions yet')).toBeNull()
  await screen.findByText('Tumour edge missed on slice 40')
  expect(screen.queryByRole('status', { name: 'Loading…' })).toBeNull()
})

test('while the editor area restores its tabs no case is active yet: a skeleton, not "open a case"', () => {
  render(<QueryClientProvider client={new QueryClient()}><HistoryList /></QueryClientProvider>)
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument()
  expect(screen.queryByText('Open a case to see its history.')).toBeNull()
  cleanup()
  useWorkbench.setState({ dock: {} as never })
  render(<QueryClientProvider client={new QueryClient()}><HistoryList /></QueryClientProvider>)
  expect(screen.getByText('Open a case to see its history.')).toHaveClass('empty')
  useWorkbench.setState({ dock: null })
})
