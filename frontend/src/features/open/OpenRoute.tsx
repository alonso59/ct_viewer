// Open mode: one file or folder in the viewer without a project.
// Nothing is written to a project; "Create project from this" hands the path to the import wizard.
// The URL is `/open/{sid}`: a path arrives in the history state, is opened once and replaced by the
// session id; reload and back re-read the session, and a session that has ended shows its next
// actions; durable results restore after server restart.
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams } from 'react-router'

import { api, keys, ProblemError, useAttachOpen, useFsList, useStartOpen, useOpenSession, useOpenItems, useOpenSelection, type AxisOrder, type OpenItem, type OpenSession } from '../../api'
import { Button, Dialog, pendingPath, ProblemCard, toolbarKeyDown, useRowKeys } from '../../lib'
import { FolderBrowser, NewProjectDialog } from '../import'
import { CtToolbar, resetDisplay, StandaloneViewer } from '../viewer'
import { runCommand } from '../../shell'
import { useViewerSync } from '../../state'
import { BrandMark, Icon, codicon } from '../../theme'
import { attachStart, attachedTo, autoLabels, importSource, toItemRecord } from './model'
import { AddDialog } from './AddDialog'
import { SaveDialog } from './SaveDialog'
import { useOpenDialog } from './store'
import './open.css'

const PAGE_ITEMS = 50

/** The middle slice in both orders; the user picks */
function AxisOrderDialog({ session, item, onPick, onClose }: { session: OpenSession; item: OpenItem; onPick: (o: AxisOrder) => void; onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t('open.axisTitle', { name: item.name })} icon={codicon('symbol-array')}>
      <p className="muted">{t('open.axisHelp')}</p>
      <div className="open-axis-grid">
        {(['xyz', 'zyx'] as const).map((o) => (
          <button key={o} type="button" className="card open-axis-card" onClick={() => onPick(o)}>
            <img alt={t('open.axisOption', { order: o })} src={api.openPreviewUrl(session.sid, item.n, o) ?? ''} />
            <strong className="mono">{o}</strong>
            <span className="muted panel-size">{t(`open.axis.${o}`)}</span>
          </button>
        ))}
      </div>
    </Dialog>
  )
}

/** A segmentation from anywhere under the shared folders; the browser starts in a `seg/` /
 * `labels*` / `masks/` folder inside or next to the opened one */
function AttachDialog({ root, onPick, onClose, error }: { root: string; onPick: (p: string) => void; onClose: () => void; error: unknown }) {
  const { t } = useTranslation()
  const inRoot = useFsList(root).data
  // the folder above, unless the opened one is a shared root itself (`parent` null)
  const parent = inRoot?.path === root ? inRoot.parent : undefined
  const beside = useFsList(parent ?? null).data
  const dirs = (l: typeof inRoot) => (l?.entries ?? []).filter((e) => e.kind === 'dir').map((e) => e.name)
  const ready = parent === null || (parent !== undefined && beside?.path === parent)
  const [dir, setDir] = useState<string | null | undefined>(undefined)
  const shown = dir !== undefined ? dir : ready ? attachStart(root, dirs(inRoot), parent ? dirs(beside) : []) : root
  const [file, setFile] = useState<string | null>(null)
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('open.attachTitle')}
      icon={codicon('layers')}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="btn btn-primary" disabled={!file} onClick={() => file && onPick(file)}>{t('open.attach')}</button>
        </>
      }
    >
      <p className="muted">{t('open.attachHelp')}</p>
      {error ? <ProblemCard error={error} onAction={{ choose_another_path: () => setFile(null) }} /> : null}
      <FolderBrowser path={shown} onPath={setDir} selected={file} onSelectFile={setFile} />
    </Dialog>
  )
}

/** Sessions this tab closed. Their URL shows the ended session at once: no request, and no cached
 *  copy of the session can bring its viewer back (seen on slow machines after Close then Back). */
const closedHere = new Set<string>()

