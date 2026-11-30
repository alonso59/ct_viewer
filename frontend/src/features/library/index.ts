import { createElement, lazy, Suspense } from 'react'

import i18n from '../../i18n'
import { registry, type EditorProps } from '../../shell'
import { codicon } from '../../theme'
import type { ExtensionParams } from './ExtensionDetails'

const View = lazy(() => Promise.all([import('./LibraryView'), import('../../i18n/lazy')]).then(([m]) => m))
const Details = lazy(() => Promise.all([import('./ExtensionDetails'), import('../../i18n/lazy')]).then(([m]) => ({ default: m.ExtensionDetails })))
const DetailsEditor = (props: EditorProps<ExtensionParams>) => createElement(Suspense, { fallback: null }, createElement(Details, props))

function LazyView() {
  return createElement(Suspense, { fallback: null }, createElement(View))
}

export function registerLibrary() {
  registry.view({ id: 'library', writes: true, title: 'view.library', icon: codicon('extensions'), order: 90, component: LazyView })
  registry.editor<ExtensionParams>({
    type: 'extension',
    writes: true,
    component: DetailsEditor,
    id: (p) => `extension:${p.pluginId}`,
    title: (p) => i18n.t('library.detailsTitle', { id: p.pluginId }),
    icon: () => codicon('extensions'),
  })
}
