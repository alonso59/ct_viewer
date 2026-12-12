import i18n from '../../i18n'
import { openEditor, registry, useWorkbench } from '../../shell'
import { lazyWithStrings } from '../../lib'
import { codicon } from '../../theme'
import { useCohort } from './store'

const CohortView = lazyWithStrings(async () => ({ default: (await import('./CohortView')).CohortView }))
const CohortEditor = lazyWithStrings(async () => ({ default: (await import('./CohortEditor')).CohortEditor }))

export function registerCohort() {
  // Opening a project shows its own open group and pins
  useWorkbench.subscribe((s, prev) => {
    if (s.pid && s.pid !== prev.pid) useCohort.getState().openProject(s.pid)
  })
  registry.view({
    id: 'cohort',
    title: 'view.cohort',
    icon: codicon('table'),
    order: 15,
    component: CohortView,
    hideImageSection: true,
  })
  registry.editor({
    type: 'cohort',
    component: CohortEditor,
    id: () => 'cohort',
    title: () => i18n.t('view.cohort'),
    icon: () => codicon('table'),
    path: (pid) => `/p/${pid}/cohort`,
    match: (path) => (path === '/cohort' ? {} : null),
  })
  registry.command({
    id: 'cohort.open',
    title: 'cohort.open',
    category: 'cat.navigate',
    menuGroup: 3,
    enabled: () => useWorkbench.getState().pid !== null,
    run: () => openEditor('cohort', {}),
  })
  // An entry point names the case to reveal in the grid
  registry.command({
    id: 'cohort.showCase',
    title: 'cohort.showCase',
    category: 'cat.navigate',
    menu: false,
    enabled: () => useWorkbench.getState().pid !== null,
    run: (caseId) => {
      if (caseId) useCohort.getState().focus(caseId)
      openEditor('cohort', {})
    },
  })
}
