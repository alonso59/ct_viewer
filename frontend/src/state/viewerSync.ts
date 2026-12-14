// Viewer state shared by the tool bar, status bar, inspector and the case editor.
import { create } from 'zustand'

type SlicePlane = 'axial' | 'sagittal' | 'coronal'
import { persist } from 'zustand/middleware'

export type LayoutId =
  | 'four-up'
  | 'conventional'
  | 'three-mpr'
  | 'one-up-axial'
  | 'one-up-sagittal'
  | 'one-up-coronal'
  | 'one-up-3d'
const LAYOUT_CYCLE: LayoutId[] = ['four-up', 'conventional', 'three-mpr', 'one-up-axial']
export type ViewerTool = 'pan' | 'window' | 'crosshair' | 'zoom' | 'distance' | 'angle' | 'roi'
export type ViewportId = 'axial' | 'sagittal' | 'coronal' | '3d'
type ItemScope = 'complete' | 'voi'

// [ww, wl]
export const WL_PRESETS = {
  soft_tissue: [400, 50],
  bone: [1800, 400],
  lung: [1500, -600],
  brain: [80, 40],
  kidney: [500, 100],
} as const
type WlPreset = keyof typeof WL_PRESETS | 'custom'

/** The built-in preset with exactly this window, if any */
export const presetOf = (ww: number, wl: number) => (Object.keys(WL_PRESETS) as (keyof typeof WL_PRESETS)[]).find((p) => WL_PRESETS[p][0] === ww && WL_PRESETS[p][1] === wl)

/** Display options of the 2D tiles (project `display` or Open-mode defaults) */
export interface ViewerDisplay {
  invert: boolean
  slab: { mode: 'none' | 'mip' | 'minip' | 'avg'; mm: number }
  interpolation: 'linear' | 'nearest'
  convention: 'radiological' | 'neurological'
}

/** Use the chosen set, falling back to the scope's default when necessary. */
export function resolveSeg(masks: Record<string, unknown>, chosen: string | undefined, defaultSeg: string, scope: ItemScope = 'complete'): { seg: string | null; missing: string | null } {
  const fallback = scope === 'voi' && masks.imported ? 'imported' : defaultSeg
  const want = chosen ?? fallback
  if (masks[want]) return { seg: want, missing: null }
  if (masks[fallback]) return { seg: fallback, missing: want }
  return { seg: null, missing: Object.keys(masks).length > 0 ? want : null }
}

export function segChoiceFor(choices: Record<string, string>, pid: string, scope: ItemScope, hasImported = false): string | undefined {
  const legacy = choices[pid]
  return choices[`${pid}:${scope}`] ?? (scope === 'complete' && (legacy !== 'imported' || hasImported) ? legacy : undefined)
}

/** The set whose labels the viewer shows: the one on screen, else the stored choice, else the default */
export function shownSegId(s: Pick<ViewerSyncState, 'shownSeg' | 'segChoice' | 'activeItemScope'>, pid: string, defaultSeg: string | undefined): string | undefined {
  return s.shownSeg ?? segChoiceFor(s.segChoice, pid, s.activeItemScope) ?? defaultSeg
}

interface WindowPreset {
  name: string
  ww: number
  wl: number
}

export interface CursorReadout {
  ijk: [number, number, number]
  ras: [number, number, number]
  value: number
  label: number
  /** The label's name from the shown labels, when it has one */
  labelName?: string
}