export default function OpenRoute() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { sid = null } = useParams()
  const location = useLocation()
  const pending = sid ? null : pendingPath(location.state)
  const opening = useStartOpen()
  const { mutate: open } = opening
  const started = useRef<string | null>(null)
  useEffect(() => {
    if (!pending || started.current === location.key) return
    started.current = location.key // once per history entry (StrictMode runs effects twice)
    open({ path: pending, key: `open-route-${location.key}` }, { onSuccess: (operation) => {
      runCommand('sources.openBackground', operation.operation_id)
      navigate('/', { replace: true })
    } })
  }, [pending, location.key, open, navigate])
  const ended = !!sid && closedHere.has(sid)
  const live = useOpenSession(ended ? null : sid)
  const session = live.data
  const path = session?.path ?? pending
  // `/open` with neither a session id nor a path to open: the next steps of an ended session
  const none = useMemo(() => new ProblemError(404, 'not-found', t('open.noSession'), t('open.noSessionHelp'), ['choose_another_path', 'home']), [t])
  const empty = useMemo(() => new ProblemError(404, 'not-found', t('open.noItems'), t('open.noItemsHelp'), ['choose_another_path', 'home']), [t])
  const endedProblem = useMemo(() => new ProblemError(404, 'not-found', t('open.ended'), t('open.endedHelp'), ['choose_another_path', 'home']), [t])
  const error = ended ? endedProblem : sid ? live.error : pending ? opening.error : none
  const isLoading = live.isLoading || opening.isPending
  const failed = !session && !!error // nothing was opened, so there is nothing to make a project from
  const attach = useAttachOpen(sid ?? '')
  const [picked, setPicked] = useState<{ sid: string; item: OpenItem } | null>(null)
  const [orders, setOrders] = useState<Record<string, AxisOrder>>({})
  const [paging, setPaging] = useState<{ sid: string; cursors: string[] }>({ sid: '', cursors: [] })
  const [askOrder, setAskOrder] = useState(false)
  const [attaching, setAttaching] = useState(false)
  const [creating, setCreating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [adding, setAdding] = useState(false)
  const openDialog = useOpenDialog((s) => s.show)
  useEffect(() => {
    resetDisplay()
  }, [])
  const qc = useQueryClient()
  const close = async () => {
    if (session) {
      closedHere.add(session.sid) // back to this URL = an ended session
      await api.closeOpen(session.sid).catch(() => undefined)
      qc.removeQueries({ queryKey: keys.open(session.sid) })
    }
    navigate('/')
  }
  // an assumed modality the user changed travels into the import
  const active = useViewerSync((s) => s.activeModality)
  const modality = active?.assumed ? active.value : undefined

  const initial = (session?.items ?? []).filter((i) => i.attached_to == null)
  const paged = !!session && (session.truncated || initial.length > PAGE_ITEMS)
  const cursors = paging.sid === sid ? paging.cursors : []
  const page = useOpenItems(paged ? sid : null, cursors.at(-1), PAGE_ITEMS)
  const seed = picked && picked.sid === sid ? picked.item : initial.find((i) => !i.error) ?? initial[0]
  const selected = useOpenSelection(paged ? sid : null, seed?.n ?? null)
  const items = paged ? selected.data?.items ?? [] : session?.items ?? []
  const viewable = paged ? page.data?.items ?? (cursors.length ? [] : initial.slice(0, PAGE_ITEMS)) : initial
  const current = paged ? items.find((i) => i.n === seed?.n) : seed
  const itemKeys = useRowKeys(viewable.map((i) => String(i.n)))
  const selectionBusy = paged && selected.isFetching
  const axisKey = current ? `${sid}:${current.n}` : ''
  const order = current ? (orders[axisKey] ?? current.axis_order) : null
  const needsOrder = !!current && current.format === 'npy' && !order
  // why the file actions are disabled, before the action-specific reasons
  const fileBlocker = !current ? 'reason.noFile' : current.error ? 'reason.fileError' : null
  const mask = current ? attachedTo(items, current.n) : null
  const oneSlice = current?.n_slices === 1
  useEffect(() => {
    if (oneSlice) useViewerSync.setState({ layout: 'one-up-axial', maximized: null })
  }, [oneSlice])

  const onAction = {
    choose_another_path: () => openDialog(),
    home: () => navigate('/'),
  }
  const source = session && current && path ? importSource(session, current, mask, path) : path ? { path } : null

  return (
    <div className="page">
      <main className="page-inner open-inner">
        <header className="open-title">
          <button type="button" className="btn btn-brand" onClick={() => navigate('/')} title={t('open.home')} aria-label={t('open.home')}>
            <BrandMark size={18} />
          </button>
          <h1>{t('open.title')}</h1>
          <span className="mono muted open-path" title={path ?? ''}>{path}</span>
          <span className="badge" data-tone="accent">{t('open.noProject')}</span>
        </header>
        <div className="open-actions" role="toolbar" aria-label={t('open.actions')} onKeyDown={toolbarKeyDown}>
          <Button className={failed ? 'btn' : 'btn btn-primary'} disabled={!path || failed || selectionBusy || (paged && !!selected.error)} reason={t(failed ? 'reason.pathNotOpened' : path ? 'reason.working' : 'reason.chooseFileOrFolder')} onClick={() => setCreating(true)}>
            <Icon spec={codicon('new-folder')} />
            {t('open.createProject')}
          </Button>
          <Button className="btn" disabled={!current || !!current.error || current.format === 'npy' || selectionBusy} reason={t(fileBlocker ?? (current?.format === 'npy' ? 'reason.npyAdd' : 'reason.working'))} onClick={() => setAdding(true)}>
            <Icon spec={codicon('add')} />
            {t('open.addAction')}
          </Button>
          <Button className="btn" disabled={!current || !!current.error || needsOrder} reason={t(fileBlocker ?? 'reason.axisOrder')} onClick={() => setSaving(true)}>
            <Icon spec={codicon('save')} />
            {t('open.saveAction')}
          </Button>
          {(session?.has_dicom || items.some((i) => i.format === 'dicom') || viewable.some((i) => i.format === 'dicom')) && path ? (
            <button type="button" className="btn" onClick={() => runCommand('tasks.convertDicom', path)}>
              <Icon spec={codicon('file-binary')} />
              {t('open.convertAction')}
            </button>
          ) : null}
          <span className="toolbar-sep" />
          <Button className="btn" disabled={!current || selectionBusy} reason={t(current ? 'reason.working' : 'reason.noFile')} onClick={() => setAttaching(true)}>
            <Icon spec={codicon('layers')} />
            {t('open.attachAction')}
          </Button>
          <span className="toolbar-sep" />
          <button type="button" className="btn open-close-btn" onClick={() => void close()}>
            <Icon spec={codicon('close')} />
            {t('open.close')}
          </button>
        </div>
        <CtToolbar />
        {isLoading || selectionBusy ? <div className="empty">{t('common.loading')}</div> : null}
        {error ? <ProblemCard error={error} onAction={onAction} /> : null}
        {page.error || selected.error ? <ProblemCard error={page.error ?? selected.error} onAction={onAction} /> : null}
        {session ? (
          <div className="open-body">
            <div className="open-items">
              <div className="open-item-list" role="listbox" aria-label={t('open.items')} aria-busy={paged && page.isFetching}>
                {viewable.map((i) => (
                  <button key={i.n} type="button" role="option" className="list-row" aria-selected={i.n === seed?.n} onClick={() => setPicked({ sid: session.sid, item: i })} title={i.rel} {...itemKeys(String(i.n))}>
                    <Icon spec={codicon(i.format === 'npy' ? 'symbol-array' : 'file-media')} />
                    <span className="truncate" title={i.name}>{i.name}</span>
                    {attachedTo(items, i.n) ? <Icon spec={codicon('layers')} className="ml-auto" /> : null}
                    {i.error ? <Icon spec={codicon('warning')} className="ml-auto" /> : null}
                  </button>
                ))}
              </div>
              {paged ? <div className="open-pages">
                <span className="muted">{page.isFetching ? t('common.loading') : t('open.pageCount', { n: viewable.length, total: page.data?.total ?? session.items.length })}</span>
                <div className="toolbar">
                  <button type="button" className="btn btn-sm" disabled={!cursors.length || page.isFetching} onClick={() => setPaging({ sid: session.sid, cursors: cursors.slice(0, -1) })}>{t('open.previousPage')}</button>
                  <button type="button" className="btn btn-sm" disabled={!page.data?.next_cursor || page.isFetching} onClick={() => page.data?.next_cursor && setPaging({ sid: session.sid, cursors: [...cursors, page.data.next_cursor] })}>{t('open.nextPage')}</button>
                </div>
              </div> : null}
            </div>
            <div className="open-view">
              {current?.error ? (
                <ProblemCard error={new ProblemError(415, 'unreadable', t('open.unreadable', { name: current.name }), current.error, ['choose_another_path'])} onAction={onAction} />
              ) : current && needsOrder ? (
                <div className="error-card" role="alert">
                  <strong>{t('open.axisNeeded')}</strong>
                  <div className="mt-2">
                    <button type="button" className="btn" onClick={() => setAskOrder(true)}>{t('open.axisChoose')}</button>
                  </div>
                </div>
              ) : current ? (
                <StandaloneViewer
                  key={`${current.n}|${order ?? ''}|${mask?.n ?? ''}`}
                  item={toItemRecord(current, mask)}
                  imageUrl={api.openImageUrl(session.sid, current.n, order) ?? ''}
                  maskUrl={(mask ? api.openImageUrl(session.sid, mask.n, null) : null) ?? undefined}
                  labels={autoLabels()}
                  tags={current.format === 'dicom' ? () => api.openDicomTags(session.sid, current.n) : undefined}
                />
              ) : (
                !isLoading && !selectionBusy && !page.isFetching && !viewable.length ? <ProblemCard error={empty} onAction={onAction} /> : null
              )}
            </div>
          </div>
        ) : null}
      </main>
      {askOrder && session && current ? (
        <AxisOrderDialog
          session={session}
          item={current}
          onClose={() => setAskOrder(false)}
          onPick={(o) => {
            setOrders((s) => ({ ...s, [axisKey]: o }))
            setAskOrder(false)
          }}
        />
      ) : null}
      {attaching && session && current && path ? (
        <AttachDialog
          root={session.root}
          error={attach.error}
          onClose={() => {
            setAttaching(false)
            attach.reset()
          }}
          onPick={(file) => attach.mutate({ n: current.n, file }, { onSuccess: () => setAttaching(false) })}
        />
      ) : null}
      {source ? <NewProjectDialog open={creating} onOpenChange={setCreating} prefill={{ ...source, modality }} /> : null}
      {saving && session && current ? <SaveDialog session={session} item={current} axisOrder={order ?? null} onClose={() => setSaving(false)} /> : null}
      {adding && session && current ? <AddDialog session={session} item={current} mask={mask} modality={modality} onClose={() => setAdding(false)} /> : null}
    </div>
  )
}
