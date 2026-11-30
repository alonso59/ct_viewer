// @vitest-environment jsdom
// PHS-10: a case opens on the first active full scan in the project's phase priority, never on a
// fixed phase code; with no priority it opens on the first active full scan.
import type { ItemRecord } from '../../api'
import { defaultItem } from './CaseEditor'

const item = (id: string, phase: string, status = 'active', scope = 'complete') =>
  ({ item_id: id, scope, status, phase: { canonical: phase } }) as unknown as ItemRecord

test("the project's phase priority picks the scan, not a fixed code", () => {
  const items = [item('a', 'NC'), item('b', 'NP'), item('c', 'PV'), item('d', 'PV', 'excluded_upstream')]
  expect(defaultItem(items, ['PV', 'NC'])?.item_id).toBe('c')
  expect(defaultItem(items, [])?.item_id).toBe('a')
  expect(defaultItem([item('v', 'NP', 'active', 'voi')])?.item_id).toBe('v') // nothing complete: the first item
})
