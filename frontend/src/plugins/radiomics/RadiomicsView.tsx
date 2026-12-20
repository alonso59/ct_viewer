import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api, FINISHED, ReviewerCancelled, useCombineRuns, useJobs, useProfiles, useRadiomicsSchema, useRunControl, useRunErrors, useRuns, type Job } from '../../api'
import { ConfirmInline, Dialog, IconButton, ItemName, PaneSection, ProblemCard, Progress, RunStatusBadge, Skeleton, fmtAgo, fmtDuration, problemMessage, useRowKeys } from '../../lib'
import { openEditor, toast, useWorkbench, toastProblem } from '../../shell'
import { Icon, codicon, ct } from '../../theme'
import { openInContext } from '../../features/explorer'
import { ACTIVE, RESUMABLE, runProgress } from './runs'
import { fromWire } from './model/settings'
import type { RunSummary } from './model/types'
import { useDraft } from './store'
import './radiomics-view.css'

/** Failures first, then skips; a row opens the item */
function ErrorsDialog({ pid, run, onClose }: { pid: string; run: RunSummary; onClose: () => void }) {
  const { t } = useTranslation()
  const errors = useRunErrors(pid, run.run_id)
  const rows = [...(errors.data ?? [])].sort((a, b) => Number(a.kind === 'skipped') - Number(b.kind === 'skipped'))
  const open = (itemId: string) => {
    onClose()
    openInContext(t('rad.errorsList', { name: run.name }), rows.map((e) => ({ caseId: e.item_id.split('.')[0] ?? e.item_id, itemId: e.item_id })), rows.findIndex((e) => e.item_id === itemId), true)
  }
  const rowId = (e: (typeof rows)[number]) => `${e.item_id}-${e.label}-${e.at}`
  const rowKeys = useRowKeys(rows.map(rowId))
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t('rad.errorsTitle', { name: run.name })} icon={codicon('warning')} size="lg">
      {errors.isLoading ? <div className="muted">{t('common.loading')}</div> : null}
      {errors.error ? <div className="field-error">{problemMessage(errors.error, t('common.error'))}</div> : null}
      {errors.data?.length === 0 ? <div className="muted">{t('rad.noErrors')}</div> : null}
      {rows.length ? (
        <table className="rad-errors">
          <thead>
            <tr>
              <th>{t('rad.errItem')}</th>
              <th>{t('rad.errLabel')}</th>
              <th>{t('rad.errKind')}</th>
              <th>{t('rad.errMessage')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={rowId(e)} data-kind={e.kind} title={t('rad.openItem')} onClick={() => open(e.item_id)} {...rowKeys(rowId(e))}>
                <td><ItemName id={e.item_id} pid={pid} /></td>
                <td className="num">{e.label}</td>
                <td>{t(`rad.errKindName.${e.kind}`)}</td>
                <td title={e.detail ?? undefined}>
                  {e.error}
                  {e.code ? <span className="badge mono rad-code">{e.code}</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </Dialog>
  )
}

/** Join finished runs with the same settings (e.g. the whole tumor and its derived regions) */
function CombineDialog({ pid, runs, onClose }: { pid: string; runs: RunSummary[]; onClose: () => void }) {
  const { t } = useTranslation()
  const combine = useCombineRuns(pid)
  const [picked, setPicked] = useState<string[]>([])
  const [name, setName] = useState('')
  const profile = runs.find((r) => r.run_id === picked[0])?.profile_hash
  const toggle = (rid: string, on: boolean) => setPicked((p) => (on ? [...p, rid] : p.filter((x) => x !== rid)))
  const close = () => { if (!combine.isPending) onClose() }
  const confirm = () => combine.mutate({ runIds: picked, name }, {
    onSuccess: (run) => {
      toast({ message: t('rad.combined', { name: run.name }), tone: 'ok' })
      onClose()
      openEditor('table', { tableId: run.run_id })
    },
  })
  return <Dialog open onOpenChange={(o) => { if (!o) close() }} title={t('rad.combineTitle')} icon={codicon('merge')} footer={<>
    <button type="button" className="btn" disabled={combine.isPending} onClick={close}>{t('common.cancel')}</button>
    <button type="button" className="btn btn-primary" disabled={picked.length < 2 || combine.isPending} onClick={confirm}>{t(combine.isPending ? 'rad.combining' : 'rad.combine')}</button>
  </>}>
    <p>{t('rad.combineHelp')}</p>
    <ul className="rad-combine-list" aria-label={t('rad.runs')}>
      {runs.map((r) => {
        const other = profile !== undefined && r.profile_hash !== profile
        return (
          <li key={r.run_id}>
            <label className="check" title={other ? t('rad.combineOtherSettings') : undefined}>
              <input type="checkbox" checked={picked.includes(r.run_id)} disabled={other} onChange={(e) => toggle(r.run_id, e.target.checked)} />
              <span className="truncate">{r.name}</span>
              <span className="muted">{t('rad.combineLabels', { count: r.selection.labels.length, set: r.selection.seg_id })}</span>
            </label>
          </li>
        )
      })}
    </ul>
    <label className="field">
      <span className="field-label">{t('rad.combineName')}</span>
      <input className="input" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
    </label>
    {combine.error && !(combine.error instanceof ReviewerCancelled) ? <ProblemCard error={combine.error} /> : null}
  </Dialog>
}

function RunRow({ pid, run, jobs, onErrors }: { pid: string; run: RunSummary; jobs: Job[]; onErrors: () => void }) {
  const { t } = useTranslation()
  const control = useRunControl(pid)
  const p = runProgress(run, jobs)
  const c = run.counts
  const act = (action: 'cancel' | 'resume', acceptChanges = false): Promise<unknown> =>
    control.mutateAsync({ rid: run.run_id, action, acceptChanges }).catch((e: unknown) =>
      toastProblem(e, t('common.error'), action === 'resume' ? { accept_changes: () => void act('resume', true) } : {}),
    )
  const done = FINISHED.includes(run.status)
  return (
    <li className="list-row list-row-2" data-status={run.status}>
      <div className="list-row-title">
        <Icon spec={ct('results')} />
        {done ? (
          <button type="button" className="link rad-run-name" title={run.name} onClick={() => openEditor('table', { tableId: run.run_id })}>{run.name}</button>
        ) : (
          <span className="rad-run-name" title={run.name}>{run.name}</span>
        )}
        <RunStatusBadge status={run.status} />
        {run.sources?.length ? <span className="badge" title={t('rad.combinedHelp', { count: run.sources.length })}>{t('rad.combinedBadge')}</span> : null}
      </div>
      <div className="list-row-meta" title={t('rad.runCountsHelp', { items: c.items, ok: c.ok, failed: c.failed, skipped: c.skipped })}>
        <span>{t('rad.runCounts', { ok: c.ok, items: c.items, features: c.features })}</span>
        {c.failed ? <span className="field-error">{t('rad.runFailed', { count: c.failed })}</span> : null}
        {c.skipped ? <span className="field-warning">{t('rad.runSkipped', { count: c.skipped })}</span> : null}
      </div>
      <div className="list-row-meta">{t('rad.runBy', { reviewer: run.reviewer, ago: fmtAgo(run.created_at) })}</div>
      {p ? (
        <div className="rad-run-progress" data-testid={`progress-${run.run_id}`}>
          <Progress value={p.done} total={p.total} label={t('jobs.kind.radiomics')} />
          <span className="muted num">
            {p.eta !== null && p.eta > 0 ? t('rad.progressEta', { done: p.done, total: p.total, time: fmtDuration(p.eta) }) : t('rad.progress', { done: p.done, total: p.total })}
          </span>
        </div>
      ) : null}
      <div className="list-row-actions">
        {ACTIVE.includes(run.status) ? <ConfirmInline question={t('rad.cancelConfirm')} confirm={t('common.yesCancel')} onConfirm={() => void act('cancel')} trigger={(ask) => <IconButton label={t('rad.cancel')} icon={codicon('debug-stop')} disabled={control.isPending} onClick={ask} />} /> : null}
        {RESUMABLE.includes(run.status) ? <IconButton label={t('rad.resume')} icon={codicon('debug-continue')} disabled={control.isPending} onClick={() => void act('resume')} /> : null}
        {done ? (
          <button type="button" className="btn btn-sm" onClick={() => openEditor('table', { tableId: run.run_id })}>
            <Icon spec={ct('results')} />
            {t('rad.openDashboard')}
          </button>
        ) : null}
        {c.failed || c.skipped ? (
          <button type="button" className="btn btn-sm" onClick={onErrors}>
            <Icon spec={codicon('warning')} />
            {t('rad.showErrors')}
          </button>
        ) : null}
        {done ? (
          <>
            <a className="btn btn-sm" href={api.runExportUrl(pid, run.run_id, 'csv', 'long')} download aria-label={t('rad.exportLong')} title={t('rad.exportLong')}>
              <Icon spec={codicon('cloud-download')} />
              {t('rad.csvLong')}
            </a>
            <a className="btn btn-sm" href={api.runExportUrl(pid, run.run_id, 'csv', 'wide')} download aria-label={t('rad.exportWide')} title={t('rad.exportWide')}>
              <Icon spec={codicon('table')} />
              {t('rad.csvWide')}
            </a>
          </>
        ) : null}
      </div>
    </li>
  )
}

export function RadiomicsView() {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const runs = useRuns(pid)
  const profiles = useProfiles(pid)
  const schema = useRadiomicsSchema()
  const jobs = useJobs(pid).data ?? []
  const [errorsOf, setErrorsOf] = useState<RunSummary | null>(null)
  const [combining, setCombining] = useState(false)
  const list = [...(runs.data ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at))
  const finished = list.filter((r) => FINISHED.includes(r.status))
  return (
    <div className="rad-view">
      <div className="pane-content">
        <button type="button" className="btn btn-primary rad-view-new" onClick={() => openEditor('radiomics', {})}>
          <Icon spec={codicon('add')} />
          {t('rad.newRun')}
        </button>
        <button type="button" className="btn rad-view-new" disabled={finished.length < 2} title={t('rad.combineHelp')} onClick={() => setCombining(true)}>
          <Icon spec={codicon('merge')} />
          {t('rad.combineOpen')}
        </button>
      </div>
      <PaneSection title={t('rad.runs')} collapsible={false}>
        {runs.isLoading ? <Skeleton row="row2" /> : null}
        {runs.error ? <div className="field-error pane-content">{problemMessage(runs.error, t('common.error'))}</div> : null}
        {runs.isSuccess && list.length === 0 ? <p className="empty">{t('rad.noRuns')}</p> : null}
        <ul className="rad-runs" aria-label={t('rad.runs')}>
          {list.map((r) => (
            <RunRow key={r.run_id} pid={pid} run={r} jobs={jobs} onErrors={() => setErrorsOf(r)} />
          ))}
        </ul>
      </PaneSection>
      <PaneSection title={t('rad.profiles')} collapsible={false}>
        {profiles.isLoading ? <Skeleton /> : null}
        {profiles.isSuccess && profiles.data.length === 0 ? <p className="empty">{t('rad.noProfiles')}</p> : null}
        {(profiles.data ?? []).map((p) => (
          <button
            key={p.profile_hash}
            type="button"
            className="list-row"
            disabled={!schema.data}
            title={t('rad.loadIntoForm')}
            onClick={() => {
              if (!schema.data) return
              useDraft.getState().load(pid, fromWire(schema.data, p.settings), p.name)
              openEditor('radiomics', {})
            }}
          >
            <Icon spec={codicon('symbol-namespace')} />
            <span className="truncate" title={p.name}>{p.name}</span>
            <span className="muted mono rad-hash">{p.profile_hash.replace(/^sha256:/, '').slice(0, 8)}</span>
          </button>
        ))}
      </PaneSection>
      {errorsOf ? <ErrorsDialog pid={pid} run={errorsOf} onClose={() => setErrorsOf(null)} /> : null}
      {combining ? <CombineDialog pid={pid} runs={finished} onClose={() => setCombining(false)} /> : null}
    </div>
  )
}
