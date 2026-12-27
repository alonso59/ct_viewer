// @vitest-environment jsdom
// VW-15: the item last viewed in each case is kept across reloads, for at most MAX_CASES cases.
import { MAX_CASES, useLastItem } from './lastItem'

const saved = () => JSON.parse(localStorage.getItem('rw.case.last') ?? '{}') as { state: { byCase: Record<string, string> } }

test('each case keeps the item last viewed in it; a full memory forgets the case viewed longest ago', () => {
  const { viewed } = useLastItem.getState()
  for (let i = 0; i < MAX_CASES; i++) viewed(`p|c${i}`, `c${i}.01.complete.-`)
  viewed('p|c0', 'c0.02.complete.-')
  viewed('p|new', 'new.01.complete.-')
  const { byCase } = useLastItem.getState()
  expect(Object.keys(byCase)).toHaveLength(MAX_CASES)
  expect(byCase['p|c0']).toBe('c0.02.complete.-')
  expect(byCase['p|c1']).toBeUndefined()
  expect(saved().state.byCase['p|new']).toBe('new.01.complete.-')
})

test('what another window of the browser wrote is taken over, not overwritten by the next write here', () => {
  const { viewed } = useLastItem.getState()
  viewed('p|a', 'a.01.complete.-')
  const theirs = saved()
  theirs.state.byCase['p|b'] = 'b.05.complete.-'
  localStorage.setItem('rw.case.last', JSON.stringify(theirs))
  window.dispatchEvent(new StorageEvent('storage', { key: 'rw.case.last' }))
  viewed('p|a', 'a.02.complete.-')
  expect(useLastItem.getState().byCase).toMatchObject({ 'p|a': 'a.02.complete.-', 'p|b': 'b.05.complete.-' })
})