interface ViewerSyncState {
  activeCaseId: string | null
  activeItemId: string | null
  activeItemScope: ItemScope
  /** Explicit set choices per project and item scope, kept across reloads. */
  segChoice: Record<string, string>
  chooseSeg: (pid: string, segId: string, scope?: ItemScope) => void
  /** The set whose mask is on screen for the active item, i.e. the `seg_id` of mask
   *  decisions; null = no mask shown (set by the case editor) */
  shownSeg: string | null
  tool: ViewerTool
  layout: LayoutId
  maximized: ViewportId | null
  ww: number
  wl: number
  preset: WlPreset
  overlay: boolean
  outline: boolean
  crosshair: boolean
  overlayOpacity: number
  labelVisibility: Record<number, boolean>
  labelOpacity: Record<number, number>
  resetToken: number
  /** Display-only modality chosen for items without one, keyed by `modalityKey(item)` */
  modalityOverride: Record<string, string>
  /** Modality of the visible viewer's item; `assumed` = the item has none (selector shown);
   *  `component` = the MR image component worth naming (not magnitude) */
  activeModality: { key: string; value: string; assumed: boolean; component: string | null } | null
  display: ViewerDisplay
  /** Initial CT window (project `display.wl.CT`, else soft tissue) */
  ctWindow: [number, number]
  /** Project W/L presets (`display.wl_presets`); empty = the built-in presets */
  customPresets: WindowPreset[]
  /** Open on the DICOM header window when the item has one */
  useDicomWindow: boolean
  /** The modality assumed for items without one */
  defaultModality: string
  /** Bumping it clears the measurements of the visible viewer */
  measureClear: number
  /** The 2D views' position: crosshair (patient mm) and the 1-based slice of each plane */
  position: { ras: [number, number, number]; slices: Partial<Record<SlicePlane, number>> } | null
  /** A request to show a slice; `token` makes a repeat count */
  gotoSlice: { plane: SlicePlane; index: number; token: number } | null
  /** 1-based slices to mark on each plane's slice bar (e.g. pinned comments) */
  sliceMarks: Partial<Record<SlicePlane, number[]>>
  set: (patch: Partial<ViewerSyncState>) => void
  setModality: (key: string, modality: string) => void
  setPreset: (p: keyof typeof WL_PRESETS) => void
  setWindow: (ww: number, wl: number) => void
  cycleLayout: () => void
  toggleLabel: (value: number, fallback: boolean) => void
  reset: () => void
}

export const useViewerSync = create<ViewerSyncState>()(persist((set, get) => ({
  activeCaseId: null,
  activeItemId: null,
  activeItemScope: 'complete',
  segChoice: {},
  chooseSeg: (pid, segId, scope) => set((s) => ({
    segChoice: { ...s.segChoice, [`${pid}:${scope ?? s.activeItemScope}`]: segId },
  })),
  shownSeg: null,
  tool: 'crosshair',
  layout: 'four-up',
  maximized: null,
  ww: 400,
  wl: 50,
  preset: 'soft_tissue',
  overlay: true,
  outline: false,
  crosshair: true,
  overlayOpacity: 1,
  labelVisibility: {},
  labelOpacity: {},
  resetToken: 0,
  modalityOverride: {},
  activeModality: null,
  display: { invert: false, slab: { mode: 'none', mm: 10 }, interpolation: 'linear', convention: 'radiological' },
  ctWindow: [400, 50],
  customPresets: [],
  useDicomWindow: false,
  defaultModality: 'CT',
  measureClear: 0,
  position: null,
  gotoSlice: null,
  sliceMarks: {},
  set: (patch) => set(patch),
  setModality: (key, modality) =>
    set((s) => ({
      modalityOverride: { ...s.modalityOverride, [key]: modality },
      activeModality: s.activeModality?.key === key ? { ...s.activeModality, value: modality } : s.activeModality,
    })),
  setPreset: (p) => set({ preset: p, ww: WL_PRESETS[p][0], wl: WL_PRESETS[p][1] }),
  setWindow: (ww, wl) => set({ ww: Math.max(1, Math.round(ww)), wl: Math.round(wl), preset: 'custom' }),
  cycleLayout: () => {
    const i = LAYOUT_CYCLE.indexOf(get().layout)
    set({ layout: LAYOUT_CYCLE[(i + 1) % LAYOUT_CYCLE.length] ?? 'four-up', maximized: null })
  },
  toggleLabel: (value, fallback) =>
    set((s) => ({ labelVisibility: { ...s.labelVisibility, [value]: !(s.labelVisibility[value] ?? fallback) } })),
  // a non-CT image resets to its own percentile window, which only the viewer can compute
  reset: () =>
    set((s) => {
      if (s.activeModality && s.activeModality.value !== 'CT') return { resetToken: s.resetToken + 1, maximized: null }
      const soft = s.ctWindow[0] === WL_PRESETS.soft_tissue[0] && s.ctWindow[1] === WL_PRESETS.soft_tissue[1]
      return { resetToken: s.resetToken + 1, maximized: null, ww: s.ctWindow[0], wl: s.ctWindow[1], preset: soft ? 'soft_tissue' : 'custom' }
    }),
}), { name: 'rw.viewer.sets', partialize: ({ segChoice }) => ({ segChoice }) }))
