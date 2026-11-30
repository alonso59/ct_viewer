// The data browser tab: subjects, their studies and series in three linked tables (UX audit 4.3).
// A subject is the DICOM patient, else the imported case; a study is a DICOM exam of a case, else
// the case; a series is a scan. Selected series go to the Explorer, where every task can use them.
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useCase, useCases, type CaseSummary, type ItemRecord } from '../../api'
import { StatusBadge, groupScans } from '../../lib'
import { useWorkbench } from '../../shell'
import { openItem, showItemsInExplorer } from './navigate'

interface Study {
  key: string
  caseId: string
  /** A DICOM exam (with its day from the first scan, when known), else the whole case */
  exam: boolean
  day: number | null
  series: ItemRecord[]
}

/** The studies of one case: its DICOM exams, else the whole case */
export function studiesOf(caseId: string, items: ItemRecord[]): Study[] {
  const exams = new Map<string, { day: number | null; series: ItemRecord[] }>()
  for (const scan of groupScans(items.filter((i) => i.scope === 'complete'))) {
    const exam = scan.groups.find((g) => g.kind === 'exam')
    const key = exam?.kind === 'exam' ? exam.uid : ''
    const entry = exams.get(key) ?? { day: exam?.kind === 'exam' ? exam.day : null, series: [] }
    entry.series.push(...scan.items.filter((i) => i.scope === 'complete'))
    exams.set(key, entry)
  }
  return [...exams].map(([uid, e]) => ({ key: `${caseId}|${uid}`, caseId, exam: uid !== '', day: e.day, series: e.series }))
}

/** Subjects: cases grouped by DICOM patient, else each case is its own subject */
export function subjectsOf(cases: CaseSummary[]): { id: string; cases: CaseSummary[] }[] {
  const by = new Map<string, CaseSummary[]>()
  for (const c of cases) by.set(c.patient_id ?? c.case_id, [...(by.get(c.patient_id ?? c.case_id) ?? []), c])
  return [...by].map(([id, cs]) => ({ id, cases: cs }))
}

function CaseStudies({ pid, caseId, selected, onSelect }: { pid: string; caseId: string; selected: string | null; onSelect: (s: Study) => void }) {
  const { t } = useTranslation()
  const detail = useCase(pid, caseId).data
  const studies = useMemo(() => studiesOf(caseId, detail?.items ?? []), [caseId, detail])
  return studies.map((s) => (
    <tr key={s.key} aria-selected={selected === s.key} onClick={() => onSelect(s)}>
      <td className="mono">{caseId}</td>
      <td>{s.day !== null ? t('browser.day', { day: s.day }) : t(s.exam ? 'browser.exam' : 'browser.allScans')}</td>
      <td className="num">{s.series.length}</td>
    </tr>
  ))
}

export function DataBrowser() {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const cases = useCases(pid).data
  const subjects = useMemo(() => subjectsOf(cases ?? []), [cases])
  const [subject, setSubject] = useState<string | null>(null)
  const [study, setStudy] = useState<Study | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const current = subjects.find((s) => s.id === subject)
  const toggle = (id: string) => setPicked((p) => (p.has(id) ? new Set([...p].filter((x) => x !== id)) : new Set([...p, id])))
  return (
    <div className="data-browser">
      <section aria-label={t('browser.subjects')}>
        <table className="table">
          <thead><tr><th>{t('browser.subject')}</th><th>{t('browser.cases')}</th><th>{t('browser.review')}</th></tr></thead>
          <tbody>
            {subjects.map((s) => (
              <tr key={s.id} aria-selected={subject === s.id} onClick={() => { setSubject(s.id); setStudy(null) }}>
                <td className="mono">{s.id}</td>
                <td className="num">{s.cases.length}</td>
                <td><StatusBadge status={s.cases[0]!.curation_status} compact /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section aria-label={t('browser.studies')}>
        <table className="table">
          <thead><tr><th>{t('browser.case')}</th><th>{t('browser.study')}</th><th>{t('browser.series')}</th></tr></thead>
          <tbody>
            {current?.cases.map((c) => <CaseStudies key={c.case_id} pid={pid} caseId={c.case_id} selected={study?.key ?? null} onSelect={setStudy} />)}
          </tbody>
        </table>
      </section>
      <section aria-label={t('browser.seriesList')}>
        <div className="data-browser-actions">
          <button type="button" className="btn btn-sm" disabled={!picked.size} onClick={() => showItemsInExplorer([...picked])}>{t('browser.toExplorer', { count: picked.size })}</button>
        </div>
        <table className="table">
          <thead><tr><th /><th>{t('browser.scan')}</th><th>{t('browser.phase')}</th><th>{t('browser.slices')}</th><th>{t('browser.spacing')}</th><th>{t('browser.masks')}</th><th>{t('browser.warnings')}</th></tr></thead>
          <tbody>
            {study?.series.map((i) => (
              <tr key={i.item_id} onDoubleClick={() => openItem(i.case_id, i.item_id, false)}>
                <td><input type="checkbox" aria-label={t('browser.pick', { scan: i.scan_idx })} checked={picked.has(i.item_id)} onChange={() => toggle(i.item_id)} /></td>
                <td className="mono" title={i.item_id}>{i.scan_idx}</td>
                <td>{i.phase.canonical}</td>
                <td className="num">{i.geometry?.shape[2] ?? ''}</td>
                <td className="num">{i.geometry ? i.geometry.spacing.map((v) => v.toFixed(2)).join(' × ') : ''}</td>
                <td className="num">{Object.keys(i.masks ?? {}).length}</td>
                <td className="num">{i.warning_codes.length || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}
