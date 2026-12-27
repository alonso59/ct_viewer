// G3 review journey (REL-02): open a project → first case →
// A → Alt+↓ → A (both recorded, AUD-A2-02, CUR-04) → next unreviewed case (AUD-A1-04, CUR-08) →
// open from the correction queue and follow its navigation context (AUD-A1-04, CUR-09) → browser
// Back returns to the previous case (AUD-A1-02, FE-04) → the Explorer shows the active case
// (AUD-A1-03, UI-08) → the queue exports as CSV with the segmentation set (CUR-09/10) → set the
// phase in the Curation section (PHS-01) → a decision with a comment on the set on screen (CUR-05,
// VW-19; AUD-A6-16). Title-bar entry points (menus, quick open, share, About) are used too,
// because browsers may reserve Ctrl/Cmd+P and Ctrl/Cmd+W (UI-05, AUD-A1-09/11, NFR-16).
// Real backend on the synthetic fixtures; setup goes through the API.

import { readFileSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'

import { api, importedProject, reviewerName, showView } from './helpers'

interface CaseRow { case_id: string; review_state: string; excluded?: boolean }
const events = async (pid: string, caseId: string) =>
  (await api<{ items: { status: string; reviewer: string }[] }>('GET', `/projects/${pid}/curation/events?case_id=${caseId}`)).items

/** The case tab shows `caseId` with its item loaded (the item switcher renders after the case detail) */
async function onCase(page: Page, pid: string, caseId: string) {
  await expect(page).toHaveURL(new RegExp(`/p/${pid}/case/${caseId}(\\?|$)`))
  const header = page.locator('.case-header').filter({ has: page.locator('.case-id', { hasText: caseId }) })
  await expect(header.getByRole('toolbar', { name: 'Item' })).toBeVisible()
}

test.setTimeout(120_000)

test('G3: review loop with the keyboard, review order and history', async ({ page, browserName }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const pid = await importedProject(`G3 ${browserName} ${Date.now()}`)
  const cases = (await api<{ items: CaseRow[] }>('GET', `/projects/${pid}/cases?limit=500`)).items
  const [first, second] = cases
  expect(first && second).toBeTruthy()

  await reviewerName(page, 'Dr. G3')
  await page.goto(`/p/${pid}`)

  // First case from the Explorer; A records a decision
  const tree = page.getByRole('tree', { name: 'Explorer' })
  await tree.getByRole('treeitem', { name: new RegExp(first!.case_id) }).dblclick()
  await onCase(page, pid, first!.case_id)
  await page.keyboard.press('a')
  await expect.poll(async () => (await events(pid, first!.case_id)).length).toBe(1)

  // Alt+↓ → the next case; A works again without clicking the image (AUD-A2-02)
  await page.keyboard.press('Alt+ArrowDown')
  await onCase(page, pid, second!.case_id)
  await page.keyboard.press('a')
  await expect.poll(async () => (await events(pid, second!.case_id)).map((e) => e.status)).toEqual(['accepted'])
  expect((await events(pid, first!.case_id)).length).toBe(1)

  // Next unreviewed case (Alt+Shift+↓): the next case that is not fully reviewed (CUR-08)
  const after = (await api<{ items: CaseRow[] }>('GET', `/projects/${pid}/cases?limit=500`)).items
  const i = after.findIndex((c) => c.case_id === second!.case_id)
  const expected = [...after.slice(i + 1), ...after.slice(0, i + 1)].find((c) => c.review_state !== 'reviewed' && !c.excluded && c.case_id !== second!.case_id)
  await page.keyboard.press('Alt+Shift+ArrowDown')
  await onCase(page, pid, expected!.case_id)

  // Two items in the correction queue; open the queue from the title-bar Go menu
  const q1 = after.at(-3)!.case_id
  const q2 = after.at(-2)!.case_id
  for (const cid of [q1, q2]) {
    const detail = await api<{ scans: { items: { item_id: string; scope: string; status: string }[] }[] }>('GET', `/projects/${pid}/cases/${cid}`)
    const items = detail.scans.flatMap((x) => x.items)
    const item = items.find((x) => x.scope === 'complete' && x.status === 'active') ?? items[0]
    await api('POST', `/projects/${pid}/curation/events`, { item_id: item!.item_id, target: 'seg', status: 'needs_minor_correction', add_to_queue: true })
  }
  await page.getByRole('navigation', { name: 'Application menu' }).getByRole('button', { name: 'Go' }).click()
  await page.getByRole('menuitem', { name: 'Open correction queue' }).click()
  const rows = page.locator('table tbody tr[data-clickable]')
  await expect(rows).toHaveCount(2)
  const firstQ = (await rows.nth(0).locator('td').first().textContent()) ?? ''
  const secondQ = (await rows.nth(1).locator('td').first().textContent()) ?? ''
  expect([firstQ, secondQ].sort()).toEqual([q1, q2].sort())
  // Queue export (CUR-10): a CSV for 3D Slicer with one row per queued decision and its set
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export CSV for 3D Slicer' }).click()
  const csv = readFileSync((await (await download).path())!, 'utf-8').trim().split('\n')
  expect(csv[0]).toContain('seg_id')
  expect(csv.slice(1).map((l) => l.split(',')[0]).sort()).toEqual([q1, q2].sort())
  await rows.nth(0).click()
  await onCase(page, pid, firstQ)
  const chip = page.getByRole('group', { name: 'Navigation list: Correction queue' })
  await expect(chip).toContainText('Correction queue 1/2')

  // Alt+↓ follows the queue, not the Explorer order
  await page.keyboard.press('Alt+ArrowDown')
  await onCase(page, pid, secondQ)
  await expect(chip).toContainText('Correction queue 2/2')

  // Browser Back returns to the previous case, inside the project (AUD-A1-02)
  await page.goBack()
  await onCase(page, pid, firstQ)
  await expect(chip).toContainText('Correction queue 1/2')

  // The Explorer shows and selects the active case (AUD-A1-03)
  // (the Project view is still the side bar's view; clicking its icon again would hide it)
  if (!(await tree.isVisible())) await page.getByRole('navigation', { name: 'Activity bar' }).getByRole('button', { name: 'Explorer', exact: true }).click()
  const active = tree.getByRole('treeitem', { name: new RegExp(firstQ) })
  await expect(active).toBeVisible()
  await expect(active).toHaveAttribute('aria-selected', 'true')

  // The header steps through the same list with the mouse, and stops at its ends (VW-11)
  const header = page.locator('.case-header:visible')
  await expect(header.getByRole('button', { name: 'Previous case' })).toBeDisabled()
  await header.getByRole('button', { name: 'Next case' }).click()
  await onCase(page, pid, secondQ)
  await expect(header.getByRole('button', { name: 'Next case' })).toBeDisabled()
  await header.getByRole('button', { name: 'Previous case' }).click()
  await onCase(page, pid, firstQ)
  await expect(header.getByRole('combobox')).toHaveCount(0) // navigation only: no phase

  // × falls back to Explorer order
  await chip.getByRole('button', { name: 'Back to Explorer order' }).click()
  await expect(chip).toHaveCount(0)

  // Set the scan's phase in the Inspector's Curation section (PHS-01)
  await showView(page, 'Curation')
  const scan = (await api<{ scans: { scan_idx: string; items: { scope: string; phase: { canonical: string } }[] }[] }>('GET', `/projects/${pid}/cases/${firstQ}`)).scans[0]!
  const now = scan.items.find((x) => x.scope === 'complete')!.phase.canonical
  const pick = now === 'EP' ? 'NC' : 'EP'
  const phase = page.getByRole('complementary', { name: 'Inspector' }).getByRole('combobox', { name: `Phase of ${firstQ} · ${scan.scan_idx}` })
  await phase.selectOption(pick)
  await expect.poll(async () => {
    const { items } = await api<{ items: { value: string; reviewer: string }[] }>('GET', `/projects/${pid}/phase/events?case_id=${firstQ}&scan_idx=${scan.scan_idx}`)
    return items.map((e) => [e.value, e.reviewer])
  }).toEqual([[pick, 'Dr. G3']])
  await expect(phase).toHaveValue(pick)

  // A decision with a comment (CUR-05), recorded on the segmentation set on screen (VW-19)
  const form = page.getByRole('complementary', { name: 'Inspector' })
  await form.getByPlaceholder('What is wrong, and where (slices)?').fill('Leak at the upper pole, slices 20-24')
  await form.getByRole('button', { name: /^Minor/ }).click()
  await expect
    .poll(async () => (await api<{ items: { comment: string; seg_id: string | null; status: string }[] }>('GET', `/projects/${pid}/curation/events?case_id=${firstQ}`)).items.find((e) => e.comment))
    .toMatchObject({ comment: 'Leak at the upper pole, slices 20-24', seg_id: 'imported', status: 'needs_minor_correction' })

  // Title-bar entry points: quick open, share menu, Help › About (NFR-16)
  await page.getByRole('button', { name: /Go to case/ }).click()
  const quick = page.getByRole('dialog')
  await quick.getByRole('combobox').fill(first!.case_id)
  await quick.getByRole('option', { name: new RegExp(first!.case_id) }).first().click()
  await onCase(page, pid, first!.case_id)
  await page.getByRole('button', { name: 'Share' }).click()
  await page.getByRole('menuitem', { name: 'Copy edit link' }).click()
  await expect(page.getByRole('status').filter({ hasText: new RegExp(`/p/${pid}/case/${first!.case_id}`) }).first()).toBeVisible()
  await page.getByRole('navigation', { name: 'Application menu' }).getByRole('button', { name: 'Help' }).click()
  await page.getByRole('menuitem', { name: 'About' }).click()
  await expect(page.getByRole('dialog', { name: 'About' })).toContainText('Research use only')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'About' })).toHaveCount(0)

  expect(errors).toEqual([])
})

