// Most endpoints go through the typed openapi-fetch client; a few use `send` (multipart, the
// variables catalog).
import createClient from 'openapi-fetch'

import { ProblemError, toProblemError } from './problem'
import type { paths } from './schema'
import { viewPath } from './view'
import { filterByItems, type Api, type CaseFilter, type ConnectionState } from './surface'
import type {
  BackupState,
  BundleImportResult,
  ComputeState,
  LocationTest,
  StorageState,
  CurationEvent,
  CurationStateRow,
  DerivedDef,
  FeatureRow,
  CaseDetail,
  CaseSummary,
  FsListing,
  ItemRecord,
  Job,
  Project,
  ProjectSummary,
  QCWarning,
  RunError,
  RunSummary,
  ServerEvent,
  V2ImportReport,
  Variable,
} from './types'

/** API base URL; empty = same origin (configurable for Electron) */
const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? ''
const V1 = `${BASE}/api/v1`
const PAGE = 2000
/** Radiomics runs through the generic task routes */
const RADIOMICS_TASK = 'radiomics.pyradiomics'

/** The radiomics record a task response carries for `radiomics.pyradiomics` */
function rad<T>(r: { radiomics?: T | null }): T {
  if (r.radiomics == null) throw new ProblemError(404, '/problems/not-found', 'Not a radiomics run')
  return r.radiomics
}

type Res<T> = { data?: T; error?: unknown; response: Response }

async function unwrap<T>(p: Promise<Res<T>>): Promise<T> {
  const { data, error, response } = await p
  if (!response.ok) throw toProblemError(response.status, error, response.statusText)
  return data as T
}

/** Every page of a cursor-paged list */
async function allPages<T>(get: (cursor: string | undefined) => Promise<{ items: T[]; next_cursor?: string | null }>): Promise<T[]> {
  const out: T[] = []
  let cursor: string | undefined
  do {
    const page = await get(cursor)
    out.push(...page.items)
    cursor = page.next_cursor ?? undefined
  } while (cursor)
  return out
}

const enc = encodeURIComponent

/** `Content-Disposition` file name (RFC 6266: `filename*=UTF-8''…` wins over `filename=`) */
export function attachmentName(header: string | null): string | null {
  if (!header) return null
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(header)
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1].trim())
    } catch {
      // malformed escape: fall back to the plain parameter
    }
  }
  const plain = /filename\s*=\s*"([^"]*)"|filename\s*=\s*([^;]+)/.exec(header)
  return (plain?.[1] ?? plain?.[2])?.trim() || null
}
const reviewerHeader = (reviewer: string) => ({ 'X-Reviewer': reviewer })

type RawCase = paths['/api/v1/projects/{pid}/cases']['get']['responses']['200']['content']['application/json']['items'][number] &
  Partial<Pick<CaseSummary, 'variables' | 'thumb_item_id' | 'excluded'>>

function normalizeCase(c: RawCase): CaseSummary {
  return {
    patient_id: null,
    phases: [],
    last_reviewed_at: null,
    ...c,
    curation_status: (c.curation_status ?? 'not_reviewed') as CaseSummary['curation_status'],
    variables: c.variables ?? {},
    thumb_item_id: c.thumb_item_id ?? null,
    excluded: c.excluded ?? false,
  }
}

const normalizeItem = (i: paths['/api/v1/projects/{pid}/cases/{cid}']['get']['responses']['200']['content']['application/json']['scans'][number]['items'][number]): ItemRecord => ({
  patient_id: null,
  modality: null,
  image_component: null,
  image: null,
  masks: {},
  mask: null,
  geometry: null,
  labels_present: [],
  warning_codes: [],
  extra: {},
  ...i,
})

type Schemas = import('./schema').components['schemas']

export const DEFAULT_DISPLAY: Project['display'] = {
  layout: 'four-up',
  wl: { CT: { ww: 400, wl: 50 }, MR: 'percentile' },
  use_dicom_window: false,
  wl_presets: null,
  interpolation: 'linear',
  convention: 'radiological',
}

const normalizeProject = (p: Schemas['ProjectDetail']): Project => ({
  dataset_root: null,
  path_roots: [],
  phase_vocabulary: [],
  plugin_settings: {},
  disabled_plugins: [],
  phases_in_use: [],
  phase_priority: [],
  segmentations: [],
  annotation_sources: {},
  packs: [],
  view_token: null,
  view_url: null,
  ...p,
  display: { ...DEFAULT_DISPLAY, ...p.display },
  phase_mapping: p.phase_mapping ?? {},
  label_map: p.label_map ?? [],
})

// The variables routes return the whole Catalog; the UI works on Variable[] (profile names differ too).
type Catalog = Schemas['Catalog']

type WireDerived = NonNullable<Catalog['derived']>[number]

/** UI: `quantiles` = number of groups; API: cut probabilities in (0, 1). */
function toWireDerived(d: DerivedDef): WireDerived {
  if (d.op !== 'bin' || d.quantiles == null) return d as WireDerived
  const n = d.quantiles
  return { ...d, quantiles: Array.from({ length: n - 1 }, (_, i) => (i + 1) / n) }
}

function fromWireDerived(d: WireDerived): DerivedDef {
  if (d.op !== 'bin' || d.quantiles == null) return d as DerivedDef
  return { ...d, quantiles: d.quantiles.length + 1, thresholds: d.thresholds ?? undefined, labels: d.labels ?? [] }
}

/** `top` holds the most frequent values of every field; the UI shows them as levels only for these */
const LEVEL_TYPES = new Set<Variable['type']>(['categorical', 'numeric-discrete', 'constant'])

function catalogToVariables(c: Catalog): Variable[] {
  const derived = c.derived ?? []
  return (c.variables ?? []).map((v) => {
    const p = v.profile
    return {
      ...v,
      origin: v.origin ?? 'metadata',
      category: v.category ?? null,
      tags: v.tags ?? [],
      comparable: v.comparable ?? false,
      profile: {
        missing_pct: p.missing_pct,
        n_distinct: p.distinct,
        examples: p.examples ?? [],
        min: p.min ?? null,
        max: p.max ?? null,
        levels: LEVEL_TYPES.has(v.type) ? (p.top ?? []).map((x) => ({ value: x.value, count: x.n })) : [],
      },
      definition: (() => {
        const d = derived.find((x) => x.name === v.name)
        return d ? fromWireDerived(d) : null
      })(),
    }
  })
}

function variableFrom(c: Catalog, name: string): Variable {
  const v = catalogToVariables(c).find((x) => x.name === name)
  if (!v) throw new Error(`variable ${name} missing from catalog response`)
  return v
}

const normalizeWarning = (w: Schemas['QcWarning']): QCWarning => ({ case_id: null, field: null, item_id: null, path_ref: null, seg_id: null, ...w })

