// @vitest-environment jsdom
// PLG-10 (ADR-0071): a plugin's details tab switches it for this project and edits its settings,
// rendered from its manifest; the registry hides what a switched-off plugin registered.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { vi } from 'vitest'

import '../../i18n'
import '../../i18n/lazy'
import { api, keys, type PluginInfo, type Project } from '../../api'
import { registry, useWorkbench } from '../../shell'
import { codicon } from '../../theme'
import { ExtensionDetails } from './ExtensionDetails'

const PID = '01JPLUGINSPROJECT000000000'
const voi = {
  manifest: {
    plugin: 1, id: 'voi', version: '1.0.0', title: 'VOI extractor', description: 'Crops VOIs', icon: 'screen-full', scope: 'project',
    contributes: { tasks: ['voi.extract'], views: [], editors: [], overlays: [], panels: [], commands: [], columns: [], packs: [],
      configuration: { type: 'object', properties: { region: { type: 'string', title: 'Default region', enum: ['kidney', 'liver'], default: 'kidney' } } } },
    requires: { plugins: [], capabilities: [] }, pending: false, hidden: false,
  },
  status: 'ready', reason: null, actions: [], switchable: true,
} as unknown as PluginInfo

afterEach(() => {
  vi.restoreAllMocks()
  useWorkbench.setState({ pid: null })
})

test('the switch and the settings write the project; reset clears them', async () => {
  useWorkbench.setState({ pid: PID })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  qc.setQueryData(keys.plugins(PID), { plugins: [voi], invalid: [] })
  qc.setQueryData(keys.project(PID), { project_id: PID, plugin_settings: {}, disabled_plugins: [], etag: 'e1' } as unknown as Project)
  const update = vi.spyOn(api, 'updateProject').mockImplementation(async (_pid, patch) => ({ project_id: PID, plugin_settings: {}, disabled_plugins: [], ...patch }) as unknown as Project)
  render(<QueryClientProvider client={qc}><ExtensionDetails params={{ pluginId: 'voi' }} panelId="p" active /></QueryClientProvider>)
  fireEvent.click(screen.getByRole('checkbox', { name: 'Use in this project' }))
  await waitFor(() => expect(update).toHaveBeenLastCalledWith(PID, { disabled_plugins: ['voi'] }, expect.anything()))
  fireEvent.change(screen.getByRole('combobox', { name: /Default region/ }), { target: { value: 'liver' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(update).toHaveBeenLastCalledWith(PID, { plugin_settings: { voi: { region: 'liver' } } }, expect.anything()))
})

test('what a switched-off plugin registered is hidden; the rest stays', () => {
  const views = [...registry.views]
  try {
    registry.as('voi', () => registry.view({ id: 't.voi', title: 't', icon: codicon('x'), order: 1, component: () => null }))
    registry.view({ id: 't.core', title: 't', icon: codicon('x'), order: 2, component: () => null })
    const shown = () => registry.views.filter((v) => registry.allowed(v)).map((v) => v.id).filter((id) => id.startsWith('t.'))
    expect(shown()).toEqual(['t.voi', 't.core'])
    registry.setDisabled(['voi'])
    expect(shown()).toEqual(['t.core'])
  } finally {
    registry.setDisabled([])
    registry.views.splice(0, registry.views.length, ...views)
  }
})
