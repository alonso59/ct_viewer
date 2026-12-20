// @vitest-environment jsdom
// UI-13: the Variables filter text and section open state are each project's own and kept
// across reloads; another project starts unfiltered with default sections.
const KEY = 'rw.variables.state'

// A fresh module reads localStorage again, as a page reload does
async function reload() {
  vi.resetModules()
  return (await import('./store')).useVariablesUi
}

beforeEach(() => localStorage.clear())

test('filter text and sections survive a reload for the same project only', async () => {
  const before = await reload()
  before.getState().openProject('A')
  before.getState().setQ('grade')
  before.getState().toggleSection('acquisition', false)
  const after = await reload()
  after.getState().openProject('A')
  expect(after.getState().q).toBe('grade')
  expect(after.getState().collapsed).toEqual({ acquisition: false })
  after.getState().openProject('B')
  expect(after.getState().q).toBe('')
  expect(after.getState().collapsed).toEqual({})
})

test('corrupt storage is ignored', async () => {
  localStorage.setItem(KEY, '{not json')
  const s = await reload()
  s.getState().openProject('A')
  expect(s.getState().q).toBe('')
  expect(s.getState().collapsed).toEqual({})
  s.getState().setQ('kvp')
  expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').state.byProject.A.q).toBe('kvp')
})
