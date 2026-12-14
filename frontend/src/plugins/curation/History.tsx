import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useEvents, useProject } from '../../api'
import { ItemName, ProblemCard, StatusBadge, fmtAgo, fmtDate } from '../../lib'
import { useWorkbench } from '../../shell'
import { useViewerSync } from '../../state'
import { actorOf, targetName } from './model'
import '../../i18n/lazy'

export function HistoryList({ dense, commentsOnly }: { dense?: boolean; commentsOnly?: boolean }) {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const iid = useViewerSync((s) => s.activeItemId)
  const cid = useViewerSync((s) => s.activeCaseId)
  const [scope, setScope] = useState<'item' | 'case'>('case')
  const f = scope === 'item' && iid ? { item_id: iid } : cid ? { case_id: cid } : {}
  const { data, isLoading, isError, error, refetch } = useEvents(cid ? pid : '', f)
  // Comments are what people and agents wrote; imports and scripts stay in History
  const entries = commentsOnly ? data?.filter((e) => e.comment.trim() && actorOf(e) !== 'system') : data
  const labels = useProject(pid).data?.label_map ?? []
  if (!cid) return <div className="empty">{t('history.noActive')}</div>
  return (
    <div style={{ display: 'flex', flexDirection: 'column', fontSize: 'var(--fs-panel)' }}>
      {!commentsOnly ? <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: dense ? '4px 8px' : '0 12px 8px' }}>
        <div className="seg" role="group" aria-label={t('history.scope')}>
          <button type="button" aria-pressed={scope === 'case'} onClick={() => setScope('case')}>{t('history.case', { id: cid })}</button>
          <button type="button" aria-pressed={scope === 'item'} disabled={!iid} onClick={() => setScope('item')}>{t('history.item')}</button>
        </div>
      </div> : null}
      {isLoading ? <div className="empty">{t('common.loading')}</div> : null}
      {isError ? <ProblemCard error={error} onRetry={() => void refetch()} /> : null}
      {entries?.length === 0 ? <div className="empty">{t(commentsOnly ? 'history.noComments' : 'history.empty')}</div> : null}
      <ol style={{ listStyle: 'none', margin: 0, padding: 0 }} aria-label={t('history.list')}>
        {entries?.map((e) => actorOf(e) === 'system' ? (
          <li key={e.event_id} className="history-system" style={{ padding: '2px 12px', borderBottom: '1px solid var(--border-muted)' }}>
            {/* one line; the details open on demand */}
            <details>
              <summary className="muted" style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="badge">{t('history.actor.system')}</span>
                <StatusBadge status={e.status} compact />
                <span>{targetName(e.target, labels, t, e.scan_idx)}</span>
                {e.source === 'v2_import' ? <span>{t('history.v2Import')}</span> : null}
                <span className="ml-auto" title={fmtDate(e.at)}>{fmtAgo(e.at)}</span>
              </summary>
              {e.comment ? <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{e.comment}</div> : null}
              {e.item_id ? <ItemName id={e.item_id} pid={pid} className="muted" /> : null}
            </details>
          </li>
        ) : (
          <li key={e.event_id} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '6px 12px', borderBottom: '1px solid var(--border-muted)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <StatusBadge status={e.status} />
              <span className="muted" title={e.target}>{targetName(e.target, labels, t, e.scan_idx)}</span>
              {e.item_id ? <ItemName id={e.item_id} pid={pid} className="muted" /> : null}
              {e.priority !== 'medium' ? <span className="badge" data-tone={e.priority === 'high' ? 'error' : undefined}>{t(`priority.${e.priority}`)}</span> : null}
              {actorOf(e) === 'agent' ? <span className="badge" data-tone="accent">{t('history.actor.agent')}</span> : null}
              <span className="muted ml-auto" title={fmtDate(e.at)}>
                {t('curation.byAt', { reviewer: e.reviewer, ago: fmtAgo(e.at) })}
              </span>
            </div>
            {e.comment ? <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{e.comment}</div> : null}
            {e.proposed_side ? <div className="muted">{t('history.proposedSide', { side: e.proposed_side })}</div> : null}
            {e.context.viewer ? <div className="muted mono">{t('history.viewer', { axis: e.context.viewer.axis, slice: e.context.viewer.slice })}</div> : null}
            {e.add_to_queue ? <div className="muted">{t('history.queued')}</div> : null}
          </li>
        ))}
      </ol>
    </div>
  )
}

export const HistoryView = () => <HistoryList />
export const HistoryPanel = () => <HistoryList dense />
