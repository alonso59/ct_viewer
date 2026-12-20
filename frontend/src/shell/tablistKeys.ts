/** The tab a key selects in a roving tablist (WAI-ARIA tabs): the arrows along the list (Left / Right, or
 *  Up / Down when `vertical`) move to the next or previous tab and wrap, Home and End go to the first and
 *  last; `null` for any other key */
export function tablistKey(e: { key: string }, ids: readonly string[], active: string | undefined, vertical = false): string | null {
  const [prev, next] = vertical ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight']
  const at = active === undefined ? -1 : ids.indexOf(active)
  const to = e.key === next ? at + 1 : e.key === prev ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? ids.length - 1 : null
  if (to === null || !ids.length) return null
  return ids[(to + ids.length) % ids.length] ?? null
}
