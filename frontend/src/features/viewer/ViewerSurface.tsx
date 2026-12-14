// One case tab's viewer: a single engine canvas under the viewport frames.
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type HTMLAttributes, type PointerEvent as RPointerEvent, type WheelEvent as RWheelEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useShallow } from 'zustand/react/shallow'

import type { ItemRecord, LabelDef } from '../../api'
import { effectiveModality, modalityKey, namedComponent, Progress, useAnnounce } from '../../lib'
import { presetOf, useViewerSync } from '../../state'
import { Icon, codicon } from '../../theme'
import { createViewer, hasWebgl2, VolumeFetchError } from './engine'
import { useViewerLocal, useViewerRuntime } from './local'
import { useItemMemory } from './memory'
import { fetchMesh } from './meshes'
import { isPlane, visibleViewports } from './model/layouts'
import type { LabelStyle, LoadProgress, Plane, TileRect, Vec3, ViewerHandle, ViewportId, ViewState } from './model/types'
import { dicomWindowOf, dragWindow, isCt, keepsWindow, sameGeometry } from './model/wl'
import { applyAutoWindow, applyCtWindow } from './window'
import { MeasureLayer } from './Measurements'
import { NEEDED, isMeasureKind, type MeasureKind, type Measurement } from './model/measure'
import { Viewport, type MeshState } from './Viewport'
import { useCursorText } from './readout'

interface SurfaceProps {
  item: ItemRecord
  imageUrl: string
  maskUrl?: string
  labels: LabelDef[]
  meshUrl?: (label: number) => string
  /** Visible tab (keyboard, store sync) */
  active: boolean
  /** false = volumes released */
  loaded: boolean
  /** The item's DICOM tags for the header info, when it has them */
  tags?: () => Promise<Record<string, unknown>>
  /** Remember this item's view across reloads under this key (project items) */
  memoryKey?: string
}

/** Focus handling of the viewer's container: `when: 'viewer'` shortcuts fire while it has focus */
export const viewerFocusProps: HTMLAttributes<HTMLDivElement> = {
  tabIndex: -1,
  onPointerDown: (e) => {
    if (!(e.target as HTMLElement).closest('button, input, select')) e.currentTarget.focus()
  },
}

/** Keyed by the load it belongs to, so a new load starts as "loading" without a reset render */
type LoadState = { key: string; phase: 'loading' | 'ready' | 'error'; progress: LoadProgress | null; error: { status: number; code: string | null; message: string } | null; maskError: boolean; maskLabels: readonly number[] | null }
const LOADING = (key: string): LoadState => ({ key, phase: 'loading', progress: null, error: null, maskError: false, maskLabels: null })

interface Drag {
  mode: 'pick' | 'window' | 'pan' | 'zoom' | 'orbit'
  tile: ViewportId
  x: number
  y: number
  start: [number, number]
  last: [number, number]
}

