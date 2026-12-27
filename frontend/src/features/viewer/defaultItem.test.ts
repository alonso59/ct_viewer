// @vitest-environment jsdom
// VW-15: a case opens on the item last viewed in it, else on its first scan, which the summary names
// (its thumbnail too); the phase plays no part.
import type { CaseDetail, ItemRecord } from '../../api'
import { defaultItem } from './CaseEditor'

const item = (scan: string, phase: string, status = 'active', scope = 'complete') =>
  ({ item_id: `c.${scan}.${scope}.-`, scan_idx: scan, scope, status, phase: { canonical: phase }, extra: {} }) as unknown as ItemRecord
const kase = (items: ItemRecord[], first: string | null) => ({ items, summary: { thumb_item_id: first } }) as CaseDetail

const items = [item('01', 'NP', 'missing'), item('02', 'NC'), item('02', 'NC', 'active', 'voi'), item('03', 'EP', 'excluded_upstream'), item('10', 'NP')]
const c = kase(items, 'c.02.complete.-')

test('the item last viewed wins, a VOI too', () => {
  expect(defaultItem(c, 'c.10.complete.-')?.item_id).toBe('c.10.complete.-')
  expect(defaultItem(c, 'c.02.voi.-')?.item_id).toBe('c.02.voi.-')
})

test('without one, or when it is gone or excluded, the first scan of the case', () => {
  for (const last of [undefined, 'c.99.complete.-', 'c.03.complete.-']) expect(defaultItem(c, last)?.item_id).toBe('c.02.complete.-')
  expect(defaultItem(kase([item('04', 'NP', 'active', 'voi')], null))?.item_id).toBe('c.04.voi.-') // no full scan: the first item
  // nothing to show: the missing scan, which says so, not the one left out at conversion
  expect(defaultItem(kase([item('01', 'NP', 'excluded_upstream'), item('02', 'NP', 'missing')], null))?.item_id).toBe('c.02.complete.-')
})
