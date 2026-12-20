// UI-02, UI-13: the panel tabs, the side-bar group tabs and the inspector rail share one roving tablist.
import { tablistKey } from './tablistKeys'

const ids = ['a', 'b', 'c']

test('the arrows move and wrap; Home and End go to the ends; other keys select nothing', () => {
  expect(tablistKey({ key: 'ArrowRight' }, ids, 'a')).toBe('b')
  expect(tablistKey({ key: 'ArrowRight' }, ids, 'c')).toBe('a')
  expect(tablistKey({ key: 'ArrowLeft' }, ids, 'a')).toBe('c')
  expect(tablistKey({ key: 'Home' }, ids, 'b')).toBe('a')
  expect(tablistKey({ key: 'End' }, ids, 'a')).toBe('c')
  expect(tablistKey({ key: 'ArrowDown' }, ids, 'a')).toBeNull()
  expect(tablistKey({ key: 'Enter' }, ids, 'a')).toBeNull()
  expect(tablistKey({ key: 'Home' }, [], undefined)).toBeNull()
})

test('a vertical tablist moves with Up and Down instead of Left and Right', () => {
  expect(tablistKey({ key: 'ArrowDown' }, ids, 'a', true)).toBe('b')
  expect(tablistKey({ key: 'ArrowDown' }, ids, 'c', true)).toBe('a')
  expect(tablistKey({ key: 'ArrowUp' }, ids, 'a', true)).toBe('c')
  expect(tablistKey({ key: 'End' }, ids, 'a', true)).toBe('c')
  expect(tablistKey({ key: 'ArrowRight' }, ids, 'a', true)).toBeNull()
  expect(tablistKey({ key: 'ArrowLeft' }, ids, 'a', true)).toBeNull()
})
