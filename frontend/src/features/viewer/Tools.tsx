import * as Menu from '@radix-ui/react-dropdown-menu'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'

import { IconButton, NumberInput, saveBlob } from '../../lib'
import { bindingOf, formatChord, registry, runCommand, useWorkbench } from '../../shell'
import { useViewerSync, WL_PRESETS, type LayoutId, type ViewerTool } from '../../state'
import { CtIcon, Icon, codicon, ct, type CtIconName, type IconSpec } from '../../theme'
import { useViewerLocal, useViewerRuntime } from './local'
import { ModalityBadge } from './ModalityBadge'
import { isCt } from './model/wl'
import { applyAutoWindow } from './window'

/** HU presets fit CT only; any other image gets its percentile window */
export const useCtWindowing = () => useViewerSync((s) => isCt({ modality: s.activeModality?.value ?? null }))
function autoWindow() {
  const handle = useViewerRuntime.getState().active
  if (handle) applyAutoWindow(handle)
}

// Enabled while a viewer is visible: a case tab or Open mode
export const useEnabled = () => useViewerRuntime((s) => s.active !== null)
/** The viewer group is shown only while the active editor is a viewer (a case
 *  tab, also while it loads, or Open mode); other editors leave the tool bar empty */
export const useShown = () => {
  const viewer = useEnabled()
  const caseTab = useWorkbench((s) => s.active?.type === 'case')
  return viewer || caseTab
}
/** A command's keys as shown, for tooltips */
export const commandChord = (id: string) => {
  const c = registry.commands.get(id)
  return c ? formatChord(bindingOf(c)) : undefined
}

const TOOLS: { id: ViewerTool; icon: IconSpec; cmd: string }[] = [
  { id: 'pan', icon: codicon('move'), cmd: 'viewer.tool.pan' },
  { id: 'window', icon: ct('window-level'), cmd: 'viewer.tool.window' },
  { id: 'crosshair', icon: ct('crosshair'), cmd: 'viewer.tool.crosshair' },
  { id: 'zoom', icon: codicon('zoom-in'), cmd: 'viewer.tool.zoom' },
]

export function ToolGroup() {
  const { t } = useTranslation()
  const tool = useViewerSync((s) => s.tool)
  const set = useViewerSync((s) => s.set)
  const enabled = useEnabled()
  const shown = useShown()
  if (!shown) return null
  return (
    <>
      {TOOLS.map((x) => (
        <IconButton key={x.id} icon={x.icon} label={t(`viewer.tool.${x.id}`)} shortcut={commandChord(x.cmd)} pressed={enabled && tool === x.id} disabled={!enabled} onClick={() => set({ tool: x.id })} />
      ))}
      <span className="toolbar-sep" />
    </>
  )
}

const LAYOUT_ICONS: Record<LayoutId, CtIconName> = {
  'four-up': 'layout-four-up',
  conventional: 'layout-conventional',
  'three-mpr': 'layout-three-mpr',
  'one-up-axial': 'plane-axial',
  'one-up-sagittal': 'plane-sagittal',
  'one-up-coronal': 'plane-coronal',
  'one-up-3d': 'view-3d',
}

