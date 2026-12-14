import i18n from '../../i18n'
import { lazyWithStrings } from '../../lib'
import { registry } from '../../shell'
import { codicon } from '../../theme'
import type { ExtensionParams } from './ExtensionDetails'

const View = lazyWithStrings(() => import('./LibraryView'))
const Details = lazyWithStrings(async () => ({ default: (await import('./ExtensionDetails')).ExtensionDetails }))

export function registerLibrary() {
  registry.view({ id: 'library', writes: true, title: 'view.library', icon: codicon('extensions'), order: 90, component: View })
  registry.editor<ExtensionParams>({
    type: 'extension',
    writes: true,
    component: Details,
    id: (p) => `extension:${p.pluginId}`,
    title: (p) => i18n.t('library.detailsTitle', { id: p.pluginId }),
    icon: () => codicon('extensions'),
  })
}
