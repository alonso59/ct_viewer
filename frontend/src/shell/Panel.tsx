import { Suspense, useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { IconButton, Skeleton } from '../lib'
import { PANE_LIMITS, panelAutoHeight, panelMaxHeight, useLayout } from '../state'
import { codicon } from '../theme'
import { registry, type PanelTabContribution } from './registry'
import { Sash } from './Sash'
import { tablistKey } from './tablistKeys'

function Tab({ p, selected, onSelect }: { p: PanelTabContribution; selected: boolean; onSelect: () => void }) {
  const { t } = useTranslation()
  const badge = p.useBadge?.() ?? null
  return (
    <button type="button" role="tab" id={`panel-tab-${p.id}`} aria-controls="panel-body" tabIndex={selected ? 0 : -1} className="panel-tab pill-tab" aria-selected={selected} onClick={onSelect}>
      {t(p.title)}
      {badge ? <span className="count">{badge}</span> : null}
    </button>
  )
}

/** Every panel tab with a `useHasContent` hook reports to the layout whether it has
 *  content for the active item; a content-first editor (a case tab) opens the panel only then */
export function PanelContentWatch() {
  return (
    <>
      {registry.panelTabs.filter((p) => p.useHasContent).map((p) => <ContentProbe key={p.id} p={p} />)}
    </>
  )
}

function ContentProbe({ p }: { p: PanelTabContribution }) {
  const has = p.useHasContent?.() ?? false
  useEffect(() => {
    useLayout.getState().setPanelContent(p.id, has)
  }, [p.id, has])
  return null
}

/** Bottom panel (VS Code): Measurements · Problems · History · Output · Jobs */
export function Panel() {
  const { t } = useTranslation()
  const visible = useLayout((s) => s.panelVisible)
  const viewportHeight = useLayout((s) => s.viewport.height)
  const max = panelMaxHeight(viewportHeight)
  const height = Math.min(useLayout((s) => s.panelHeight) ?? panelAutoHeight(viewportHeight), max)
  const activePanelTab = useLayout((s) => s.activePanelTab)
  if (!visible) return null
  const { set, showPanelTab, setSize, persist, resetSize } = useLayout.getState()
  const tabs = registry.panelTabs.filter((p) => registry.allowed(p))
  const active = tabs.find((p) => p.id === activePanelTab) ?? tabs[0]
  const Body = active?.component
  const maxed = height > viewportHeight * 0.6
  return (
    <>
      <Sash
        direction="h"
        label={t('shell.resizePanel')}
        value={height}
        min={PANE_LIMITS.panelHeight.min}
        max={max}
        grow={-1}
        onResize={(px) => setSize('panelHeight', px)}
        onCommit={persist}
        onReset={() => resetSize('panelHeight')}
      />
      <section className="panel" style={{ height }} aria-label={t('shell.panel')}>
        <div className="panel-tabs">
          {/* the tablist holds only tabs; the panel's own buttons sit beside it */}
          <div
            className="panel-tablist"
            role="tablist"
            aria-label={t('shell.panel')}
            onKeyDown={(e) => {
              // one Tab stop on the selected tab; the arrows select the next one
              const next = tablistKey(e, tabs.map((p) => p.id), active?.id)
              if (!next) return
              e.preventDefault()
              showPanelTab(next)
              document.getElementById(`panel-tab-${next}`)?.focus()
            }}
          >
            {tabs.map((p) => (
              <Tab key={p.id} p={p} selected={p.id === active?.id} onSelect={() => showPanelTab(p.id)} />
            ))}
          </div>
          <div className="panel-actions">
            <IconButton
              icon={codicon(maxed ? 'chevron-down' : 'chevron-up')}
              label={t(maxed ? 'shell.restorePanel' : 'shell.maximizePanel')}
              onClick={() => set({ panelHeight: maxed ? null : max })}
            />
            <IconButton icon={codicon('close')} label={t('shell.closePanel')} onClick={() => set({ panelVisible: false })} />
          </div>
        </div>
        {/* focusable, so the keyboard can scroll a tab with nothing focusable in it */}
        <div className="panel-body" id="panel-body" role="tabpanel" tabIndex={0} aria-labelledby={active ? `panel-tab-${active.id}` : undefined}>{Body ? <Suspense fallback={<Skeleton />}><Body /></Suspense> : null}</div>
      </section>
    </>
  )
}
