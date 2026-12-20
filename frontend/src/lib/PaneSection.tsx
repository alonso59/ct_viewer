import { useId, useState, type ReactNode } from 'react'

import { codicon, Icon } from '../theme'

/** A titled section of a side pane: a disclosure (WAI-ARIA disclosure button), or a static heading
 *  when not collapsible. The body mounts on first open and then stays mounted while closed, so
 *  drafts inside it survive. Controlled when `open` is given. */
export function PaneSection({ title, count, actions, open: openProp, onOpenChange, defaultOpen = true, collapsible = true, children }: {
  title: ReactNode
  count?: number
  /** Right side of the header, outside the toggle */
  actions?: ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  defaultOpen?: boolean
  collapsible?: boolean
  children: ReactNode
}) {
  const bodyId = useId()
  const [local, setLocal] = useState(defaultOpen)
  const open = !collapsible || (openProp ?? local)
  const [mounted, setMounted] = useState(open)
  if (open && !mounted) setMounted(true)
  const badge = count === undefined ? null : <span className="count">{count}</span>
  return (
    <section className="pane-section">
      <div className="pane-section-header">
        {collapsible ? (
          <button
            type="button"
            className="pane-section-toggle"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => {
              setLocal(!open)
              onOpenChange?.(!open)
            }}
          >
            <Icon spec={codicon(open ? 'chevron-down' : 'chevron-right')} />
            <span className="truncate" title={typeof title === 'string' ? title : undefined}>{title}</span>
            {badge}
          </button>
        ) : (
          <h3 className="pane-section-title">
            <span className="truncate" title={typeof title === 'string' ? title : undefined}>{title}</span>
            {badge}
          </h3>
        )}
        {actions ? <div className="pane-section-actions">{actions}</div> : null}
      </div>
      <div id={bodyId} className="pane-section-body" hidden={!open}>
        {mounted ? children : null}
      </div>
    </section>
  )
}
