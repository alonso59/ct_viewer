// @vitest-environment jsdom
// API-03: opening a project is reported once; a view link reports nothing.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { vi } from 'vitest'

import { api, useReportOpen } from '.'

afterEach(() => vi.restoreAllMocks())

const client = new QueryClient()
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>

test('a project page reports the open once per project', async () => {
  const opened = vi.spyOn(api, 'projectOpened').mockResolvedValue()
  const { rerender } = renderHook(({ pid }) => useReportOpen(pid), { wrapper, initialProps: { pid: 'P1' } })
  rerender({ pid: 'P1' })
  await waitFor(() => expect(opened).toHaveBeenCalledTimes(1))
  rerender({ pid: 'view-abc' })
  rerender({ pid: '' })
  expect(opened).toHaveBeenCalledTimes(1)
})
