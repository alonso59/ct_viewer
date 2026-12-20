// Shared E2E helpers (TST-05, AUD-A6-17): the API through the web server's proxy (the `baseURL`
// the pages use), the fixture paths, and one imported project on the synthetic dataset.
import { expect, type BrowserContext, type Page } from '@playwright/test'

import { copyDataset } from './fixtures'
import { fixtures, WEB_PORT } from './servers'

/** The app origin (Vite dev server or a reused one, playwright.config.ts) */
export const WEB = `http://127.0.0.1:${WEB_PORT}`
export const API = `${WEB}/api/v1`
export const FIXTURES = fixtures
export const DATASET = `${FIXTURES}/Dataset900`

export const managedDataset = (name: string): string => copyDataset(DATASET, process.env.E2E_DATASETS!, name)

/** JSON request to the API; `X-Reviewer: E2E` unless `headers` says otherwise; 204 → null */
export async function api<T = unknown>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'X-Reviewer': 'E2E', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`)
  return (r.status === 204 ? null : await r.json()) as T
}

/** A new project with the ccRCC pack and the synthetic dataset imported and indexed (IMP-*) */
export async function importedProject(name: string, { packs = ['ccrcc'], root = DATASET }: { packs?: string[]; root?: string } = {}): Promise<string> {
  const { project_id: pid } = await api<{ project_id: string }>('POST', '/projects', { name, packs })
  const pv = await api<{ preview_id: string }>('POST', `/projects/${pid}/imports/preview`, { root, alias: 'DATA', detect: true })
  await api('POST', `/projects/${pid}/imports`, { preview_id: pv.preview_id })
  await expect.poll(async () => (await api<{ index: { state: string } }>('GET', `/projects/${pid}/imports`)).index.state, { timeout: 30_000 }).toBe('ready')
  return pid
}

/** Opens a new project, then imports into it, so the jobs indexing starts (the full hash) reach an open event stream. */
export async function importWhileOpen(page: Page, name: string): Promise<string> {
  const { project_id: pid } = await api<{ project_id: string }>('POST', '/projects', { name, packs: ['ccrcc'] })
  const pv = await api<{ preview_id: string }>('POST', `/projects/${pid}/imports/preview`, { root: DATASET, alias: 'DATA', detect: true })
  const stream = page.waitForResponse((r) => r.url().includes(`/projects/${pid}/events`))
  await page.goto(`/p/${pid}`)
  await stream
  await api('POST', `/projects/${pid}/imports`, { preview_id: pv.preview_id })
  return pid
}

// UI-02: views that share an activity-bar icon (UX audit 4.2), by the icon's name
const VIEW_GROUP: Record<string, string> = {
  Curation: 'Review', History: 'Review', Cohort: 'Data', Variables: 'Data', Labeling: 'Data',
  Labels: 'Data', Radiomics: 'Results', Dashboards: 'Results',
}

/** Shows a side-bar view: its own icon, or its group's icon and then its tab */
export async function showView(page: Page, name: string): Promise<void> {
  const side = page.getByRole('complementary', { name, exact: true })
  if (await side.isVisible()) return
  const tab = page.getByRole('tablist', { name: 'Views of this group' }).getByRole('tab', { name, exact: true })
  const group = page.getByRole('navigation', { name: 'Activity bar' }).getByRole('button', { name: VIEW_GROUP[name] ?? name, exact: true })
  // Clicking the group that is already shown hides the side bar, so each try decides from its
  // state, not from a tab that may not have rendered yet. Right after a page load the workbench
  // can still switch the side bar to the route's own view after our click, and CI Firefox (WebGL
  // in software) renders late, so the choice is made again until the view shows.
  await expect(async () => {
    if (await side.isVisible()) return
    if ((await group.getAttribute('aria-current')) !== 'true') await group.click()
    await expect(side.or(tab).first()).toBeVisible({ timeout: 5_000 })
    if (!(await side.isVisible())) await tab.click()
    await expect(side).toBeVisible({ timeout: 5_000 })
  }).toPass({ timeout: 30_000 })
}

/** A data cell of the label grid, by row (rows with a header) and column */
export const cell = (page: Page, row: number, col: number) => page.getByRole('row').filter({ has: page.getByRole('rowheader') }).nth(row).getByRole('gridcell').nth(col)

/** Seeds the reviewer name the app stamps on writes, in the reviewer store's persisted shape */
export async function reviewerName(target: Page | BrowserContext, name: string): Promise<void> {
  await target.addInitScript((n) => localStorage.setItem('rw.reviewer', JSON.stringify({ state: { name: n }, version: 0 })), name)
}

// The overlay suggests the last destination used in this browser, else the folder holding the source.
export async function converterDestination(target: Page | BrowserContext, folder = process.env.E2E_DATASETS!): Promise<void> {
  await target.addInitScript((path) => localStorage.setItem('rw.converter.destination', path), folder)
}
