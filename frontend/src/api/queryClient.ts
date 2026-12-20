import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  // a side-bar view or inspector section kept hidden has no observer: its data outlives a long stay elsewhere
  defaultOptions: { queries: { staleTime: 30_000, gcTime: 30 * 60_000, retry: (n, e) => n < 1 && !(e instanceof Error && 'status' in e) } },
})