// VW-15 (ADR-0082): phase plays no part in which scan opens
test('a case reopens on the scan last viewed, its link names that scan, and the decision buttons stay put', async ({ page, browser }) => {
  const pid = await importedProject(`G3 last scan ${Date.now()}`)
  const header = page.locator('.case-header:visible')
  const scan = (n: number) => header.getByRole('button', { name: new RegExp(`^Scan \\S+ (\\S+ )?${n}/\\d+$`) })
  // a changed phase on the second scan only: its row also says what the phase was
  await api('POST', `/projects/${pid}/phase/events`, { case_id: 'case_00002', scan_idx: '02', value: 'EP' })
  // the Inspector at its narrowest, where the phase row has the least room
  await page.goto(`/p/${pid}`)
  await page.evaluate(`localStorage.setItem('rw.layout.sizes', '{"sidebarWidth":300,"inspectorWidth":240,"panelHeight":null}')`)
  await page.goto(`/p/${pid}/case/case_00002`)
  await expect(scan(1)).toBeVisible() // never opened before: the first scan
  await expect(page).toHaveURL(/[?&]item=case_00002\./) // the link names the scan it opened on
  await showView(page, 'Curation')
  const form = page.getByRole('complementary', { name: 'Inspector' })
  const accept = form.getByRole('button', { name: /^Accept(?! guess)/ })
  const phase = form.getByRole('combobox', { name: /^Phase of case_00002/ })
  await expect(phase).toBeVisible()
  const y = (await accept.boundingBox())!.y

  let release = () => {}
  const held = new Promise<void>((resolve) => { release = resolve })
  await page.route(/\/items\/case_00002\.02\.[^/?]*(\?.*)?$/, async (route) => { await held; await route.continue() })
  await header.getByRole('button', { name: 'Next scan' }).click()
  await expect(scan(2)).toBeVisible()
  await expect(phase).toHaveCount(0) // the scan is still loading
  expect((await accept.boundingBox())!.y).toBe(y)
  release()
  await expect(form.getByText('was ', { exact: false }).first()).toBeVisible()
  await expect(phase).toBeVisible()
  expect((await accept.boundingBox())!.y).toBe(y)
  const second = new URL(page.url()).searchParams.get('item')!

  await page.keyboard.press('Alt+ArrowDown')
  await onCase(page, pid, 'case_00003')
  await page.keyboard.press('Alt+ArrowUp')
  await onCase(page, pid, 'case_00002')
  await expect(scan(2)).toBeVisible()
  // Back is one step per case: filling in the scan of a link is not a step of its own
  await page.goBack()
  await onCase(page, pid, 'case_00003')
  await page.goBack()
  await onCase(page, pid, 'case_00002')
  await expect(page).toHaveURL(new RegExp(`[?&]item=${second.replaceAll('.', '\\.')}(&|$)`))

  // a case opened without a scan, after a reload
  await page.goto(`/p/${pid}/case/case_00002`)
  await expect(scan(2)).toBeVisible()
  // Alt+PgUp / PgDn step through the scans with the focus still in the Explorer
  await showView(page, 'Explorer')
  const row = page.getByRole('tree', { name: 'Explorer' }).getByRole('treeitem', { name: /case_00002/ })
  await row.click()
  // the case thumbnail is the scan the case opens on
  const thumb = row.locator('.thumb img')
  await expect(thumb).toHaveAttribute('src', /case_00002\.02\.complete\.-/, { timeout: 60_000 })
  await page.keyboard.press('Alt+PageUp')
  await expect(scan(1)).toBeVisible()
  await expect(thumb).toHaveAttribute('src', /case_00002\.01\.complete\.-/)
  await page.keyboard.press('Alt+PageDown')
  await expect(scan(2)).toBeVisible()
  // the link shows someone else the same scan, though this browser never saw the case
  const link = page.url()
  expect(new URL(link).searchParams.get('item')).toBe(second)
  const other = await (await browser.newContext()).newPage()
  await other.goto(link)
  await expect(other.locator('.case-header:visible').getByRole('button', { name: /^Scan \S+ (\S+ )?2\/\d+$/ })).toBeVisible()
  // a link to a scan the case no longer has is corrected, and Back still leaves the case in one step
  await other.goto(`/p/${pid}/case/case_00001`)
  await onCase(other, pid, 'case_00001')
  await other.goto(`/p/${pid}/case/case_00002?item=case_00002.99.complete.-`)
  await expect(other).toHaveURL(new RegExp(`[?&]item=${second.replaceAll('.', '\\.')}(&|$)`))
  await other.goBack()
  await onCase(other, pid, 'case_00001')
  await other.context().close()
})

