import { createElement, Suspense } from 'react'

import { lazyWithStrings } from '../../lib'
import { registry } from '../../shell'
import { useOpenDialog } from './store'

export { useOpenDialog } from './store'
export { openPath } from '../../lib'

const Route = lazyWithStrings(() => import('./OpenRoute'))
const Dialog = lazyWithStrings(() => import('./OpenDialog'))

export function OpenRoute() {
  return createElement(Suspense, { fallback: null }, createElement(Route))
}

export function OpenDialogHost() {
  const open = useOpenDialog((s) => s.open)
  return open ? createElement(Suspense, { fallback: null }, createElement(Dialog)) : null
}

export function registerOpen() {
  registry.command({
    id: 'open.path',
    title: 'open.command',
    category: 'cat.file',
    scope: ['home', 'open', 'project'],
    menuGroup: 1,
    run: () => useOpenDialog.getState().show(),
  })
}
