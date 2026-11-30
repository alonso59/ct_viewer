// @vitest-environment jsdom
// VW-03 (UX audit §4.5): the slice bar fills to the current slice and its number can be typed.
import { fireEvent, render, screen } from '@testing-library/react'
import { vi } from 'vitest'

import '../../i18n'
import { SliceField, sliceFill } from './Viewport'

test('the fill runs from empty at the first slice to full at the last', () => {
  expect([sliceFill(1, 5), sliceFill(3, 5), sliceFill(5, 5), sliceFill(1, 1)]).toEqual([0, 50, 100, 100])
})

test('a typed slice number goes there on Enter, clamped; Escape restores', () => {
  const goto = vi.fn()
  render(<SliceField index={37} total={73} onGoto={goto} />)
  const field = screen.getByRole('textbox', { name: 'Slice number (1 to 73)' })
  expect(field).toHaveValue('37')
  fireEvent.change(field, { target: { value: '12' } })
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(goto).toHaveBeenLastCalledWith(12)
  fireEvent.change(field, { target: { value: '500' } })
  fireEvent.blur(field)
  expect(goto).toHaveBeenLastCalledWith(73)
  fireEvent.change(field, { target: { value: 'x' } })
  fireEvent.keyDown(field, { key: 'Escape' })
  expect(field).toHaveValue('37')
  expect(goto).toHaveBeenCalledTimes(2)
})
