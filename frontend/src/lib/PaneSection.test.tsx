// @vitest-environment jsdom
// UI-13 (pane anatomy): one section for every side-pane disclosure: a WAI-ARIA disclosure button
// with its count, actions outside the toggle, and a body that keeps its state while closed.
import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'

import { PaneSection } from './PaneSection'

function Draft() {
  const [text, setText] = useState('')
  return <input aria-label="Draft" value={text} onChange={(e) => setText(e.target.value)} />
}

test('uncontrolled: the toggle names its body, reports aria-expanded and hides the body', () => {
  render(<PaneSection title="Derived" count={3}><p>Rows</p></PaneSection>)
  const toggle = screen.getByRole('button', { name: /^Derived/ })
  const body = document.getElementById(toggle.getAttribute('aria-controls') ?? '')
  expect(body).toHaveTextContent('Rows')
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(body).not.toBeVisible()
  fireEvent.click(toggle)
  expect(body).toBeVisible()
})

test('controlled: open comes from the prop and a click asks onOpenChange', () => {
  const onOpenChange = vi.fn()
  const { rerender } = render(<PaneSection title="Labels" open={false} onOpenChange={onOpenChange}><p>Body</p></PaneSection>)
  const toggle = screen.getByRole('button', { name: 'Labels' })
  fireEvent.click(toggle)
  expect(onOpenChange).toHaveBeenCalledWith(true)
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  rerender(<PaneSection title="Labels" open onOpenChange={onOpenChange}><p>Body</p></PaneSection>)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByText('Body')).toBeVisible()
})

// jsdom does not turn Enter or Space into a click; a native button does, so the test pins the element
test('the toggle is a native button, focusable and keyboard-operable with Enter and Space', () => {
  render(<PaneSection title="Info"><p>Body</p></PaneSection>)
  const toggle = screen.getByRole('button', { name: 'Info' })
  expect(toggle.tagName).toBe('BUTTON')
  expect(toggle).toHaveAttribute('type', 'button')
  expect(toggle).not.toHaveAttribute('tabindex')
  toggle.focus()
  expect(toggle).toHaveFocus()
})

test('the body mounts on first open, then stays mounted and hidden, keeping drafts', () => {
  render(<PaneSection title="Comments" defaultOpen={false}><Draft /></PaneSection>)
  expect(screen.queryByRole('textbox', { name: 'Draft', hidden: true })).toBeNull()
  const toggle = screen.getByRole('button', { name: 'Comments' })
  fireEvent.click(toggle)
  fireEvent.change(screen.getByRole('textbox', { name: 'Draft' }), { target: { value: 'half a thought' } })
  fireEvent.click(toggle)
  expect(screen.getByRole('textbox', { name: 'Draft', hidden: true })).not.toBeVisible()
  fireEvent.click(toggle)
  expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('half a thought')
})

test('the static variant is a heading with no button, and its body is always shown', () => {
  render(<PaneSection title="Analyzers" count={2} collapsible={false}><p>Body</p></PaneSection>)
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.getByRole('heading', { name: /^Analyzers/ })).toBeInTheDocument()
  expect(screen.getByText('Body')).toBeVisible()
})

test('the count sits in the header row; actions render outside the toggle', () => {
  const onAdd = vi.fn()
  render(
    <PaneSection title="Tables" count={4} actions={<button type="button" onClick={onAdd}>Add</button>}>
      <p>Body</p>
    </PaneSection>,
  )
  const toggle = screen.getByRole('button', { name: /^Tables/ })
  const add = screen.getByRole('button', { name: 'Add' })
  expect(toggle.querySelector('.count')).toHaveTextContent('4')
  expect(toggle).not.toContainElement(add)
  fireEvent.click(add)
  expect(onAdd).toHaveBeenCalled()
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
})
