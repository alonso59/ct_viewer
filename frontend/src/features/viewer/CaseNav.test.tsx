// @vitest-environment jsdom
// VW-11 / AUD-A1-04 on the recorded API: the case header steps through the Explorer's cases, or
// through the list the case came from, and says where in it the case is.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'

import '../../i18n'
import { api } from '../../api'
import { DEMO_PID } from '../../api/mock/server'
import { registry, useWorkbench } from '../../shell'
import { useNavContext } from '../../state'
import { CaseNav } from './CaseNav'

const ran: string[] = []
beforeAll(() => {
  for (const [id, title] of [['explorer.prevCase', 'cmd.prevCase'], ['explorer.nextCase', 'cmd.nextCase'], ['workbench.quickOpen', 'cmd.quickOpen']] as const)
    registry.command({ id, title, category: 'cat.navigate', run: () => ran.push(id) })
})
beforeEach(() => {
  ran.length = 0
  window.history.pushState(null, '', `/p/${DEMO_PID}`) // project commands need a project route
  useWorkbench.setState({ pid: DEMO_PID })
  useNavContext.getState().clear()
})
afterAll(() => useWorkbench.setState({ pid: null }))

const show = (caseId: string) => render(<QueryClientProvider client={new QueryClient()}><CaseNav caseId={caseId} itemId={null} /></QueryClientProvider>)

test('previous and next follow the Explorer order; the case id opens the case search', async () => {
  const ids = (await api.listCases(DEMO_PID, {})).map((c) => c.case_id)
  const { unmount } = show(ids[1]!)
  const id = await screen.findByRole('button', { name: `${ids[1]} 2/${ids.length}` })
  // the arrows stand together before the name, so stepping never moves them
  expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Previous case', 'Next case', `${ids[1]} 2/${ids.length}`])
  expect(id.title).toMatch(new RegExp(`^Case 2 of ${ids.length} · Go to case`)) // the tooltip says it in words
  fireEvent.click(id)
  fireEvent.click(screen.getByRole('button', { name: 'Previous case' }))
  fireEvent.click(screen.getByRole('button', { name: 'Next case' }))
  expect(ran).toEqual(['workbench.quickOpen', 'explorer.prevCase', 'explorer.nextCase'])
  unmount()
  show(ids.at(-1)!)
  await screen.findByRole('button', { name: `${ids.at(-1)} ${ids.length}/${ids.length}` })
  expect(screen.getByRole('button', { name: 'Next case' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Previous case' })).toBeEnabled()
})

test('a case from a list shows its place in that list, and × goes back to the Explorer order', async () => {
  useNavContext.getState().set('Outliers', [{ caseId: 'case_00003', itemId: null }, { caseId: 'case_00001', itemId: null }], 0)
  show('case_00003')
  expect(screen.getByRole('group', { name: 'Navigation list: Outliers' })).toHaveTextContent('Outliers 1/2')
  expect(screen.getByRole('button', { name: 'Previous case' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Next case' })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: 'Back to Explorer order' }))
  expect(screen.queryByRole('group')).toBeNull()
  expect(await screen.findByRole('button', { name: /^case_00003 \d+\/\d+$/ })).toBeInTheDocument()
})
