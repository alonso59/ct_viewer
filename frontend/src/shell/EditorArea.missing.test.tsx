// @vitest-environment jsdom
// PLG-16: a saved tab whose plugin is missing on this server is kept (it says so) instead of being
// closed, so the saved layout still has it when the plugin is back.
import { render } from '@testing-library/react'
import type { DockviewApi, DockviewReadyEvent } from 'dockview-react'
import { vi } from 'vitest'

import { EditorArea, saveTabs } from './EditorArea'

const route = vi.hoisted(() => ({ dock: null as unknown }))

vi.mock('react-router', async () => ({
  ...await vi.importActual<typeof import('react-router')>('react-router'),
  useLocation: () => ({ pathname: '/p/P', search: '' }),
  useNavigate: () => vi.fn(),
}))

vi.mock('dockview-react', async () => {
  const { createElement, useEffect, useRef } = await import('react')
  return {
    DockviewReact: ({ onReady }: { onReady: (event: DockviewReadyEvent) => void }) => {
      const first = useRef(onReady)
      useEffect(() => {
        first.current({ api: route.dock as DockviewApi })
      }, [])
      return createElement('div')
    },
  }
})

test('a tab of a missing plugin survives the restore', () => {
  const close = vi.fn()
  const orphan = { id: 'labeling:review', params: { type: 'gone-plugin-editor' }, api: { close } }
  route.dock = {
    panels: [orphan],
    activePanel: orphan,
    fromJSON: () => undefined,
    onDidLayoutChange: () => undefined,
    onDidActivePanelChange: () => undefined,
  } as unknown as DockviewApi
  saveTabs('P', { panels: { 'labeling:review': {} } })
  render(<EditorArea pid="P" />)
  expect(close).not.toHaveBeenCalled()
})
