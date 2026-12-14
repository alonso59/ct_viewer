import { useTranslation } from 'react-i18next'

import { Tooltip } from '../lib'
import { useLayout } from '../state'
import { Icon } from '../theme'
import { registry, type ActivityEntry, type ViewContribution } from './registry'

const badgeOf = (views: ViewContribution[]) => views.reduce((sum, v) => sum + (v.useBadge?.() ?? 0), 0) || null

function Item({ entry }: { entry: ActivityEntry }) {
  const { t } = useTranslation()
  const views = entry.kind === 'view' ? [entry.view] : entry.views
  const { title, icon } = entry.kind === 'view' ? entry.view : entry.group
  const shown = useLayout((s) => views.find((v) => v.id === s.activeView))
  const current = useLayout((s) => s.sidebarVisible) && !!shown
  const badge = badgeOf(views)
  return (
    <Tooltip label={t(title)} side="right">
      <button
        type="button"
        className="activitybar-item"
        aria-label={t(title)}
        aria-current={current}
        onClick={() => useLayout.getState().showView(shown ? shown.id : views[0]!.id)}
      >
        <Icon spec={icon} />
        {badge ? <span className="activitybar-badge">{badge}</span> : null}
      </button>
    </Tooltip>
  )
}

// Hooks inside items need a stable list; views register once at bootstrap.
export function ActivityBar() {
  const { t } = useTranslation()
  const key = (e: ActivityEntry) => (e.kind === 'view' ? e.view.id : `group:${e.group.id}`)
  return (
    <nav className="activitybar" aria-label={t('shell.activityBar')}>
      {registry.activityEntries('top').map((e) => (
        <Item key={key(e)} entry={e} />
      ))}
      <div className="activitybar-spacer" />
      {registry.activityEntries('bottom').map((e) => (
        <Item key={key(e)} entry={e} />
      ))}
    </nav>
  )
}
