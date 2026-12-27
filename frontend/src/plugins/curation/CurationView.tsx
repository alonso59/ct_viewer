import { useTranslation } from 'react-i18next'

import { useCases, useQueue } from '../../api'
import { Progress, Skeleton } from '../../lib'
import { openEditor, useWorkbench } from '../../shell'
import { useLayout } from '../../state'
import { Icon, codicon, ct } from '../../theme'
import { AssignmentsBlock } from './Observers'
import '../../i18n/lazy'
import './curation.css'

export function CurationView() {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const casesQuery = useCases(pid)
  const cases = casesQuery.data ?? []
  const queue = useQueue(pid).data
  const reviewed = cases.filter((c) => c.review_state === 'reviewed').length
  return (
    <div className="pane-content curation-view">
      {casesQuery.isLoading ? (
        <Skeleton variant="lines" count={2} />
      ) : (
        <div className="curation-tight">
          <div className="row wrap panel-size">
            <span>{t('curation.progress')}</span>
            <span className="muted num ml-auto">{t('curation.progressCount', { done: reviewed, total: cases.length })}</span>
          </div>
          <Progress value={reviewed} total={cases.length} label={t('progress.reviewed')} />
        </div>
      )}
      {/* the decision form is in the Inspector next to the case; this brings it into view */}
      <button
        type="button"
        className="btn btn-sm"
        onClick={() => useLayout.getState().showInspectorSection('curation.form')}
      >
        <Icon spec={codicon('layout-sidebar-right')} />
        {t('curation.showForm')}
      </button>
      <AssignmentsBlock pid={pid} />
      <button type="button" className="btn btn-sm" onClick={() => openEditor('queue', {})}>
        <Icon spec={ct('review')} />
        {t('curation.openQueue')}
        {queue ? <span className="count ml-auto">{queue.length}</span> : null}
      </button>
    </div>
  )
}
