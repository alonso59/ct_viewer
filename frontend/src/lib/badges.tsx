// Primer "Label" pills for curation status, phase and QC severity.
import { useTranslation } from 'react-i18next'

import { useGlossary, type CaseRollup, type CaseSummary, type Phase } from '../api'
import { Icon } from '../theme'

type Tone = 'ok' | 'warn' | 'error' | 'done' | 'accent' | undefined

export const STATUS_TONE: Record<CaseRollup, Tone> = {
  accepted: 'ok',
  needs_minor_correction: 'warn',
  wrong_side_suspected: 'warn',
  needs_major_correction: 'error',
  rejected: 'error',
  missing: 'error',
  cannot_assess: undefined,
  partially_reviewed: 'accent',
  not_reviewed: undefined,
}

const STATUS_ICON: Record<CaseRollup, string> = {
  accepted: 'pass',
  needs_minor_correction: 'warning',
  wrong_side_suspected: 'arrow-swap',
  needs_major_correction: 'error',
  rejected: 'circle-slash',
  missing: 'circle-large-outline',
  cannot_assess: 'eye-closed',
  partially_reviewed: 'pie-chart',
  not_reviewed: 'circle-large-outline',
}

/** `named`: the icon is the only sign of the status there (a list row), so it carries the status as
 *  text for screen readers; inside a labelled button it stays decorative */
export function StatusIcon({ status, named = false }: { status: CaseRollup; named?: boolean }) {
  const { t } = useTranslation()
  const tone = STATUS_TONE[status]
  return (
    <span style={{ color: tone ? `var(--${tone})` : 'var(--fg-muted)', display: 'inline-flex' }}>
      <Icon spec={{ codicon: STATUS_ICON[status] }} />
      {named ? <span className="visually-hidden">{t(`status.${status}`)}</span> : null}
    </span>
  )
}

export function StatusBadge({ status, compact, title }: { status: CaseRollup; compact?: boolean; title?: string }) {
  const { t } = useTranslation()
  return (
    <span className="badge" data-tone={STATUS_TONE[status]} title={title ?? t(`status.${status}`)}>
      {compact ? t(`statusShort.${status}`) : t(`status.${status}`)}
    </span>
  )
}

type Rollup = Pick<CaseSummary, 'curation_status' | 'review_state' | 'n_items_reviewed' | 'n_items_active'>

/** Tooltip of a case rollup: "n of m items reviewed" while partial */
export function rollupTitle(t: (k: string, o?: Record<string, unknown>) => string, c: Rollup): string {
  const status = t(`status.${c.curation_status}`)
  return c.review_state === 'partial' ? t('status.partialOf', { status, done: c.n_items_reviewed, total: c.n_items_active }) : status
}

export function CaseRollupBadge({ summary, compact }: { summary: Rollup; compact?: boolean }) {
  const { t } = useTranslation()
  return <StatusBadge status={summary.curation_status} compact={compact} title={rollupTitle(t, summary)} />
}

export function PhaseChip({ phase, active, onClick }: { phase: Phase; active?: boolean; onClick?: () => void }) {
  const { t } = useTranslation()
  const name = useGlossary()[phase] ?? t(`phase.${phase}`, { defaultValue: phase })
  const tone = phase === 'UNK' ? 'warn' : active ? 'accent' : undefined
  if (!onClick)
    return (
      <span className="badge" data-tone={tone} data-phase={phase} title={name}>
        {phase}
      </span>
    )
  return (
    <button
      type="button"
      className="badge"
      data-tone={tone}
      data-phase={phase}
      aria-pressed={active}
      title={name}
      onClick={onClick}
      style={{ cursor: 'pointer' }}
    >
      {phase}
    </button>
  )
}

/** The image modality as its DICOM code ("CT", "MR · Phase"); an assumed one is marked for checking */
export function ModalityTag({ label, assumed = false }: { label: string; assumed?: boolean }) {
  const { t } = useTranslation()
  return (
    <span className="badge" data-tone={assumed ? 'warn' : undefined} title={t(assumed ? 'viewer.modality.help' : 'viewer.modality.known')}>
      {assumed ? t('viewer.modality.assumed', { modality: label }) : label}
    </span>
  )
}

/** The severity as an icon, and as text for screen readers */
export function SeverityIcon({ severity }: { severity: 'error' | 'warning' | 'info' }) {
  const { t } = useTranslation()
  const tone = severity === 'error' ? 'var(--error)' : severity === 'warning' ? 'var(--warn)' : 'var(--fg-muted)'
  return (
    <span style={{ color: tone, display: 'inline-flex' }}>
      <Icon spec={{ codicon: severity }} />
      <span className="visually-hidden">{t(`severity.${severity}`)}</span>
    </span>
  )
}

// Run and job states: one vocabulary, sentence case
export const RUN_STATES = [
  'queued',
  'waiting_for_runner',
  'waiting_for_resources',
  'running',
  'pausing',
  'paused',
  'cancelling',
  'reconciling',
  'cleanup_pending',
  'completed',
  'completed_with_errors',
  'failed',
  'cancelled',
  'interrupted',
] as const
export type RunState = (typeof RUN_STATES)[number]

export const RUN_TONE: Record<RunState, Tone> = {
  queued: undefined,
  waiting_for_runner: 'warn',
  waiting_for_resources: 'warn',
  running: 'accent',
  pausing: 'warn',
  paused: undefined,
  cancelling: 'warn',
  reconciling: 'warn',
  cleanup_pending: 'error',
  completed: 'ok',
  completed_with_errors: 'warn',
  failed: 'error',
  cancelled: undefined,
  interrupted: 'warn',
}

/** Job or run status → the shared state; a job's `succeeded` reads as Completed */
export function runState(status: string): RunState {
  if (status === 'succeeded') return 'completed'
  return (RUN_STATES as readonly string[]).includes(status) ? (status as RunState) : 'failed'
}

/** i18n key of a run / job state (`runStatus.*`) */
export const runStatusKey = (status: string) => `runStatus.${runState(status)}`

export function RunStatusBadge({ status, title }: { status: string; title?: string }) {
  const { t } = useTranslation()
  const s = runState(status)
  return (
    <span className="badge" data-tone={RUN_TONE[s]} data-status={s} title={title}>
      {t(`runStatus.${s}`)}
    </span>
  )
}
