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

test('camera: fixed views, a free drag, the wheel, and a tapped unit tracked', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1280, height: 720 })
  await toMatch(page, 'quality=low&coach=0&seed=7')
  const cam = () => page.evaluate(() => (window as unknown as { __blc: { ui(): { cam: { preset: string; track: string | null } } } }).__blc.ui().cam)
  // let both sides field a few units, then hold the clock so they stay put
  await page.evaluate(() => { const b = (window as unknown as { __blc: Blc & { freeze(on: boolean): void } }).__blc; b.autopilot(true); b.advance(30); b.freeze(true) })

  await expect(page.getByTestId('camera-bar')).toBeVisible()
  await expect(page.getByTestId('cam-overview')).toHaveAttribute('aria-pressed', 'true')
  for (const v of ['lane0', 'lane1', 'carrierA', 'carrierB', 'follow', 'overview']) {
    await page.getByTestId(`cam-${v}`).click()
    await expect.poll(cam).toEqual({ preset: v, track: null })
  }
  await page.keyboard.press('v')
  await expect.poll(cam).toEqual({ preset: 'lane0', track: null })
  await page.getByTestId('cam-overview').click()

  // dragging the field hands the camera to the player
  await page.mouse.move(640, 320); await page.mouse.down(); await page.mouse.move(720, 360, { steps: 6 }); await page.mouse.up()
  await expect.poll(cam).toEqual({ preset: 'free', track: null })
  await expect(page.getByTestId('cam-free')).toBeVisible()
  await page.mouse.wheel(0, -400)
  await page.getByTestId('cam-overview').click()
  await expect.poll(cam).toEqual({ preset: 'overview', track: null })
  await page.waitForTimeout(1500)

  // a tap on a machine keeps the camera on it
  const hit = await page.evaluate(() => {
    const b = (window as unknown as { __blc: { state(): { sides: Record<'A' | 'B', { sorties: { status: string; transit: number; slot: number }[] }> }; ctl(): { handle: { projectEntity(id: string, part: string): { x: number; y: number; visible: boolean } | null } } } }).__blc
    const s = b.state(), h = b.ctl().handle
    for (const side of ['B', 'A'] as const) for (const u of s.sides[side].sorties) {
      if (u.status !== 'field' || u.transit !== 0) continue
      const p = h.projectEntity(`${side}-${u.slot}`, 'chest')
      if (p && p.visible && p.x > 300 && p.x < 1000 && p.y > 150 && p.y < 440) return { x: p.x, y: p.y, id: `${side}-${u.slot}` }
    }
    return null
  })
  expect(hit).not.toBeNull()
  await page.mouse.click(hit!.x, hit!.y)
  await expect.poll(cam).toEqual({ preset: 'track', track: hit!.id })
  await expect(page.getByTestId('cam-track')).toContainText('Tracking')
  // turning keeps the track; letting go of it leaves a free camera where it is
  await page.keyboard.press(']')
  await expect.poll(cam).toEqual({ preset: 'track', track: hit!.id })
  await page.getByTestId('cam-track').click()
  await expect.poll(cam).toEqual({ preset: 'free', track: null })
  expect(errors).toEqual([])
})
