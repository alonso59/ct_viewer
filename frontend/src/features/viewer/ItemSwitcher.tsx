// A scan is named by its number and series; its phase is a review task, shown in the list only as a note.
import * as Menu from '@radix-ui/react-dropdown-menu'
import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'

import type { ItemRecord, Phase } from '../../api'
import { groupScans, modalityText, namedComponent, PhaseChip, scanGroupLabel, toolbarKeyDown, type ScanGroup } from '../../lib'
import { bindingOf, formatChord, registry } from '../../shell'
import { Icon, codicon } from '../../theme'

interface ScanInfo {
  idx: string
  phase: Phase
  modality: string | null
  component: string | null
  description: string
  slices: number | null
  /** Series part (`t2`, `b800`), when the series holds several */
  part: string | null
  groups: ScanGroup[]
}

/** One entry per scan of the case, by exam, series and part; its facts come from the full-volume item */
export function scansOf(items: ItemRecord[]): ScanInfo[] {
  return groupScans(items).map(({ scanIdx, part, groups, items: its }) => {
    const full = its.find((i) => i.scope === 'complete') ?? its[0]!
    const d = full.extra?.series_description
    return {
      idx: scanIdx,
      phase: full.phase.canonical,
      modality: full.modality ?? null,
      component: namedComponent(full),
      // a grouped series names its description once, on its heading
      description: typeof d === 'string' && !groups.some((g) => g.kind === 'series') ? d : '',
      slices: full.geometry?.shape[2] ?? null,
      part,
      groups,
    }
  })
}

/** The headings to show before a scan: those of its groups that differ from the previous scan's */
function newHeadings(s: ScanInfo, prev: ScanInfo | undefined): ScanGroup[] {
  const i = s.groups.findIndex((g, d) => prev?.groups[d]?.key !== g.key)
  return i < 0 ? [] : s.groups.slice(i)
}

/** The item matching `f` that keeps the current scope and side, else the first that matches */
const keeping = (items: ItemRecord[], current: ItemRecord, f: (i: ItemRecord) => boolean) =>
  items.find((i) => f(i) && i.scope === current.scope && i.side === current.side) ?? items.find(f)

/** The item to show in the next (1) or previous (-1) scan of the case */
export function neighborScan(items: ItemRecord[], current: ItemRecord, d: 1 | -1): ItemRecord | undefined {
  const scans = scansOf(items)
  const to = scans[scans.findIndex((s) => s.idx === current.scan_idx) + d]
  return to && keeping(items, current, (i) => i.scan_idx === to.idx)
}

function ScanStep({ items, current, onPick, d, command, icon }: { items: ItemRecord[]; current: ItemRecord; onPick: (id: string) => void; d: 1 | -1; command: string; icon: string }) {
  const { t } = useTranslation()
  const to = neighborScan(items, current, d)
  const c = registry.commands.get(command)
  const label = t(d > 0 ? 'viewer.scanNext' : 'viewer.scanPrev')
  return (
    <button type="button" className="icon-btn" aria-label={label} title={c ? `${label} ${formatChord(bindingOf(c))}` : label} disabled={!to} onClick={() => to && onPick(to.item_id)}>
      <Icon spec={codicon(icon)} />
    </button>
  )
}

export function ItemSwitcher({ items, current, onPick }: { items: ItemRecord[]; current: ItemRecord; onPick: (id: string) => void }) {
  const { t } = useTranslation()
  const scanMeta = (s: ScanInfo) => [s.part, s.modality ? modalityText(t, s.modality, s.component) : null, s.slices != null ? t('viewer.scanSlices', { n: s.slices }) : null, s.description].filter(Boolean).join(' · ')
  const scans = scansOf(items)
  const at = scans.findIndex((s) => s.idx === current.scan_idx)
  const place = scans.length > 1 ? { n: at + 1, total: scans.length } : null
  const inScan = items.filter((i) => i.scan_idx === current.scan_idx)
  const hasVoi = inScan.some((i) => i.scope === 'voi')
  const sides = inScan.filter((i) => i.scope === 'voi').map((i) => i.side)
  const pick = (f: (i: ItemRecord) => boolean) => {
    const target = keeping(items, current, f)
    if (target) onPick(target.item_id)
  }
  const goScan = (idx: string) => pick((i) => i.scan_idx === idx)
  const inCurrentScan = (scope: ItemRecord['scope']) => (i: ItemRecord) => i.scan_idx === current.scan_idx && i.scope === scope
  return (
    <div className="switcher" role="toolbar" aria-label={t('viewer.itemSwitcher')} onKeyDown={toolbarKeyDown}>
      <ScanStep items={items} current={current} onPick={onPick} d={-1} command="viewer.prevScan" icon="chevron-left" />
      <ScanStep items={items} current={current} onPick={onPick} d={1} command="viewer.nextScan" icon="chevron-right" />
      <Menu.Root>
        {/* names hold what the trigger and items show (WCAG 2.5.3) */}
        <Menu.Trigger className="header-select" aria-label={[t('viewer.scanIndex', { scan: current.scan_idx }), scans[at]?.part, place && t('nav.place', place)].filter(Boolean).join(' ')} title={[place && t('viewer.scanPlace', place), t('viewer.scanPick')].filter(Boolean).join(' · ')}>
          <span className="mono">{current.scan_idx}</span> {scans[at]?.part ? <span>{scans[at].part}</span> : null} {place ? <span className="muted">{t('nav.place', place)}</span> : null}
          <Icon spec={codicon('chevron-down')} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content className="overlay menu scan-menu" sideOffset={4} align="start">
            {scans.map((s, n) => (
              <Fragment key={s.idx}>
                {newHeadings(s, scans[n - 1]).map((g) => (
                  <Menu.Label key={g.key} className="menu-label scan-group" data-depth={s.groups.indexOf(g)} title={'uid' in g ? g.uid : undefined}>
                    {scanGroupLabel(t, g)}
                  </Menu.Label>
                ))}
                <Menu.Item className="menu-item" data-depth={s.groups.length} aria-label={[t('viewer.scanIndex', { scan: s.idx }), scanMeta(s), s.phase === 'UNK' ? null : s.phase].filter(Boolean).join(' ')} onSelect={() => goScan(s.idx)}>
                  <Icon spec={codicon(s.idx === current.scan_idx ? 'check' : 'blank')} />
                  <span className="mono">{s.idx}</span> <span className="scan-meta">{scanMeta(s)}</span>
                  {s.phase === 'UNK' ? null : <PhaseChip phase={s.phase} />}
                </Menu.Item>
              </Fragment>
            ))}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      <span className="switcher-sep" />
      <div className="seg" role="group" aria-label={t('viewer.scope')}>
        <button type="button" data-scope="complete" aria-pressed={current.scope === 'complete'} title={t('viewer.scopeFullHelp')} onClick={() => pick(inCurrentScan('complete'))}>
          {t('item.full')}
        </button>
        <button type="button" data-scope="voi" aria-pressed={current.scope === 'voi'} disabled={!hasVoi} title={hasVoi ? t('viewer.scopeVoiHelp') : t('viewer.scopeNoVoi')} onClick={() => pick(inCurrentScan('voi'))}>
          {t('item.voi')}
        </button>
      </div>
      {current.scope === 'voi' ? (
        <div className="seg" role="group" aria-label={t('viewer.side')}>
          {sides.map((s) => (
            <button key={s} type="button" aria-pressed={current.side === s} onClick={() => pick((i) => inCurrentScan('voi')(i) && i.side === s)}>
              {s}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
