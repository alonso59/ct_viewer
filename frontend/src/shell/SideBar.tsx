import { Activity, memo, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '../lib'
import { PANE_LIMITS, sidebarShown, sidePaneMax, useLayout } from '../state'
import { useKeptScroll } from './keptScroll'
import { EDITOR_REGION_ID } from './regions'
import { registry, type ViewContribution } from './registry'
import { Sash } from './Sash'
import { tablistKey } from './tablistKeys'

const tabId = (viewId: string) => `sidebar-tab-${viewId}`
const bodyId = (viewId: string) => `sidebar-body-${viewId}`

/** A view's body. Once mounted it stays mounted, hidden, so its filter text, drafts, open rows and scroll
 *  positions survive a switch to another view; hidden, its effects pause and a resize of the panes does
 *  not render it */
const ViewBody = memo(function ViewBody({ view: { id, component: View, scroll }, shown, tabs }: { view: ViewContribution; shown: boolean; tabs: boolean }) {
  const onScrollCapture = useKeptScroll(shown)
  return (
    <div
      className="sidebar-body"
      id={bodyId(id)}
      data-scroll={scroll}
      role={tabs ? 'tabpanel' : undefined}
      aria-labelledby={tabs ? tabId(id) : undefined}
      hidden={!shown}
      onScrollCapture={onScrollCapture}
    >
      <Activity mode={shown ? 'visible' : 'hidden'}>
        {/* views and their actions may load on first show, each without blanking the other */}
        <Suspense fallback={<Skeleton />}>
          <View />
        </Suspense>
      </Activity>
    </div>
  )
})

export function SideBar() {
  const { t } = useTranslation()
  const visible = useLayout(sidebarShown)
  const width = useLayout((s) => s.sidebarWidth)
  const max = useLayout((s) => sidePaneMax(s, 'sidebarWidth'))
  const activeView = useLayout((s) => s.activeView)
  const views = registry.views.filter((v) => registry.allowed(v))
  const view = views.find((v) => v.id === activeView) ?? views[0]
  // the activity-bar icon of a group reopens the view last shown in it
  const shownId = visible ? view?.id : undefined
  const group = view?.group
  useEffect(() => {
    if (group && shownId) useLayout.getState().rememberView(group, shownId)
  }, [group, shownId])
  const aside = useRef<HTMLElement>(null)
  // focus left in a body that a view switch or the hidden side bar hid goes to the shown view, else to the editor
  useLayoutEffect(() => {
    const focused = document.activeElement
    if (!aside.current?.contains(focused) || !focused?.closest('[hidden]')) return
    if (shownId) (document.getElementById(tabId(shownId)) ?? aside.current).focus()
    else document.getElementById(EDITOR_REGION_ID)?.focus()
  }, [shownId])
  const [mounted, setMounted] = useState<string[]>([])
  if (shownId && !mounted.includes(shownId)) setMounted([...mounted, shownId])
  // a view no longer allowed (plugin disabled, view-only) is dropped
  const kept = views.filter((v) => mounted.includes(v.id))
  if (!view) return null
  const { actions: Actions } = view
  const groupOf = (v: ViewContribution) => (v.group ? views.filter((o) => o.group === v.group) : [])
  const siblings = groupOf(view)
  const { set, setSize, persist, resetSize } = useLayout.getState()
  const tabs = siblings.length > 1
  return (
    <>
      {/* stays in the tree while hidden, so the mounted views keep their state */}
      <aside ref={aside} className="sidebar" tabIndex={-1} style={{ width }} aria-label={t(view.title)} hidden={!visible}>
        <div className="sidebar-header">
          {tabs ? (
            <div
              className="sidebar-tabs"
              role="tablist"
              aria-label={t('shell.viewTabs')}
              onKeyDown={(e) => {
                const next = tablistKey(e, siblings.map((v) => v.id), view.id)
                if (!next) return
                e.preventDefault()
                set({ activeView: next })
                document.getElementById(tabId(next))?.focus()
              }}
            >
              {siblings.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  role="tab"
                  id={tabId(v.id)}
                  aria-controls={mounted.includes(v.id) ? bodyId(v.id) : undefined}
                  tabIndex={v.id === view.id ? 0 : -1}
                  className="pill-tab"
                  aria-selected={v.id === view.id}
                  onClick={() => set({ activeView: v.id })}
                >
                  {t(v.title)}
                </button>
              ))}
            </div>
          ) : (
            <h2 className="pane-title">{t(view.title)}</h2>
          )}
          <div className="sidebar-header-actions">{visible && Actions ? <Suspense fallback={null}><Actions /></Suspense> : null}</div>
        </div>
        {kept.map((v) => (
          <ViewBody key={v.id} view={v} shown={v.id === shownId} tabs={groupOf(v).length > 1} />
        ))}
      </aside>
      {visible ? (
        <Sash
          direction="v"
          label={t('shell.resizeSidebar')}
          value={width}
          min={PANE_LIMITS.sidebarWidth.min}
          max={max}
          grow={1}
          onResize={(px) => setSize('sidebarWidth', px)}
          onCommit={persist}
          onReset={() => resetSize('sidebarWidth')}
          onCollapse={() => set({ sidebarVisible: false })}
        />
      ) : null}
    </>
  )
}