export function LayoutMenu() {
  const { t } = useTranslation()
  const layout = useViewerSync((s) => s.layout)
  const set = useViewerSync((s) => s.set)
  const enabled = useEnabled()
  const shown = useShown()
  if (!shown) return null
  return (
    <>
      <Menu.Root>
        <Menu.Trigger className="toolbar-select" disabled={!enabled} title={`${t('viewer.layoutLabel')} (${commandChord('viewer.cycleLayout') ?? ''})`}>
          <CtIcon name={LAYOUT_ICONS[layout]} />
          {t(`viewer.layout.${layout}`)}
          <Icon spec={codicon('chevron-down')} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content className="overlay menu" sideOffset={4} align="start">
            {(Object.keys(LAYOUT_ICONS) as LayoutId[]).map((l) => (
              <Menu.Item key={l} className="menu-item" onSelect={() => set({ layout: l, maximized: null })}>
                <CtIcon name={LAYOUT_ICONS[l]} />
                {t(`viewer.layout.${l}`)}
                {l === layout ? <span className="kbd"><Icon spec={codicon('check')} /></span> : null}
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      <span className="toolbar-sep" />
    </>
  )
}

export function OverlayToggles() {
  const { t } = useTranslation()
  const { overlay, outline, crosshair, set } = useViewerSync(useShallow(({ overlay, outline, crosshair, set }) => ({ overlay, outline, crosshair, set })))
  const linkZoom = useViewerLocal((s) => s.linkZoom)
  const enabled = useEnabled()
  const shown = useShown()
  if (!shown) return null
  return (
    <>
      <IconButton icon={ct('label-overlay')} label={t('viewer.overlay')} pressed={enabled && overlay} disabled={!enabled} onClick={() => set({ overlay: !overlay })} />
      <IconButton icon={ct('label-outline')} label={t('viewer.outline')} pressed={enabled && outline} disabled={!enabled || !overlay} onClick={() => set({ outline: !outline })} />
      <IconButton icon={ct('crosshair-lines')} label={t('viewer.crosshairToggle')} pressed={enabled && crosshair} disabled={!enabled} onClick={() => set({ crosshair: !crosshair })} />
      <IconButton icon={codicon('link')} label={t('vw.linkZoom')} pressed={enabled && linkZoom} disabled={!enabled} onClick={() => useViewerLocal.setState({ linkZoom: !linkZoom })} />
      <span className="toolbar-sep" />
    </>
  )
}

interface PresetChoice {
  key: string
  label: string
  title?: string
  values?: readonly [number, number]
  /** Unset for the percentile window, which is computed, not a fixed choice */
  on?: boolean
  apply: () => void
}

/** W/L choices for the visible image: its percentile window unless CT, else the project presets or the built-in ones */
export function usePresetChoices(): PresetChoice[] {
  const { t } = useTranslation()
  const { preset, ww, wl, setPreset, customPresets, setWindow } = useViewerSync(useShallow(({ preset, ww, wl, setPreset, customPresets, setWindow }) => ({ preset, ww, wl, setPreset, customPresets, setWindow })))
  const ctWindowing = useCtWindowing()
  if (!ctWindowing) return [{ key: 'auto', label: t('viewer.wlAuto'), title: t('viewer.wlAutoHelp'), apply: autoWindow }]
  if (customPresets.length) return customPresets.map((p) => ({ key: p.name, label: p.name, values: [p.ww, p.wl], on: p.ww === ww && p.wl === wl, apply: () => setWindow(p.ww, p.wl) }))
  return (Object.keys(WL_PRESETS) as (keyof typeof WL_PRESETS)[]).map((p) => ({ key: p, label: t(`viewer.preset.${p}`), values: WL_PRESETS[p], on: preset === p, apply: () => setPreset(p) }))
}

/** Width and level inputs: labelled fields in the inspector, compact in the tool bar */
export function WindowFields({ toolbar = false }: { toolbar?: boolean }) {
  const { t } = useTranslation()
  const { ww, wl, setWindow } = useViewerSync(useShallow(({ ww, wl, setWindow }) => ({ ww, wl, setWindow })))
  const enabled = useEnabled()
  return (['ww', 'wl'] as const).map((k) => {
    const width = k === 'ww'
    const name = toolbar ? t(width ? 'ct.ww' : 'ct.wlLevel') : t(width ? 'viewer.width' : 'viewer.level')
    const input = (
      <NumberInput
        className="input input-sm num"
        style={toolbar ? undefined : { width: '100%' }}
        min={width ? 1 : undefined}
        aria-label={name}
        disabled={toolbar && !enabled}
        value={width ? ww : wl}
        onChange={(n) => n != null && setWindow(width ? n : ww, width ? wl : n)}
      />
    )
    return toolbar ? (
      <label key={k} className="toolbar-num" title={name}>
        {t(width ? 'ct.w' : 'ct.l')}
        {input}
      </label>
    ) : (
      <label key={k} className="field">
        <span className="field-label">{name}</span>
        {input}
      </label>
    )
  })
}

export function WindowPresets() {
  const { t } = useTranslation()
  const { preset, ww, wl, customPresets } = useViewerSync(useShallow(({ preset, ww, wl, customPresets }) => ({ preset, ww, wl, customPresets })))
  const choices = usePresetChoices()
  const enabled = useEnabled()
  const custom = customPresets.find((p) => p.ww === ww && p.wl === wl)
  const shown = useShown()
  if (!shown) return null
  return (
    <>
      <span className="toolbar-label">{t('viewer.wl')}</span>
      <Menu.Root>
        <Menu.Trigger className="toolbar-select" disabled={!enabled}>
          <CtIcon name="window-level" />
          {custom ? custom.name : preset === 'custom' ? t('viewer.wlCustom', { ww, wl }) : t(`viewer.preset.${preset}`)}
          <Icon spec={codicon('chevron-down')} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content className="overlay menu" sideOffset={4} align="start">
            {choices.map((c) => (
              <Menu.Item key={c.key} className="menu-item" title={c.title} onSelect={c.apply}>
                {c.label}
                {c.values ? <span className="kbd">{t('viewer.wlValues', { ww: c.values[0], wl: c.values[1] })}</span> : null}
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      <ModalityBadge />
      <span className="toolbar-sep" />
    </>
  )
}

export function ResetAndSnapshot() {
  const { t } = useTranslation()
  const enabled = useEnabled()
  const shown = useShown()
  if (!shown) return null
  return (
    <>
      <IconButton icon={codicon('discard')} label={t('viewer.reset')} shortcut={commandChord('viewer.reset')} disabled={!enabled} onClick={() => useViewerSync.getState().reset()} />
      <IconButton icon={codicon('device-camera')} label={t('viewer.screenshot')} disabled={!enabled} onClick={() => void screenshot()} />
      {/* the shortcuts dialog lists the mouse gestures first while a viewer is shown */}
      <IconButton icon={codicon('question')} label={t('viewer.help')} shortcut={commandChord('help.keyboard')} onClick={() => runCommand('help.keyboard')} />
    </>
  )
}

/** PNG of the visible viewports as rendered by the engine (download, no network) */
export async function screenshot() {
  const blob = await useViewerRuntime.getState().active?.screenshot()
  if (!blob) return
  saveBlob(`${useViewerSync.getState().activeItemId ?? 'viewer'}.png`, blob)
}
