import { Suspense, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { useLayout } from '../state'
import { registry } from './registry'
import { Sash } from './Sash'

export function SideBar() {
  const { t } = useTranslation()
  const visible = useLayout((s) => s.sidebarVisible)
  const width = useLayout((s) => s.sidebarWidth)
  const activeView = useLayout((s) => s.activeView)
  const start = useRef(width)
  const views = registry.views.filter((v) => registry.allowed(v))
  const view = views.find((v) => v.id === activeView) ?? views[0]
  if (!visible || !view) return null
  const { component: View, actions: Actions } = view
  const siblings = view.group ? views.filter((v) => v.group === view.group) : []
  return (
    <>
      <aside className="sidebar" style={{ width }} aria-label={t(view.title)}>
        <div className="sidebar-header">
          {siblings.length > 1 ? (
            <div className="sidebar-tabs" role="tablist" aria-label={t('shell.viewTabs')}>
              {siblings.map((v) => (
                <button key={v.id} type="button" role="tab" className="pill-tab" aria-selected={v.id === view.id} onClick={() => useLayout.getState().set({ activeView: v.id })}>
                  {t(v.title)}
                </button>
              ))}
            </div>
          ) : (
            <span>{t(view.title)}</span>
          )}
          <div className="sidebar-header-actions">{Actions ? <Suspense fallback={null}><Actions /></Suspense> : null}</div>
        </div>
        {/* views and their actions may load on first show, each without blanking the other */}
        <div className="sidebar-body">
          <Suspense fallback={null}>
            <View />
          </Suspense>
        </div>
      </aside>
      <Sash
        direction="v"
        label={t('shell.resizeSidebar')}
        value={width}
        min={200}
        max={640}
        onStart={() => (start.current = width)}
        onDrag={(d) => useLayout.setState({ sidebarWidth: Math.min(640, Math.max(200, start.current + d)) })}
        onEnd={() => useLayout.getState().persist()}
        onReset={() => useLayout.getState().resetSize('sidebarWidth')}
      />
    </>
  )
}
