import { useMemo } from 'react'

import { useRadiomicsValidation } from '../../api'
import { useDebounced } from '../../lib'
import type { WireSettings } from './model/types'

type Body = { settings: WireSettings; labels: number[]; nItems: number | null }

/** Authoritative validation, debounced; `isCurrent` is false while the form is ahead of the answer */
export function useServerValidation(settings: WireSettings | null, labels: number[], nItems: number | null) {
  // The callers rebuild `settings` on every render, so the serialized body is the value-equality key
  const body = settings ? JSON.stringify({ settings, labels, nItems }) : null
  const debounced = useDebounced(body, 300)
  const parsed = useMemo(() => (debounced === null ? null : (JSON.parse(debounced) as Body)), [debounced])
  const q = useRadiomicsValidation(parsed)
  return { ...q, isCurrent: debounced === body && !q.isPlaceholderData && q.isSuccess }
}
