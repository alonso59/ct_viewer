// @vitest-environment jsdom
// UI-13: no "0 / 0" progress or queue count shows while the cases and the queue load.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'

import '../../i18n'
import '../../i18n/lazy'
import { DEMO_PID } from '../../api/mock/server'
import { useWorkbench } from '../../shell'
import { CurationView } from './CurationView'

test('the review progress loads behind a skeleton and shows no count until the data arrives', async () => {
  useWorkbench.setState({ pid: DEMO_PID })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const { container } = render(
    <QueryClientProvider client={qc}>
      <CurationView />
    </QueryClientProvider>,
  )
  expect(screen.getByRole('status', { name: 'Loading…' })).toBeInTheDocument()
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(container.querySelector('.count')).toBeNull()
  expect(await screen.findByRole('progressbar')).toBeInTheDocument()
  expect(screen.queryByRole('status', { name: 'Loading…' })).toBeNull()
  await waitFor(() => expect(container.querySelector('.count')).not.toBeNull())
})