export function ViewerSurface({ item, imageUrl, maskUrl, labels, meshUrl, active, loaded, tags, memoryKey }: SurfaceProps) {
  const { t } = useTranslation()
  const host = useRef<HTMLDivElement>(null)
  const canvasHost = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const [handle, setHandle] = useState<ViewerHandle | null>(null)
  const [loadState, setLoad] = useState<LoadState>(LOADING(''))
  const [view, setView] = useState<ViewState | null>(null)
  // The position other panels read (comment pins); a go-to request from them moves the views
  useEffect(() => {
    if (view) useViewerSync.setState({ position: { ras: view.ras, slices: Object.fromEntries(Object.entries(view.planes).map(([p, pv]) => [p, pv?.index ?? 0])) } })
  }, [view])
  const gotoSlice = useViewerSync((s) => s.gotoSlice)
  useEffect(() => {
    if (gotoSlice) handle?.goto(gotoSlice.plane, gotoSlice.index)
  }, [gotoSlice, handle])
  const [webgl] = useState(hasWebgl2)
  const drag = useRef<Drag | null>(null)
  const space = useRef(false)
  const prev = useRef<{ geometry: ItemRecord['geometry']; ras: Vec3; modality: string } | null>(null)

  const v = useViewerSync(useShallow(({ layout, maximized, ww, wl, display, labelVisibility, labelOpacity, outline, overlay, overlayOpacity, resetToken, measureClear }) => ({ layout, maximized, ww, wl, display, labelVisibility, labelOpacity, outline, overlay, overlayOpacity, resetToken, measureClear })))
  const local = useViewerLocal()
  const hovered = useViewerRuntime((s) => s.hovered)
  const labelsRef = useRef(labels)
  useEffect(() => {
    labelsRef.current = labels
  }, [labels])
  const hasMask = !!maskUrl && !!item.mask
  const viewports = visibleViewports(v.layout, v.maximized)
  const [handleId, setHandleId] = useState(0)
  // Try again after a failed load starts a new load of the same item
  const [attempt, setAttempt] = useState(0)
  const loadKey = `${handleId}|${attempt}|${item.item_id}|${imageUrl}|${hasMask ? maskUrl : ''}`
  const load = loadState.error?.code === 'viewer-init' || loadState.key === loadKey ? loadState : LOADING(loadKey)
  // the end of loading is a milestone for screen readers; the bar is not a live region
  useAnnounce(load.phase === 'ready' ? t('vw.volumeLoaded') : null)

  // Engine lifecycle: one per tab while it holds volumes
  useEffect(() => {
    const c = canvasHost.current
    if (!loaded || !c || !webgl) return
    let h: ViewerHandle | null = null
    let cancelled = false
    void createViewer(c).then((created) => {
      if (cancelled) return created.dispose()
      h = created
      setHandle(created)
      setLoad(LOADING(''))
      setHandleId((n) => n + 1)
    }).catch(() => {
      if (!cancelled) setLoad({ ...LOADING(''), phase: 'error', error: { status: 0, code: 'viewer-init', message: '' } })
    })
    return () => {
      cancelled = true
      setHandle(null)
      h?.dispose()
    }
  }, [loaded, webgl])

  // Load (and reload when the item changes or the tab gets its budget back)
  useEffect(() => {
    if (!handle) return
    const ac = new AbortController()
    const keep = prev.current && sameGeometry(prev.current.geometry, item.geometry) ? prev.current.ras : null
    const opening = useViewerSync.getState()
    const keepWindow = keepsWindow(prev.current, { geometry: item.geometry, modality: effectiveModality(item, opening.modalityOverride, opening.defaultModality).value })
    const key = loadKey
    const update = (patch: Partial<LoadState>) => setLoad((s) => ({ ...(s.key === key ? s : LOADING(key)), ...patch }))
    const { ww, wl } = useViewerSync.getState()
    handle.setWindow(ww, wl)
    handle
      .load(item, {
        imageUrl,
        maskUrl: hasMask ? maskUrl : undefined,
        signal: ac.signal,
        onProgress: (progress) => update({ progress }),
        onImage: () => {
          // Same geometry → keep the crosshair, and the W/L too when the modality is the same;
          // else the item's last view; else start centred on the modality's default window
          const saved = memoryKey ? useItemMemory.getState().items[memoryKey] : undefined
          const s = useViewerSync.getState()
          if (keep) handle.setCrosshair(keep)
          else if (saved) {
            handle.setCrosshair(saved.ras)
            s.set({ labelVisibility: saved.labels })
          }
          const header = s.useDicomWindow ? dicomWindowOf(item) : null
          const preset = saved && presetOf(saved.ww, saved.wl)
          if (keepWindow) return update({ phase: 'ready' })
          if (preset) s.setPreset(preset)
          else if (saved) s.setWindow(saved.ww, saved.wl)
          // The DICOM header window first (when enabled), else the modality default
          else if (header) s.setWindow(header[0], header[1])
          else if (isCt({ modality: effectiveModality(item, s.modalityOverride, s.defaultModality).value })) applyCtWindow()
          else applyAutoWindow(handle)
          update({ phase: 'ready' })
        },
      })
      .then(() => {
        if (!ac.signal.aborted) update({ maskError: handle.maskError !== null, maskLabels: handle.maskLabels })
      })
      .catch((e: unknown) => {
        if (ac.signal.aborted) return
        const err = e instanceof VolumeFetchError ? { status: e.status, code: e.code, message: e.message } : { status: 0, code: null, message: e instanceof Error ? e.message : String(e) }
        update({ phase: 'error', error: err })
      })
    return () => ac.abort()
    // loadKey covers handle/item/urls
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadKey])

  // Publish the visible item's modality (the selector shows only when it is assumed), and
  // re-window when the user changes an assumed modality: CT → soft tissue, other → percentiles
  const mKey = modalityKey(item)
  const override = useViewerSync((s) => s.modalityOverride[mKey])
  const fallback = useViewerSync((s) => s.defaultModality)
  const modality = effectiveModality(item, override ? { [mKey]: override } : {}, fallback)
  const component = modality.assumed ? null : namedComponent(item)
  useEffect(() => {
    if (!active) return
    useViewerSync.setState({ activeModality: { key: mKey, value: modality.value, assumed: modality.assumed, component } })
    return () => {
      if (useViewerSync.getState().activeModality?.key === mKey) useViewerSync.setState({ activeModality: null })
    }
  }, [active, mKey, modality.value, modality.assumed, component])
  const windowedFor = useRef<{ key: string; value: string } | null>(null)
  useEffect(() => {
    if (!handle || load.phase !== 'ready') return
    const w = windowedFor.current
    windowedFor.current = { key: mKey, value: modality.value }
    // A new item keeps the window onImage chose; only a changed choice re-windows
    if (!w || w.key !== mKey || w.value === modality.value) return
    if (isCt({ modality: modality.value })) applyCtWindow()
    else applyAutoWindow(handle)
  }, [handle, load.phase, mKey, modality.value])

  // Remember geometry + crosshair for the next item
  useEffect(() => {
    if (view) prev.current = { geometry: item.geometry, ras: view.ras, modality: modality.value }
  }, [view, item.geometry, modality.value])
  // ...and this item's view for its next visit, also after a reload
  useEffect(() => {
    if (!memoryKey || !active || !view || load.phase !== 'ready') return
    const later = setTimeout(() => useItemMemory.getState().remember(memoryKey, { ww: v.ww, wl: v.wl, ras: view.ras, labels: v.labelVisibility }), 500)
    return () => clearTimeout(later)
  }, [memoryKey, active, view, load.phase, v.ww, v.wl, v.labelVisibility])

  useEffect(() => {
    if (!handle) return
    const offView = handle.onView(setView)
    const offCursor = handle.onCursor((c) => {
      const last = useViewerRuntime.getState().cursor
      const labelName = c?.label ? labelsRef.current.find((l) => l.value === c.label)?.name : undefined
      // Skip repeats, e.g. no readout on every move over the 3D view
      const same = c === last || (!!c && !!last && c.value === last.value && c.label === last.label && labelName === last.labelName
        && c.ijk.every((x, i) => x === last.ijk[i]) && c.ras.every((x, i) => x === last.ras[i]))
      if (same) return
      useViewerRuntime.setState({ cursor: c && c.label ? { ...c, labelName } : c })
    })
    return () => {
      offView()
      offCursor()
    }
  }, [handle])

  // Store → engine
  useEffect(() => {
    handle?.setWindow(v.ww, v.wl)
  }, [handle, v.ww, v.wl])
  useEffect(() => {
    handle?.setDisplay(v.display)
  }, [handle, v.display])
  const styles = useMemo<LabelStyle[]>(
    () => labels.map((l) => ({ value: l.value, color: l.color, visible: v.labelVisibility[l.value] ?? l.visible, opacity: Math.min(1, (v.labelOpacity[l.value] ?? l.opacity) * 2), outline: v.outline })),
    [labels, v.labelVisibility, v.labelOpacity, v.outline],
  )
  useEffect(() => {
    handle?.setLabels(styles)
  }, [handle, styles])
  useEffect(() => {
    handle?.setOverlay({ visible: v.overlay, opacity: v.overlayOpacity })
  }, [handle, v.overlay, v.overlayOpacity])
  useEffect(() => {
    handle?.setLinkedZoom(local.linkZoom)
  }, [handle, local.linkZoom])
  useEffect(() => {
    handle?.setRender({ volume: !hasMask || local.volume3d, mask: hasMask && local.mask3d, surfaces: local.surfaces && !!meshUrl, opacity: local.ctOpacity, blend: local.blend, scene: local.scene3d })
  }, [handle, hasMask, meshUrl, local.volume3d, local.mask3d, local.surfaces, local.ctOpacity, local.blend, local.scene3d])
  const resetToken = useRef(v.resetToken)
  useEffect(() => {
    if (resetToken.current === v.resetToken) return
    resetToken.current = v.resetToken
    if (!active || !handle) return
    handle.resetView()
    if (!isCt({ modality: modality.value })) applyAutoWindow(handle)
    // modality is read at reset time only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, v.resetToken, active])
  useEffect(() => {
    if (active && handle) {
      useViewerRuntime.setState({ active: handle, info: { item, tags } })
      return () => {
        if (useViewerRuntime.getState().active === handle) useViewerRuntime.setState({ active: null, info: null })
      }
    }
  }, [active, handle, item, tags])

  // Measurements: in memory for the visible item; cleared on a new item or on request
  const measureSeq = useRef(0)
  const [measures, setMeasures] = useState<{ key: string; items: Measurement[]; draft: Measurement | null }>({ key: '', items: [], draft: null })
  const mine = measures.key === `${loadKey}|${v.measureClear}` ? measures : { key: `${loadKey}|${v.measureClear}`, items: [], draft: null }
  const addPoint = (kind: MeasureKind, hit: { tile: Plane; ras: Vec3 } | null) => {
    const index = hit ? view?.planes[hit.tile]?.index : undefined
    if (!handle || !hit || !index) return
    const cur = mine.draft && mine.draft.kind === kind && mine.draft.tile === hit.tile ? mine.draft : { id: ++measureSeq.current, kind, tile: hit.tile, slice: index, points: [] }
    const draft: Measurement = { ...cur, points: [...cur.points, hit.ras] }
    if (draft.points.length < NEEDED[kind]) return setMeasures({ ...mine, draft })
    if (kind === 'roi') {
      const [c, e] = draft.points as [Vec3, Vec3]
      const r = Math.hypot(...([0, 1, 2].map((a) => e[a]! - c[a]!) as [number, number, number]))
      draft.stats = handle.roiStats(hit.tile, c, r)
    }
    setMeasures({ ...mine, items: [...mine.items, draft], draft: null })
  }
  // From the keyboard: a point at the crosshair of the requested view
  const pointAt = useEffectEvent((tile: Plane) => {
    const tool = useViewerSync.getState().tool
    if (view && isMeasureKind(tool)) addPoint(tool, { tile, ras: view.ras })
  })
  useEffect(() => {
    if (!active) return
    return useViewerRuntime.subscribe((s, prev) => {
      if (s.pointAt && s.pointAt !== prev.pointAt) pointAt(s.pointAt.tile)
    })
  }, [active])

  // Surface meshes are fetched only once requested, for the labels the decoded mask holds
  const maskLabels = load.maskLabels
  const wantMeshes = !!handle && local.surfaces && !!meshUrl && hasMask && load.phase === 'ready' && maskLabels !== null
  const [meshDone, setMeshDone] = useState<{ key: string; ok: boolean } | null>(null)
  const meshState: MeshState = !wantMeshes || meshDone?.key === loadKey ? (meshDone?.ok === false ? 'error' : 'idle') : 'building'
  useEffect(() => {
    if (!wantMeshes || !handle || !meshUrl || !maskLabels) return
    const ac = new AbortController()
    const key = loadKey
    const present = labels.filter((l) => maskLabels.includes(l.value))
    Promise.all(present.map(async (l) => ({ label: l.value, color: l.color, data: await fetchMesh(meshUrl(l.value), ac.signal) })))
      .then((specs) => handle.setMeshes(specs))
      .then(() => !ac.signal.aborted && setMeshDone({ key, ok: true }))
      .catch(() => !ac.signal.aborted && setMeshDone({ key, ok: false }))
    return () => ac.abort()
  }, [wantMeshes, handle, meshUrl, loadKey, labels, maskLabels])

  // Tiles: the DOM frames are the layout; the engine draws into their bodies
  const measure = useCallback(() => {
    const c = canvasHost.current
    const g = grid.current
    if (!handle || !c || !g) return
    const origin = c.getBoundingClientRect()
    const tiles: TileRect[] = []
    for (const el of g.querySelectorAll<HTMLElement>('[data-tile]')) {
      const id = el.dataset.tile as ViewportId
      if (id === '3d' && !hasMask) continue
      const r = el.getBoundingClientRect()
      tiles.push({ id, x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height })
    }
    handle.setTiles(tiles)
  }, [handle, hasMask])
  useLayoutEffect(() => {
    measure()
    const el = host.current
    if (!el) return
    const ro = new ResizeObserver(() => measure())
    ro.observe(el)
    return () => ro.disconnect()
  }, [measure, v.layout, v.maximized])

  // Space+drag pans
  useEffect(() => {
    if (!active) return
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement)) space.current = true
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') space.current = false
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [active])

  const local2canvas = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = canvasHost.current?.getBoundingClientRect()
    return r ? [e.clientX - r.left, e.clientY - r.top] : [0, 0]
  }

  const onPointerDown = (tile: ViewportId) => (e: RPointerEvent<HTMLDivElement>) => {
    if (!handle || load.phase !== 'ready') return
    const tool = useViewerSync.getState().tool
    let mode: Drag['mode'] | null = null
    if (e.button === 2) mode = tile === '3d' ? 'pan' : 'window'
    else if (e.button === 1 || (e.button === 0 && (space.current || tool === 'pan'))) mode = 'pan'
    else if (e.button === 0 && tile !== '3d' && isMeasureKind(tool)) {
      e.preventDefault()
      addPoint(tool, handle.worldAt(...local2canvas(e)))
      return
    } else if (e.button === 0) mode = tile === '3d' ? 'orbit' : tool === 'window' ? 'window' : tool === 'zoom' ? 'zoom' : 'pick'
    if (!mode) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    const { ww, wl } = useViewerSync.getState()
    drag.current = { mode, tile, x: e.clientX, y: e.clientY, start: [ww, wl], last: [e.clientX, e.clientY] }
    if (mode === 'pick') handle.pick(...local2canvas(e))
  }

  const onPointerMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (!handle) return
    const [x, y] = local2canvas(e)
    handle.hover(x, y)
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    const stepX = e.clientX - d.last[0]
    const stepY = e.clientY - d.last[1]
    d.last = [e.clientX, e.clientY]
    if (d.mode === 'pick') handle.pick(x, y)
    else if (d.mode === 'window') {
      const [ww, wl] = dragWindow(d.start, dx, dy)
      useViewerSync.getState().setWindow(ww, wl)
    } else if (d.mode === 'pan') {
      handle.pan(d.tile, stepX, stepY)
    } else if (d.mode === 'zoom') {
      handle.zoom(d.tile, Math.exp(-e.movementY / 150))
    } else handle.orbit(e.movementX * 0.5, e.movementY * 0.5)
  }

  const onPointerUp = () => {
    drag.current = null
  }

  const onWheel = (tile: ViewportId) => (e: RWheelEvent<HTMLDivElement>) => {
    if (!handle || load.phase !== 'ready') return
    if (e.ctrlKey || e.metaKey || tile === '3d') {
      handle.zoom(tile, Math.exp(-e.deltaY / 300))
      return
    }
    // macOS turns Shift+wheel into a horizontal scroll
    const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX
    if (!delta || !isPlane(tile)) return
    handle.step(tile, (delta > 0 ? -1 : 1) * (e.shiftKey ? 10 : 1))
  }

  // Non-passive wheel listener so the page never scrolls under the viewer
  useEffect(() => {
    const el = grid.current
    if (!el) return
    const stop = (e: WheelEvent) => e.preventDefault()
    el.addEventListener('wheel', stop, { passive: false })
    return () => el.removeEventListener('wheel', stop)
  }, [])

  const pct = load.progress?.total ? Math.round((load.progress.loaded / load.progress.total) * 100) : null

  if (!webgl)
    return (
      <div className="error-card" role="alert">
        <strong>{t('vw.noWebgl')}</strong>
        <div className="muted">{t('vw.noWebglHelp')}</div>
        <div className="row mt-2">
          <button type="button" className="btn" onClick={() => window.location.reload()}>{t('vw.reloadApp')}</button>
        </div>
      </div>
    )

  return (
    <div ref={host} className="vp-surface">
      <div ref={canvasHost} className="vp-engine-host" />
      {load.phase === 'loading' ? (
        <div className="case-loading" title={pct !== null ? t('vw.loading', { pct }) : t('vw.decoding')}>
          <Progress value={load.progress?.loaded ?? 0} total={load.progress?.total ?? 0} label={t('progress.volume')} />
        </div>
      ) : null}
      <div ref={grid} className={`vp-grid vp-grid-${v.maximized ? 'one' : v.layout}`} onContextMenu={(e) => e.preventDefault()}>
        {viewports.map((id) => (
          <Viewport
            key={id}
            active={active}
            id={id}
            plane={isPlane(id) ? (view?.planes[id] ?? null) : null}
            ras={view?.ras}
            hasMask={hasMask}
            canSurface={!!meshUrl}
            maximized={v.maximized === id}
            onMaximize={() => useViewerSync.setState({ maximized: v.maximized === id ? null : id })}
            onFit={() => handle?.fitView(id)}
            onGoto={(i) => isPlane(id) && handle?.goto(id, i)}
            maskSlices={isPlane(id) && hasMask ? handle?.maskSlices(id) : undefined}
            sliceMm={isPlane(id) && handle ? (i) => handle.sliceMm(id, i) : undefined}
            meshState={meshState}
            probe={local.scene3d.annotations !== 'none' && load.phase === 'ready' && active && hovered === id && isPlane(id) ? <ProbeReadout /> : null}
            bodyProps={{
              onPointerDown: onPointerDown(id),
              onPointerMove,
              onPointerUp,
              onPointerCancel: onPointerUp,
              onLostPointerCapture: onPointerUp,
              onPointerEnter: () => useViewerRuntime.setState({ hovered: id }),
              onPointerLeave: () => useViewerRuntime.setState((s) => ({ cursor: null, hovered: s.hovered === id ? null : s.hovered })),
              onWheel: onWheel(id),
            }}
          />
        ))}
      </div>
      <MeasureLayer handle={handle} view={view} items={mine.items} draft={mine.draft} />
      {load.maskError ? (
        <div className="vp-notice" role="status">
          <Icon spec={codicon('warning')} />
          {t('vw.maskError')}
        </div>
      ) : null}
      {!loaded ? <div className="vp-veil">{t('vw.unloaded')}</div> : null}
      {load.phase === 'loading' && !load.progress ? <div className="vp-veil">{t('common.loading')}</div> : null}
      {load.phase === 'error' && load.error ? (
        <div className="vp-veil">
          <div className="error-card" role="alert" style={{ maxWidth: 560 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <span style={{ color: 'var(--error)', display: 'inline-flex' }}>
                <Icon spec={codicon('error')} />
              </span>
              <strong>{t('vw.loadError')}</strong>
              {load.error.status ? <span className="badge mono">{t('vw.errorCode', { status: load.error.status, code: load.error.code ?? '—' })}</span> : null}
            </div>
            <div className="muted">{load.error.code === 'viewer-init' ? t('vw.engineError') : load.error.message}</div>
            {load.error.code === 'viewer-init'
              ? <button type="button" className="btn" onClick={() => window.location.reload()}>{t('vw.reloadApp')}</button>
              : <button type="button" className="btn" onClick={() => setAttempt((n) => n + 1)}>{t('problemAction.retry')}</button>}
          </div>
        </div>
      ) : null}
    </div>
  )
}

/** The readout under the pointer, inside the hovered view above its slider */
function ProbeReadout() {
  const { t } = useTranslation()
  const text = useCursorText()
  if (!text) return null
  return (
    // not a live region: a pointer move must not speak; the probe command reads it on request
    <div className="vp-probe mono" title={t('vw.probe')}>
      {text}
    </div>
  )
}
