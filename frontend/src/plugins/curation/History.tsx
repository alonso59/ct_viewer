import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useEvents, useProject } from '../../api'
import { ItemName, PaneSection, ProblemCard, RadioSeg, Skeleton, StatusBadge, fmtAgo, fmtDate } from '../../lib'
import { useWorkbench } from '../../shell'
import { useViewerSync } from '../../state'
import { actorOf, targetName } from './model'
import '../../i18n/lazy'
import './curation.css'

export function HistoryList({ dense, commentsOnly, limit }: { dense?: boolean; commentsOnly?: boolean; limit?: number }) {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const iid = useViewerSync((s) => s.activeItemId)
  const cid = useViewerSync((s) => s.activeCaseId)
  // until the editor area has restored its tabs, a case may still become active
  const restoring = useWorkbench((s) => !s.dock)
  const [scope, setScope] = useState<'item' | 'case'>('case')
  // the whole list is shown for one case: the next case starts clipped again
  const [allFor, setAllFor] = useState<string | null>(null)
  const all = allFor === cid
  const f = scope === 'item' && iid ? { item_id: iid } : cid ? { case_id: cid } : {}
  const { data, isLoading, isError, error, refetch } = useEvents(cid ? pid : '', f)
  // Comments are what people and agents wrote; imports and scripts stay in History
  const entries = commentsOnly ? data?.filter((e) => e.comment.trim() && actorOf(e) !== 'system') : data
  const clipped = limit !== undefined && (entries?.length ?? 0) > limit
  const labels = useProject(pid).data?.label_map ?? []
  if (!cid) return restoring ? <Skeleton /> : <div className="empty">{t('history.noActive')}</div>
  return (
    <div className="history" data-dense={dense || undefined}>
      {!commentsOnly ? (
        <div className="history-bar">
          {/* without an open item only the case can be shown */}
          <RadioSeg
            label={t('history.scope')}
            value={iid ? scope : 'case'}
            options={[{ value: 'case', label: t('history.case', { id: cid }) }, { value: 'item', label: t('history.item'), disabled: !iid }]}
            onChange={setScope}
          />
        </div>
      ) : null}
      {isLoading ? <Skeleton /> : null}
      {isError ? <ProblemCard error={error} onRetry={() => void refetch()} /> : null}
      {entries?.length === 0 ? <div className="empty">{t(commentsOnly ? 'history.noComments' : 'history.empty')}</div> : null}
      <ol className="history-list" aria-label={t('history.list')}>
        {(clipped && !all ? entries?.slice(0, limit) : entries)?.map((e) => actorOf(e) === 'system' ? (
          <li key={e.event_id} className="history-system">
            {/* one line; the details open on demand */}
            <PaneSection
              defaultOpen={false}
              title={
                <span className="row-1">
                  <span className="badge">{t('history.actor.system')}</span>
                  <StatusBadge status={e.status} compact />
                  <span className="truncate" title={targetName(e.target, labels, t, e.scan_idx)}>{targetName(e.target, labels, t, e.scan_idx)}</span>
                  {e.source === 'v2_import' ? <span>{t('history.v2Import')}</span> : null}
                </span>
              }
              actions={<span className="muted" title={fmtDate(e.at)}>{fmtAgo(e.at)}</span>}
            >
              <div className="pane-content">
                {e.comment ? <div className="comment-text">{e.comment}</div> : null}
                {e.item_id ? <ItemName id={e.item_id} pid={pid} className="muted" /> : null}
              </div>
            </PaneSection>
          </li>
        ) : (
          <li key={e.event_id} className="history-row">
            <div className="row-1 wrap">
              <StatusBadge status={e.status} />
              <span className="muted" title={e.target}>{targetName(e.target, labels, t, e.scan_idx)}</span>
              {e.item_id ? <ItemName id={e.item_id} pid={pid} className="muted" /> : null}
              {e.priority !== 'medium' ? <span className="badge" data-tone={e.priority === 'high' ? 'error' : undefined}>{t(`priority.${e.priority}`)}</span> : null}
              {actorOf(e) === 'agent' ? <span className="badge" data-tone="accent">{t('history.actor.agent')}</span> : null}
              <span className="muted ml-auto" title={fmtDate(e.at)}>
                {t('curation.byAt', { reviewer: e.reviewer, ago: fmtAgo(e.at) })}
              </span>
            </div>
            {e.comment ? <div className="comment-text">{e.comment}</div> : null}
            {e.proposed_side ? <div className="muted">{t('history.proposedSide', { side: e.proposed_side })}</div> : null}
            {e.context.viewer ? <div className="muted mono">{t('history.viewer', { axis: e.context.viewer.axis, slice: e.context.viewer.slice })}</div> : null}
            {e.add_to_queue ? <div className="muted">{t('history.queued')}</div> : null}
          </li>
        ))}
      </ol>
      {clipped ? (
        <button type="button" className="link history-more" aria-expanded={all} onClick={() => setAllFor(all ? null : cid)}>
          {all ? t('history.showFewer') : t('history.showAll', { count: entries?.length })}
        </button>
      ) : null}
    </div>
  )
}

export const HistoryView = () => <HistoryList />
export const HistoryPanel = () => <HistoryList dense />
