// The item last viewed in each case, in this browser: the case opens on it, and its scan is the
// case's thumbnail in the Explorer.
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/** Cases remembered; the one viewed longest ago goes first */
export const MAX_CASES = 2000

interface LastItem {
  /** `pid|case` → item id, the most recent last */
  byCase: Record<string, string>
  viewed: (key: string, itemId: string) => void
}

export const useLastItem = create<LastItem>()(persist((set) => ({
  byCase: {},
  viewed: (key, itemId) =>
    set((s) => ({ byCase: Object.fromEntries([...Object.entries(s.byCase).filter(([k]) => k !== key), [key, itemId]].slice(-MAX_CASES)) })),
}), { name: 'rw.case.last' }))

// another window of this browser wrote: take its state, or the next write here would drop it
window.addEventListener('storage', (e) => {
  if (e.key === useLastItem.persist.getOptions().name) void useLastItem.persist.rehydrate()
})
