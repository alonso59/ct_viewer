// @vitest-environment jsdom
import type { Variable } from '../../api'
import { activeFilterCount } from './store'
import { colorable, filterable, formatValue, levelColor, levelColors, parseRange, rangeValue } from './vars'

const v = (p: Partial<Variable>): Variable => ({
  name: 'x', source: 'metadata', type: 'categorical', inferred_type: 'categorical', level: 'case', group: 'study',
  origin: 'metadata', category: null,
  tags: [], visible: true, confidence: 1, review: false, overridden: false, comparable: false,
  profile: { missing_pct: 0, n_distinct: 2, examples: [], levels: [{ value: 'B', count: 5 }, { value: 'A', count: 3 }] },
  ...p,
})

describe('explorer variables (VAR-10)', () => {
  test('level colours are stable by value, not by count', () => {
    const colors = levelColors(v({}))
    expect([...colors.keys()]).toEqual(['A', 'B'])
    expect(levelColor(colors, 'A')).toBe('var(--cat-1)')
    expect(levelColor(colors, 'B')).toBe('var(--cat-2)')
    expect(levelColor(colors, null)).toBeNull()
    expect(levelColor(colors, 'Z')).toBeNull()
    const numeric = levelColors(v({ profile: { missing_pct: 0, n_distinct: 2, examples: [], levels: [{ value: '10', count: 1 }, { value: '9', count: 1 }] } }))
    expect([...numeric.keys()]).toEqual(['9', '10'])
  })
  test('filters: visible categorical or continuous only; colour: case-level categorical', () => {
    const vars = [v({ name: 'a' }), v({ name: 'b', type: 'continuous' }), v({ name: 'c', type: 'text' }), v({ name: 'd', visible: false }), v({ name: 'e', level: 'scan' })]
    expect(filterable(vars).map((x) => x.name)).toEqual(['a', 'b', 'e'])
    expect(colorable(vars).map((x) => x.name)).toEqual(['a'])
  })
  test('range filter round-trip', () => {
    expect(rangeValue('', '')).toBe('')
    expect(rangeValue('10', '')).toBe('10..')
    expect(parseRange('10..50')).toEqual(['10', '50'])
    expect(parseRange(undefined)).toEqual(['', ''])
  })
  test('values format with Intl and show a dash when missing', () => {
    // AUD-A3-04: English format, no thousands separator in measured values
    expect(formatValue(v({ type: 'continuous' }), 1234.567)).toBe('1235')
    expect(formatValue(v({ type: 'continuous' }), 0.25)).toBe('0.25')
    expect(formatValue(undefined, null)).toBe('—')
  })
  test('variable filters count as active filters', () => {
    expect(activeFilterCount({ q: 'x', vars: { a: 'A', b: '' } })).toBe(1)
  })
})
