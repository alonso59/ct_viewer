// @vitest-environment jsdom
// VW-03 (UX audit §4.5): the slice bar fills to the current slice, its number can be typed, it marks
// the slices that hold the mask and names the slice and its mm position under the pointer.
import * as RTooltip from '@radix-ui/react-tooltip'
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

test('the bar marks the slices that hold the mask and shows the slice and mm under the pointer', async () => {
  const { Viewport } = await import('./Viewport')
  const { container } = render(
    <RTooltip.Provider>
      <Viewport
        id="axial"
        active
        plane={{ index: 5, total: 9, cross: null, zoom: 1 }}
        hasMask
        maximized={false}
        onMaximize={() => {}}
        onFit={() => {}}
        onGoto={() => {}}
        maskSlices={[[3, 5]]}
        sliceMm={(i) => i * 2.5 - 10}
        meshState="idle"
        bodyProps={{}}
      />
    </RTooltip.Provider>,
  )
  const [run] = container.querySelectorAll<HTMLElement>('.vp-mask-run')
  expect(run?.style.left).toBe('25%')
  expect(run?.style.width).toBe('25%')
  const slider = screen.getByRole('slider')
  slider.getBoundingClientRect = () => ({ left: 0, width: 80 }) as DOMRect
  fireEvent.pointerMove(slider, { clientX: 60 })
  expect(screen.getByText('7 · 7.5 mm')).toBeInTheDocument()
  fireEvent.pointerLeave(slider)
  expect(screen.queryByText('7 · 7.5 mm')).toBeNull()
})
