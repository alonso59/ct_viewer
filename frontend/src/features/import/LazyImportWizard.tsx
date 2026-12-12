// The wizard's code loads on first open; the store stays eager for commands and buttons
import { Suspense } from 'react'

import { lazyWithStrings } from '../../lib'
import { useImportWizard } from './store'

const Wizard = lazyWithStrings(() => import('./ImportWizard'))

export function ImportWizard() {
  const pid = useImportWizard((s) => s.pid)
  const prefill = useImportWizard((s) => s.prefill)
  return pid ? (
    <Suspense fallback={null}>
      <Wizard key={`${pid}:${prefill?.discoveryId ?? ''}`} pid={pid} prefill={prefill} />
    </Suspense>
  ) : null
}
