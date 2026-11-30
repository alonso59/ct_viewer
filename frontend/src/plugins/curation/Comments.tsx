// The case's discussion (CUR-23): threads with an optional pin on a slice, replies, resolve and
// reopen. Pins show as marks on the slice bar; Go to shows the pinned slice.
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useDiscussion, useThreads, type Anchor, type Thread } from '../../api'
import { fmtAgo } from '../../lib'
import { toastProblem, useWorkbench } from '../../shell'
import { useViewerSync } from '../../state'
import '../../i18n/lazy'

type Show = 'open' | 'resolved' | 'all'

function Pin({ anchor }: { anchor: Anchor }) {
  const { t } = useTranslation()
  const go = () => useViewerSync.setState({ gotoSlice: { plane: anchor.plane, index: anchor.slice, token: Date.now() } })
  return (
    <button type="button" className="link small" onClick={go}>
      {t('comments.goTo', { plane: t(`viewer.plane.${anchor.plane}`), slice: anchor.slice })}
    </button>
  )
}

function ThreadView({ thread, onReply, onState }: { thread: Thread; onReply: (text: string) => void; onState: (kind: 'resolve' | 'reopen') => void }) {
  const { t } = useTranslation()
  const [reply, setReply] = useState('')
  const all = [thread.root, ...(thread.replies ?? [])]
  return (
    <li className="comment-thread" data-resolved={thread.resolved}>
      {all.map((c) => (
        <div key={c.comment_id} className="comment">
          <div className="comment-head">
            <strong>{c.reviewer}</strong>
            {c.actor === 'agent' ? <span className="badge" data-tone="accent">{t('history.actor.agent')}</span> : null}
            <span className="muted ml-auto">{fmtAgo(c.at)}</span>
          </div>
          <div className="comment-text">{c.text}</div>
          {c.anchor ? <Pin anchor={c.anchor} /> : null}
        </div>
      ))}
      <div className="row">
        <input className="input" value={reply} placeholder={t('comments.reply')} aria-label={t('comments.reply')} onChange={(e) => setReply(e.target.value)} />
        <button type="button" className="btn btn-sm" disabled={!reply.trim()} onClick={() => { onReply(reply.trim()); setReply('') }}>{t('comments.send')}</button>
        <button type="button" className="btn btn-sm" onClick={() => onState(thread.resolved ? 'reopen' : 'resolve')}>{t(thread.resolved ? 'comments.reopen' : 'comments.resolve')}</button>
      </div>
    </li>
  )
}

export function CommentsSection() {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const caseId = useViewerSync((s) => s.activeCaseId)
  const itemId = useViewerSync((s) => s.activeItemId)
  const position = useViewerSync((s) => s.position)
  const data = useThreads(pid, caseId).data
  const threads = useMemo(() => data ?? [], [data])
  const { comment, state } = useDiscussion(pid, caseId ?? '')
  const [show, setShow] = useState<Show>('open')
  const [text, setText] = useState('')
  const [pin, setPin] = useState(false)
  // pinned slices of the open threads mark the slice bars
  useEffect(() => {
    const marks = threads.filter((th) => !th.resolved && th.root.anchor?.plane === 'axial').map((th) => th.root.anchor!.slice)
    useViewerSync.setState({ sliceMarks: { axial: [...new Set(marks)] } })
    return () => {
      useViewerSync.setState({ sliceMarks: {} })
    }
  }, [threads])
  if (!caseId) return <div className="empty">{t('curation.noActive')}</div>
  const shown = threads.filter((th) => show === 'all' || th.resolved === (show === 'resolved'))
  const add = () => {
    const anchor = pin && position?.slices.axial ? { plane: 'axial' as const, slice: position.slices.axial, mm: position.ras } : null
    comment.mutate({ case_id: caseId, item_id: itemId, text: text.trim(), anchor }, { onSuccess: () => setText(''), onError: (e) => toastProblem(e) })
  }
  return (
    <div className="comments">
      <div className="seg" role="group" aria-label={t('comments.show')}>
        {(['open', 'resolved', 'all'] as const).map((k) => (
          <button key={k} type="button" aria-pressed={show === k} onClick={() => setShow(k)}>{t(`comments.${k}`)}</button>
        ))}
      </div>
      {shown.length ? (
        <ul className="comment-list" aria-label={t('comments.list')}>
          {shown.map((th) => (
            <ThreadView
              key={th.root.comment_id}
              thread={th}
              onReply={(reply) => comment.mutate({ case_id: caseId, text: reply, reply_to: th.root.comment_id }, { onError: (e) => toastProblem(e) })}
              onState={(kind) => state.mutate({ id: th.root.comment_id, kind }, { onError: (e) => toastProblem(e) })}
            />
          ))}
        </ul>
      ) : (
        <div className="empty">{t('comments.none')}</div>
      )}
      <textarea className="input" rows={2} value={text} placeholder={t('comments.new')} aria-label={t('comments.new')} onChange={(e) => setText(e.target.value)} />
      <div className="row">
        <label className="row small">
          <input type="checkbox" checked={pin} disabled={!position?.slices.axial} onChange={(e) => setPin(e.target.checked)} />
          {t('comments.pin', { slice: position?.slices.axial ?? '' })}
        </label>
        <button type="button" className="btn btn-sm btn-primary ml-auto" disabled={!text.trim() || comment.isPending} onClick={add}>{t('comments.add')}</button>
      </div>
    </div>
  )
}
