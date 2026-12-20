import { useId, useLayoutEffect, useRef } from 'react'

import i18n from '../i18n'

const WIDTHS = ['90%', '70%', '80%']
const REPLACE_MS = 100
const DELAY_MS = 150 // the stylesheet's fade-in delay

// A lazy view's fallback is often replaced at once by the view's own skeleton; if the fallback was
// already on screen, the newcomer must not restart the fade-in delay, or the placeholder vanishes
// and comes back. One not yet shown is no reason to skip the delay, so a fast load still never
// flashes. Gone elements are kept so StrictMode's remount of a skeleton is not a replacement. A
// skeleton replaces only one that stood in the same place, so a pane that starts loading just as
// another pane finishes still waits: its nearest ancestor still on the page must hold it. Every
// recent one is kept, since several panes can swap their placeholders in one render.
let recentlyGone: { at: number; shown: boolean; ancestors: Element[] }[] = []
const gone = new WeakSet<Element>()

/** A first-load placeholder at the height of what replaces it: list rows (`row` a compact row,
 *  `thumb` an Explorer case row, `row2` a two-line row, `action` a row holding an icon button,
 *  `table` text table rows under a header row, `table-badge` the same with a badge in each row),
 *  text lines for forms, `props` lines at a property list's pitch, or one card-sized block. `header` puts a section header bar above the rows.
 *  Screen readers hear one "Loading…"; the shapes are decorative. A `decorative` skeleton is
 *  silent, for a placeholder inside a list or group that is itself marked busy. */
export function Skeleton({ variant = 'rows', row = 'row', count = 3, header = false, decorative = false }: {
  variant?: 'rows' | 'lines' | 'props' | 'block'
  row?: 'row' | 'thumb' | 'row2' | 'action' | 'table' | 'table-badge'
  count?: number
  header?: boolean
  decorative?: boolean
}) {
  const labelId = useId()
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const mounted = performance.now()
    const replaced = recentlyGone.some((g) => g.shown && mounted - g.at < REPLACE_MS && g.ancestors.find((a) => a.isConnected)?.contains(el))
    if (!gone.has(el) && replaced) el.dataset.instant = ''
    return () => {
      const now = performance.now()
      const ancestors: Element[] = []
      for (let a = el.parentElement; a; a = a.parentElement) ancestors.push(a)
      gone.add(el)
      recentlyGone = [...recentlyGone.filter((g) => now - g.at < REPLACE_MS), { at: now, shown: 'instant' in el.dataset || now - mounted >= DELAY_MS, ancestors }]
    }
  }, [])
  const rows = variant === 'rows'
  const bar = (i: number) => <span className="skeleton-bar" style={{ width: WIDTHS[i % WIDTHS.length] }} />
  const meta = <span className="skeleton-bar skeleton-meta" />
  return (
    <div
      ref={ref}
      className="skeleton"
      {...(decorative ? { 'aria-hidden': true } : { role: 'status', 'aria-labelledby': labelId })}
      data-variant={variant}
      data-row={rows ? row : undefined}
    >
      {decorative ? null : <span id={labelId} className="visually-hidden">{i18n.t('common.loading')}</span>}
      {rows && (header || row.startsWith('table')) ? <div className="skeleton-head" aria-hidden="true">{meta}</div> : null}
      {Array.from({ length: variant === 'block' ? 1 : count }, (_, i) => (
        <div key={i} className="skeleton-item" aria-hidden="true">
          {rows && row === 'thumb' ? (
            <>
              <span className="skeleton-bar skeleton-thumb" />
              <span className="skeleton-text">{bar(i)}{meta}</span>
            </>
          ) : variant === 'block' ? (
            <span className="skeleton-bar" />
          ) : (
            <>
              {bar(i)}
              {rows && row === 'row2' ? meta : null}
            </>
          )}
        </div>
      ))}
    </div>
  )
}
