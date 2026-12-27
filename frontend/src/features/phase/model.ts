import type { ItemRecord } from '../../api'

/** The run whose guess is the scan's effective phase, when it is the active `analyzer.phase` run
 *  (phase source `analyzer:{run_id}`) */
export function guessRun(phase: Pick<ItemRecord['phase'], 'source'>, activeRun: string | null | undefined): string | null {
  const m = /^analyzer:(.+)$/.exec(phase.source)
  return m?.[1] && m[1] === activeRun ? m[1] : null
}

/** Nobody has confirmed the phase: an analyzer run or the imported metadata guessed it */
export const isGuess = (phase: Pick<ItemRecord['phase'], 'source'>) => phase.source === 'phase_guess' || phase.source.startsWith('analyzer:')

/** How "Accept guess" records the scan's effective phase: as the active `analyzer.phase` run's guess
 *  or the imported metadata's `phase_guess`; null for a run no longer active, whose guess is
 *  accepted as a plain selection */
export function guessAccept(
  phase: Pick<ItemRecord['phase'], 'source'>,
  activeRun: string | null | undefined,
): { source: 'analyzer_accept'; accepted_run_id: string } | { source: 'guess_accept' } | null {
  const run = guessRun(phase, activeRun)
  if (run) return { source: 'analyzer_accept', accepted_run_id: run }
  return phase.source === 'phase_guess' ? { source: 'guess_accept' } : null
}
