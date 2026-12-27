import { useTranslation } from 'react-i18next'

import { toolbarKeyDown } from '../../lib'
import { bindingOf, formatChord, registry, runCommand, useWorkbench } from '../../shell'
import { navPosition, useNavContext } from '../../state'
import { Icon, codicon } from '../../theme'
import { useExplorerCases } from '../explorer'

function Step({ command, icon, disabled }: { command: string; icon: string; disabled: boolean }) {
  const { t } = useTranslation()
  const c = registry.commands.get(command)
  if (!c) return null
  return (
    <button type="button" className="icon-btn" aria-label={t(c.title)} title={`${t(c.title)} ${formatChord(bindingOf(c))}`} disabled={disabled} onClick={() => runCommand(command)}>
      <Icon spec={codicon(icon)} />
    </button>
  )
}

/** Previous / next case in the list the case came from ("Outliers 3/22", × leaves it), else in the
 *  Explorer's order; the case id opens the case search. The arrows stand together before the name, so
 *  they stay under the pointer while it changes width */
export function CaseNav({ caseId, itemId }: { caseId: string; itemId: string | null }) {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const nav = useNavContext()
  const cases = useExplorerCases(pid).visible
  const inList = navPosition(nav, caseId, itemId)
  const at = inList ?? cases?.findIndex((c) => c.case_id === caseId) ?? -1
  const total = inList === null ? (cases?.length ?? 0) : nav.entries.length
  const place = inList === null && at >= 0 ? { n: at + 1, total } : null
  const search = registry.commands.get('workbench.quickOpen')
  const title = [place && t('nav.casePlace', place), search && `${t(search.title)} ${formatChord(bindingOf(search))}`].filter(Boolean).join(' · ')
  return (
    <div className="switcher" role="toolbar" aria-label={t('nav.case')} onKeyDown={toolbarKeyDown}>
      <Step command="explorer.prevCase" icon="chevron-left" disabled={at <= 0} />
      <Step command="explorer.nextCase" icon="chevron-right" disabled={at + 1 >= total} />
      <button type="button" className="header-select" title={title} onClick={() => runCommand('workbench.quickOpen')}>
        <span className="mono case-id">{caseId}</span>{' '}
        {place ? <span className="muted">{t('nav.place', place)}</span> : null}
      </button>
      {inList !== null ? (
        <span className="badge nav-context" data-tone="accent" role="group" aria-label={t('nav.context', { list: nav.label })}>
          <span className="truncate" title={nav.label ?? undefined}>{nav.label}</span>{' '}
          <span className="nav-place">{t('nav.place', { n: at + 1, total })}</span>
          <button type="button" className="icon-btn" aria-label={t('nav.clear')} title={t('nav.clear')} onClick={() => nav.clear()}>
            <Icon spec={codicon('close')} />
          </button>
        </span>
      ) : null}
    </div>
  )
}
