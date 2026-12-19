// M2 client: title -> starter -> setup -> match (click-to-arm launch) -> autopilot to the result -> Continue after reload.
import { expect, test, type Page } from '@playwright/test'

interface Blc { state(): { tick: number; ended: unknown; sides: { A: { sorties: { status: string }[] } } } | null; advance(sec: number): number; autopilot(on: boolean): void; screen(): string }
const blc = <T,>(page: Page, fn: (b: Blc) => T) => page.evaluate(fn as (b: unknown) => T, undefined).catch(() => null)

async function toMatch(page: Page, query: string) {
  await page.goto('/?' + query)
  await expect(page.getByTestId('title')).toBeVisible()
  await page.getByTestId('name-input').fill('Tester')
  await page.getByTestId('name-ok').click()
  await page.getByTestId('new-game').click()
  await page.getByTestId('starter-concord').click()
  await page.getByTestId('starter-confirm').click()
  await expect(page.getByTestId('setup')).toBeVisible()
  await page.getByTestId('mode-skirmish').click()
  await page.getByTestId('level-easy').click()
  await expect(page.getByTestId('launch-match')).toBeEnabled({ timeout: 60_000 })
  await page.getByTestId('launch-match').click()
  await expect(page.getByTestId('hand')).toBeVisible({ timeout: 90_000 })
  await expect(page.getByTestId('match-loading')).toHaveCount(0, { timeout: 90_000 })
}

test('plays a match from the title to the result, and Continue appears after a reload', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1280, height: 720 })
  await toMatch(page, 'quality=low&coach=0&seed=7')
  void blc

  // give the Supply meter time to cover the first card, then launch it by click-to-arm
  await page.evaluate(() => (window as unknown as { __blc: Blc }).__blc.advance(12))
  const card = page.locator('[data-testid^="hand-"][data-status="ready"]:not(.cant)').first()
  await expect(card).toBeVisible()
  const slot = Number((await card.getAttribute('data-testid'))!.replace('hand-', ''))
  await card.click()
  await expect(page.getByTestId('field-overlay')).toBeVisible()
  // any point of the lit stretch is a legal landing point: the ghost shows the flight time there
  const box = (await page.locator('[data-testid^="zone-"]:not(.no) polygon').first().boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await expect(page.getByTestId('placement-ghost')).toContainText(/Lands in|Launch here/)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect.poll(() => page.evaluate((s) => (window as unknown as { __blc: Blc }).__blc.state()!.sides.A.sorties[s]!.status, slot)).not.toBe('ready')
  await expect(page.getByTestId(`hand-${slot}`)).not.toHaveAttribute('data-status', 'ready')

  // the debug autopilot finishes the match
  await page.evaluate(() => { const b = (window as unknown as { __blc: Blc }).__blc; b.autopilot(true) })
  for (let i = 0; i < 80; i++) {
    const done = await page.evaluate(() => { const b = (window as unknown as { __blc: Blc }).__blc; if (b.screen() !== 'match') return true; b.advance(10); return !!b.state()?.ended })
    if (done) break
  }
  await expect(page.getByTestId('result')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('result-word')).toHaveText(/Victory|Defeat|Draw/)
  await expect(page.getByTestId('result-cause')).not.toBeEmpty()

  await page.reload()
  await expect(page.getByTestId('continue')).toBeVisible()
  expect(errors).toEqual([])
})

test('?autoplay=1&speed=20 reaches the result without input', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await toMatch(page, 'quality=low&coach=0&autoplay=1&speed=20&seed=3')
  await expect(page.getByTestId('result')).toBeVisible({ timeout: 150_000 })
})

test('deck builder: export code round-trips through import, and validation is live', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/?unlock=all')
  await page.getByTestId('name-input').fill('Tester')
  await page.getByTestId('name-ok').click()
  await page.getByTestId('new-game').click()
  await page.getByTestId('starter-league').click()
  await page.getByTestId('starter-confirm').click()
  await page.getByTestId('edit-deck').click()
  await expect(page.getByTestId('builder')).toBeVisible()
  await expect(page.getByTestId('verdict')).toContainText('Legal deck')
  await page.getByTestId('deck-export').click()
  const code = await page.getByTestId('code-text').inputValue()
  expect(code).toMatch(/^BL1-/)
  await page.getByTestId('code-close').click()
  await page.getByTestId('deck-import').click()
  await page.getByTestId('code-text').fill(code.slice(0, -1) + (code.endsWith('a') ? 'b' : 'a'))
  await page.getByTestId('code-import').click()
  await expect(page.getByTestId('code-msg')).toBeVisible()
  await page.getByTestId('code-text').fill(code)
  await page.getByTestId('code-import').click()
  await expect(page.getByTestId('deck-select').locator('option')).toHaveCount(2)
  await expect(page.getByTestId('verdict')).toContainText('Legal deck')
  // removing a Rig makes the deck illegal at once
  await page.getByTestId('slot-0').locator('.x').first().click()
  await expect(page.getByTestId('verdict')).toContainText('Rail 1 needs a Rig')
})
