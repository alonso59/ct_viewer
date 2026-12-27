import { useId, useState, type ReactNode } from 'react'

import { codicon, Icon } from '../theme'

/** A titled section of a side pane: a disclosure (WAI-ARIA disclosure button), or a static heading
 *  when not collapsible. The body mounts on first open and then stays mounted while closed, so
 *  drafts inside it survive. Controlled when `open` is given. */
export function PaneSection({ title, task, count, actions, open: openProp, onOpenChange, defaultOpen = true, collapsible = true, children }: {
  title: ReactNode
  /** A review task: a mark before the title says whether it is done, `label` says it in words;
   *  null while that is not known yet */
  task?: { done: boolean; label: string } | null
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
    <section className="pane-section" data-task={task === undefined ? undefined : true}>
      <div className="pane-section-header">
        {task === undefined ? null : (
          <span className="task-mark" data-done={task?.done} role={task ? 'img' : undefined} aria-label={task?.label} title={task?.label}>
            {task ? <Icon spec={codicon(task.done ? 'pass-filled' : 'circle-large-outline')} /> : null}
          </span>
        )}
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
