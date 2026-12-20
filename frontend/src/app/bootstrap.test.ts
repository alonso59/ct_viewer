// @vitest-environment jsdom
import '../i18n'
import { ProblemError, queryClient } from '../api'
import { useWorkbench } from '../shell'
import { bootstrap } from './bootstrap'

beforeAll(() => bootstrap())

test('a session-required answer prompts to sign in again', async () => {
  const error = new ProblemError(401, 'session-required', 'Session required')
  await expect(queryClient.fetchQuery({ queryKey: ['session-test'], queryFn: () => Promise.reject(error) })).rejects.toBe(error)
  expect(useWorkbench.getState().toasts.map((t) => t.key)).toContain('session.ended')
})
