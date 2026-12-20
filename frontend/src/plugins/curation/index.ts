import { lazy, useCallback, useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import i18n from '../../i18n'
import { api, keys, queryClient, useProjectEvents, useThreads, type CurationStateRow, type CurationStatus, type ServerEvent } from '../../api'
import { registry, toast, useWorkbench, openEditor, toastProblem } from '../../shell'
import { useViewerSync } from '../../state'
import { codicon, ct } from '../../theme'
import { openItem } from '../../features/explorer'
import { revealView, type FrontendPlugin } from '../host'
import { activeSegOf, noteTheirs, submitDecision, trackActiveItem, useDraft } from './decision'
import { statusOf } from './model'

// Curation UI stays out of the initial bundle; shortcuts only need ./decision.
const QueueEditor = lazy(() => import('./QueueEditor').then((m) => ({ default: m.QueueEditor })))
const CurationView = lazy(() => import('./CurationView').then((m) => ({ default: m.CurationView })))
const InspectorCuration = lazy(() => import('./CurationForm').then((m) => ({ default: m.CurationForm })))
const HistoryView = lazy(() => import('./History').then((m) => ({ default: m.HistoryView })))
const InspectorComments = lazy(() => import('./Comments').then((m) => ({ default: m.CommentsSection })))
const AgreementEditor = lazy(() => import('./Observers').then((m) => ({ default: m.AgreementEditor })))
const HistoryPanel = lazy(() => import('./History').then((m) => ({ default: m.HistoryPanel })))

/** Mounted once per project: "updated by" toasts for other reviewers' events, active-item tracking. */
function useCurationRuntime(pid: string) {
  const { t } = useTranslation()
  const onEvent = useCallback(
    (e: ServerEvent) => {
      if (e.event !== 'curation.appended' || e.data.session_id === api.sessionId) return
      noteTheirs(e.data)
      toast({
        message: t('curation.updatedBy', { id: e.data.case_id, reviewer: e.data.reviewer, status: t(`status.${e.data.status}`) }),
        action: { label: t('common.open'), run: () => openItem(e.data.case_id, e.data.item_id, true) },
      })
    },
    [t],
  )
  useProjectEvents(pid, onEvent)
  useEffect(() => {
    return trackActiveItem()
  }, [])
}

function CurationRuntime({ pid }: { pid: string }) {
  useCurationRuntime(pid)
  return null
}

/** Mounted once per project: the pinned slices of the case's open threads mark the slice bars, whichever Inspector section is shown.
 *  A view-only link shows no comments, so it gets no marks either */
function CommentMarks({ pid }: { pid: string }) {
  const caseId = useViewerSync((s) => s.activeCaseId)
  const threads = useThreads(pid, registry.readOnly ? null : caseId).data
  useEffect(() => {
    const marks = (threads ?? []).filter((th) => !th.resolved && th.root.anchor?.plane === 'axial').map((th) => th.root.anchor!.slice)
    useViewerSync.setState({ sliceMarks: { axial: [...new Set(marks)] } })
    return () => {
      useViewerSync.setState({ sliceMarks: {} })
    }
  }, [threads])
  return null
}

function currentStatus() {
  const pid = useWorkbench.getState().pid ?? ''
  const { activeItemId, activeCaseId } = useViewerSync.getState()
  const rows = queryClient.getQueryData<CurationStateRow[]>(keys.curationState(pid)) ?? []
  return statusOf(rows, activeItemId, activeCaseId, useDraft.getState().target, activeSegOf(pid))
}

async function writeExports() {
  const pid = useWorkbench.getState().pid
  if (!pid) return
  try {
    const r = await api.curationExports(pid)
    toast({ message: i18n.t('queue.exportsWritten', { dir: r.dir ?? 'exports', files: r.files.join(', ') }), tone: 'ok' })
  } catch (e) {
    toastProblem(e, i18n.t('common.error'))
  }
}

export const plugin: FrontendPlugin = {
  id: 'curation',
  activate: () => registerCuration(),
  open: () => revealView('curation'),
}

/** A case tab is active and its item is loaded (the viewer may still hold the previous case's item) */
const hasItem = () => {
  const a = useWorkbench.getState().active
  const { activeCaseId, activeItemId } = useViewerSync.getState()
  return a?.type === 'case' && a.caseId === activeCaseId && activeItemId !== null
}

function registerCuration() {
  registry.runtime({ id: 'curation', component: CurationRuntime })
  registry.runtime({ id: 'curation.marks', component: CommentMarks })
  registry.view({ id: 'curation', group: 'review', writes: true, title: 'view.curation', icon: ct('review'), order: 30, component: CurationView })
  registry.view({ id: 'history', group: 'review', title: 'view.history', icon: ct('history'), order: 50, component: HistoryView })
  registry.inspector({ id: 'curation.form', writes: true, title: 'inspector.curation', icon: ct('review'), order: 10, component: InspectorCuration, editors: ['case'] })
  registry.panelTab({ id: 'history', title: 'panel.history', order: 30, component: HistoryPanel })
  registry.editor({
    type: 'queue',
    writes: true,
    component: QueueEditor,
    id: () => 'queue',
    title: () => i18n.t('queue.title'),
    icon: () => ct('review'),
    path: (pid) => `/p/${pid}/queue`,
    match: (path) => (path === '/queue' ? {} : null),
  })

  const quick: [string, string, CurationStatus, string[]][] = [
    ['curation.accept', 'a', 'accepted', ['kw.accept', 'kw.ok']],
    ['curation.minor', 'shift+1', 'needs_minor_correction', ['kw.correction', 'kw.fix']],
    ['curation.major', 'shift+2', 'needs_major_correction', ['kw.correction', 'kw.fix']],
    ['curation.reject', 'x', 'rejected', ['kw.reject', 'kw.fail']],
  ]
  for (const [id, key, status, keywords] of quick)
    registry.command({
      id,
      writes: true,
      // an action ("Mark accepted"); the status itself stays "Accepted"
      title: `curation.mark.${status}`,
      category: 'cat.curation',
      keywords,
      menuGroup: 1,
      keybinding: key,
      when: 'viewer',
      enabled: hasItem,
      disabledReason: () => (hasItem() ? undefined : 'reason.openCase'),
      run: () => void submitDecision(status),
    })
  registry.command({
    id: 'curation.queue', writes: true,
    title: 'curation.addToQueue',
    category: 'cat.curation',
    keybinding: 'q',
    keywords: ['kw.queue'],
    menuGroup: 1,
    when: 'viewer',
    enabled: hasItem,
    // Q flags the item for the queue and keeps its current status
    run: () => void submitDecision(currentStatus(), { addToQueue: true }),
  })
  registry.command({ id: 'curation.openQueue', writes: true, title: 'curation.openQueue', category: 'cat.navigate', menuGroup: 3, run: () => openEditor('queue', {}) })
  registry.inspector({ id: 'curation.comments', writes: true, title: 'inspector.comments', icon: codicon('comment'), order: 12, component: InspectorComments, editors: ['case'] })
  registry.editor({ type: 'agreement', component: AgreementEditor, id: () => 'agreement', title: () => i18n.t('inspector.agreement'), icon: () => codicon('git-compare') })
  registry.command({ id: 'curation.agreement', title: 'inspector.agreement', category: 'cat.navigate', menuGroup: 3, run: () => openEditor('agreement', {}) })
  registry.command({
    id: 'curation.writeExports', writes: true,
    title: 'queue.writeExports',
    category: 'cat.file',
    menuGroup: 5,
    enabled: () => useWorkbench.getState().pid !== null,
    run: () => void writeExports(),
  })
  registry.command({
    id: 'curation.clearDraft', writes: true,
    title: 'curation.clearDraft',
    category: 'cat.curation',
    menu: false,
    run: () => useDraft.getState().reset(),
  })
}

