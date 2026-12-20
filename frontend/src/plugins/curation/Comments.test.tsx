// @vitest-environment jsdom
// CUR-23 (ADR-0072): threads with pins on a slice; a pin marks the slice bar and Go to shows it;
// a new comment can be pinned to the slice on screen.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { vi } from 'vitest'

import '../../i18n'
import '../../i18n/lazy'
import { api, keys, type Thread } from '../../api'
import { registry, useWorkbench } from '../../shell'
import { useReviewer, useViewerSync } from '../../state'
import { CommentsSection } from './Comments'
import { plugin } from './index'

const PID = '01JCOMMENTSPROJECT00000000'
const thread = (id: string, slice: number, resolved = false): Thread => ({
  root: { comment_id: id, at: '2026-11-30T08:00:00Z', reviewer: 'A', actor: 'human', case_id: 'c1', text: `Leak ${id}`, anchor: { plane: 'axial', slice, mm: [0, 0, 0] } },
  replies: [],
  resolved,
}) as Thread

afterEach(() => {
  vi.restoreAllMocks()
  useWorkbench.setState({ pid: null })
  useViewerSync.setState({ activeCaseId: null, position: null, gotoSlice: null, sliceMarks: {} })
})

test('Go to shows the pinned slice, a new comment pins to the slice on screen', async () => {
  useWorkbench.setState({ pid: PID })
  useReviewer.setState({ name: 'B' })
  useViewerSync.setState({ activeCaseId: 'c1', activeItemId: 'c1.01.complete.-', position: { ras: [1, 2, 3], slices: { axial: 33 } } })
  vi.spyOn(api, 'threads').mockResolvedValue([thread('t1', 12), thread('t2', 20, true)])
  const add = vi.spyOn(api, 'addComment').mockResolvedValue({} as never)
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><CommentsSection /></QueryClientProvider>)
  expect(await screen.findByText('Leak t1')).toBeInTheDocument()
  expect(screen.queryByText('Leak t2')).toBeNull() // resolved threads are hidden by default
  const show = screen.getByRole('radiogroup', { name: 'Show threads' })
  fireEvent.click(within(show).getByRole('radio', { name: 'Resolved' }))
  expect(screen.getByText('Leak t2')).toBeInTheDocument()
  expect(screen.queryByText('Leak t1')).toBeNull()
  fireEvent.click(within(show).getByRole('radio', { name: 'Open' }))
  expect(within(show).getByRole('radio', { name: 'Open' })).toHaveAttribute('aria-checked', 'true')
  fireEvent.click(screen.getByRole('button', { name: /Go to Axial slice 12/ }))
  expect(useViewerSync.getState().gotoSlice).toMatchObject({ plane: 'axial', index: 12 })
  fireEvent.change(screen.getByRole('textbox', { name: 'New comment' }), { target: { value: 'Missed lesion' } })
  fireEvent.click(screen.getByRole('checkbox', { name: 'Pin to axial slice 33' }))
  fireEvent.click(screen.getByRole('button', { name: 'Comment' }))
  await waitFor(() => expect(add).toHaveBeenCalledWith(PID, { case_id: 'c1', item_id: 'c1.01.complete.-', text: 'Missed lesion', anchor: { plane: 'axial', slice: 33, mm: [1, 2, 3] } }, 'B'))
})

// the marks do not depend on the Comments section being shown: the Inspector may show another one
test('the open pins of the case on screen mark the slice bar while no Comments section is mounted', async () => {
  useViewerSync.setState({ activeCaseId: 'c1' })
  vi.spyOn(api, 'threads').mockResolvedValue([thread('t1', 12), thread('t2', 20, true), thread('t3', 12)])
  plugin.activate({ registry })
  const Marks = registry.runtimes.find((r) => r.id === 'curation.marks')!.component
  const { unmount } = render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Marks pid={PID} /></QueryClientProvider>)
  await waitFor(() => expect(useViewerSync.getState().sliceMarks).toEqual({ axial: [12] }))
  act(() => useViewerSync.setState({ activeCaseId: null }))
  expect(useViewerSync.getState().sliceMarks).toEqual({ axial: [] })
  unmount()
  expect(useViewerSync.getState().sliceMarks).toEqual({})
})

// UI-26: a view-only link hides the comments, so it reads no threads and marks no slice
test('a view-only link gets no comment marks', () => {
  useViewerSync.setState({ activeCaseId: 'c1' })
  const threads = vi.spyOn(api, 'threads').mockResolvedValue([thread('t1', 12)])
  plugin.activate({ registry })
  const Marks = registry.runtimes.find((r) => r.id === 'curation.marks')!.component
  registry.readOnly = true
  try {
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Marks pid={PID} /></QueryClientProvider>)
    expect(threads).not.toHaveBeenCalled()
    expect(useViewerSync.getState().sliceMarks).toEqual({ axial: [] })
  } finally {
    registry.readOnly = false
  }
})

// UI-13: the threads load behind a skeleton while the new-comment box stays usable; a refetch keeps them
test('the first load shows a skeleton, the threads replace it and a refetch keeps them', async () => {
  useWorkbench.setState({ pid: PID })
  useViewerSync.setState({ activeCaseId: 'c1' })
  let resolve!: (t: Thread[]) => void
  const list = vi.spyOn(api, 'threads').mockReturnValue(new Promise((r) => { resolve = r }))
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><CommentsSection /></QueryClientProvider>)
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument()
  expect(screen.queryByText('No comments here.')).toBeNull()
  expect(screen.getByRole('textbox', { name: 'New comment' })).toBeEnabled()
  resolve([thread('t1', 12)])
  expect(await screen.findByText('Leak t1')).toBeInTheDocument()
  expect(screen.queryByRole('status', { name: 'Loading…' })).toBeNull()
  const calls = list.mock.calls.length
  list.mockReturnValue(new Promise(() => {}))
  void qc.invalidateQueries({ queryKey: keys.threads(PID, 'c1') })
  await waitFor(() => expect(list).toHaveBeenCalledTimes(calls + 1))
  expect(screen.getByText('Leak t1')).toBeInTheDocument()
  expect(screen.queryByRole('status', { name: 'Loading…' })).toBeNull()
})