const normalizeJob = (j: Schemas['JobInfo']): Job => ({
  eta_s: null,
  started_at: null,
  finished_at: null,
  ref: null,
  error: null,
  key: null,
  ...j,
})

const normalizeFs = (l: Schemas['FsListing']): FsListing => ({
  ...l,
  truncated: l.truncated ?? false,
  entries: l.entries.map((e) => ({ size: null, ...e })),
})

function caseQuery(f: CaseFilter): Record<string, string> {
  const q: Record<string, string> = {}
  if (f.q?.trim()) q.q = f.q.trim()
  if (f.phase) q.phase = f.phase
  // The Search view's Status is the case curation rollup, not the item status
  if (f.status) q.curation_status = f.status
  if (f.voi) q.has_voi = String(f.voi === 'any')
  for (const [name, v] of Object.entries(f.vars ?? {})) if (v) q[`var.${name}`] = v
  return q
}

/** One row per (item_id, target, seg_id); case targets have `item_id = null` */
function stateRows(st: Schemas['CurationState']): CurationStateRow[] {
  const row = (item_id: string | null, case_id: string, x: Schemas['TargetState']): CurationStateRow => ({
    item_id,
    case_id,
    target: x.target,
    scan_idx: x.scan_idx ?? null,
    status: x.status,
    priority: x.priority,
    comment: x.comment,
    reviewer: x.reviewer,
    at: x.at,
    event_id: x.event_id,
    add_to_queue: x.add_to_queue ?? false,
    proposed_side: x.proposed_side ?? null,
    seg_id: x.seg_id ?? null,
  })
  return [
    ...st.items.flatMap((i) => i.targets.map((x) => row(i.item_id, i.case_id, x))),
    ...st.cases.flatMap((c) => (c.targets ?? []).map((x) => row(null, c.case_id, x))),
  ]
}

const normalizeEvent = (e: Schemas['CurationEvent']): CurationEvent => ({
  ...e,
  schema_version: 1,
  session_id: e.session_id ?? null,
  item_id: e.item_id ?? null,
  priority: e.priority ?? 'medium',
  comment: e.comment ?? '',
  proposed_side: e.proposed_side ?? null,
  add_to_queue: e.add_to_queue ?? false,
  source: e.source ?? 'ui',
  seg_id: e.seg_id ?? null,
  context: (e.context ?? {}) as CurationEvent['context'],
})

type Cell = string | number | null | undefined
const str = (v: Cell) => (v == null ? '' : String(v))
const num = (v: Cell) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Long `FeaturesTable` rows → FeatureRow; `feature` becomes the full column name the dashboard views use */
function featureRows(t: Schemas['FeaturesTable']): FeatureRow[] {
  return t.rows.map((r) => {
    const imageType = str(r.image_type) || 'original'
    const cls = str(r.feature_class)
    const name = str(r.feature)
    const status = str(r.ibsi_status)
    return {
      item_id: str(r.item_id),
      case_id: str(r.case_id),
      scan_idx: str(r.scan_idx),
      scope: str(r.scope) as FeatureRow['scope'],
      side: str(r.side) as FeatureRow['side'],
      phase: str(r.phase),
      label: Number(r.label),
      image_type: imageType,
      feature_class: cls,
      feature: `${imageType}_${cls}_${name}`,
      value: num(r.value),
      ibsi_code: r.ibsi_code == null ? null : str(r.ibsi_code),
      ibsi_status: status === 'compliant' || status === 'deviates' || status === 'not_defined' ? status : null,
    }
  })
}

// One EventSource per project, shared by all subscribers
const EVENT_TYPES: ServerEvent['event'][] = ['curation.appended', 'comments.appended', 'assignments.appended', 'phase.appended', 'labeling.appended', 'job.progress', 'job.finished', 'job.status', 'index.rebuilt', 'project.updated', 'reset']
interface Stream {
  es: EventSource
  listeners: Set<(e: ServerEvent) => void>
  states: Set<(s: ConnectionState) => void>
  state: ConnectionState
}
const streams = new Map<string, Stream>()

function openStream(pid: string): Stream {
  // EventSource reconnects on its own and resends Last-Event-ID, so the server replays what we missed
  const es = new EventSource(viewPath(`${V1}/projects/${enc(pid)}/events`))
  const s: Stream = { es, listeners: new Set(), states: new Set(), state: 'connecting' }
  const setState = (st: ConnectionState) => {
    s.state = st
    for (const l of s.states) l(st)
  }
  const emit = (e: ServerEvent) => {
    for (const l of s.listeners) l(e)
  }
  let dropped = false
  let opened = false
  es.onopen = () => {
    setState('live')
    // Events published while we were away may be beyond the server's replay buffer
    // (or lost with a restart), so a reopen after an error refetches the project
    if (dropped) emit({ event: 'reset', data: {} })
    else if (!opened) emit({ event: 'opened', data: { at: Date.now() } })
    opened = true
    dropped = false
  }
  es.onerror = () => {
    dropped = true
    setState(es.readyState === EventSource.CLOSED ? 'offline' : 'connecting')
  }
  for (const type of EVENT_TYPES)
    es.addEventListener(type, (m: MessageEvent<string>) => {
      let data: unknown
      try {
        data = JSON.parse(m.data)
      } catch {
        return
      }
      emit({ event: type, data } as ServerEvent)
    })
  return s
}

const SESSION_ID = Math.random().toString(36).slice(2, 10)

/** A fetch as the binding uses it (the mock passes a replay of recorded exchanges) */
export type FetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

