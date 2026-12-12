import { lazyWithStrings } from '../../lib'
import { registry } from '../../shell'
import { codicon } from '../../theme'

const View = lazyWithStrings(() => import('./LibraryView'))

export function registerLibrary() {
  registry.view({ id: 'library', writes: true, title: 'view.library', icon: codicon('extensions'), order: 90, component: View, hideImageSection: true })
}
