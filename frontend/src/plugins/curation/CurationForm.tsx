import * as Menu from '@radix-ui/react-dropdown-menu'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useCurationBinding, useCurationState, useItem, useProject, useSegmentations, type CurationStatus, type Priority } from '../../api'
import { ItemName, ProblemCard, StatusBadge, StatusIcon, fmtAgo } from '../../lib'
import { bindingOf, formatChord, registry, useWorkbench } from '../../shell'
import { useViewerSync } from '../../state'
import { Icon, codicon } from '../../theme'
import { dropHeld, keepHeld, submitDecision, useConflict, useDraft } from './decision'
import { decisionsFor, targetName, targetsFor } from './model'
import { HistoryList } from './History'
import '../../i18n/lazy'

const QUICK: { status: CurationStatus; cmd: string; tone: string }[] = [
  { status: 'accepted', cmd: 'curation.accept', tone: 'ok' },
  { status: 'needs_minor_correction', cmd: 'curation.minor', tone: 'warn' },
  { status: 'needs_major_correction', cmd: 'curation.major', tone: 'error' },
  { status: 'rejected', cmd: 'curation.reject', tone: 'error' },
]
const MORE: CurationStatus[] = ['wrong_side_suspected', 'missing', 'cannot_assess', 'not_reviewed']

const chord = (id: string) => {
  const c = registry.commands.get(id)
  return c ? formatChord(bindingOf(c)) : ''
}

export function CurationForm() {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const iid = useViewerSync((s) => s.activeItemId)
  const cid = useViewerSync((s) => s.activeCaseId)
  const shownSeg = useViewerSync((s) => s.shownSeg)
  const sets = useSegmentations(pid).data
  const item = useItem(pid, iid).data
  const project = useProject(pid).data
  const labels = project?.label_map ?? []
  const stateQ = useCurationState(pid)
  const binding = useCurationBinding(pid)
  const d = useDraft()
  const [busy, setBusy] = useState(false)
  const held = useConflict((s) => s.held)
  if (!cid) return <div className="muted panel-size">{t('curation.noActive')}</div>

  const seg = shownSeg ?? project?.default_seg ?? 'imported'
  const segName = (id: string) => sets?.find((x) => x.seg_id === id)?.name || id
  const mine = decisionsFor(stateQ.data ?? [], iid, cid, seg)
  const go = async (s: CurationStatus) => {
    setBusy(true)
    try {
      await submitDecision(s)
    } finally {
      setBusy(false)
    }
  }
  const earlier = new Set((binding.data?.earlier_content ?? []).map((r) => r.event_id))
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 'var(--fs-panel)' }}>
      <div className="muted small">{iid ? <ItemName id={iid} phase={item?.phase.canonical} /> : cid}</div>
      {held ? (
        // someone else decided this target after the item was opened: nothing is written until the reviewer chooses
        <div className="error-card" role="alert">
          {t('curation.held', { reviewer: held.theirs.reviewer, status: t(`status.${held.theirs.status}`), ago: fmtAgo(held.theirs.at), mine: t(`status.${held.status}`) })}
          <div className="row mt-2">
            <button type="button" className="btn btn-sm" onClick={keepHeld}>{t('curation.keepMine')}</button>
            <button type="button" className="btn btn-sm" onClick={dropHeld}>{t('curation.useTheirs')}</button>
          </div>
        </div>
      ) : null}
      <label className="field">
        <span className="field-label">{t('curation.target.label')}</span>
        <select className="select input-sm" value={d.target} onChange={(e) => d.set({ target: e.target.value })}>
          {targetsFor(item, labels).map((target) => (
            <option key={target} value={target} disabled={target !== 'case' && !iid}>
              {targetName(target, labels, t)}
            </option>
          ))}
        </select>
      </label>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        {QUICK.map((q) => (
          <button key={q.status} type="button" className="btn btn-sm" disabled={busy} onClick={() => void go(q.status)} style={{ justifyContent: 'flex-start' }}>
            <StatusIcon status={q.status} />
            {t(`statusShort.${q.status}`)}
            <span className="kbd ml-auto">{chord(q.cmd)}</span>
          </button>
        ))}
      </div>
      <Menu.Root>
        <Menu.Trigger className="btn btn-sm" disabled={busy}>
          {t('curation.more')}
          <Icon spec={codicon('chevron-down')} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content className="overlay menu" sideOffset={4} align="start">
            {MORE.map((s) => (
              <Menu.Item key={s} className="menu-item" onSelect={() => void go(s)}>
                <StatusIcon status={s} />
                {t(`status.${s}`)}
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      {d.target === 'side' ? (
        <label className="field">
          <span className="field-label">{t('curation.proposedSide')}</span>
          <select className="select input-sm" value={d.proposedSide} onChange={(e) => d.set({ proposedSide: e.target.value as 'L' | 'R' | '' })}>
            <option value="">{t('common.none')}</option>
            <option value="L">{t('curation.sideL')}</option>
            <option value="R">{t('curation.sideR')}</option>
          </select>
        </label>
      ) : null}
      <div className="field">
        <span className="field-label">{t('curation.priority')}</span>
        <div className="seg" role="group" aria-label={t('curation.priority')}>
          {(['low', 'medium', 'high'] as Priority[]).map((p) => (
            <button key={p} type="button" aria-pressed={d.priority === p} onClick={() => d.set({ priority: p })}>
              {t(`priority.${p}`)}
            </button>
          ))}
        </div>
      </div>
      <label className="field">
        <span className="field-label">{t('curation.comment')}</span>
        <textarea className="input" rows={3} value={d.comment} placeholder={t('curation.commentPlaceholder')} onChange={(e) => d.set({ comment: e.target.value })} />
      </label>
      <label className="check">
        <input type="checkbox" checked={d.addToQueue} onChange={(e) => d.set({ addToQueue: e.target.checked })} />
        {t('curation.addToQueue')}
        <span className="kbd ml-auto">{chord('curation.queue')}</span>
      </label>
      {stateQ.isError ? <ProblemCard error={stateQ.error} onRetry={() => void stateQ.refetch()} /> : null}
      {mine.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }} role="list" aria-label={t('curation.current')}>
          <div className="section-title" style={{ padding: 0 }}>{t('curation.current')}</div>
          {mine.map((s) => (
            <div key={`${s.item_id ?? s.case_id}|${s.scan_idx ?? ''}|${s.target}|${s.seg_id ?? ''}`} role="listitem" style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }} title={s.comment || undefined}>
              <span className="muted" title={s.target}>{targetName(s.target, labels, t, s.scan_idx)}</span>
              {s.seg_id && (sets?.length ?? 0) > 1 ? <span className="badge" title={t('curation.segSet')}>{segName(s.seg_id)}</span> : null}
              <StatusBadge status={s.status} />
              {earlier.has(s.event_id) ? <span className="badge" title={t('curation.earlierContentHelp')}>{t('curation.earlierContent')}</span> : null}
              {s.proposed_side ? <span className="muted">{t('history.proposedSide', { side: s.proposed_side })}</span> : null}
              {s.add_to_queue ? <span className="muted" title={t('history.queued')}><Icon spec={codicon('checklist')} /></span> : null}
              <span className="muted" style={{ marginLeft: 'auto', fontSize: 'var(--fs-badge)' }}>
                {t('curation.byAt', { reviewer: s.reviewer, ago: fmtAgo(s.at) })}
              </span>
            </div>
          ))}
        </div>
      ) : null}
      <details open>
        <summary className="section-title" style={{ padding: 0 }}>{t('history.comments')}</summary>
        <HistoryList commentsOnly />
      </details>
    </div>
  )
}