// VW-15: an old scan list (its refetch failed) must not talk a link out of a scan that exists
test('a link to a scan the loaded case lacks waits for the case to load again', async ({ page }) => {
  const pid = await importedProject(`G3 stale case ${Date.now()}`)
  await reviewerName(page, 'Dr. G3')
  const url = /\/cases\/case_00002(\?.*)?$/
  let fails = false
  await page.route(url, async (route) => {
    if (fails) return route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
    const response = await route.fetch()
    const body = await response.json() as { scans: { scan_idx: string }[] }
    return route.fulfill({ response, json: { ...body, scans: body.scans.filter((s) => s.scan_idx !== '02') } })
  })
  await page.goto(`/p/${pid}/case/case_00002`)
  await expect(page).toHaveURL(/[?&]item=case_00002\.01\./)
  fails = true
  await showView(page, 'Curation')
  // a new phase makes the case load again, and that fails
  await page.getByRole('complementary', { name: 'Inspector' }).getByRole('combobox', { name: /^Phase of case_00002/ }).selectOption('EP')
  await expect(page.getByRole('main').getByRole('button', { name: 'Try again' })).toBeVisible()
  await page.evaluate(`history.pushState(null, '', '/p/${pid}/case/case_00002?item=case_00002.02.complete.-'); dispatchEvent(new PopStateEvent('popstate'))`)
  await page.unroute(url)
  await page.getByRole('main').getByRole('button', { name: 'Try again' }).click()
  await expect(page.locator('.case-header:visible').getByRole('button', { name: /^Scan \S+ (\S+ )?2\/\d+$/ })).toBeVisible()
  await expect(page).toHaveURL(/[?&]item=case_00002\.02\./)
})

