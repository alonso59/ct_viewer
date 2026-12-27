import { useMemo } from 'react'

import { api, fetchSettled, keys, queryClient, useCases, type CaseFilter, type CaseSummary } from '../../api'
import { caseMatches, useExplorer } from './store'

/** The Explorer's list, in its order: its conditions apply on the server, its text on the loaded cohort */
export function useExplorerCases(pid: string) {
  const { q, ...conditions } = useExplorer((s) => s.filter)
  const query = useCases(pid, conditions)
  const visible = useMemo(() => query.data?.filter((c) => caseMatches(c, q)), [query.data, q])
  return { query, visible }
}

/** The same list for a command, whether or not the Explorer has been shown */
export async function explorerCases(pid: string, { fresh = false } = {}): Promise<CaseSummary[]> {
  const { q, ...conditions }: CaseFilter = useExplorer.getState().filter
  const key = keys.cases(pid, conditions)
  const cohort = (fresh ? undefined : queryClient.getQueryData<CaseSummary[]>(key)) ?? (await fetchSettled(queryClient, key, () => api.listCases(pid, conditions)))
  return cohort.filter((c) => caseMatches(c, q))
}
