// @vitest-environment jsdom
// UI-13: the navigator's field search is each project's own and kept across reloads.
const KEY = 'rw.cohort.state'

// A fresh module reads localStorage again, as a page reload does
async function reload() {
  vi.resetModules()
  return (await import('./store')).useCohort
}

beforeEach(() => localStorage.clear())

test('the field search survives a reload for the same project only', async () => {
  const before = await reload()
  before.getState().openProject('A')
  before.getState().setSearch('kvp')
  const after = await reload()
  after.getState().openProject('A')
  expect(after.getState().search).toBe('kvp')
  after.getState().openProject('B')
  expect(after.getState().search).toBe('')
})

test('corrupt storage is ignored', async () => {
  localStorage.setItem(KEY, '{not json')
  const s = await reload()
  s.getState().openProject('A')
  expect(s.getState().search).toBe('')
  s.getState().setSearch('kvp')
  expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').state.byProject.A.search).toBe('kvp')
})
