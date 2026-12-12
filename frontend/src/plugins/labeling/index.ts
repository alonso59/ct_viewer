import { createElement, lazy, Suspense, type ComponentProps } from 'react'

import i18n from '../../i18n'
import { keys, queryClient, type LabelTableInfo } from '../../api'
import { lazyWithStrings } from '../../lib'
import { useWorkbench } from '../../shell'
import { codicon } from '../../theme'
import { revealView, type FrontendPlugin } from '../host'
import { useNewTable } from './store'
import type { TableParams } from './TableEditor'

const View = lazyWithStrings(() => import('./LabelingView'))
const Editor = lazyWithStrings(() => import('./TableEditor'))
const Section = lazyWithStrings(() => import('./InspectorLabels'))

// Other slices edit cells inline; the editor loads on first use
const CellEditorLazy = lazy(() => import('./CellEditor').then((m) => ({ default: m.CellEditor })))
export const CellEditor = (props: ComponentProps<typeof CellEditorLazy>) => createElement(Suspense, { fallback: null }, createElement(CellEditorLazy, props))

const tableName = (tid: string) => {
  const pid = useWorkbench.getState().pid ?? ''
  return queryClient.getQueryData<LabelTableInfo[]>(keys.labelTables(pid))?.find((t) => t.table_id === tid)?.name ?? i18n.t('view.labeling')
}

export const plugin: FrontendPlugin = {
  id: 'labeling',
  activate: ({ registry }) => {
    registry.view({ id: 'labeling', title: 'view.labeling', icon: codicon('table'), order: 35, component: View, hideImageSection: true })
    // fill the case's / scan's cells next to the images
    registry.inspector({ id: 'labeling.cells', title: 'inspector.labels', order: 15, component: Section })
    registry.editor<TableParams>({
      type: 'labeling',
      component: Editor,
      id: (p) => `labeling:${p.tableId}`,
      title: (p) => tableName(p.tableId),
      icon: () => codicon('table'),
      path: (pid, p) => `/p/${pid}/labeling/${p.tableId}`,
      match: (path) => {
        const m = /^\/labeling\/([^/]+)$/.exec(path)
        return m?.[1] ? { tableId: m[1] } : null
      },
    })
    registry.command({
      id: 'labeling.newTable',
      writes: true,
      title: 'cmd.newLabelTable',
      category: 'cat.edit',
      keywords: ['kw.labeling'],
      menuGroup: 4,
      run: () => {
        revealView('labeling')
        useNewTable.getState().set(true)
      },
    })
  },
  open: () => revealView('labeling'),
}
