import { lazyWithStrings } from '../../lib'
import { registry, useWorkbench } from '../../shell'
import { useLayout } from '../../state'
import { codicon } from '../../theme'
import { useVariablesUi } from './store'

const VariablesView = lazyWithStrings(async () => ({ default: (await import('./VariablesView')).VariablesView }))
const VariablesActions = lazyWithStrings(async () => ({ default: (await import('./VariablesView')).VariablesActions }))

export function registerVariables() {
  registry.view({
    id: 'variables',
    writes: true,
    title: 'view.variables',
    icon: codicon('symbol-variable'),
    order: 85,
    component: VariablesView,
    actions: VariablesActions,
    hideImageSection: true,
  })
  const hasProject = () => useWorkbench.getState().pid !== null
  const openDialog = (d: 'derived') => {
    useLayout.getState().showView('variables')
    useVariablesUi.getState().openDialog(d)
  }
  registry.command({ id: 'variables.newDerived', writes: true, title: 'variables.newDerived', category: 'cat.edit', menuGroup: 3, enabled: hasProject, run: () => openDialog('derived') })
}
