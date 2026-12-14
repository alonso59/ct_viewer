// @vitest-environment jsdom
// UI-02 (UX audit 4.2): one activity-bar icon per group; the group's views are tabs in the side bar.
import * as RTooltip from '@radix-ui/react-tooltip'
import { fireEvent, render, screen } from '@testing-library/react'

import '../i18n'
import { useLayout } from '../state'
import { codicon } from '../theme'
import { ActivityBar } from './ActivityBar'
import { registry } from './registry'
import { SideBar } from './SideBar'

test('a group is one icon; its views are tabs; a view of its own keeps its icon', () => {
  const views = [...registry.views]
  const groups = [...registry.viewGroups]
  registry.views.splice(0)
  registry.viewGroups.splice(0)
  registry.viewGroup({ id: 'review', title: 'view.group.review', icon: codicon('checklist'), order: 30 })
  registry.view({ id: 'curation', group: 'review', title: 'view.curation', icon: codicon('checklist'), order: 30, component: () => <p>Progress</p> })
  registry.view({ id: 'history', group: 'review', title: 'view.history', icon: codicon('history'), order: 50, component: () => <p>Events</p> })
  registry.view({ id: 'tasks', title: 'view.tasks', icon: codicon('run-all'), order: 55, component: () => <p>Tasks list</p> })
  useLayout.getState().load('sidebar-groups')
  try {
    render(<RTooltip.Provider><ActivityBar /><SideBar /></RTooltip.Provider>)
    const bar = screen.getByRole('navigation', { name: 'Activity bar' })
    expect([...bar.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))).toEqual(['Review', 'Tasks'])
    fireEvent.click(screen.getByRole('button', { name: 'Review' }))
    expect(screen.getByText('Progress')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'History' }))
    expect(screen.getByText('Events')).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'History' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Review' })).toHaveAttribute('aria-current', 'true')
  } finally {
    registry.views.splice(0, registry.views.length, ...views)
    registry.viewGroups.splice(0, registry.viewGroups.length, ...groups)
  }
})
