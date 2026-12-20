// @vitest-environment jsdom
// Runs list (RAD-06..08): live progress from the run's job, cancel/resume, failures; and FE-11
// coverage of the temporary `rad` string bundle.
import * as RTooltip from '@radix-ui/react-tooltip'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ComponentType } from 'react'

import '../../i18n'
import { keys, type Job } from '../../api'
import { useWorkbench } from '../../shell'
import { useReviewer } from '../../state'
import type { RunSummary } from './model/types'

// Bind the HTTP client (unit tests default to the mock) against the fake fetch below
vi.hoisted(() => vi.stubEnv('VITE_API_BASE', 'http://api.test'))
vi.mock('../../api/client', async () => ({ api: (await import('../../api/http')).httpApi, API_MODE: 'http' }))

const PID = 'p1'
const posted: string[] = []

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}
const run = (over: Partial<RunSummary>): RunSummary => ({
  run_id: 'r',
  name: 'Run',
  status: 'completed',
  created_at: '2026-09-24T10:00:00Z',
  reviewer: 'AP',
  profile_hash: 'sha256:aa',
  selection: { scope: 'complete', labels: [2], item_ids: [], seg_id: 'imported' },
  counts: { items: 10, ok: 10, failed: 0, features: 107, skipped: 0 },
  job_id: null,
  ...over,
})
const runs = [
  run({ run_id: 'r1', name: 'Running one', status: 'running', job_id: 'j1', created_at: '2026-09-24T12:00:00Z', counts: { items: 40, ok: 0, failed: 0, features: 0, skipped: 0 } }),
  run({ run_id: 'r2', name: 'Interrupted one', status: 'interrupted', created_at: '2026-09-24T11:00:00Z' }),
  run({ run_id: 'r3', name: 'Done with errors', status: 'completed_with_errors', counts: { items: 10, ok: 8, failed: 1, features: 107, skipped: 1 } }),
  run({ run_id: 'r4', name: 'Regions', created_at: '2026-09-24T09:00:00Z', selection: { scope: 'complete', labels: [4, 5], item_ids: [], seg_id: 'regions-a' } }),
  run({ run_id: 'r5', name: 'Other settings', created_at: '2026-09-24T08:00:00Z', profile_hash: 'sha256:bb' }),
  run({ run_id: 'r6', name: 'Joined', created_at: '2026-09-24T07:00:00Z', sources: ['r3', 'r4'] }),
]
let combineBody: unknown = null
const jobs = [{ job_id: 'j1', kind: 'radiomics', project_id: PID, status: 'running', done: 10, total: 40, eta_s: 90, ref: 'r1' }] as unknown as Job[]

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = input instanceof Request ? input : new Request(input, init)
  const p = new URL(req.url).pathname.replace('/api/v1', '')
  if (req.method === 'POST') posted.push(p)
  // RAD-13 / AUD-A4-09: radiomics runs through the task routes, the RAD-* record in `radiomics`
  if (p === `/projects/${PID}/task-runs` && new URL(req.url).searchParams.get('task') === 'radiomics.pyradiomics')
    return reply(200, runs.map((r) => ({ run_id: r.run_id, radiomics: r })))
  if (p === `/projects/${PID}/radiomics/profiles`) return reply(200, { items: [], total: 0 })
  if (p === `/projects/${PID}/task-runs/r3/errors`)
    return reply(
      200,
      [
        { item_id: 'case_2.01.complete.-', label: 2, kind: 'skipped', code: 'missing_seg', error: 'The item has no mask.', at: '2026-09-24T10:00:02Z' },
        { item_id: 'case_1.01.complete.-', label: 2, kind: 'failed', code: 'affine_mismatch', error: 'The mask does not line up with the image.', detail: 'ValueError: geometry mismatch', at: '2026-09-24T10:00:01Z' },
      ].map((e) => ({ item_id: e.item_id, status: e.kind, radiomics: e })),
    )
  if (p === `/projects/${PID}/radiomics/runs/combine`) {
    combineBody = await req.json()
    return reply(201, { ...run({ run_id: 'r7', name: 'Combined' }), settings: {}, inputs: [], engine: { name: 'pyradiomics', version: '3', deps: {} }, ibsi_map_version: '1', sources: ['r3', 'r4'] })
  }
  if (p.endsWith('/cancel')) return reply(200, { run_id: 'r1', radiomics: runs[0] })
  if (p.endsWith('/resume')) return reply(202, { run_id: 'r2', job_id: 'j2', status: 'queued' })
  const one = runs.find((r) => p === `/projects/${PID}/task-runs/${r.run_id}`)
  if (one) return reply(200, { run_id: one.run_id, radiomics: one })
  return reply(404, { type: '/problems/not-found', title: 'Not found', status: 404 })
}

