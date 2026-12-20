import type { StoreApi } from 'zustand'

interface Kept<P> {
  pid: string | null
  byProject: Record<string, P>
}

/** UI state each project keeps for itself across reloads. `open` shows a project's own copy of the
 *  fields (`defaults` the first time) and resets `transient`; `keep` saves every change of a field
 *  into the open project's copy. */
export function perProject<P extends object, T extends object = object>(defaults: P, transient?: T) {
  const keys = Object.keys(defaults) as (keyof P)[]
  const pick = (value: (k: keyof P) => unknown) => Object.fromEntries(keys.map((k) => [k, value(k)])) as P
  return {
    open: (byProject: Record<string, P>, pid: string) => ({ pid, ...transient, ...pick((k) => byProject[pid]?.[k] ?? defaults[k]) }) as { pid: string } & T & P,
    keep: <S extends P & Kept<P>>(store: StoreApi<S>) =>
      store.subscribe((s, prev) => {
        if (s.pid && keys.some((k) => s[k] !== prev[k])) store.setState({ byProject: { ...s.byProject, [s.pid]: pick((k) => s[k]) } } as Partial<S>)
      }),
  }
}
