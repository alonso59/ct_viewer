// Converter overlay edge cases on the real backend: a folder without DICOM is refused, and a
// minimized operation survives a reload. The happy path is journey G2 (g2-dicom.spec.ts).
import { expect, test } from '@playwright/test'

import type { SourceOperation } from '../src/api/types'
import { API, api, converterDestination } from './helpers'

test.beforeEach(({ page }) => converterDestination(page))

test('a folder without DICOM is refused with the cause and next steps (UI-18, AUD-A2-07)', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /Convert DICOM/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Convert DICOM' })
  const folders = dialog.getByRole('listbox', { name: 'Folders' })
  await folders.getByRole('option', { name: /synthetic/ }).click()
  await folders.getByRole('option', { name: /Dataset900/ }).click()
  await folders.getByRole('option', { name: /^nifti$/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  const created = page.waitForResponse((r) => r.url().endsWith('/source-operations') && r.request().method() === 'POST')
  await dialog.getByRole('button', { name: 'Analysis' }).click()
  const response = await created
  expect(response.status()).toBe(202)
  const operation = await response.json() as SourceOperation
  await expect.poll(async () => {
    const current = await api<SourceOperation>('GET', `/source-operations/${operation.operation_id}`)
    return { status: current.status, cleanup: current.cleanup_verified, conversion: current.conversion_run_id }
  }, { timeout: 30_000 }).toEqual({ status: 'failed', cleanup: true, conversion: null })
  const alert = dialog.getByRole('alert')
  await expect(alert).toContainText(/No DICOM files in nifti; \d+ NIfTI files found/)
  await expect(alert.getByRole('button', { name: 'Create project from this' })).toBeVisible()
  await alert.getByRole('button', { name: 'View without a project' }).click()
  await expect(page).toHaveURL(/\/open\/[0-9A-Z]{26}$/, { timeout: 30_000 })
})

test('UI-28 re-estimates and restores the same minimized operation after browser reload', async ({ page, browserName }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /Convert DICOM/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Convert DICOM' })
  const folders = dialog.getByRole('listbox', { name: 'Folders' })
  await folders.getByRole('option', { name: /synthetic/ }).click()
  await folders.getByRole('option', { name: /^dicom$/ }).click()
  await dialog.getByRole('button', { name: 'Next' }).click()
  const started = page.waitForResponse((r) => r.url().endsWith('/source-operations') && r.request().method() === 'POST')
  await dialog.getByRole('button', { name: 'Analysis' }).click()
  const operation = await (await started).json() as { operation_id: string }
  await expect(dialog.getByRole('button', { name: /Convert \d+ series/ })).toBeVisible({ timeout: 30_000 })
  const url = `${API}/source-operations/${operation.operation_id}`
  const original = await (await page.request.get(url)).json() as { summary: { generation: string }; plan_attempt: number }
  const name = `revised-${browserName}-${Date.now()}`
  await dialog.getByRole('button', { name: 'Back', exact: true }).click()
  await dialog.getByLabel('Dataset name').fill(name)
  await dialog.getByRole('checkbox', { name: /phase analyzer/ }).uncheck()
  const estimated = page.waitForResponse((r) => r.url() === `${url}/estimate` && r.request().method() === 'POST')
  await dialog.getByRole('button', { name: 'Analysis' }).click()
  expect((await estimated).ok()).toBe(true)
  await expect(dialog.getByRole('button', { name: /Convert \d+ series/ })).toBeVisible({ timeout: 30_000 })
  const revised = await (await page.request.get(url)).json() as { operation_id: string; summary: { generation: string }; plan_attempt: number; dataset_name: string; settings: { phase_analyzer: boolean } }
  expect(revised.operation_id).toBe(operation.operation_id)
  expect(revised.summary.generation).toBe(original.summary.generation)
  expect(revised.plan_attempt).toBeGreaterThan(original.plan_attempt)
  expect(revised.dataset_name).toBe(name)
  expect(revised.settings.phase_analyzer).toBe(false)
  await dialog.getByRole('button', { name: 'Minimize window', exact: true }).click()
  await expect(page.getByTestId('conv-chip')).toBeVisible()
  await page.reload()
  const chip = page.getByTestId('conv-chip')
  await expect(chip).toBeVisible()
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('rw.converter') ?? '{}') as { state: Record<string, unknown> })
  expect(stored.state).toEqual({ operationId: operation.operation_id, batchPlanId: null, minimized: true })
  await chip.getByRole('button', { name: 'Show', exact: true }).click()
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: /Convert \d+ series/ })).toBeVisible({ timeout: 30_000 })
  await expect(dialog.getByRole('table')).toBeVisible()
  await dialog.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(dialog.getByLabel('Dataset name')).toHaveValue(name)
  await expect(dialog.getByRole('checkbox', { name: /phase analyzer/ })).not.toBeChecked()
})
