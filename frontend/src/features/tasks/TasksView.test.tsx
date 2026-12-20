// @vitest-environment jsdom
// UI-13: the Tasks view shows a skeleton on its first load, never "No runs yet" before the runs arrive.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'

import '../../i18n'
import '../../i18n/lazy'
import { DEMO_PID } from '../../api/mock/server'
import { useWorkbench } from '../../shell'
import TasksView from './TasksView'

const loading = () => screen.queryAllByRole('status', { name: 'Loading…' })

test('the tasks and the recent runs load behind skeletons that the data replaces', async () => {
  useWorkbench.setState({ pid: DEMO_PID })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const { container } = render(
    <QueryClientProvider client={qc}>
      <TasksView />
    </QueryClientProvider>,
  )
  expect(loading()).toHaveLength(2)
  // the task list starts with a section header, so the skeleton does too
  expect(loading()[0]?.querySelector('.skeleton-head')).toBeInstanceOf(HTMLElement)
  expect(screen.queryByText('No runs yet')).toBeNull()
  await waitFor(() => expect(loading()).toHaveLength(0))
  expect(container.querySelectorAll('.tasks-list .list-row').length).toBeGreaterThan(0)
})
