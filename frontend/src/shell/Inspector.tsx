import { Activity, memo, Suspense, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorBoundary, Skeleton, Tooltip } from '../lib'
import { inspectorShown, PANE_LIMITS, sidePaneMax, useLayout } from '../state'
import { Icon } from '../theme'
import { useKeptScroll } from './keptScroll'
import { registry, type InspectorSectionContribution } from './registry'
import { Sash } from './Sash'
import { tablistKey } from './tablistKeys'
import { useWorkbench } from './workbenchStore'

/** The sections for the active editor: a case tab gets its review, layers, window and info */
export const sectionsFor = (type: string | undefined): InspectorSectionContribution[] =>
  registry.inspectorSections.filter((s) => registry.allowed(s) && (!s.editors || (type !== undefined && s.editors.includes(type))))

/** A section's body. Once mounted it stays mounted, hidden, so its drafts and scroll positions survive;
 *  hidden, its effects pause and a resize of the pane does not render it */
const SectionPanel = memo(function SectionPanel({ section: { id, component: C }, selected, shown }: { section: InspectorSectionContribution; selected: boolean; shown: boolean }) {
  const onScrollCapture = useKeptScroll(shown)
  return (
    <div
      role="tabpanel"
      id={`inspector-${id}`}
      aria-labelledby={`inspector-tab-${id}`}
      className="inspector-body"
      tabIndex={0}
      hidden={!selected}
      onScrollCapture={onScrollCapture}
    >
      <ErrorBoundary>
        <Activity mode={shown ? 'visible' : 'hidden'}>
          <Suspense fallback={<Skeleton variant="lines" />}>
            <C />
          </Suspense>
        </Activity>
      </ErrorBoundary>
    </div>
  )
})

export function Inspector() {
  const { t } = useTranslation()
  const open = useLayout(inspectorShown)
  const width = useLayout((s) => s.inspectorWidth)
  const max = useLayout((s) => sidePaneMax(s, 'inspectorWidth'))
  const type = useWorkbench((s) => s.active?.type)
  const stored = useLayout((s) => s.inspectorActive[type ?? ''])
  const sections = sectionsFor(type)
  const active = sections.find((s) => s.id === stored) ?? sections[0]
  const [mounted, setMounted] = useState<string[]>([])
  if (active && open && !mounted.includes(active.id)) setMounted([...mounted, active.id])
  const kept = registry.inspectorSections.filter((s) => mounted.includes(s.id) && registry.allowed(s))
  const pane = useRef<HTMLDivElement>(null)
  // folding the pane (toggle, sash, narrow window) hands the focus it held to the selected tab, not to the page
  useLayoutEffect(() => {
    if (!open && active && pane.current?.contains(document.activeElement)) document.getElementById(`inspector-tab-${active.id}`)?.focus()
  }, [open, active])
  return (
    <>
      {open && active ? (
        <Sash
          direction="v"
          label={t('shell.resizeInspector')}
          value={width}
          min={PANE_LIMITS.inspectorWidth.min}
          max={max}
          grow={-1}
          onResize={(px) => useLayout.getState().setSize('inspectorWidth', px)}
          onCommit={() => useLayout.getState().persist()}
          onReset={() => useLayout.getState().resetSize('inspectorWidth')}
          onCollapse={() => useLayout.getState().set({ inspectorVisible: false })}
        />
      ) : null}
      {/* stays in the tree when no section applies, so the mounted sections keep their state */}
      <aside className="inspector" aria-label={t('shell.inspector')} data-state={open ? 'open' : 'rail'} hidden={!active}>
        <div ref={pane} className="inspector-pane" style={{ width }} hidden={!open}>
          <div className="inspector-header">{active ? <h2 className="pane-title">{t(active.title)}</h2> : null}</div>
          {kept.map((s) => {
            const selected = s.id === active?.id
            return <SectionPanel key={s.id} section={s} selected={selected} shown={selected && open} />
          })}
        </div>
        <div
          role="tablist"
          aria-orientation="vertical"
          aria-label={t('shell.inspectorSections')}
          className="inspector-rail"
          onKeyDown={(e) => {
            const next = tablistKey(e, sections.map((s) => s.id), active?.id, true)
            if (!next) return
            e.preventDefault()
            // moving along the rail-only strip is not a request to open it
            useLayout.getState().selectInspectorSection(next)
            document.getElementById(`inspector-tab-${next}`)?.focus()
          }}
        >
          {sections.map((s) => {
            const selected = s.id === active?.id
            return (
              <Tooltip key={s.id} label={t(s.title)} side="left">
                <button
                  type="button"
                  role="tab"
                  id={`inspector-tab-${s.id}`}
                  className="activitybar-item"
                  aria-controls={mounted.includes(s.id) ? `inspector-${s.id}` : undefined}
                  aria-selected={selected}
                  aria-expanded={selected ? open : undefined}
                  aria-label={t(s.title)}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => {
                    // the open section's tab folds the Inspector to its rail, like the activity bar
                    if (open && selected) useLayout.getState().set({ inspectorVisible: false })
                    else useLayout.getState().showInspectorSection(s.id)
                  }}
                >
                  <Icon spec={s.icon} />
                </button>
              </Tooltip>
            )
          })}
        </div>
      </aside>
    </>
  )
}
