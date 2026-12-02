// The production build under the app's Content Security Policy (served by the API with
// `E2E_BUILD=1`): the home, a project's workbench with a case in the viewer, a menu and a dialog, and
// the dashboards raise no policy violation, and no site can frame the app.
import { expect, test } from '@playwright/test'

import { importedProject, showView } from './helpers'

test.skip(!process.env.E2E_BUILD, 'the dev server serves no policy; run with E2E_BUILD=1')

test('the app runs under its content security policy', async ({ page }) => {
  // e2e has no DOM lib: page scripts are strings
  await page.addInitScript(`
    window.__cspViolations = []
    document.addEventListener('securitypolicyviolation', (e) => window.__cspViolations.push(e.violatedDirective + ' ' + e.blockedURI))
  `)
  const home = await page.goto('/')
  expect(home?.headers()['content-security-policy']).toContain("frame-ancestors 'none'")
  await expect(page.getByRole('button', { name: /Open file or folder/ }).first()).toBeVisible()

  const pid = await importedProject('CSP check')
  await page.goto(`/p/${pid}/case/case_00001`)
  await expect(page.locator('.case-header').getByRole('toolbar', { name: 'Item' })).toBeVisible({ timeout: 30_000 })
  // menus and dialogs lock page scrolling with a style element they add
  await page.getByRole('navigation', { name: 'Application menu' }).getByRole('button', { name: 'Help' }).click()
  await page.getByRole('menuitem', { name: 'About' }).click()
  await expect(page.getByRole('dialog', { name: 'About' })).toBeVisible()
  await page.keyboard.press('Escape')
  await showView(page, 'Dashboards')
  await page.waitForTimeout(1_000) // late loads (decoders, thumbnails) report too

  expect(await page.evaluate('window.__cspViolations')).toEqual([])
})