let View: ComponentType
let RAD_EN: Record<string, unknown>
beforeAll(async () => {
  vi.stubEnv('VITE_API_BASE', 'http://api.test')
  vi.stubGlobal('fetch', fakeFetch)
  View = (await import('./RadiomicsView')).RadiomicsView
  // Strings split between the eager and lazy bundles (NFR-07); both are loaded in the app
  RAD_EN = { ...(await import('../../i18n/en.json')).default.rad, ...(await import('../../i18n/en.lazy.json')).default.rad }
})
afterAll(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function setup() {
  useWorkbench.setState({ pid: PID })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  qc.setQueryData(keys.jobs(PID), jobs)
  render(
    <QueryClientProvider client={qc}>
      <RTooltip.Provider>
        <View />
      </RTooltip.Provider>
    </QueryClientProvider>,
  )
}

test('runs and profiles load behind skeletons that the data replaces', async () => {
  setup()
  expect(screen.getAllByRole('status', { name: 'Loading…' })).toHaveLength(2)
  await screen.findByText('Running one')
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Loading…' })).toBeNull())
  expect(screen.getByText(RAD_EN.noProfiles as string)).toBeInTheDocument()
})

const row = (name: string) => screen.getByText(name).closest('li') as HTMLElement

test('runs show status, live job progress with ETA, and the matching controls', async () => {
  setup()
  await screen.findByText('Running one')
  const names = within(screen.getByRole('list', { name: 'Runs' })).getAllByRole('listitem').map((li) => li.querySelector('.rad-run-name')?.textContent)
  expect(names).toEqual(['Running one', 'Interrupted one', 'Done with errors', 'Regions', 'Other settings', 'Joined'])

  const r1 = row('Running one')
  expect(within(r1).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25')
  expect(r1).toHaveTextContent('10/40 · 1 min 30 s left')
  fireEvent.click(within(r1).getByRole('button', { name: 'Cancel run' }))
  fireEvent.click(await within(r1).findByRole('button', { name: 'Yes, cancel' }))
  await waitFor(() => expect(posted).toContain(`/projects/${PID}/task-runs/r1/cancel`))

  const r2 = row('Interrupted one')
  expect(within(r2).queryByRole('progressbar')).toBeNull()
  fireEvent.click(within(r2).getByRole('button', { name: 'Resume run' }))
  await waitFor(() => expect(posted).toContain(`/projects/${PID}/task-runs/r2/resume`))

  const r3 = row('Done with errors')
  expect(r3).toHaveTextContent('8/10 ok · 107 features')
  expect(r3).toHaveTextContent('1 failed')
  expect(r3).toHaveTextContent('1 skipped')
  expect(within(r3).getByRole('link', { name: 'Export CSV (wide)' })).toHaveAttribute('href', expect.stringContaining('/runs/r3/features?format=csv&shape=wide'))
  // AUD-A3-21: labelled actions; AUD-A1-08: the counts explain themselves
  expect(within(r3).getByRole('button', { name: /Open dashboard/ })).toBeInTheDocument()
  expect(r3.querySelector('.list-row-meta')?.getAttribute('title')).toMatch(/skipped because they were not ready/)
  fireEvent.click(within(r3).getByRole('button', { name: 'Failures and skips' }))
  // AUD-A2-05 (RAD-07, TSK-04): failures first, then skips, in plain words; the cause code is shown
  const dialog = await screen.findByRole('dialog')
  await within(dialog).findByText('The mask does not line up with the image.')
  const rows = within(dialog).getAllByRole('row').slice(1)
  expect(rows.map((r) => r.getAttribute('data-kind'))).toEqual(['failed', 'skipped'])
  expect(rows[1]).toHaveTextContent('Skipped')
  expect(rows[1]).toHaveTextContent('missing_seg')
  expect(dialog).not.toHaveTextContent('geometryTolerance')
})

test('RAD-16 combining joins finished runs with the same settings, stamped by the reviewer', async () => {
  useReviewer.setState({ name: 'AP' })
  setup()
  await screen.findByText('Joined')
  expect(row('Joined')).toHaveTextContent('combined')
  fireEvent.click(screen.getByRole('button', { name: 'Combine runs…' }))
  const dialog = await screen.findByRole('dialog')
  const box = (name: string) => within(dialog).getByRole('checkbox', { name: new RegExp(name) })
  const confirm = within(dialog).getByRole('button', { name: 'Combine' })
  expect(within(dialog).queryByRole('checkbox', { name: /Running one/ })).toBeNull()  // finished runs only
  expect(confirm).toBeDisabled()
  fireEvent.click(box('Done with errors'))
  expect(box('Other settings')).toBeDisabled()  // another profile than the first picked
  fireEvent.click(box('Regions'))
  fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Tumor + regions' } })
  fireEvent.click(confirm)
  await waitFor(() => expect(combineBody).toEqual({ run_ids: ['r3', 'r4'], name: 'Tumor + regions' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

// FE-11: every `rad.*` key used by the feature exists in the bundle (the shared key test only
// covers namespaces present in en.json)
const sources = import.meta.glob(['./**/*.{ts,tsx}', '!./**/*.test.{ts,tsx}'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

test('rad.* keys exist', () => {
  const has = (key: string) => {
    let node: unknown = { rad: RAD_EN }
    const parts = key.split('.')
    parts.forEach((p, i) => {
      const n = node as Record<string, unknown> | undefined
      node = n?.[p] ?? (i === parts.length - 1 ? (n?.[`${p}_other`] ?? n?.[`${p}_one`]) : undefined)
    })
    return typeof node === 'string'
  }
  const missing = new Set<string>()
  for (const [file, src] of Object.entries(sources))
    for (const m of src.matchAll(/'(rad\.[a-zA-Z0-9_.]+)'/g)) if (!has(m[1] ?? '')) missing.add(`${m[1]} (${file})`)
  expect([...missing]).toEqual([])
  // Dynamic families
  const families: [string, string[]][] = [
    ['itemsMode', ['all', 'filter', 'list']],
    ['itemsHelp', ['all', 'filter', 'list']],
    ['scopeName', ['complete', 'voi']],
    ['sideName', ['L', 'R', 'none']],
    ['errKindName', ['failed', 'skipped']],
    ['skipCode', ['no_image', 'no_mask', 'missing_seg', 'missing_path', 'unreadable_file', 'outside_root', 'affine_mismatch', 'shape_mismatch', 'label_absent', 'label_not_in_set', 'engine']],
    ['rule', ['required', 'number', 'integer', 'list', 'choice', 'range', 'gt', 'ge', 'lt', 'le', 'count', 'countRange', 'spacing', 'binXor', 'logSigma', 'force2d', 'resegOrder', 'resegSigma', 'nothing', 'normalizeHu', 'unavailable']],
  ]
  expect(families.flatMap(([ns, vs]) => vs.map((v) => `rad.${ns}.${v}`)).filter((k) => !has(k))).toEqual([])
})
