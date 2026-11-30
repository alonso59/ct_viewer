import { useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { useLayout } from '../state'
import { registry } from './registry'
import { Sash } from './Sash'

export function SideBar() {
  const { t } = useTranslation()
  const layout = useLayout()
  const start = useRef(layout.sidebarWidth)
  const views = registry.views.filter((v) => registry.allowed(v))
  const view = views.find((v) => v.id === layout.activeView) ?? views[0]
  if (!layout.sidebarVisible || !view) return null
  const { component: View, actions: Actions } = view
  const siblings = view.group ? views.filter((v) => v.group === view.group) : []
  return (
    <>
      <aside className="sidebar" style={{ width: layout.sidebarWidth }} aria-label={t(view.title)}>
        <div className="sidebar-header">
          {siblings.length > 1 ? (
            <div className="sidebar-tabs" role="tablist" aria-label={t('shell.viewTabs')}>
              {siblings.map((v) => (
                <button key={v.id} type="button" role="tab" aria-selected={v.id === view.id} onClick={() => layout.set({ activeView: v.id })}>
                  {t(v.title)}
                </button>
              ))}
            </div>
          ) : (
            <span>{t(view.title)}</span>
          )}
          <div className="sidebar-header-actions">{Actions ? <Actions /> : null}</div>
        </div>
        <div className="sidebar-body">
          <View />
        </div>
      </aside>
      <Sash
        direction="v"
        label={t('shell.resizeSidebar')}
        value={layout.sidebarWidth}
        min={200}
        max={640}
        onStart={() => (start.current = layout.sidebarWidth)}
        onDrag={(d) => layout.set({ sidebarWidth: Math.min(640, Math.max(200, start.current + d)) })}
        onReset={() => layout.resetSize('sidebarWidth')}
      />
    </>
  )
}
