// @vitest-environment jsdom
// UI-13: collapsing an inspector section preserves its unfinished form and project layout.
import { act, fireEvent, render, screen } from '@testing-library/react'

import '../i18n'
import { useLayout } from '../state'
import { Inspector } from './Inspector'
import { registry } from './registry'
import { useWorkbench } from './workbenchStore'

test('section headers collapse independently without unmounting forms', () => {
  const previous = [...registry.inspectorSections]
  registry.inspectorSections.splice(0)
  registry.inspector({ id: 'test.layers', title: 'inspector.layers', order: 1, component: () => <input aria-label="Draft" defaultValue="unfinished" /> })
  registry.inspector({ id: 'test.window', title: 'inspector.window', order: 2, component: () => <p>Window controls</p> })
  useLayout.getState().load('inspector-sections')
  try {
    render(<Inspector />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Draft' }), { target: { value: 'keep this edit' } })
    const layers = screen.getByRole('button', { name: 'Layers' })
    fireEvent.click(layers)
    expect(layers).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByLabelText('Draft')).not.toBeVisible()
    expect(screen.getByText('Window controls')).toBeVisible()
    fireEvent.click(layers)
    expect(screen.getByRole('textbox', { name: 'Draft' })).toHaveValue('keep this edit')
  } finally {
    registry.inspectorSections.splice(0, registry.inspectorSections.length, ...previous)
  }
})

// UI-13 (UX audit §4.2): the sections follow the active tab; with none for it the Inspector hides
test('a case tab shows its sections, another tab only the general ones, none hides the Inspector', () => {
  const previous = [...registry.inspectorSections]
  registry.inspectorSections.splice(0)
  registry.inspector({ id: 'test.review', title: 'inspector.curation', order: 1, editors: ['case'], component: () => <p>Review form</p> })
  registry.inspector({ id: 'test.general', title: 'inspector.info', order: 2, component: () => <p>General</p> })
  useLayout.getState().load('inspector-context')
  useLayout.getState().set({ inspectorVisible: true })
  try {
    act(() => useWorkbench.setState({ active: { type: 'case' } }))
    const { rerender, container } = render(<Inspector />)
    expect(screen.getByText('Review form')).toBeInTheDocument()
    act(() => useWorkbench.setState({ active: { type: 'task' } }))
    rerender(<Inspector />)
    expect(screen.queryByText('Review form')).toBeNull()
    expect(screen.getByText('General')).toBeInTheDocument()
    registry.inspectorSections.splice(1)
    act(() => useWorkbench.setState({ active: { type: 'settings' } }))
    rerender(<Inspector />)
    expect(container.querySelector('aside.inspector')).toBeNull()
  } finally {
    registry.inspectorSections.splice(0, registry.inspectorSections.length, ...previous)
    useWorkbench.setState({ active: null })
  }
})
