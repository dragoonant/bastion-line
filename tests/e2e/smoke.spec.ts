import { expect, test } from '@playwright/test'

test('title screen renders and selection is disabled', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('BASTION LINE')).toBeVisible()
  expect(await page.evaluate(() => getComputedStyle(document.body).userSelect)).toBe('none')
})