// CUR-14: an unsaved comment stays with its case; Undo appends the previous decision again
test('a draft stays with its case; Undo restores the previous decision', async ({ page }) => {
  const pid = await importedProject(`G3 undo ${Date.now()}`)
  const [first, second] = (await api<{ items: CaseRow[] }>('GET', `/projects/${pid}/cases?limit=500`)).items
  await reviewerName(page, 'Dr. G3')
  await page.goto(`/p/${pid}`)
  await page.getByRole('tree', { name: 'Explorer' }).getByRole('treeitem', { name: new RegExp(first!.case_id) }).dblclick()
  await onCase(page, pid, first!.case_id)
  await page.getByRole('textbox', { name: 'Comment', exact: true }).fill('Leak at the upper pole')
  await page.getByRole('textbox', { name: 'Comment', exact: true }).blur()
  await page.keyboard.press('Alt+ArrowDown')
  await onCase(page, pid, second!.case_id)
  await expect(page.getByRole('textbox', { name: 'Comment', exact: true })).toHaveValue('')
  await page.keyboard.press('a')
  await expect.poll(async () => (await events(pid, second!.case_id)).map((e) => e.status), { timeout: 15_000 }).toEqual(['accepted'])
  const saved = await api<{ items: { comment: string }[] }>('GET', `/projects/${pid}/curation/events?case_id=${second!.case_id}`)
  expect(saved.items[0]?.comment).toBe('')
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click()
  await expect.poll(async () => (await events(pid, second!.case_id)).map((e) => e.status).sort(), { timeout: 15_000 }).toEqual(['accepted', 'not_reviewed'])
})
