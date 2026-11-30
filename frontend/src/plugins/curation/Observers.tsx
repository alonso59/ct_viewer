// Several observers (CUR-25, CUR-26): who is assigned which cases and how far they are, and how
// much the reviewers agree on the targets they all decided.
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useAgreement, useAssign, useAssignments, useCases } from '../../api'
import { useExplorerFilter } from '../../features/explorer'
import { ProblemCard } from '../../lib'
import { toastProblem, useWorkbench } from '../../shell'
import { useReviewer } from '../../state'
import '../../i18n/lazy'

/** In the Review view: my assignments, and assigning the Explorer's cases to someone */
export function AssignmentsBlock({ pid }: { pid: string }) {
  const { t } = useTranslation()
  const me = useReviewer((s) => s.name)
  const data = useAssignments(pid).data
  const filtered = useCases(pid, useExplorerFilter()).data ?? []
  const assign = useAssign(pid)
  const [who, setWho] = useState('')
  const mine = data?.cases[me] ?? []
  return (
    <section className="assignments" aria-label={t('observers.assignments')}>
      {mine.length ? <p className="muted">{t('observers.mine', { done: data?.decided[me] ?? 0, total: mine.length })}</p> : null}
      <div className="row">
        <input className="input" value={who} placeholder={t('observers.reviewer')} aria-label={t('observers.reviewer')} onChange={(e) => setWho(e.target.value)} />
        <button
          type="button"
          className="btn btn-sm"
          disabled={!who.trim() || !filtered.length || assign.isPending}
          onClick={() => assign.mutate({ reviewer: who.trim(), case_ids: filtered.map((c) => c.case_id), kind: 'assign' }, { onError: (e) => toastProblem(e) })}
        >
          {t('observers.assignFiltered', { count: filtered.length })}
        </button>
      </div>
      {data && Object.keys(data.cases).length ? (
        <ul className="muted small">
          {Object.entries(data.cases).map(([reviewer, cases]) => (
            <li key={reviewer}>{t('observers.progress', { reviewer, done: data.decided[reviewer] ?? 0, total: cases.length })}</li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}

const fmt = (v: number | null) => (v === null ? '—' : v.toFixed(2))

/** The agreement tab: observed agreement and kappa per target among the chosen reviewers */
export function AgreementEditor() {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const everyone = useAgreement(pid, []).data?.reviewers ?? []
  const [chosen, setChosen] = useState<string[] | null>(null)
  const picked = chosen ?? everyone
  const report = useAgreement(pid, chosen ?? [])
  const toggle = (r: string) => setChosen(picked.includes(r) ? picked.filter((x) => x !== r) : [...picked, r].sort())
  return (
    <div className="agreement">
      <h2>{t('observers.agreement')}</h2>
      <fieldset className="row wrap">
        <legend>{t('observers.reviewers')}</legend>
        {everyone.map((r) => (
          <label key={r} className="row">
            <input type="checkbox" checked={picked.includes(r)} onChange={() => toggle(r)} />
            {r}
          </label>
        ))}
      </fieldset>
      {report.error ? <ProblemCard error={report.error} /> : null}
      {report.data ? (
        <>
          <p className="muted">{t(`observers.method.${report.data.method ?? 'cohen'}`)}</p>
          <table className="table">
            <thead><tr><th>{t('observers.target')}</th><th>{t('observers.n')}</th><th>{t('observers.observed')}</th><th>{t('observers.kappa')}</th></tr></thead>
            <tbody>
              {[report.data.overall, ...report.data.by_target].map((a) => (
                <tr key={a.target}>
                  <td>{a.target === 'all' ? t('observers.all') : a.target}</td>
                  <td className="num">{a.n}</td>
                  <td className="num">{fmt(a.observed)}</td>
                  <td className="num">{fmt(a.kappa)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
    </div>
  )
}
