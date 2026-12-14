// @vitest-environment jsdom
// CUR-23 (ADR-0072): threads with pins on a slice; a pin marks the slice bar and Go to shows it;
// a new comment can be pinned to the slice on screen.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { vi } from 'vitest'

import '../../i18n'
import '../../i18n/lazy'
import { api, type Thread } from '../../api'
import { useWorkbench } from '../../shell'
import { useReviewer, useViewerSync } from '../../state'
import { CommentsSection } from './Comments'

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

test('open pins mark the bar, Go to shows the slice, a new comment pins to the slice on screen', async () => {
  useWorkbench.setState({ pid: PID })
  useReviewer.setState({ name: 'B' })
  useViewerSync.setState({ activeCaseId: 'c1', activeItemId: 'c1.01.complete.-', position: { ras: [1, 2, 3], slices: { axial: 33 } } })
  vi.spyOn(api, 'threads').mockResolvedValue([thread('t1', 12), thread('t2', 20, true)])
  const add = vi.spyOn(api, 'addComment').mockResolvedValue({} as never)
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><CommentsSection /></QueryClientProvider>)
  expect(await screen.findByText('Leak t1')).toBeInTheDocument()
  expect(screen.queryByText('Leak t2')).toBeNull() // resolved threads are hidden by default
  expect(useViewerSync.getState().sliceMarks).toEqual({ axial: [12] })
  fireEvent.click(screen.getByRole('button', { name: /Go to Axial slice 12/ }))
  expect(useViewerSync.getState().gotoSlice).toMatchObject({ plane: 'axial', index: 12 })
  fireEvent.change(screen.getByRole('textbox', { name: 'New comment' }), { target: { value: 'Missed lesion' } })
  fireEvent.click(screen.getByRole('checkbox', { name: 'Pin to axial slice 33' }))
  fireEvent.click(screen.getByRole('button', { name: 'Comment' }))
  await waitFor(() => expect(add).toHaveBeenCalledWith(PID, { case_id: 'c1', item_id: 'c1.01.complete.-', text: 'Missed lesion', anchor: { plane: 'axial', slice: 33, mm: [1, 2, 3] } }, 'B'))
})
