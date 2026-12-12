// @vitest-environment jsdom
// PRJ-02: a project the list leaves out (it cannot be read) shows as unavailable, not loading
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'

import '../../i18n'
import { DEMO_PID } from '../../api/mock/server'
import { ProjectSwitcher } from './ProjectSwitcher'

function renderSwitcher(pid: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ProjectSwitcher pid={pid} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

test('a listed project shows its name', async () => {
  renderSwitcher(DEMO_PID)
  expect(await screen.findByText('Dataset900 (synthetic)')).toBeInTheDocument()
})

test('a project missing from the loaded list shows as unavailable', async () => {
  renderSwitcher('01ZZZZZZZZZZZZZZZZZZZZZZZZ')
  expect(screen.getByText('Loading…')).toBeInTheDocument()
  expect(await screen.findByText('Project unavailable')).toBeInTheDocument()
})
