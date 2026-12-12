import { useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { useLayout } from '../state'
import { Icon, codicon } from '../theme'
import { registry } from './registry'
import { Sash } from './Sash'

export function SideBar() {
  const { t } = useTranslation()
  const visible = useLayout((s) => s.sidebarVisible)
  const width = useLayout((s) => s.sidebarWidth)
  const activeView = useLayout((s) => s.activeView)
  const imageSectionOpen = useLayout((s) => s.imageSectionOpen)
  const start = useRef(width)
  const views = registry.views.filter((v) => registry.allowed(v))
  const view = views.find((v) => v.id === activeView) ?? views[0]
  if (!visible || !view) return null
  const { component: View, actions: Actions } = view
  return (
    <>
      <aside className="sidebar" style={{ width }} aria-label={t(view.title)}>
        <div className="sidebar-header">
          <span>{t(view.title)}</span>
          <div className="sidebar-header-actions">{Actions ? <Actions /> : null}</div>
        </div>
        <div className="sidebar-body">
          <View />
        </div>
        {!view.hideImageSection && registry.imageSection.length > 0 ? (
          <section className="sidebar-section" aria-label={t('view.image')}>
            <button
              type="button"
              className="sidebar-section-toggle"
              aria-expanded={imageSectionOpen}
              onClick={() => useLayout.getState().toggle('imageSectionOpen')}
            >
              <Icon spec={codicon(imageSectionOpen ? 'chevron-down' : 'chevron-right')} />
              {t('view.image')}
            </button>
            {imageSectionOpen
              ? registry.imageSection.map(({ id, component: C }) => <C key={id} />)
              : null}
          </section>
        ) : null}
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
