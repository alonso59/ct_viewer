// VOI extractor: the `voi.extract` task gets its own settings, a review step and run results
// inside the common task tab; the Tasks view, menu and palette open it like any task.
import { lazyWithStrings } from '../../lib'
import { openEditor } from '../../shell'
import type { FrontendPlugin } from '../host'

const TASK = 'voi.extract'

export const plugin: FrontendPlugin = {
  id: 'voi',
  activate: ({ registry }) => {
    registry.taskExtension({
      taskId: TASK,
      settings: lazyWithStrings(() => import('./Settings')),
      review: lazyWithStrings(() => import('./Review')),
      results: lazyWithStrings(() => import('./Results')),
    })
  },
  open: () => openEditor('task', { taskId: TASK }),
}
