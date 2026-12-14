import { lazy } from 'react'

import i18n from '../../i18n'
import { openEditor, registry } from '../../shell'
import { codicon } from '../../theme'
import { revealView, type FrontendPlugin } from '../host'

const RadiomicsView = lazy(() => import('./RadiomicsView').then((m) => ({ default: m.RadiomicsView })))
const SettingsEditor = lazy(() => import('./SettingsEditor').then((m) => ({ default: m.SettingsEditor })))

export const plugin: FrontendPlugin = {
  id: 'radiomics',
  activate: () => {
    registry.view({ id: 'radiomics', group: 'results', writes: true, title: 'view.radiomics', icon: codicon('beaker'), order: 60, component: RadiomicsView })
    registry.editor({
      type: 'radiomics',
      writes: true,
      component: SettingsEditor,
      id: () => 'radiomics',
      title: () => i18n.t('rad.title'),
      icon: () => codicon('beaker'),
      path: (pid) => `/p/${pid}/radiomics`,
      match: (path) => (path === '/radiomics' ? {} : null),
    })
    registry.command({ id: 'radiomics.new', task: 'radiomics.pyradiomics', writes: true, title: 'radiomics.newRun', category: 'cat.tasks', keywords: ['kw.features'], menuGroup: 2, run: () => openEditor('radiomics', {}) })
  },
  open: () => revealView('radiomics'),
}
