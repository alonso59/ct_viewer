// VW-03 on the real backend: the slice bar marks the slices that hold the segmentation and names
// the slice under the pointer with its position in mm.
import { expect, test } from '@playwright/test'

import { importedProject } from './helpers'

test('the slice bar shows where the mask is and the hovered slice in mm', async ({ page }) => {
  const pid = await importedProject('Slice bar')
  await page.goto(`/p/${pid}/case/case_00001`)
  const axial = page.getByRole('region', { name: 'Axial', exact: true })
  // CI Firefox renders WebGL in software: loading the volume and its mask takes longer there
  await expect(axial.locator('.vp-mask-run').first()).toBeAttached({ timeout: 30_000 })

  const slider = axial.getByRole('slider')
  const box = (await slider.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await expect(axial.locator('.vp-slice-hover')).toHaveText(/^\d+ · -?\d+\.\d mm$/)
  await page.mouse.move(box.x + box.width / 2, box.y - 60)
  await expect(axial.locator('.vp-slice-hover')).toHaveCount(0)
})
