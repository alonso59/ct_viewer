import { createElement, Suspense, useEffect } from 'react'

import { isViewPid, useSourceOperation } from '../../api'
import { lazyWithStrings } from '../../lib'
import { useWorkbench } from '../../shell'
import type { FrontendPlugin } from '../host'
import { useImportWizard } from '../../features/import'
import { useConverter } from './store'

const Overlay = lazyWithStrings(() => import('./ConverterOverlay'))

function ConverterHost() {
  const viewOnly = isViewPid(useWorkbench((s) => s.pid))
  const open = useConverter((s) => s.open)
  const session = useConverter((s) => s.session)
  const selected = useConverter((s) => s.operationId)
  const minimized = useConverter((s) => s.minimized)
  const importOpen = useImportWizard((s) => s.pid !== null)
  const restored = useSourceOperation(viewOnly ? null : selected).data
  useEffect(() => {
    if (viewOnly || open || importOpen || !restored) return
    useConverter.getState().attach(restored.operation_id, minimized)
  }, [viewOnly, open, importOpen, restored, minimized])
  return open && !viewOnly ? createElement(Suspense, { fallback: null }, createElement(Overlay, { key: session })) : null
}

/** Opens the converter; inside a project it can convert into that project. */
const openConverter = (source?: string | null) => useConverter.getState().show({ source, pid: useWorkbench.getState().pid })

export const plugin: FrontendPlugin = {
  id: 'dicom',
  activate: ({ registry }) => {
    registry.overlay({ id: 'dicom.converter', component: ConverterHost })
    registry.command({ id: 'sources.openBackground', writes: true, title: 'home.sourceOperations', scope: ['home', 'open', 'project'], menu: false, run: (id) => { const state = useConverter.getState(); if (id) state.attach(id, false, true); else if (state.operationId) state.attach(state.operationId); else openConverter() } })
    registry.command({ id: 'sources.minimizeBackground', writes: true, title: 'home.sourceOperations', scope: ['home', 'open', 'project'], menu: false, run: (id) => { if (id) useConverter.getState().attach(id, true) } })
    registry.command({ id: 'sources.dismissBackground', writes: true, title: 'home.sourceOperations', scope: ['home', 'open', 'project'], menu: false, run: () => useConverter.getState().close() })
    registry.command({ id: 'tasks.convertDicom', task: 'dicom.convert', writes: true, title: 'cmd.convertDicom', category: 'cat.tasks', scope: ['home', 'open', 'project'], menuGroup: 1, run: (source) => openConverter(source) })
  },
  open: () => openConverter(),
}
