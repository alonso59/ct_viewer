// TST-14 in CI (ADR-0016): the fake `segment.threshold` plugin runs through the file queue and
// the real host runner (scripts/rw-runner.py), and adds a segmentation set; curation decisions then
// name the set on screen (VW-19, AUD-A5-05/06). Real backend.
import { spawn, type ChildProcess } from 'node:child_process'
import { resolve } from 'node:path'

import { expect, test } from '@playwright/test'

import { api, importedProject, reviewerName } from './helpers'
import { stopProcess } from './processes'

const REPO = resolve(import.meta.dirname, '../..')
const ITEM = 'case_00001.01.complete.-'

let runner: ChildProcess | null = null
test.afterEach(async () => {
  const child = runner
  runner = null
  if (child) await stopProcess(child)
})

test('the fake segmentation plugin adds a set through the host runner', async ({ page }) => {
  test.setTimeout(120_000)
  const pid = await importedProject(`Runner ${Date.now()}`)
  await api('PUT', `/projects/${pid}/roots/DERIVED`, { path: process.env.E2E_DERIVED, role: 'derived' })

  await page.goto(`/p/${pid}/tasks/segment.threshold`)
  await expect(page.getByRole('heading', { name: 'Threshold segmentation (test)' })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('radio', { name: 'Item list' }).click()
  await page.getByText('Paste or edit item IDs').click()
  await page.getByPlaceholder('Item ids, separated by spaces, commas or new lines').fill(ITEM)
  await expect(page.getByText('1 of 1 ready')).toBeVisible()
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  const row = page.locator('.task-run').first()
  await expect(row.getByText('Waiting for runner', { exact: true })).toBeVisible({ timeout: 15_000 })

  const health = await api<{ ui_config: unknown }>('GET', '/health')
  expect(health).toBeTruthy()
  const workspace = process.env.E2E_WORKSPACE ?? ''
  runner = spawn(process.env.E2E_PYTHON ?? resolve(REPO, 'backend/.venv/bin/python'), [resolve(REPO, 'scripts/rw-runner.py'), '--workspace', workspace, '--plugins', process.env.E2E_PLUGINS ?? '', '--poll', '0.2'], { stdio: 'ignore' })
  await expect(row.getByText('Completed', { exact: true })).toBeVisible({ timeout: 45_000 })
  // FE-11: the task run's job has a label in the Jobs panel, never a raw key
  // the panel stays closed on a task tab until asked for (UI-13)
  if (!(await page.getByRole('tab', { name: /^Jobs/ }).isVisible())) await page.keyboard.press('Control+j')
  await page.getByRole('tab', { name: /^Jobs/ }).click()
  await expect(page.getByText('Task run').first()).toBeVisible()
  await expect(page.getByText(/jobs\.kind\./)).toHaveCount(0)
  await expect(row.getByText('Segmentation set')).toBeVisible()
  const sets = await api<{ seg_id: string; kind: string; n_items: number }[]>('GET', `/projects/${pid}/segmentations`)
  expect(sets.filter((s) => s.kind === 'task').map((s) => s.n_items)).toEqual([1])
  const segId = sets.find((s) => s.kind === 'task')?.seg_id ?? ''

  // VW-19 / ADR-0015 (AUD-A5-05, A5-06): decisions name the set on screen, per project
  await reviewerName(page, 'Dr. S')
  await page.goto(`/p/${pid}/case/case_00001?item=${encodeURIComponent(ITEM)}`)
  const inspector = page.locator('.inspector')
  await expect(inspector).toBeVisible()
  // the set is chosen in Layers, the decision made in Curation
  const layersTab = inspector.getByRole('tab', { name: 'Layers', exact: true })
  const curationTab = inspector.getByRole('tab', { name: 'Curation', exact: true })
  await layersTab.click()
  await inspector.getByLabel('Segmentation set').selectOption(segId)
  await curationTab.click()
  await inspector.getByRole('button', { name: /^Accept/ }).first().click()
  const seg = async (item: string) => {
    const st = await api<{ items: { item_id: string; targets: { target: string; seg_id: string | null; status: string }[] }[] }>('GET', `/projects/${pid}/curation/state`)
    return st.items.find((i) => i.item_id.startsWith(item))?.targets.filter((x) => x.target === 'seg').map((x) => `${x.seg_id}:${x.status}`) ?? []
  }
  await expect.poll(() => seg(ITEM)).toEqual([`${segId}:accepted`])
  await expect(inspector.getByRole('list', { name: 'Current decisions' })).toContainText('Accepted')
  // the default set's decision is its own row: the task set's one does not show for `imported`
  await layersTab.click()
  await inspector.getByLabel('Segmentation set').selectOption('imported')
  await curationTab.click()
  await expect(curationTab).toHaveAttribute('aria-selected', 'true')
  await expect(inspector.getByRole('list', { name: 'Current decisions' })).toHaveCount(0)
  await layersTab.click()
  await inspector.getByLabel('Segmentation set').selectOption(segId)
  await curationTab.click()
  // an item without a mask in the chosen set shows the default one with a notice; its decision is
  // about the mask on screen (no 422)
  // (the choice lives in the page, so move within the app)
  const tree = page.getByRole('tree', { name: 'Explorer' })
  if (!(await tree.isVisible())) await page.getByRole('navigation', { name: 'Activity bar' }).getByRole('button', { name: 'Explorer', exact: true }).click()
  await tree.getByRole('treeitem', { name: /case_00002/ }).dblclick()
  await expect(page.locator('.case-header').getByRole('note')).toContainText('Not in set')
  await inspector.getByRole('button', { name: /^Accept/ }).first().click()
  await expect.poll(() => seg('case_00002.')).toEqual(['imported:accepted'])
  await expect(page.locator('.toasts').filter({ hasText: 'failed' })).toHaveCount(0)
})
