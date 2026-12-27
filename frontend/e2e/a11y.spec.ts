// TST-25 (FE-08, UI-01, UI-06, UI-11): axe scans the key screens, and keyboard walks check the skip
// link, the F6 regions, a visible focus ring and one Tab stop per toolbar. A serious or critical
// violation fails unless its rule is in ALLOWED with the reason; the list may only shrink: an entry
// that no screen needs any more fails the last test, so it gets removed.
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

import { api, FIXTURES, importedProject, showView } from './helpers'
import { gotoOpen } from './openMode'

/** Rule id → why it is still accepted. Only ever remove entries. */
const ALLOWED: Record<string, string> = {}

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']
const seen = new Set<string>()

test.describe.configure({ mode: 'serial' })

async function scan(page: Page, screen: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze()
  for (const v of violations) seen.add(v.id)
  const blocking = violations.filter((v) => (v.impact === 'serious' || v.impact === 'critical') && !(v.id in ALLOWED))
  expect(blocking.map((v) => `${screen}: ${v.id} (${v.impact}) ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
}

// e2e has no DOM lib: page scripts are strings
const FOCUSED_TAG = 'document.activeElement?.tagName.toLowerCase() ?? ""'
const FOCUS_RING = `(() => {
  const el = document.activeElement
  if (!el || el === document.body) return 'ring'
  const s = getComputedStyle(el)
  return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2) || s.boxShadow !== 'none' ? 'ring' : 'no ring: ' + el.tagName + '.' + el.className
})()`

test('home, converter and Open mode have no serious violations', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Radiology Workbench' })).toBeVisible()
  await scan(page, 'home')
  await page.getByRole('button', { name: /Convert DICOM/ }).click()
  const converter = page.getByRole('dialog', { name: 'Convert DICOM' })
  await expect(converter).toBeVisible()
  await scan(page, 'converter')
  await page.keyboard.press('Escape')
  await expect(converter).toBeHidden()
  await gotoOpen(page, `${FIXTURES}/dicom/P900`)
  await expect(page.locator('.vp').first()).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('.case-loading')).toHaveCount(0, { timeout: 30_000 })
  await scan(page, 'open mode')
})

test('the workbench, a case tab, the Jobs panel, the palette, shortcuts and settings have no serious violations', async ({ page }) => {
  test.setTimeout(180_000)
  const pid = await importedProject(`a11y ${Date.now()}`)
  await page.goto(`/p/${pid}`)
  await expect(page.getByRole('tree', { name: 'Explorer' })).toBeVisible({ timeout: 30_000 })
  await scan(page, 'workbench')
  await page.goto(`/p/${pid}/case/case_00001`)
  await expect(page.locator('.case-loading')).toHaveCount(0, { timeout: 30_000 })
  await scan(page, 'case tab')
  const jobs = page.getByRole('tab', { name: /^Jobs/ })
  if (!(await jobs.isVisible())) await page.keyboard.press('ControlOrMeta+j')
  await jobs.click()
  await scan(page, 'jobs panel')
  await page.keyboard.press('ControlOrMeta+Shift+p')
  const palette = page.getByRole('dialog')
  await expect(palette.getByRole('combobox')).toBeVisible()
  await scan(page, 'command palette')
  await palette.getByRole('combobox').fill('Keyboard shortcuts')
  await palette.getByRole('option', { name: /Keyboard shortcuts/ }).click()
  const keys = page.getByRole('dialog', { name: 'Keyboard shortcuts' })
  await expect(keys.getByRole('region', { name: 'Shortcuts' })).toBeVisible()
  await scan(page, 'keyboard shortcuts')
  await page.keyboard.press('Escape')
  await expect(keys).toBeHidden()
  await page.keyboard.press('ControlOrMeta+,')
  await expect(page.getByRole('complementary', { name: 'Settings' })).toBeVisible()
  await scan(page, 'settings')
})

test('the skip link reaches the editor, F6 walks the regions and focus is always visible (UI-01, FE-08)', async ({ page }) => {
  test.setTimeout(120_000)
  const pid = await importedProject(`a11y keys ${Date.now()}`)
  await page.goto(`/p/${pid}`)
  await expect(page.getByRole('tree', { name: 'Explorer' })).toBeVisible({ timeout: 30_000 })
  // the first Tab stop is the skip link; Enter moves focus into the editor area
  await page.keyboard.press('Tab')
  const skip = page.getByRole('link', { name: 'Skip to editor' })
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main', { name: 'Editor area' })).toBeFocused()
  // F6 visits the regions; each one is a landmark
  const visited = new Set<string>()
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('F6')
    visited.add(await page.evaluate<string>(FOCUSED_TAG))
  }
  expect([...visited]).toEqual(expect.arrayContaining(['header', 'aside', 'main']))
  expect([...visited].filter((tag) => !['header', 'aside', 'main', 'section'].includes(tag))).toEqual([])
  // UI-08: the tree is one Tab stop, so the editor area (its tabs, or the welcome page when no tab is
  // open) is at most 2 Tab presses away from it: the side bar's sash, the editor.
  // Wait for the editor's content: before it renders nothing there takes focus (Firefox raced it)
  await expect(page.locator('#workbench-editor button').first()).toBeVisible()
  await page.getByRole('tree', { name: 'Explorer' }).focus()
  const inEditor = () => page.evaluate<boolean>('!!document.activeElement?.closest("#workbench-editor")')
  for (let i = 0; i < 2 && !(await inEditor()); i++) await page.keyboard.press('Tab')
  expect(await inEditor()).toBe(true)
  // every Tab stop on the home shows a focus ring
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Radiology Workbench' })).toBeVisible()
  const missing: string[] = []
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab')
    const ring = await page.evaluate<string>(FOCUS_RING)
    if (ring !== 'ring') missing.push(ring)
  }
  expect(missing).toEqual([])
})

test('Open mode: each toolbar is one Tab stop, so the viewer is within 8 Tab presses (UI-06)', async ({ page }) => {
  await gotoOpen(page, `${FIXTURES}/Dataset900/nifti/04_case_00002_0000.nii.gz`)
  await expect(page.locator('.vp').first()).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('.case-loading')).toHaveCount(0, { timeout: 30_000 })
  let stops = 0
  while (stops < 8 && !(await page.evaluate<boolean>('!!document.activeElement?.closest(".vp")'))) {
    await page.keyboard.press('Tab')
    stops++
  }
  expect(await page.evaluate<boolean>('!!document.activeElement?.closest(".vp")')).toBe(true)
  // inside the tool bar the arrows move between its controls
  const bar = page.getByRole('toolbar', { name: 'Tool bar' })
  await bar.getByRole('button').first().focus()
  await page.keyboard.press('ArrowRight')
  await expect(bar.getByRole('button').nth(1)).toBeFocused()
})

test('at their narrowest and the largest text, no side pane scrolls sideways or cuts a control (UI-13)', async ({ page }) => {
  test.setTimeout(120_000)
  const pid = await importedProject(`narrow panes ${Date.now()}`)
  // a label name with no place to break, as models write them
  const project = await api<{ etag: string; label_map: { name: string }[] }>('GET', `/projects/${pid}`)
  await api('PATCH', `/projects/${pid}`, { label_map: project.label_map.map((l, i) => (i ? l : { ...l, name: 'renal_vein_thrombus' })) }, { 'If-Match': project.etag })
  await page.addInitScript(() => localStorage.setItem('rw.layout.sizes', JSON.stringify({ sidebarWidth: 200, inspectorWidth: 240, panelHeight: null })))
  const open = async () => {
    await page.goto(`/p/${pid}/case/case_00001`)
    await expect(page.locator('.case-header').getByRole('toolbar', { name: 'Item' })).toBeVisible({ timeout: 30_000 })
    await page.evaluate("document.documentElement.dataset.size = 'large'")
  }
  await open()
  /** What sticks out of the pane, or out of its own box over what stands beside it; a text that ends
   *  in an ellipsis does neither */
  const cut = (pane: string) => page.locator(pane).evaluate((root) => {
    const right = root.getBoundingClientRect().right
    const style = (el: typeof root) => root.ownerDocument.defaultView!.getComputedStyle(el)
    const ellipsis = (el: typeof root | null): boolean => !!el && el !== root && (style(el).textOverflow === 'ellipsis' || ellipsis(el.parentElement))
    const spills = (el: typeof root) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && style(el).overflowX === 'visible'
    return [...root.querySelectorAll('*')]
      .filter((el) => el.checkVisibility() && !el.closest('.visually-hidden, svg, select') && !ellipsis(el) && (el.getBoundingClientRect().right > right + 1 || spills(el as typeof root)))
      .map((el) => `${el.tagName}.${el.getAttribute('class')} ${el.textContent.slice(0, 40)}`)
  })
  for (const view of ['Explorer', 'Curation', 'History', 'Cohort', 'Labeling', 'Labels', 'Variables', 'Tasks', 'Radiomics', 'Dashboards', 'Plugin Library', 'Settings']) {
    await showView(page, view)
    await expect(page.locator('.sidebar .skeleton:visible')).toHaveCount(0)
    await expect.poll(() => cut('.sidebar'), { message: view }).toEqual([])
  }
  for (const tab of await page.locator('.inspector-rail').getByRole('tab').all()) {
    if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click()
    const name = (await tab.getAttribute('aria-label')) ?? ''
    await expect(page.locator('.inspector-pane').getByRole('tabpanel'), name).toBeVisible()
    await expect(page.locator('.inspector-pane .skeleton:visible'), name).toHaveCount(0)
    await expect.poll(() => cut('.inspector-pane'), { message: name }).toEqual([])
  }

  // Explorer rows with variable columns: the columns give way, never the case id
  const shown = async () => (await api<{ variables: { name: string; visible: boolean }[] }>('GET', `/projects/${pid}/variables`)).variables.filter((v) => v.visible).map((v) => v.name)
  await expect.poll(async () => (await shown()).length, { timeout: 30_000 }).toBeGreaterThan(2)
  const columns = (await shown()).slice(0, 3)
  for (const rowDensity of ['compact', 'thumbnails']) {
    await page.evaluate(`localStorage.setItem('rw.settings', ${JSON.stringify(JSON.stringify({ state: { rowDensity }, version: 0 }))}); localStorage.setItem('rw.explorer', ${JSON.stringify(JSON.stringify({ state: { byProject: { [pid]: { columns, colorBy: null } } }, version: 0 }))})`)
    await open()
    await showView(page, 'Explorer')
    await expect(page.locator('.pv-case .var-chip').first(), rowDensity).toBeAttached()
    await expect.poll(() => cut('.sidebar'), { message: rowDensity }).toEqual([])
    const ids = page.locator('.pv-case').locator('.pv-case-line > .mono')
    // the large text leaves a thumbnail row a few characters short; the tooltip has the whole id
    if (rowDensity === 'compact') expect(await ids.evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).length), rowDensity).toBe(0)
    else await expect(ids.first()).toHaveAttribute('title', 'case_00001')
  }
})

test('the allow-list names only rules that still occur', () => {
  expect(Object.keys(ALLOWED).filter((id) => !seen.has(id))).toEqual([])
})