/** The HTTP binding over `doFetch`; `base` is the API origin (empty = same origin) */
export function createHttpApi(doFetch: FetchFn, base = BASE): Api {
  const V1 = `${base}/api/v1`
  // The typed client's `fetch` is this binding's (tests stub `globalThis.fetch`)
  const client = createClient<paths>({
    baseUrl: base,
    fetch: (req) => {
      const url = viewPath(req.url)
      return doFetch(url === req.url ? req : new Request(url, req))
    },
  })

  async function send<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
    const init: RequestInit = { method, headers: { ...headers } }
    if (body instanceof FormData) init.body = body
    else if (body !== undefined) {
      init.body = JSON.stringify(body)
      ;(init.headers as Record<string, string>)['content-type'] = 'application/json'
    }
    const r = await doFetch(viewPath(`${V1}${path}`), init)
    const json: unknown = r.status === 204 ? null : await r.json().catch(() => null)
    if (!r.ok) throw toProblemError(r.status, json, r.statusText)
    return json as T
  }

  const radiomicsRun = async (pid: string, rid: string) =>
    rad(await unwrap(client.GET('/api/v1/projects/{pid}/task-runs/{rid}', { params: { path: { pid, rid } } })))

  async function blob(path: string, init: RequestInit = {}): Promise<Blob> {
    const r = await doFetch(viewPath(`${V1}${path}`), init)
    if (!r.ok) throw toProblemError(r.status, await r.json().catch(() => null), r.statusText)
    return r.blob()
  }

  return {
    mode: 'http',
    sessionId: SESSION_ID,

    subscribe(pid, listener, onState) {
      const s = streams.get(pid) ?? openStream(pid)
      streams.set(pid, s)
      s.listeners.add(listener)
      if (onState) {
        s.states.add(onState)
        onState(s.state)
      }
      return () => {
        s.listeners.delete(listener)
        if (onState) s.states.delete(onState)
        if (s.listeners.size === 0 && s.states.size === 0) {
          s.es.close()
          streams.delete(pid)
        }
      }
    },

    health: () => unwrap(client.GET('/api/v1/health')),

    async listProjects(opts = {}) {
      const rows = await unwrap(client.GET('/api/v1/projects', { params: { query: { archived: opts.archived ?? false } } }))
      return rows as ProjectSummary[]
    },
    archiveProject: async (pid) => (await unwrap(client.POST('/api/v1/projects/{pid}/archive', { params: { path: { pid } } }))) as ProjectSummary,
    unarchiveProject: async (pid) => normalizeProject(await unwrap(client.POST('/api/v1/projects/{pid}/unarchive', { params: { path: { pid } } }))),
    async projectOpened(pid) {
      await unwrap(client.POST('/api/v1/projects/{pid}/opened', { params: { path: { pid } } }))
    },
    getProject: async (pid) => normalizeProject(await unwrap(client.GET('/api/v1/projects/{pid}', { params: { path: { pid } } }))),
    openDataset: async (dataset_root) => (await unwrap(client.POST('/api/v1/projects/open', { body: { dataset_root } }))).map(normalizeProject),
    createProject({ name, description = '', default_modality = 'CT', dataset_root }) {
      return unwrap(client.POST('/api/v1/projects', { body: { name, description, default_modality, ...(dataset_root ? { dataset_root } : {}) } })).then(normalizeProject)
    },
    updateProject: (pid, body, etag) =>
      unwrap(client.PATCH('/api/v1/projects/{pid}', { params: { path: { pid }, header: { 'If-Match': etag } }, body })).then(normalizeProject),
    updateLabelMap: (pid, label_map, etag) =>
      unwrap(client.PATCH('/api/v1/projects/{pid}', { params: { path: { pid }, header: { 'If-Match': etag } }, body: { label_map } })).then(normalizeProject),
    listPacks: () => unwrap(client.GET('/api/v1/packs')),
    applyPack: (pid, pack_id) =>
      unwrap(client.POST('/api/v1/projects/{pid}/packs', { params: { path: { pid } }, body: { pack_id } })).then((r) => ({ ...r, project: normalizeProject(r.project) })),
    createViewToken: (pid) => unwrap(client.POST('/api/v1/projects/{pid}/view-token', { params: { path: { pid } } })),
    revokeViewToken: async (pid) => {
      await unwrap(client.DELETE('/api/v1/projects/{pid}/view-token', { params: { path: { pid } } }))
    },
    listRoots: (pid) => unwrap(client.GET('/api/v1/projects/{pid}/roots', { params: { path: { pid } } })),
    relinkRoot: (pid, alias, path) =>
      unwrap(client.PUT('/api/v1/projects/{pid}/roots/{alias}', { params: { path: { pid, alias } }, body: { path } })),
    setDerivedRoot: (pid, path, alias = 'DERIVED') =>
      unwrap(client.PUT('/api/v1/projects/{pid}/roots/{alias}', { params: { path: { pid, alias } }, body: { path, role: 'derived' } })),
    setDefaultSeg: (pid, default_seg, etag) =>
      unwrap(client.PATCH('/api/v1/projects/{pid}', { params: { path: { pid }, header: { 'If-Match': etag } }, body: { default_seg } })).then(normalizeProject),
    async exportBundle(pid) {
      const r = await doFetch(`${V1}/projects/${enc(pid)}/bundle`, { method: 'POST' })
      if (!r.ok) throw toProblemError(r.status, await r.json().catch(() => null), r.statusText)
      return { blob: await r.blob(), filename: attachmentName(r.headers.get('content-disposition')) ?? `${pid}.zip` }
    },
    importBundle(file) {
      const fd = new FormData()
      fd.set('bundle', file)
      return send<BundleImportResult>('POST', '/projects/import-bundle', fd)
    },

    fsList: (path, role = 'source', scope = 'locations') =>
      // a POST: browsed folders (often patient names) stay out of URLs and access logs
      unwrap(client.POST('/api/v1/fs/list', { body: { path: path || null, role, scope } })).then(normalizeFs),
    // the server serializes every default, so the domain types make those fields required
    getCompute: async () => (await unwrap(client.GET('/api/v1/compute'))) as ComputeState,
    putComputeProfile: async (id, body) => (await unwrap(client.PUT('/api/v1/compute/profiles/{profile_id}', { params: { path: { profile_id: id } }, body }))) as ComputeState,
    deleteComputeProfile: async (id) => (await unwrap(client.DELETE('/api/v1/compute/profiles/{profile_id}', { params: { path: { profile_id: id } } }))) as ComputeState,
    checkCompute: () => unwrap(client.POST('/api/v1/compute/check')),
    getStorage: async () => (await unwrap(client.GET('/api/v1/storage'))) as StorageState,
    registerLocation: async (body) => (await unwrap(client.POST('/api/v1/storage/locations', { body }))) as StorageState,
    removeLocation: async (id) => (await unwrap(client.DELETE('/api/v1/storage/locations/{location_id}', { params: { path: { location_id: id } } }))) as StorageState,
    testLocation: async (id) => (await unwrap(client.POST('/api/v1/storage/locations/{location_id}/test', { params: { path: { location_id: id } } }))) as LocationTest,
    setDefaultLocation: async (id) => (await unwrap(client.PUT('/api/v1/storage/default', { body: { location_id: id } }))) as StorageState,
    listBackups: async (pid) => (await unwrap(client.GET('/api/v1/projects/{pid}/backups', { params: { path: { pid } } }))) as BackupState,
    createBackup: (pid) => unwrap(client.POST('/api/v1/projects/{pid}/backups', { params: { path: { pid } } })),
    backupUrl: (pid, name) => `${V1}/projects/${enc(pid)}/backups/${enc(name)}`,
    async deleteBackup(pid, name) {
      await send('DELETE', `/projects/${enc(pid)}/backups/${enc(name)}`)
    },
    detectSource: (path) => unwrap(client.POST('/api/v1/sources/detect', { body: { path } })),
    openDicomTags: (sid, n) => unwrap(client.GET('/api/v1/open/{sid}/items/{n}/dicom-tags', { params: { path: { sid, n } } })),
    openPath: (path) => unwrap(client.POST('/api/v1/open', { body: { path } })),
    openSample: () => unwrap(client.POST('/api/v1/open/sample')),
    openSourceOperation: (oid) => unwrap(client.POST('/api/v1/source-operations/{oid}/open', { params: { path: { oid } } })),
    getOpen: (sid, item) => unwrap(client.GET('/api/v1/open/{sid}', { params: { path: { sid }, query: { item } } })),
    openItems: (sid, options) => unwrap(client.GET('/api/v1/open/{sid}/items', { params: { path: { sid }, query: { ...options, kind: 'image' } } })),
    async closeOpen(sid) {
      await send('DELETE', `/open/${enc(sid)}`)
    },
    openImageUrl: (sid, n, axisOrder) => `${V1}/open/${enc(sid)}/items/${n}/image${axisOrder ? `?axis_order=${axisOrder}` : ''}`,
    openPreviewUrl: (sid, n, axisOrder) => `${V1}/open/${enc(sid)}/items/${n}/preview?axis_order=${axisOrder}`,
    saveOpen: (sid, n, body) => unwrap(client.POST('/api/v1/open/{sid}/items/{n}/save', { params: { path: { sid, n } }, body })),
    attachOpen: (sid, n, path) => unwrap(client.POST('/api/v1/open/{sid}/items/{n}/attach', { params: { path: { sid, n } }, body: { path } })),
    importPreview(pid, req) {
      if (!req.files)
        return send('POST', `/projects/${enc(pid)}/imports/preview`, { root: req.root, alias: req.alias, detect: true, adapter: req.adapter, options: req.options ?? {}, add: req.add ?? false })
      const fd = new FormData()
      fd.set('root', req.root)
      fd.set('alias', req.alias)
      fd.set('metadata', req.files.metadata)
      if (req.files.phase) fd.set('phase', req.files.phase)
      if (req.files.voi_catalog) fd.set('voi_catalog', req.files.voi_catalog)
      return send('POST', `/projects/${enc(pid)}/imports/preview`, fd)
    },
    commitImport: (pid, preview_id, allowIncomplete) =>
      unwrap(client.POST('/api/v1/projects/{pid}/imports', { params: { path: { pid } }, body: allowIncomplete ? { preview_id, allow_incomplete: true } : { preview_id } })),
    importHistory: (pid) => unwrap(client.GET('/api/v1/projects/{pid}/imports', { params: { path: { pid } } })),
    startHashJob: (pid, force = false) =>
      unwrap(client.POST('/api/v1/projects/{pid}/hash-jobs', { params: { path: { pid } }, body: { force } })),
    listWarnings: async (pid) =>
      (await allPages((cursor) => unwrap(client.GET('/api/v1/projects/{pid}/warnings', { params: { path: { pid }, query: { limit: PAGE, cursor } } })))).map(normalizeWarning),

    async listVariables(pid) {
      try {
        return catalogToVariables(await send<Catalog>('GET', `/projects/${enc(pid)}/variables`))
      } catch (e) {
        if (e instanceof ProblemError && (e.status === 404 || e.status === 405)) return []
        throw e
      }
    },
    patchVariable: async (pid, name, patch) =>
      variableFrom(await send<Catalog>('PATCH', `/projects/${enc(pid)}/variables/${enc(name)}`, patch), name),
    createDerived: async (pid, def) =>
      variableFrom(await send<Catalog>('POST', `/projects/${enc(pid)}/variables/derived`, toWireDerived(def)), def.name),
    async brokenDerived(pid) {
      const c = await send<Catalog>('GET', `/projects/${enc(pid)}/variables`)
      return c.broken ?? []
    },
    async deleteDerived(pid, name) {
      await send('DELETE', `/projects/${enc(pid)}/variables/derived/${enc(name)}`)
    },
    cohortRows: (pid, body) => unwrap(client.POST('/api/v1/projects/{pid}/cohort/rows', { params: { path: { pid } }, body })),
    cohortSummary: (pid, body) => unwrap(client.POST('/api/v1/projects/{pid}/cohort/summary', { params: { path: { pid } }, body })),
    cohortBalance: (pid, body) => unwrap(client.POST('/api/v1/projects/{pid}/cohort/balance', { params: { path: { pid } }, body })),

    async listItemIds(pid, f = {}) {
      const ids = await allPages(async (cursor) => {
        const page = await unwrap(client.GET('/api/v1/projects/{pid}/items', { params: { path: { pid }, query: { ...f, limit: 500, cursor } } }))
        return { items: page.items.map((row) => row.item_id), next_cursor: page.next_cursor }
      })
      return [...new Set(ids)]
    },
    async listItems(pid, f = {}) {
      const query = Object.fromEntries(Object.entries(f).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)]))
      return unwrap(client.GET('/api/v1/projects/{pid}/items', { params: { path: { pid }, query } }))
    },
    async listCases(pid, f = {}) {
      const out: CaseSummary[] = []
      let cursor: string | undefined
      const query = caseQuery(f)
      do {
        const page = await send<{ items: RawCase[]; next_cursor: string | null }>(
          'GET',
          `/projects/${enc(pid)}/cases?${new URLSearchParams({ ...query, limit: String(f.limit ?? PAGE), ...(cursor ? { cursor } : {}) })}`,
        )
        out.push(...page.items.map(normalizeCase))
        cursor = f.limit ? undefined : (page.next_cursor ?? undefined)
      } while (cursor)
      // The server filters `warning` by QC code; "any/none" and the item list are applied here
      const byItems = filterByItems(out, f.itemIds)
      if (f.warning === 'any') return byItems.filter((c) => c.n_warnings > 0)
      if (f.warning === 'none') return byItems.filter((c) => c.n_warnings === 0)
      return byItems
    },
    async getCase(pid, cid): Promise<CaseDetail> {
      const d = await unwrap(client.GET('/api/v1/projects/{pid}/cases/{cid}', { params: { path: { pid, cid } } }))
      return { summary: normalizeCase(d.case), items: d.scans.flatMap((s) => s.items.map(normalizeItem)), warnings: d.warnings.map(normalizeWarning) }
    },
    async getItem(pid, iid) {
      const d = await unwrap(client.GET('/api/v1/projects/{pid}/items/{iid}', { params: { path: { pid, iid } } }))
      const image_path = d.advanced.image_path ?? null
      const mask_path = d.advanced.mask_path ?? null
      return { ...normalizeItem(d), advanced: { image_path, mask_path }, warnings: (d.warnings ?? []).map(normalizeWarning) }
    },
    previewRecycle: (pid, iid, scope) => unwrap(client.GET('/api/v1/projects/{pid}/items/{iid}/recycle', { params: { path: { pid, iid }, query: scope === 'voi' ? { scope } : undefined } })),
    recycleScan: (pid, iid, token, reviewer, scope) => unwrap(client.POST('/api/v1/projects/{pid}/items/{iid}/recycle', { params: { path: { pid, iid }, query: scope === 'voi' ? { scope } : undefined }, body: { confirmed: true, token }, headers: reviewerHeader(reviewer) })),
    listRecycleBin: (pid) => unwrap(client.GET('/api/v1/projects/{pid}/recycle-bin', { params: { path: { pid } } })),
    previewRestore: (pid, rid) => unwrap(client.GET('/api/v1/projects/{pid}/recycle-bin/{rid}/restore', { params: { path: { pid, rid } } })),
    restoreScan: (pid, rid, token, reviewer) => unwrap(client.POST('/api/v1/projects/{pid}/recycle-bin/{rid}/restore', { params: { path: { pid, rid } }, body: { confirmed: true, token }, headers: reviewerHeader(reviewer) })),
    async deleteRecycled(pid, rid) {
      await unwrap(client.POST('/api/v1/projects/{pid}/recycle-bin/{rid}/delete', { params: { path: { pid, rid } }, body: { confirmed: true } }))
    },
    thumbnailUrl: (pid, iid) => viewPath(`${V1}/projects/${enc(pid)}/items/${enc(iid)}/thumbnail`),

    async listEvents(pid, f = {}, reviewer) {
      const header = reviewer ? reviewerHeader(reviewer) : {}
      const out = (
        await allPages((cursor) => unwrap(client.GET('/api/v1/projects/{pid}/curation/events', { params: { path: { pid }, query: { ...f, limit: PAGE, cursor }, header } })))
      ).map(normalizeEvent)
      // The server pages in append order; the history shows newest first
      return out.sort((a, b) => b.at.localeCompare(a.at) || b.event_id.localeCompare(a.event_id))
    },
    phaseEvents: async (pid, f = {}) =>
      (await unwrap(client.GET('/api/v1/projects/{pid}/phase/events', { params: { path: { pid }, query: { ...f, limit: 500 } } }))).items,
    appendPhase: (pid, ev, reviewer) =>
      unwrap(
        client.POST('/api/v1/projects/{pid}/phase/events', {
          params: { path: { pid }, header: { 'X-Reviewer': reviewer, 'X-Session-Id': SESSION_ID } },
          body: { ...ev, session_id: SESSION_ID },
        }),
      ),
    exportPhase: (pid) => unwrap(client.POST('/api/v1/projects/{pid}/phase/exports', { params: { path: { pid } } })),
    appendEvent: async (pid, ev, reviewer) =>
      normalizeEvent(
        await unwrap(
          client.POST('/api/v1/projects/{pid}/curation/events', {
            params: { path: { pid }, header: { 'x-reviewer': reviewer, 'x-session-id': SESSION_ID } },
            body: { ...ev, context: { ...ev.context }, session_id: SESSION_ID, source: 'ui' },
          }),
        ),
      ),
    threads: async (pid, caseId, reviewer) =>
      unwrap(client.GET('/api/v1/projects/{pid}/curation/threads', { params: { path: { pid }, query: { case_id: caseId }, header: reviewer ? { 'x-reviewer': reviewer } : {} } })),
    addComment: async (pid, body, reviewer) =>
      unwrap(client.POST('/api/v1/projects/{pid}/curation/comments', { params: { path: { pid }, header: { 'x-reviewer': reviewer } }, body })),
    async setThreadState(pid, commentId, kind, reviewer) {
      await unwrap(client.POST('/api/v1/projects/{pid}/curation/threads/{comment_id}/state', { params: { path: { pid, comment_id: commentId }, header: { 'x-reviewer': reviewer } }, body: { kind } }))
    },
    assignments: async (pid) => unwrap(client.GET('/api/v1/projects/{pid}/curation/assignments', { params: { path: { pid } } })),
    assign: async (pid, body, by) => unwrap(client.POST('/api/v1/projects/{pid}/curation/assignments', { params: { path: { pid }, header: { 'x-reviewer': by } }, body })),
    agreement: async (pid, reviewers) =>
      unwrap(client.GET('/api/v1/projects/{pid}/curation/agreement', { params: { path: { pid }, query: reviewers.length ? { reviewers: [...reviewers] } : {} } })),
    curationState: async (pid, reviewer) => stateRows(await unwrap(client.GET('/api/v1/projects/{pid}/curation/state', { params: { path: { pid }, header: reviewer ? reviewerHeader(reviewer) : {} } }))),
    curationBinding: async (pid) => unwrap(client.GET('/api/v1/projects/{pid}/curation/binding', { params: { path: { pid } } })),
    queue: async (pid) =>
      ((await unwrap(client.GET('/api/v1/projects/{pid}/curation/queue', { params: { path: { pid }, query: { format: 'json' } } }))) as Schemas['QueueRow'][]).map((r) => ({
        scope: null,
        side: null,
        phase: null,
        image_path_abs: null,
        mask_path_abs: null,
        ...r,
        seg_id: r.seg_id ?? null,
      })),
    queueCsv: (pid, status) => blob(`/projects/${enc(pid)}/curation/queue?format=csv${status ? `&status=${enc(status)}` : ''}`),
    curationExports: (pid) => unwrap(client.POST('/api/v1/projects/{pid}/curation/exports', { params: { path: { pid } } })),
    importV2(pid, file, reviewer) {
      const fd = new FormData()
      fd.set('file', file)
      return send('POST', `/projects/${enc(pid)}/curation/import-v2`, fd, reviewerHeader(reviewer))
    },

    // Validate, estimate and runs are the task routes of `radiomics.pyradiomics`, which attach the
    // radiomics record as `radiomics`
    radiomicsSchema: () => unwrap(client.GET('/api/v1/radiomics/schema')),
    validateRadiomics: async (settings, labels, nItems) =>
      rad(await unwrap(client.POST('/api/v1/tasks/{tid}/validate', { params: { path: { tid: RADIOMICS_TASK } }, body: { settings, labels, n_items: nItems } }))),
    listProfiles: (pid) =>
      allPages((cursor) => unwrap(client.GET('/api/v1/projects/{pid}/radiomics/profiles', { params: { path: { pid }, query: { limit: PAGE, cursor } } }))),
    saveProfile: (pid, name, settings) =>
      unwrap(client.POST('/api/v1/projects/{pid}/radiomics/profiles', { params: { path: { pid } }, body: { name, settings } })),
    renameProfile: (pid, phash, name) =>
      unwrap(client.PATCH('/api/v1/projects/{pid}/radiomics/profiles/{phash}', { params: { path: { pid, phash } }, body: { name } })),
    deleteProfile: async (pid, phash) =>
      (await unwrap(client.DELETE('/api/v1/projects/{pid}/radiomics/profiles/{phash}', { params: { path: { pid, phash }, query: { limit: PAGE } } }))).items,
    estimate: async (pid, settings, selection) =>
      rad(
        await unwrap(
          client.POST('/api/v1/projects/{pid}/tasks/{tid}/estimate', { params: { path: { pid, tid: RADIOMICS_TASK } }, body: { settings, selection } }),
        ),
      ),
    listRuns: async (pid) =>
      (await unwrap(client.GET('/api/v1/projects/{pid}/task-runs', { params: { path: { pid }, query: { task: RADIOMICS_TASK } } })))
        .map((r) => r.radiomics)
        .filter((r): r is RunSummary => r != null),
    getRun: (pid, rid) => radiomicsRun(pid, rid),
    async startRun(pid, body, reviewer) {
      const r = await unwrap(
        client.POST('/api/v1/projects/{pid}/task-runs', {
          params: { path: { pid }, header: { 'X-Reviewer': reviewer } },
          body: { task_id: RADIOMICS_TASK, name: body.name, settings: body.compute_profile ? { ...body.settings, compute_profile: body.compute_profile } : body.settings, selection: body.selection },
        }),
      )
      return radiomicsRun(pid, r.run_id)
    },
    cancelRun: async (pid, rid) => rad(await unwrap(client.POST('/api/v1/projects/{pid}/task-runs/{rid}/cancel', { params: { path: { pid, rid } } }))),
    combineRuns: async (pid, runIds, name, reviewer) =>
      unwrap(
        client.POST('/api/v1/projects/{pid}/radiomics/runs/combine', {
          params: { path: { pid }, header: { 'X-Reviewer': reviewer } },
          body: { run_ids: runIds, name },
        }),
      ),
    async resumeRun(pid, rid, acceptChanges = false) {
      await unwrap(client.POST('/api/v1/projects/{pid}/task-runs/{rid}/resume', { params: { path: { pid, rid } }, body: { accept_changes: acceptChanges } }))
      return radiomicsRun(pid, rid)
    },
    runFeatures: async (pid, rid, itemId) =>
      featureRows(
        await unwrap(
          client.GET('/api/v1/projects/{pid}/radiomics/runs/{rid}/features', {
            params: { path: { pid, rid }, query: { format: 'json', shape: 'long', ...(itemId ? { item_id: itemId } : {}) } },
          }),
        ) as Schemas['FeaturesTable'],
      ),
    runExportUrl: (pid, rid, format, shape) => viewPath(`${V1}/projects/${enc(pid)}/radiomics/runs/${enc(rid)}/features?format=${format}&shape=${shape}`),
    runErrors: async (pid, rid) =>
      (await unwrap(client.GET('/api/v1/projects/{pid}/task-runs/{rid}/errors', { params: { path: { pid, rid } } })))
        .map((e) => e.radiomics)
        .filter((e): e is RunError => e != null),

    listTables: (pid) => unwrap(client.GET('/api/v1/projects/{pid}/tables', { params: { path: { pid } } })),
    getTable: (pid, tid) => unwrap(client.GET('/api/v1/projects/{pid}/tables/{tid}', { params: { path: { pid, tid } } })),
    tableExportUrl: (pid, tid, format, shape) => `${V1}/projects/${enc(pid)}/tables/${enc(tid)}/export?format=${format}&shape=${shape}`,
    dashboardView: (pid, rid, view, body) => send('POST', `/projects/${enc(pid)}/tables/${enc(rid)}/views/${view}`, body),
    async listAnalyses(pid, rid) {
      const r = await unwrap(client.GET('/api/v1/projects/{pid}/analyses', { params: { path: { pid }, query: rid ? { table_id: rid } : {} } }))
      return r.items
    },
    getAnalysis: (pid, aid) => unwrap(client.GET('/api/v1/projects/{pid}/analyses/{aid}', { params: { path: { pid, aid } } })),
    createAnalysis: (pid, spec, reviewer) =>
      unwrap(client.POST('/api/v1/projects/{pid}/analyses', { params: { path: { pid }, header: { 'x-reviewer': reviewer } }, body: spec })),
    exportAnalysis: (pid, aid, file) => blob(`/projects/${enc(pid)}/analyses/${enc(aid)}/export?file=${file}`),

    listSegmentations: (pid, removed = false) =>
      unwrap(client.GET('/api/v1/projects/{pid}/segmentations', { params: { path: { pid }, query: removed ? { removed } : {} } })),
    patchSegmentation: (pid, seg, body) =>
      unwrap(client.PATCH('/api/v1/projects/{pid}/segmentations/{seg}', { params: { path: { pid, seg } }, body })),
    importSegmentation: (pid, body) =>
      unwrap(client.POST('/api/v1/projects/{pid}/segmentations/imports', { params: { path: { pid } }, body })),
    reindexSegmentations: async (pid) =>
      normalizeJob(await unwrap(client.POST('/api/v1/projects/{pid}/segmentations/reindex', { params: { path: { pid } } }))),
    async removeSegmentation(pid, seg) {
      await unwrap(client.DELETE('/api/v1/projects/{pid}/segmentations/{seg}', { params: { path: { pid, seg } } }))
    },
    restoreSegmentation: (pid, seg) =>
      unwrap(client.POST('/api/v1/projects/{pid}/segmentations/{seg}/restore', { params: { path: { pid, seg } } })),
    async setSegmentationLabelActive(pid, seg, label, active) {
      if (active) await unwrap(client.POST('/api/v1/projects/{pid}/segmentations/{seg}/labels/{label}/restore', { params: { path: { pid, seg, label } } }))
      else await unwrap(client.DELETE('/api/v1/projects/{pid}/segmentations/{seg}/labels/{label}', { params: { path: { pid, seg, label } } }))
    },
    maskUrl: (pid, iid, seg) => viewPath(`${V1}/projects/${enc(pid)}/items/${enc(iid)}/mask${seg ? `?seg=${enc(seg)}` : ''}`),

    listPlugins: (pid) => unwrap(client.GET('/api/v1/plugins', { params: { query: pid ? { project: pid } : {} } })),
    listTasks: () => unwrap(client.GET('/api/v1/tasks')),
    listLabelTables: (pid, deleted = false) => unwrap(client.GET('/api/v1/plugins/labeling/projects/{pid}/tables', { params: { path: { pid }, query: deleted ? { deleted } : {} } })),
    createLabelTable: (pid, body) => unwrap(client.POST('/api/v1/plugins/labeling/projects/{pid}/tables', { params: { path: { pid } }, body })),
    patchLabelTable: (pid, tid, body) => unwrap(client.PATCH('/api/v1/plugins/labeling/projects/{pid}/tables/{tid}', { params: { path: { pid, tid } }, body })),
    async labelCells(pid, tid) {
      const items = await allPages((cursor) =>
        unwrap(client.GET('/api/v1/plugins/labeling/projects/{pid}/tables/{tid}/cells', { params: { path: { pid, tid }, query: { cursor, limit: PAGE } } })),
      )
      return { items, next_cursor: null, total: items.length }
    },
    addLabelRow: (pid, tid, caseId, reviewer) =>
      unwrap(
        client.POST('/api/v1/plugins/labeling/projects/{pid}/tables/{tid}/rows', {
          params: { path: { pid, tid }, header: { 'X-Reviewer': reviewer, 'X-Session-Id': SESSION_ID } },
          body: { case_id: caseId },
        }),
      ),
    removeLabelRow: (pid, tid, target, reviewer) =>
      unwrap(
        client.DELETE('/api/v1/plugins/labeling/projects/{pid}/tables/{tid}/rows/{target}', {
          params: { path: { pid, tid, target }, header: { 'X-Reviewer': reviewer, 'X-Session-Id': SESSION_ID } },
        }),
      ),
    cohortTimeline: (pid, caseId) => unwrap(client.GET('/api/v1/projects/{pid}/cohort/timeline/{case_id}', { params: { path: { pid, case_id: caseId } } })),
    writeLabelCells: (pid, tid, cells, reviewer) =>
      unwrap(
        client.POST('/api/v1/plugins/labeling/projects/{pid}/tables/{tid}/cells', {
          params: { path: { pid, tid }, header: { 'X-Reviewer': reviewer, 'X-Session-Id': SESSION_ID } },
          body: { cells },
        }),
      ),
    labelHistory: (pid, tid, target, column_id) =>
      unwrap(client.GET('/api/v1/plugins/labeling/projects/{pid}/tables/{tid}/history', { params: { path: { pid, tid }, query: { target, column_id } } })),
    importLabelTable(pid, tid, file, reviewer) {
      const fd = new FormData()
      fd.set('file', file)
      return send('POST', `/plugins/labeling/projects/${enc(pid)}/tables/${enc(tid)}/import`, fd, { ...reviewerHeader(reviewer), 'X-Session-Id': SESSION_ID })
    },
    voiRegions: () => unwrap(client.GET('/api/v1/plugins/voi/regions')),
    voiCandidates: (pid, iid, body) =>
      unwrap(client.POST('/api/v1/plugins/voi/projects/{pid}/items/{iid}/candidates', { params: { path: { pid, iid } }, body })),
    voiPreviewUrl: (pid, token) => `${V1}/plugins/voi/projects/${enc(pid)}/previews/${enc(token)}`,
    voiRunResults: (pid, rid, query) => unwrap(client.GET('/api/v1/plugins/voi/projects/{pid}/runs/{rid}/results', { params: { path: { pid, rid }, query } })),
    voiResultPreviewUrl: (pid, rid, n) => `${V1}/plugins/voi/projects/${enc(pid)}/runs/${enc(rid)}/results/${n}/preview`,
    voiProfile: (pid, rid, body) => unwrap(client.POST('/api/v1/plugins/voi/projects/{pid}/runs/{rid}/profile', { params: { path: { pid, rid } }, body })),
    voiProfiles: (pid, rid) => unwrap(client.GET('/api/v1/plugins/voi/projects/{pid}/runs/{rid}/profiles', { params: { path: { pid, rid } } })),
    saveVoiProfile: (pid, rid, name, body, reviewer) =>
      unwrap(client.PUT('/api/v1/plugins/voi/projects/{pid}/runs/{rid}/profiles/{name}', { params: { path: { pid, rid, name }, header: { 'X-Reviewer': reviewer } }, body })),
    voiProfileExportUrl: (pid, rid, name) => `${V1}/plugins/voi/projects/${enc(pid)}/runs/${enc(rid)}/profiles/${enc(name)}/export`,
    labelExportUrl: (pid, tid, format) => viewPath(`${V1}/plugins/labeling/projects/${enc(pid)}/tables/${enc(tid)}/export?format=${format}`),
    estimateWorkspaceTask: (tid, selection, settings = {}, progressId) =>
      unwrap(client.POST('/api/v1/tasks/{tid}/estimate', { params: { path: { tid }, query: { progress_id: progressId ?? null } }, body: { selection, settings } })),
    estimateProgress: (eid) => unwrap(client.GET('/api/v1/task-estimates/{eid}', { params: { path: { eid } } })),
    cancelEstimate: async (eid) => {
      await unwrap(client.POST('/api/v1/task-estimates/{eid}/cancel', { params: { path: { eid } } }))
    },
    startWorkspaceRun: (body) => unwrap(client.POST('/api/v1/task-runs', { body })),
    listWorkspaceRuns: () => unwrap(client.GET('/api/v1/task-runs')),
    getWorkspaceRun: (rid) => unwrap(client.GET('/api/v1/task-runs/{rid}', { params: { path: { rid } } })),
    cancelWorkspaceRun: (rid, body) => unwrap(client.POST('/api/v1/task-runs/{rid}/cancel', { params: { path: { rid } }, body })),
    resumeWorkspaceRun: (rid, body) => unwrap(client.POST('/api/v1/task-runs/{rid}/resume', { params: { path: { rid } }, body })),
    retryFailedWorkspaceRun: (rid, body) => unwrap(client.POST('/api/v1/task-runs/{rid}/retry-failed', { params: { path: { rid } }, body })),
    startSourceOperation: (body) => unwrap(client.POST('/api/v1/source-operations', { body })),
    listSourceOperations: () => allPages((cursor) => unwrap(client.GET('/api/v1/source-operations', { params: { query: { cursor, limit: 50 } } }))),
    sourceOperationDetection: (oid) => unwrap(client.GET('/api/v1/source-operations/{oid}/detection', { params: { path: { oid } } })),
    saveSourceImport: (oid, body) => unwrap(client.POST('/api/v1/source-operations/{oid}/import-draft', { params: { path: { oid } }, body })),
    prepareSourceImport: (oid, body) => unwrap(client.POST('/api/v1/source-operations/{oid}/import-preview', { params: { path: { oid } }, body })),
    commitSourceImport: (oid, body) => unwrap(client.POST('/api/v1/source-operations/{oid}/import-commit', { params: { path: { oid } }, body })),
    getSourceOperation: (oid) => unwrap(client.GET('/api/v1/source-operations/{oid}', { params: { path: { oid } } })),
    estimateSourceOperation: (oid, body) => unwrap(client.POST('/api/v1/source-operations/{oid}/estimate', { params: { path: { oid } }, body })),
    convertSourceOperation: (oid, body) => unwrap(client.POST('/api/v1/source-operations/{oid}/convert', { params: { path: { oid } }, body })),
    cancelSourceOperation: (oid, body) => unwrap(client.POST('/api/v1/source-operations/{oid}/cancel', { params: { path: { oid } }, body })),
    resumeSourceOperation: (oid, body) => unwrap(client.POST('/api/v1/source-operations/{oid}/resume', { params: { path: { oid } }, body })),
    retryFailedSourceOperation: (oid, body) => unwrap(client.POST('/api/v1/source-operations/{oid}/retry-failed', { params: { path: { oid } }, body })),
    sourceOperationSeries: (oid, cursor, limit = 50) => unwrap(client.GET('/api/v1/source-operations/{oid}/series', { params: { path: { oid }, query: { cursor, limit } } })),
    sourceOperationPlan: (oid, options = {}) => unwrap(client.GET('/api/v1/source-operations/{oid}/plan', { params: { path: { oid }, query: { limit: 50, ...options } } })),
    readLogs: (kind, ref, cursor, project) => unwrap(client.GET('/api/v1/logs/{kind}/{ref}', { params: { path: { kind, ref }, query: { cursor, project } } })),
    consoleCommands: () => unwrap(client.GET('/api/v1/ctflow/commands')),
    consoleEval: (body, reviewer) =>
      unwrap(client.POST('/api/v1/ctflow/eval', { body: { plan: false, ...body, client: 'console' }, headers: reviewer ? reviewerHeader(reviewer) : {} })),
    createSourceBatchPlan: (body) => unwrap(client.POST('/api/v1/source-batches', { body })),
    listSourceBatchPlans: async () => (await unwrap(client.GET('/api/v1/source-batches'))).items,
    getSourceBatchPlan: (plan_id) => unwrap(client.GET('/api/v1/source-batches/{plan_id}', { params: { path: { plan_id } } })),
    controlSourceBatchPlan: (plan_id, action) => {
      const params = { params: { path: { plan_id } } }
      if (action === 'start') return unwrap(client.POST('/api/v1/source-batches/{plan_id}/start', params))
      if (action === 'continue') return unwrap(client.POST('/api/v1/source-batches/{plan_id}/continue', params))
      if (action === 'cancel') return unwrap(client.POST('/api/v1/source-batches/{plan_id}/cancel', params))
      return unwrap(client.POST('/api/v1/source-batches/{plan_id}/add-new-folders', params))
    },
    setSourceBatchAuto: (plan_id, auto) => unwrap(client.PATCH('/api/v1/source-batches/{plan_id}', { params: { path: { plan_id } }, body: { auto } })),
    listLayers: (pid) => unwrap(client.GET('/api/v1/projects/{pid}/layers', { params: { path: { pid } } })),
    datasetTableUrl: (pid, format, includeSensitive = false) =>
      viewPath(`${V1}/projects/${enc(pid)}/exports/dataset-table?format=${format}${includeSensitive ? '&include_sensitive=true' : ''}`),
    getTask: (tid) => unwrap(client.GET('/api/v1/tasks/{tid}', { params: { path: { tid } } })),
    validateTask: (tid, settings) => unwrap(client.POST('/api/v1/tasks/{tid}/validate', { params: { path: { tid } }, body: { settings } })),
    preflightTask: (pid, tid, selection, settings = {}) =>
      unwrap(client.POST('/api/v1/projects/{pid}/tasks/{tid}/preflight', { params: { path: { pid, tid } }, body: { selection, settings } })),
    estimateTask: (pid, tid, selection, settings = {}, progressId) =>
      unwrap(client.POST('/api/v1/projects/{pid}/tasks/{tid}/estimate', { params: { path: { pid, tid }, query: { progress_id: progressId ?? null } }, body: { selection, settings } })),
    startTaskRun: (pid, body, reviewer) =>
      unwrap(
        client.POST('/api/v1/projects/{pid}/task-runs', {
          params: { path: { pid }, header: reviewer ? { 'X-Reviewer': reviewer } : {} },
          body,
        }),
      ),
    listTaskRuns: (pid, task, archived) =>
      unwrap(
        client.GET('/api/v1/projects/{pid}/task-runs', {
          params: { path: { pid }, query: { ...(task ? { task } : {}), ...(archived ? { archived } : {}) } },
        }),
      ),
    getTaskRun: (pid, rid) => unwrap(client.GET('/api/v1/projects/{pid}/task-runs/{rid}', { params: { path: { pid, rid } } })),
    cancelTaskRun: (pid, rid, body) => unwrap(client.POST('/api/v1/projects/{pid}/task-runs/{rid}/cancel', { params: { path: { pid, rid } }, body })),
    pauseTaskRun: (pid, rid) => unwrap(client.POST('/api/v1/projects/{pid}/task-runs/{rid}/pause', { params: { path: { pid, rid } } })),
    archiveTaskRun: (pid, rid) => unwrap(client.POST('/api/v1/projects/{pid}/task-runs/{rid}/archive', { params: { path: { pid, rid } } })),
    resumeTaskRun: (pid, rid, body) => unwrap(client.POST('/api/v1/projects/{pid}/task-runs/{rid}/resume', { params: { path: { pid, rid } }, body: { accept_changes: false, ...body } })),
    registerConvertedRun: (pid, rid) => unwrap(client.POST('/api/v1/projects/{pid}/task-runs/{rid}/register-converted', { params: { path: { pid, rid } } })),
    retryFailedTaskRun: (pid, rid, body) => unwrap(client.POST('/api/v1/projects/{pid}/task-runs/{rid}/retry-failed', { params: { path: { pid, rid } }, body: { accept_changes: false, ...body } })),
    taskRunErrors: (pid, rid) => unwrap(client.GET('/api/v1/projects/{pid}/task-runs/{rid}/errors', { params: { path: { pid, rid } } })),
    taskRunOutputs: (pid, rid) => unwrap(client.GET('/api/v1/projects/{pid}/task-runs/{rid}/outputs', { params: { path: { pid, rid } } })),

    listAnnotations: (pid, f = {}) => unwrap(client.GET('/api/v1/projects/{pid}/annotations', { params: { path: { pid }, query: f } })),
    setAnnotationSource: (pid, field, run_id) =>
      unwrap(client.PUT('/api/v1/projects/{pid}/annotation-sources/{field}', { params: { path: { pid, field } }, body: { run_id } })),
    dicomTags: (pid, iid) => unwrap(client.GET('/api/v1/projects/{pid}/items/{iid}/dicom-tags', { params: { path: { pid, iid } } })),
    importConverterCuration(pid, file, reviewer) {
      const fd = new FormData()
      fd.set('file', file)
      return send<V2ImportReport>('POST', `/projects/${enc(pid)}/curation/import-converter`, fd, reviewerHeader(reviewer))
    },

    listJobs: async (pid) => (await unwrap(client.GET('/api/v1/jobs', { params: { query: pid ? { project: pid } : {} } }))).map(normalizeJob),
    async cancelJob(_pid, jobId) {
      await unwrap(client.POST('/api/v1/jobs/{job_id}/cancel', { params: { path: { job_id: jobId } } }))
    },
  }
}

// `fetch` is looked up per call, so tests can stub it after this module loads
export const httpApi: Api = createHttpApi((input, init) => globalThis.fetch(input, init))
