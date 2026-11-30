import { useCallback, useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import i18n from '../../i18n'
import { api, appendPhaseNow, keys, queryClient, ReviewerCancelled, useProject, useProjectEvents, type CaseDetail, type Project, type ServerEvent } from '../../api'
import { registry, toast, useWorkbench, toastProblem } from '../../shell'
import { useViewerSync } from '../../state'
import { phaseOptions } from '../../lib'

export { PhaseHistoryButton, PhaseSelect } from './PhaseSelect'

/** "Updated by" toasts for other browsers' selections and the palette's "Set phase" commands for
 *  the project's vocabulary; mount once per project */
export function usePhaseRuntime(pid: string) {
  const { t } = useTranslation()
  const project = useProject(pid).data
  const options = phaseOptions(project?.phase_vocabulary, project?.phases_in_use).join(',')
  useEffect(() => {
    if (options) options.split(',').forEach(registerSetPhase)
  }, [options])
  const onEvent = useCallback(
    (e: ServerEvent) => {
      if (e.event !== 'phase.appended' || e.data.session_id === api.sessionId) return
      toast({ message: t('phaseSel.updatedBy', { scan: `${e.data.case_id} · ${e.data.scan_idx}`, phase: e.data.value, reviewer: e.data.reviewer }) })
    },
    [t],
  )
  useProjectEvents(pid, onEvent)
}

/** Writes `exports/phase_selections.json`, shaped like `phase.json` */
async function writeExport() {
  const pid = useWorkbench.getState().pid
  if (!pid) return
  try {
    const r = await api.exportPhase(pid)
    toast({ message: i18n.t('queue.exportsWritten', { dir: r.dir ?? 'exports', files: r.files.join(', ') }), tone: 'ok' })
  } catch (e) {
    toastProblem(e, i18n.t('common.error'))
  }
}

/** The scan of the active item, from the cached case detail */
function activeScan() {
  const pid = useWorkbench.getState().pid
  const { activeCaseId, activeItemId } = useViewerSync.getState()
  if (!pid || !activeCaseId || useWorkbench.getState().active?.type !== 'case') return null
  const item = queryClient.getQueryData<CaseDetail>(keys.case(pid, activeCaseId))?.items.find((i) => i.item_id === activeItemId)
  return item ? { pid, item } : null
}

/** "Phase: Set NP" etc. for the active scan; the same event as the header drop-down */
function setPhase(value: string) {
  const at = activeScan()
  if (!at) return
  const scan = `${at.item.case_id} · ${at.item.scan_idx}`
  const before = at.item.phase.canonical
  const failed = (e: unknown) => {
    if (!(e instanceof ReviewerCancelled)) toastProblem(e, i18n.t('common.saveFailed'))
  }
  const write = (v: string) => appendPhaseNow(queryClient, at.pid, { case_id: at.item.case_id, scan_idx: at.item.scan_idx, value: v, source: 'manual' })
  write(value).then(
    () =>
      toast({
        message: i18n.t('phaseSel.setTo', { scan, phase: value }),
        tone: 'ok',
        // the previous phase again as a new event, as from the header chips
        action: before !== value ? { label: i18n.t('common.undo'), run: () => void write(before).then(() => toast({ message: i18n.t('phaseSel.setTo', { scan, phase: before }), tone: 'ok' }), failed) } : undefined,
      }),
    failed,
  )
}

const vocabulary = () => {
  const pid = useWorkbench.getState().pid
  const project = pid ? queryClient.getQueryData<Project>(keys.project(pid)) : undefined
  return phaseOptions(project?.phase_vocabulary, project?.phases_in_use)
}

/** One "Set phase" command per code; a code another project added stays registered but disabled */
function registerSetPhase(p: string) {
  registry.command({
    id: `phase.set.${p}`,
    writes: true,
    title: 'cmd.setPhase',
    titleArgs: { phase: p },
    category: 'cat.phase',
    keywords: ['kw.phase'],
    menuGroup: 1,
    enabled: () => activeScan() !== null && vocabulary().includes(p),
    run: () => setPhase(p),
  })
}

export function registerPhase() {
  registry.command({
    id: 'phase.export', writes: true,
    title: 'phaseSel.export',
    category: 'cat.file',
    menuGroup: 5,
    enabled: () => useWorkbench.getState().pid !== null,
    run: () => void writeExport(),
  })
}
