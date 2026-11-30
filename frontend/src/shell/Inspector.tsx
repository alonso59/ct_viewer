import { useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { useLayout } from '../state'
import { Icon, codicon } from '../theme'
import { registry, type InspectorSectionContribution } from './registry'
import { Sash } from './Sash'
import { useWorkbench } from './workbenchStore'

/** The sections for the active editor: a case tab gets its review, layers, window and info */
export const sectionsFor = (type: string | undefined): InspectorSectionContribution[] =>
  registry.inspectorSections.filter((s) => registry.allowed(s) && (!s.editors || (type !== undefined && s.editors.includes(type))))

export function Inspector() {
  const { t } = useTranslation()
  const layout = useLayout()
  const start = useRef(layout.inspectorWidth)
  const sections = sectionsFor(useWorkbench((s) => s.active?.type))
  if (!layout.inspectorVisible || !sections.length) return null // nothing for this tab
  return (
    <>
      <Sash
        direction="v"
        label={t('shell.resizeInspector')}
        value={layout.inspectorWidth}
        min={240}
        max={560}
        onStart={() => (start.current = layout.inspectorWidth)}
        onDrag={(d) => layout.set({ inspectorWidth: Math.min(560, Math.max(240, start.current - d)) })}
        onReset={() => layout.resetSize('inspectorWidth')}
      />
      <aside className="inspector" style={{ width: layout.inspectorWidth }} aria-label={t('shell.inspector')}>
        {sections.map(({ id, title, component: C }) => {
          const open = !layout.inspectorCollapsed.includes(id)
          return (
            <section key={id} className="inspector-section">
              <button type="button" className="section-title inspector-heading" aria-expanded={open} aria-controls={`inspector-${id}`} onClick={() => layout.set({ inspectorCollapsed: open ? [...layout.inspectorCollapsed, id] : layout.inspectorCollapsed.filter((section) => section !== id) })}>
                <Icon spec={codicon(open ? 'chevron-down' : 'chevron-right')} />{t(title)}
              </button>
              <div id={`inspector-${id}`} className="inspector-body" hidden={!open}>
                <C />
              </div>
            </section>
          )
        })}
      </aside>
    </>
  )
}
