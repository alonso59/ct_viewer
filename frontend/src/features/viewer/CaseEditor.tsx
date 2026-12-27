// Case editor tab: header (case and scan navigation, scope, review status) + the NiiVue viewer.
import { useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { api, ProblemError, useCase, useProject, useSegmentations, viewPath, type CaseDetail, type ItemRecord } from '../../api'
import { CaseRollupBadge, ProblemCard } from '../../lib'
import { bindingOf, formatChord, pinEditor, registry, runCommand, updateActiveParams, useWorkbench, type EditorProps } from '../../shell'
import { resolveSeg, segChoiceFor, useLastItem, useViewerSync } from '../../state'
import { Icon, codicon } from '../../theme'
import { useLoadBudget } from './budget'
import { CaseNav } from './CaseNav'
import { ItemSwitcher } from './ItemSwitcher'
import { RecycleScan } from './RecycleScan'
import { ViewerSurface, viewerFocusProps } from './ViewerSurface'
import { setLabels } from './model/labels'
import './viewer.css'

export interface CaseParams {
  caseId: string
  /** none: the scan last viewed */
  itemId?: string | null
  preview?: boolean
}

/** Volumes are streamed as the original file bytes */
const API = '/api/v1'
const itemUrl = (pid: string, iid: string, what: 'image' | 'mask') => viewPath(`${API}/projects/${encodeURIComponent(pid)}/items/${encodeURIComponent(iid)}/${what}`)

/** Warning codes that mean the image cannot be opened at all */
const FATAL_CODES = ['missing_path', 'unreadable_file', 'outside_root']

/** What a case opens on: the item last viewed in it, else its first scan (which the server names) */
export function defaultItem({ items, summary }: Pick<CaseDetail, 'items' | 'summary'>, last?: string): ItemRecord | undefined {
  return (
    items.find((i) => i.item_id === last && i.status !== 'excluded_upstream') ??
    items.find((i) => i.item_id === summary.thumb_item_id) ??
    items.find((i) => i.status !== 'excluded_upstream') ??
    items[0]
  )
}

export function CaseEditor({ params, panelId, active }: EditorProps<CaseParams>) {
  const { t } = useTranslation()
  const pid = useWorkbench((s) => s.pid) ?? ''
  const { data, isLoading, isSuccess, fetchStatus, isError, error, refetch } = useCase(pid, params.caseId)
  const project = useProject(pid)
  const set = useViewerSync((s) => s.set)
  const loaded = useLoadBudget(panelId, active)

  const caseKey = `${pid}|${params.caseId}`
  // read, not subscribed: a tab beside this one that moves to another scan must not move this one
  const current = useMemo(
    () => data && (data.items.find((i) => i.item_id === params.itemId) ?? defaultItem(data, useLastItem.getState().byCase[caseKey])),
    [data, params.itemId, caseKey],
  )
  const iid = current?.item_id ?? ''
  const scope = current?.scope ?? 'complete'
  const storedChoice = useViewerSync((s) => segChoiceFor(s.segChoice, pid, scope, !!current?.masks.imported))
  const sets = useSegmentations(pid).data
  const defaultSeg = sets === undefined
    ? (project.data?.default_seg ?? 'imported')
    : (sets.find((set) => set.seg_id === project.data?.default_seg)?.seg_id ?? sets[0]?.seg_id ?? '')
  const chosen = sets?.some((set) => set.seg_id === storedChoice) ? storedChoice : undefined
  const masks = current?.masks
  const { seg: shownSeg, missing } = useMemo(
    () => defaultSeg ? resolveSeg(masks ?? {}, chosen, defaultSeg, scope) : { seg: null, missing: null },
    [masks, chosen, defaultSeg, scope],
  )
  const segId = shownSeg ?? chosen ?? defaultSeg
  const segmentation = sets?.find((s) => s.seg_id === segId)
  const mapping = segmentation?.label_mapping
  const removedKey = segmentation?.removed_labels?.join(',') ?? ''
  const meshUrl = useMemo(
    () => (label: number) => viewPath(`${API}/projects/${encodeURIComponent(pid)}/items/${encodeURIComponent(iid)}/mesh/${label}?smooth=1${segId ? `&seg=${encodeURIComponent(segId)}` : ''}&labels=${encodeURIComponent(removedKey)}`),
    [pid, iid, segId, removedKey],
  )
  const labels = useMemo(() => setLabels(project.data?.label_map ?? [], mapping).filter((label) => !segmentation?.removed_labels?.includes(label.value)), [project.data, mapping, segmentation])
  const shown = useMemo(() => (current ? { ...current, mask: current.masks[segId] ?? null } : null), [current, segId])

  useEffect(() => {
    if (active && current) set({ activeCaseId: params.caseId, activeItemId: current.item_id, activeItemScope: current.scope, shownSeg })
    // While the new case loads, no item is active, so a curation key cannot land on the previous case
    else if (active && useViewerSync.getState().activeCaseId !== params.caseId) set({ activeCaseId: params.caseId, activeItemId: null, shownSeg: null })
  }, [active, current, params.caseId, set, shownSeg])

  useEffect(() => {
    if (active && iid) useLastItem.getState().viewed(caseKey, iid)
  }, [active, iid, caseKey])
  // Each browser remembers its own last item, so the tab names the one it shows: a copied link then
  // shows everyone the same scan. An item the tab names but the case lacks is replaced too (recycled,
  // or gone after a new import), once the case is up to date: a refetch that failed or waits for the
  // network leaves an old list, which may lack a scan that exists.
  const upToDate = isSuccess && fetchStatus === 'idle'
  useEffect(() => {
    if (active && iid && (!params.itemId || (params.itemId !== iid && upToDate))) updateActiveParams(panelId, { itemId: iid }, true)
  }, [active, iid, params.itemId, upToDate, panelId])

  // After Alt+↓ the focus may be left on nothing (the old tab's viewer is gone); keep
  // it in the case editor so Tab / screen readers continue here. A focused Explorer tree keeps it.
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = document.activeElement
    if (active && (!el || el === document.body)) root.current?.focus({ preventScroll: true })
  }, [active, params.caseId, params.itemId, isLoading])

  const pick = (itemId: string) => {
    updateActiveParams(panelId, { itemId })
    pinEditor(panelId)
  }

  if (isLoading)
    return (
      // the tab's frame while the case loads, so nothing jumps when it arrives
      <div className="case-editor" aria-busy="true">
        <div className="case-header">
          <CaseNav caseId={params.caseId} itemId={params.itemId ?? null} />
          <span className="muted">{t('common.loading')}</span>
        </div>
        <div className="case-skeleton" />
      </div>
    )
  if (isError || !data || !current) {
    const p = error instanceof ProblemError ? error : null
    const failed = isError && p?.status !== 404
    const empty = !isError && !!data
    const problem = failed
      ? new ProblemError(p?.status ?? 0, p?.type ?? 'unknown', t(`problemTitle.${p?.type ?? 'unknown'}`, { defaultValue: p?.title }), p?.detail ?? (error instanceof Error ? error.message : undefined), ['quick_open', 'close_tab'])
      : new ProblemError(404, 'not-found', t(empty ? 'viewer.caseEmpty' : 'viewer.caseNotFound'), t(empty ? 'viewer.caseEmptyHelp' : 'viewer.caseNotFoundHelp', { id: params.caseId }), ['quick_open', 'close_tab'])
    const quick = registry.commands.get('workbench.quickOpen')
    return (
      <div className="case-editor">
        <div className="case-header">
          <CaseNav caseId={params.caseId} itemId={params.itemId ?? null} />
        </div>
        <div className="case-editor-error">
          <ProblemCard
            error={problem}
            onRetry={failed ? () => void refetch() : undefined}
            labels={{ quick_open: `${t('problemAction.quick_open')}${quick ? ` (${formatChord(bindingOf(quick))})` : ''}` }}
            onAction={{ quick_open: () => runCommand('workbench.quickOpen'), close_tab: () => runCommand('workbench.closeTab') }}
          />
        </div>
      </div>
    )
  }

  const fatal = current.warning_codes.find((c) => FATAL_CODES.includes(c))
  const setName = (id: string) => sets?.find((x) => x.seg_id === id)?.name || id

  return (
    <div className="case-editor" ref={root} {...viewerFocusProps}>
      <div className="case-header">
        <CaseNav caseId={params.caseId} itemId={current.item_id} />
        <span className="switcher-sep" />
        <ItemSwitcher items={data.items.filter((i) => i.status !== 'excluded_upstream')} current={current} onPick={pick} />
        <div className="case-header-status">
          {current.warning_codes.length ? (
            <span className="badge" data-tone="warn" role="img" aria-label={t('viewer.warningCodes', { count: current.warning_codes.length, codes: current.warning_codes.join(', ') })} title={current.warning_codes.join(', ')}>
              <Icon spec={codicon('warning')} />
              {current.warning_codes.length}
            </span>
          ) : null}
          {missing ? (
            <span className="badge" data-tone="warn" role="note">
              {shownSeg ? t('viewer.segMissing', { set: setName(missing), shown: setName(shownSeg) }) : t('viewer.segMissingNone', { set: setName(missing) })}
            </span>
          ) : null}
          <RecycleScan pid={pid} item={current} onRecycled={(itemIds) => {
            const remaining = data.items.filter((i) => !itemIds.includes(i.item_id) && i.status !== 'excluded_upstream')
            const next = remaining.find((i) => i.scan_idx === current.scan_idx && i.scope === current.scope)
              ?? remaining.find((i) => i.scan_idx === current.scan_idx)
              ?? remaining[0]
            if (next) pick(next.item_id)
            else runCommand('workbench.closeTab')
          }} />
          <CaseRollupBadge summary={data.summary} />
        </div>
      </div>
      {fatal || current.status === 'missing' ? (
        <div className="case-editor-error">
          <ProblemCard
            error={new ProblemError(409, fatal ?? 'missing_path', t(`warning.${fatal ?? 'missing_path'}`), t('viewer.fileError', { ref: current.image?.ref ?? '—' }), ['relink_root', 'show_problems'])}
            onAction={{ relink_root: () => runCommand('project.relink'), show_problems: () => runCommand('panel.show.problems') }}
          />
        </div>
      ) : (
        <ViewerSurface
          item={shown ?? current}
          imageUrl={itemUrl(pid, current.item_id, 'image')}
          maskUrl={shownSeg ? `${itemUrl(pid, current.item_id, 'mask')}?seg=${encodeURIComponent(shownSeg)}&labels=${encodeURIComponent(removedKey)}` : undefined}
          labels={labels}
          meshUrl={meshUrl}
          active={active}
          loaded={loaded}
          tags={current.extra.dicom_sidecar ? () => api.dicomTags(pid, current.item_id) : undefined}
          memoryKey={`${pid}|${current.item_id}`}
        />
      )}
    </div>
  )
}
