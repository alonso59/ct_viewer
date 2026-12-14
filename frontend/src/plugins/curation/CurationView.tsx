import { useTranslation } from 'react-i18next'

import { useCases, useQueue } from '../../api'
import { Progress } from '../../lib'
import { openEditor, useWorkbench } from '../../shell'
import { useLayout } from '../../state'
import { Icon, codicon } from '../../theme'
import { AssignmentsBlock } from './Observers'
import '../../i18n/lazy'

export function CurationView() {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const cases = useCases(pid).data ?? []
  const queue = useQueue(pid).data ?? []
  const reviewed = cases.filter((c) => c.review_state === 'reviewed').length
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, padding: '0 12px 12px' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ display: 'flex', fontSize: 'var(--fs-panel)' }}>
          <span>{t('curation.progress')}</span>
          <span className="muted num" style={{ marginLeft: 'auto' }}>{t('curation.progressCount', { done: reviewed, total: cases.length })}</span>
        </div>
        <Progress value={reviewed} total={cases.length} label={t('progress.reviewed')} />
      </div>
      {/* the decision form is in the Inspector next to the case; this brings it into view */}
      <button
        type="button"
        className="btn btn-sm"
        onClick={() => useLayout.getState().set({ inspectorVisible: true, inspectorCollapsed: useLayout.getState().inspectorCollapsed.filter((id) => id !== 'curation.form') })}
      >
        <Icon spec={codicon('layout-sidebar-right')} />
        {t('curation.showForm')}
      </button>
      <AssignmentsBlock pid={pid} />
      <button type="button" className="btn btn-sm" onClick={() => openEditor('queue', {})}>
        <Icon spec={codicon('checklist')} />
        {t('curation.openQueue')}
        <span className="count" style={{ marginLeft: 'auto' }}>{queue.length}</span>
      </button>
    </div>
  )
}
