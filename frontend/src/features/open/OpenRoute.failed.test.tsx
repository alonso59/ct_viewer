// @vitest-environment jsdom
// B7 (UX audit): a path that could not be opened offers no project creation as the main action.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { vi } from 'vitest'

import '../../i18n'
import '../../i18n/lazy'
import { api, ProblemError } from '../../api'
import OpenRoute from './OpenRoute'

vi.mock('../viewer', () => ({ CtToolbar: () => null, resetDisplay: () => undefined, StandaloneViewer: () => null }))

afterEach(() => vi.restoreAllMocks())

test('a missing path disables Create project and leaves it secondary', async () => {
  vi.spyOn(api, 'startSourceOperation').mockRejectedValue(new ProblemError(404, 'not-found', 'Path not found'))
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[{ pathname: '/open', state: { openPath: '/data/missing' } }]}>
        <Routes><Route path="/open" element={<OpenRoute />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  await screen.findByText('Path not found')
  const create = screen.getByRole('button', { name: /Create project from this/ })
  expect(create).toBeDisabled()
  expect(create).not.toHaveClass('btn-primary')
})
