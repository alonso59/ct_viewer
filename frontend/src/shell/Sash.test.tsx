// @vitest-environment jsdom
// UI-13: a sash is a focusable separator with its size as a value; drags and keys resize within bounds,
// Enter and double-click reset, a drag released below half the minimum collapses the pane
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'

import '../i18n'
import { EDITOR_REGION_ID } from './regions'
import { SASH_STEP, Sash } from './Sash'

function setup(props: Partial<Parameters<typeof Sash>[0]> = {}) {
  const handlers = { onResize: vi.fn(), onCommit: vi.fn(), onReset: vi.fn() }
  render(<Sash direction="v" label="Resize" value={300} min={200} max={640} grow={1} {...handlers} {...props} />)
  const sash = screen.getByRole('separator', { name: 'Resize' })
  sash.setPointerCapture = vi.fn()
  return { sash, ...handlers }
}

test('exposes its size, bounds and a readable value', () => {
  const { sash } = setup({ value: 300.4 })
  expect(sash).toHaveAttribute('tabindex', '0')
  expect(sash).toHaveAttribute('aria-orientation', 'vertical')
  expect(sash).toHaveAttribute('aria-valuenow', '300')
  expect(sash).toHaveAttribute('aria-valuemin', '200')
  expect(sash).toHaveAttribute('aria-valuemax', '640')
  expect(sash).toHaveAttribute('aria-valuetext', '300 px')
})

test('a pointer drag resizes live within bounds and commits once, on release', () => {
  const { sash, onResize, onCommit } = setup()
  fireEvent.pointerDown(sash, { pointerId: 1, clientX: 100 })
  fireEvent.pointerMove(sash, { clientX: 150 })
  expect(onResize).toHaveBeenLastCalledWith(350)
  fireEvent.pointerMove(sash, { clientX: 1000 })
  expect(onResize).toHaveBeenLastCalledWith(640)
  fireEvent.pointerMove(sash, { clientX: -50 })
  expect(onResize).toHaveBeenLastCalledWith(200)
  expect(onCommit).not.toHaveBeenCalled()
  fireEvent.pointerUp(sash)
  fireEvent.pointerUp(sash)
  expect(onCommit).toHaveBeenCalledOnce()
})

test('with grow -1, dragging toward the pane enlarges it', () => {
  const { sash, onResize } = setup({ direction: 'h', grow: -1, value: 200, min: 100, max: 600 })
  fireEvent.pointerDown(sash, { pointerId: 1, clientY: 500 })
  fireEvent.pointerMove(sash, { clientY: 440 })
  expect(onResize).toHaveBeenLastCalledWith(260)
  fireEvent.pointerMove(sash, { clientY: 600 })
  expect(onResize).toHaveBeenLastCalledWith(100)
})

test('a drag released below half the minimum restores the start size and collapses', () => {
  const onCollapse = vi.fn()
  const { sash, onResize, onCommit } = setup({ onCollapse })
  fireEvent.pointerDown(sash, { pointerId: 1, clientX: 300 })
  fireEvent.pointerMove(sash, { clientX: 90 })
  expect(onResize).toHaveBeenLastCalledWith(200)
  fireEvent.pointerUp(sash)
  expect(onResize).toHaveBeenLastCalledWith(300)
  expect(onCollapse).toHaveBeenCalledOnce()
  expect(onCommit).not.toHaveBeenCalled()
})

test('a sash that snaps its pane closed hands focus to the editor', () => {
  vi.useFakeTimers()
  function Pane() {
    const [open, setOpen] = useState(true)
    return (
      <>
        <main id={EDITOR_REGION_ID} tabIndex={-1} />
        {open ? <Sash direction="v" label="Resize" value={300} min={200} max={640} grow={1} onResize={vi.fn()} onCommit={vi.fn()} onReset={vi.fn()} onCollapse={() => setOpen(false)} /> : null}
      </>
    )
  }
  render(<Pane />)
  const sash = screen.getByRole('separator', { name: 'Resize' })
  sash.setPointerCapture = vi.fn()
  sash.focus()
  fireEvent.pointerDown(sash, { pointerId: 1, clientX: 300 })
  fireEvent.pointerMove(sash, { clientX: 50 })
  fireEvent.pointerUp(sash)
  act(() => vi.advanceTimersToNextFrame())
  expect(document.activeElement?.id).toBe(EDITOR_REGION_ID)
  vi.useRealTimers()
})

test('a drag released just above half the minimum commits instead of collapsing', () => {
  const onCollapse = vi.fn()
  const { sash, onCommit } = setup({ onCollapse })
  fireEvent.pointerDown(sash, { pointerId: 1, clientX: 300 })
  fireEvent.pointerMove(sash, { clientX: 110 })
  fireEvent.pointerUp(sash)
  expect(onCollapse).not.toHaveBeenCalled()
  expect(onCommit).toHaveBeenCalledOnce()
})

test('without onCollapse, a deep drag only clamps and commits', () => {
  const { sash, onResize, onCommit } = setup()
  fireEvent.pointerDown(sash, { pointerId: 1, clientX: 300 })
  fireEvent.pointerMove(sash, { clientX: 0 })
  fireEvent.pointerUp(sash)
  expect(onResize).toHaveBeenLastCalledWith(200)
  expect(onCommit).toHaveBeenCalledOnce()
})

test('arrow keys move the sash by a step in their direction and commit', () => {
  const { sash, onResize, onCommit } = setup({ grow: -1 })
  fireEvent.keyDown(sash, { key: 'ArrowRight' })
  expect(onResize).toHaveBeenLastCalledWith(300 - SASH_STEP)
  fireEvent.keyDown(sash, { key: 'ArrowLeft' })
  expect(onResize).toHaveBeenLastCalledWith(300 + SASH_STEP)
  expect(onCommit).toHaveBeenCalledTimes(2)
  // a vertical sash ignores up and down
  fireEvent.keyDown(sash, { key: 'ArrowUp' })
  expect(onResize).toHaveBeenCalledTimes(2)
})

test('arrow keys stay within bounds', () => {
  const { sash, onResize } = setup({ value: 630 })
  fireEvent.keyDown(sash, { key: 'ArrowRight' })
  expect(onResize).toHaveBeenLastCalledWith(640)
})

test('Home and End jump to the bounds and commit', () => {
  const { sash, onResize, onCommit } = setup()
  fireEvent.keyDown(sash, { key: 'Home' })
  expect(onResize).toHaveBeenLastCalledWith(200)
  fireEvent.keyDown(sash, { key: 'End' })
  expect(onResize).toHaveBeenLastCalledWith(640)
  expect(onCommit).toHaveBeenCalledTimes(2)
})

test('Enter and double-click restore the default size', () => {
  const { sash, onReset, onResize } = setup()
  fireEvent.keyDown(sash, { key: 'Enter' })
  fireEvent.doubleClick(sash)
  expect(onReset).toHaveBeenCalledTimes(2)
  expect(onResize).not.toHaveBeenCalled()
})
