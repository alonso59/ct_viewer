import { Suspense, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { useLayout } from '../state'
import { Icon, codicon } from '../theme'
import { registry, type InspectorSectionContribution } from './registry'
import { Sash } from './Sash'
import { useWorkbench } from './workbenchStore'

/** The sections for the active editor: a case tab gets its review, layers, window and info */
const sectionsFor = (type: string | undefined): InspectorSectionContribution[] =>
  registry.inspectorSections.filter((s) => registry.allowed(s) && (!s.editors || (type !== undefined && s.editors.includes(type))))

export function Inspector() {
  const { t } = useTranslation()
  const visible = useLayout((s) => s.inspectorVisible)
  const width = useLayout((s) => s.inspectorWidth)
  const collapsed = useLayout((s) => s.inspectorCollapsed)
  const start = useRef(width)
  const sections = sectionsFor(useWorkbench((s) => s.active?.type))
  if (!visible || !sections.length) return null // nothing for this tab
  return (
    <>
      <Sash
        direction="v"
        label={t('shell.resizeInspector')}
        value={width}
        min={240}
        max={560}
        onStart={() => (start.current = width)}
        onDrag={(d) => useLayout.setState({ inspectorWidth: Math.min(560, Math.max(240, start.current - d)) })}
        onEnd={() => useLayout.getState().persist()}
        onReset={() => useLayout.getState().resetSize('inspectorWidth')}
      />
      <aside className="inspector" style={{ width }} aria-label={t('shell.inspector')}>
        {sections.map(({ id, title, component: C }) => {
          const open = !collapsed.includes(id)
          return (
            <section key={id} className="inspector-section">
              <button type="button" className="section-title inspector-heading" aria-expanded={open} aria-controls={`inspector-${id}`} onClick={() => useLayout.getState().set({ inspectorCollapsed: open ? [...collapsed, id] : collapsed.filter((section) => section !== id) })}>
                <Icon spec={codicon(open ? 'chevron-down' : 'chevron-right')} />{t(title)}
              </button>
              <div id={`inspector-${id}`} className="inspector-body" hidden={!open}>
                <Suspense fallback={null}>
                  <C />
                </Suspense>
              </div>
            </section>
          )
        })}
      </aside>
    </>
  )
}
