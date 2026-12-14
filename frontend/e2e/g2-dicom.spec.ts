// Journey G2 (REL-02) on the real backend: Convert DICOM overlay → dry run lists the
// skipped series with its reason → run → Create (neutral) project → wizard → Explorer with phases and
// warnings → Problems opens the item → its DICOM tags are readable; the dataset is on the home.
// UI-25, DCM-04/06/14, TSK-13, SRC-16, UI-09, VW-22; AUD-A2-04, A2-10, A2-13, A2-14, A1-15 (FB4).
import { expect, test } from '@playwright/test'

import { continueImportInspection, continueImportPreview, finishImportIndex } from './importMode'

import { gotoOpen } from './openMode'
import { API, converterDestination } from './helpers'

test.beforeEach(({ page }) => converterDestination(page))

test('G2: convert DICOM, make a project, review phases and problems, read the DICOM tags', async ({ page, browserName }) => {
  test.setTimeout(150_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const name = `g2-${browserName}-${Date.now()}`

  await page.goto('/')
  await page.getByRole('button', { name: /Convert DICOM/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Convert DICOM' })
  const folders = dialog.getByRole('listbox', { name: 'Folders' })
  await folders.getByRole('option', { name: /synthetic/ }).click()
  await folders.getByRole('option', { name: /^dicom$/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  await dialog.getByLabel('Dataset name').fill(name)
  await expect(dialog.getByRole('checkbox', { name: /phase analyzer/ })).toBeChecked()
  const estimate = page.waitForResponse((r) => r.url().endsWith('/source-operations') && r.request().method() === 'POST', { timeout: 30_000 })
  await dialog.getByRole('button', { name: 'Analysis' }).click()
  expect((await estimate).ok()).toBe(true)
  await expect(dialog.getByRole('button', { name: /Convert \d+ series/ })).toBeEnabled({ timeout: 30_000 })

  // DCM-06 (AUD-A2-13): every series, the skipped one with its reason, sizes with their unit
  const plan = dialog.locator('details.conv-plan')
  await expect(plan.locator('summary')).toHaveText(/^\d+ series · 1 skipped$/)
  if (!(await plan.getAttribute('open'))) await plan.locator('summary').click()
  const skipped = plan.locator('tr[data-action="skip"]')
  await expect(skipped).toHaveCount(1)
  await expect(skipped).toContainText('Skip: localizer / scout')
  await expect(plan.locator('tr[data-action="convert"]').first()).toContainText(/\d+(\.\d)? (KB|MB)/)
  await dialog.getByRole('button', { name: /Convert \d+ series/ }).click()
  await dialog.getByRole('button', { name: 'Show the result' }).click({ timeout: 60_000 })
  await expect(dialog.getByText(`Dataset ${name} is ready.`)).toBeVisible()
  const phase = dialog.getByRole('region', { name: 'Phase analysis' })
  await expect(phase.getByText('Completed', { exact: true })).toBeVisible()
  await expect(phase.getByText(/rows analyzed/)).toBeVisible()
  const runs = (await (await fetch(`${API}/task-runs`)).json()) as { name: string; dataset_dir: string; status: string }[]
  const run = runs.find((r) => r.name === name)
  expect(run?.status).toBe('completed')
  const dataset = run?.dataset_dir ?? ''
  expect(dataset).toBe(`${process.env.E2E_DATASETS}/${name}`)

  // Create project → wizard on the dataset: the metadata table, in plain words (AUD-A1-15)
  await dialog.getByRole('button', { name: 'Create project from this' }).click()
  const create = page.getByRole('dialog', { name: 'New project' })
  await create.getByLabel('Project name').fill(`G2 ${name}`)
  const detection = page.waitForResponse((r) => r.url().endsWith('/source-operations') && r.request().method() === 'POST', { timeout: 30_000 })
  await create.getByRole('button', { name: 'Create and import' }).click()
  expect((await detection).ok()).toBe(true)
  await expect(page).toHaveURL(/\/p\/[0-9A-Z]{26}/)
  const pid = /\/p\/([0-9A-Z]{26})/.exec(page.url())?.[1] ?? ''
  const wizard = await continueImportInspection(page)
  await expect(wizard.getByRole('radio', { name: /Metadata table \(metadata\.jsonl\)/ })).toBeChecked()
  await wizard.getByRole('button', { name: 'Next' }).click()
  await continueImportPreview(page)
  await wizard.getByRole('button', { name: 'Import and index' }).click()
  await finishImportIndex(page)
  await expect(page.getByRole('status').filter({ hasText: 'Import finished' })).toBeVisible({ timeout: 30_000 })
  const project = (await (await fetch(`${API}/projects/${pid}`)).json()) as { packs: string[]; annotation_sources: Record<string, string | null> }
  expect(project.packs).toEqual([]) // neutral
  expect(project.annotation_sources.phase).toBeTruthy() // the chained phase analyzer's layer

  // Explorer: the cases with their phases (the chained analyzer's layer) and warning badges
  const tree = page.getByRole('tree', { name: 'Explorer' })
  await expect(tree.getByRole('treeitem', { name: /case_00000/ })).toBeVisible()
  await expect(tree.getByRole('treeitem', { name: /case_00001/ })).toBeVisible()
  const item = (await (await fetch(`${API}/projects/${pid}/items/case_00000.01.complete.-`)).json()) as { phase: { canonical: string } }
  expect(item.phase.canonical).toBe('NP')
  await tree.getByRole('treeitem', { name: /case_00000/ }).click()
  await expect(tree.getByText('NP').first()).toBeVisible()
  // Thumbnails (UI-08, AUD-A6-16): the rows show the served slice once the thumbnail job made it
  const shown = `[...document.querySelectorAll('[role=tree] .thumb img')].filter((i) => i.complete && i.naturalWidth > 0).length`
  await expect.poll(async () => page.evaluate(shown), { timeout: 30_000 }).toBeGreaterThan(0)

  // Problems → the item opens in its case tab (UI-09)
  await page.getByRole('tab', { name: /QC warnings/ }).click()
  // a warning row (level 2) opens its item; the case row (level 1) opens and closes the group
  const problem = page.getByRole('tabpanel').getByRole('treeitem', { level: 2 }).filter({ hasText: 'case_00000' }).first()
  await expect(problem).toBeVisible()
  await problem.click()
  await expect(page).toHaveURL(new RegExp(`/p/${pid}/case/case_00000`))
  await expect(page.locator('.case-loading')).toHaveCount(0, { timeout: 30_000 })

  // DICOM tags readable in the project (AUD-A2-04: the dataset's relative sidecar refs)
  const bar = page.getByRole('toolbar', { name: 'Tool bar' })
  await bar.getByRole('button', { name: 'Header info' }).click()
  const header = page.getByRole('dialog', { name: /Header/ })
  await header.getByRole('button', { name: 'Show DICOM tags' }).click()
  await expect(header.getByText(/\(0010,0020\)/)).toBeVisible()
  await expect(header.getByRole('alert')).toHaveCount(0)
  await page.keyboard.press('Escape')

  // The dataset has a home (AUD-A2-14), and Open mode knows its modality (AUD-A2-10)
  await page.goto('/')
  const recent = page.getByRole('list', { name: 'Converted datasets' })
  await expect(recent.getByRole('listitem').filter({ hasText: name })).toBeVisible()
  await gotoOpen(page, dataset)
  await expect(page.locator('.case-loading')).toHaveCount(0, { timeout: 30_000 })
  await expect(page.getByText(/\(assumed\)/)).toHaveCount(0)
  expect(errors).toEqual([])
})
