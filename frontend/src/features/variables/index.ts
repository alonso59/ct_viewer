import { lazyWithStrings } from '../../lib'
import { registry, useWorkbench } from '../../shell'
import { useLayout } from '../../state'
import { codicon } from '../../theme'
import { useVariablesUi } from './store'

const VariablesView = lazyWithStrings(async () => ({ default: (await import('./VariablesView')).VariablesView }))
const VariablesActions = lazyWithStrings(async () => ({ default: (await import('./VariablesView')).VariablesActions }))

export function registerVariables() {
  // Opening a project shows its own filter and sections
  useWorkbench.subscribe((s, prev) => {
    if (s.pid && s.pid !== prev.pid) useVariablesUi.getState().openProject(s.pid)
  })
  registry.view({
    id: 'variables', group: 'data',
    writes: true,
    title: 'view.variables',
    icon: codicon('symbol-variable'),
    order: 85,
    component: VariablesView,
    scroll: 'self',
    actions: VariablesActions,
  })
  const hasProject = () => useWorkbench.getState().pid !== null
  const openDialog = (d: 'derived') => {
    useLayout.getState().showView('variables')
    useVariablesUi.getState().openDialog(d)
  }
  registry.command({ id: 'variables.newDerived', writes: true, title: 'variables.newDerived', category: 'cat.edit', menuGroup: 3, enabled: hasProject, run: () => openDialog('derived') })
}
