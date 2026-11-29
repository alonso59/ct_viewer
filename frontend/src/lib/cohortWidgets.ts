// Chart slots of the cohort view. A plugin (the dashboards) registers a component per slot with
// `registry.widget`; without one the cohort shows its tables and a notice instead of the chart.
import type { UseQueryResult } from '@tanstack/react-query'

import type { CohortBalance, CohortSummary, CohortTimeline } from '../api'

type QueryState = Pick<UseQueryResult<unknown>, 'isLoading' | 'error' | 'data' | 'isFetching'>

export const COHORT_WIDGETS = {
  valueSummary: 'cohort.valueSummary',
  contingency: 'cohort.contingency',
  timeline: 'cohort.timeline',
} as const

export interface ValueSummaryProps {
  name: string
  summary: CohortSummary | undefined
  query: QueryState
  onPick: (value: string) => void
}

export interface ContingencyProps {
  name: string
  balance: CohortBalance | undefined
  query: QueryState
}

export interface TimelineProps {
  timeline: CohortTimeline
}
