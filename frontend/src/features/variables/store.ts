import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { perProject } from '../../state'

type Dialog = 'derived' | null

interface ProjectState {
  q: string
  /** Sections by their open state; a section not here has its default */
  collapsed: Record<string, boolean>
}

interface VariablesUi extends ProjectState {
  /** The project whose filter and sections these are */
  pid: string | null
  /** Each project's filter and sections, kept across reloads */
  byProject: Record<string, ProjectState>
  dialog: Dialog
  /** Show a project's own filter and sections (none the first time) */
  openProject: (pid: string) => void
  setQ: (q: string) => void
  toggleSection: (section: string, shut: boolean) => void
  openDialog: (d: Dialog) => void
}

const kept = perProject<ProjectState>({ q: '', collapsed: {} })

export const useVariablesUi = create<VariablesUi>()(persist((set) => ({
  pid: null,
  byProject: {},
  q: '',
  collapsed: {},
  dialog: null,
  openProject: (pid) => set((s) => kept.open(s.byProject, pid)),
  setQ: (q) => set({ q }),
  toggleSection: (section, shut) => set((s) => ({ collapsed: { ...s.collapsed, [section]: shut } })),
  openDialog: (dialog) => set({ dialog }),
}), { name: 'rw.variables.state', partialize: ({ byProject }) => ({ byProject }) }))

kept.keep(useVariablesUi)
