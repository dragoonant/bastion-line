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
  // the loading veil lifts on the finished field: every Carrier and Bastion already wears its model, none a block stand-in
  expect(await page.evaluate(() => {
    const rt = (window as unknown as { __blc: { ctl(): { handle: { rt: { structs: Map<string, { mdl: unknown }> } } } } }).__blc.ctl().handle.rt
    return [...rt.structs.values()].map((s) => s.mdl !== null)
  })).toEqual([true, true, true, true, true, true])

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
  // Esc takes back the armed card and does not open the menu; with nothing armed it opens the menu, and closes it again
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('field-overlay')).toHaveCount(0)
  await expect(page.getByTestId('pause-menu')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('pause-menu')).toBeVisible()
  // Settings from the menu: automatic close-ups are on by default, the switch is saved, and Esc steps back one sheet at a time
  await page.getByTestId('pause-menu').getByRole('button', { name: 'Settings' }).click()
  const closeUps = page.getByTestId('set-closeUps')
  await expect(closeUps).toHaveClass(/\bon\b/)
  await closeUps.click()
  await expect(closeUps).not.toHaveClass(/\bon\b/)
  expect(await page.evaluate(() => (JSON.parse(localStorage.getItem('bl-save')!) as { settings: { closeUps: boolean } }).settings.closeUps)).toBe(false)
  await closeUps.click()
  await expect(closeUps).toHaveClass(/\bon\b/)
  if (process.env.SHOTS === '1') {
    await page.setViewportSize({ width: 1600, height: 900 })
    await page.screenshot({ path: 'docs/status/client/33-settings-close-ups.png' })
    await page.setViewportSize({ width: 1280, height: 720 })
  }
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('settings')).toHaveCount(0)
  await expect(page.getByTestId('pause-menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('pause-menu')).toHaveCount(0)
  await card.click()
  await expect(page.getByTestId('field-overlay')).toBeVisible()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect.poll(() => page.evaluate((s) => (window as unknown as { __blc: Blc }).__blc.state()!.sides.A.sorties[s]!.status, slot)).not.toBe('ready')
  await expect(page.getByTestId(`hand-${slot}`)).not.toHaveAttribute('data-status', 'ready')
  // D30: once the machine is on the field its Strike button carries the Rig's own Strike name, shape and power
  await page.evaluate(() => (window as unknown as { __blc: Blc }).__blc.advance(8))
  const strikeName = page.getByTestId(`strike-name-${slot}`)
  await expect(strikeName).toBeVisible()
  expect((await strikeName.textContent())!.trim().toLowerCase()).not.toBe('strike')
  await expect(page.getByTestId(`strike-${slot}`)).toContainText(/(Single|Line|Cone|Blast|Burst) \d+/)

  // the debug autopilot finishes the match
  await page.evaluate(() => { const b = (window as unknown as { __blc: Blc }).__blc; b.autopilot(true) })
  for (let i = 0; i < 80; i++) {
    const done = await page.evaluate(() => { const b = (window as unknown as { __blc: Blc }).__blc; if (b.screen() !== 'match') return true; b.advance(10); return !!b.state()?.ended })
    if (done) break
  }
  // the after-action sheet comes first: both sides' numbers from the event log, the machine of the match, Strike timing
  await expect(page.getByTestId('after-action')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('aa-word')).toHaveText(/Victory|Defeat|Draw/)
  for (const row of ['unit-damage', 'structure-damage', 'downs', 'lost', 'bastions', 'launches', 'supply', 'strike-damage']) await expect(page.getByTestId(`aa-row-${row}`)).toBeVisible()
  const stats = await page.evaluate(() => (window as unknown as { __blc: { result(): { stats: { A: { launches: number; unitDamage: number; launchSupply: number }; B: { launches: number } } } } }).__blc.result().stats)
  await expect(page.getByTestId('aa-row-launches').locator('td.a b')).toHaveText(String(stats.A.launches))
  await expect(page.getByTestId('aa-row-launches').locator('td.b b')).toHaveText(String(stats.B.launches))
  await expect(page.getByTestId('aa-row-unit-damage').locator('td.a b')).toHaveText(String(stats.A.unitDamage))
  await expect(page.getByTestId('aa-row-supply').locator('td.a b')).toHaveText(String(stats.A.launchSupply))
  expect(stats.A.launches).toBeGreaterThan(0)
  await expect(page.getByTestId('aa-mvp-name-A')).not.toBeEmpty()
  await expect(page.getByTestId('aa-timing-A')).toContainText('fired')
  await expect(page.getByTestId('aa-falls')).toBeVisible()
  await page.getByTestId('aa-continue').click()
  await expect(page.getByTestId('result')).toBeVisible()
  await expect(page.getByTestId('result-word')).toHaveText(/Victory|Defeat|Draw/)
  await expect(page.getByTestId('result-cause')).not.toBeEmpty()

  // missions (PROG-5): the match moved "First sortie" to done; it is paid on the mission board, once, and the save keeps it
  await expect(page.getByTestId('result-mission-b-first-sortie')).toContainText('1 / 1')
  const pending = await page.getByTestId('reward-pick').count()
  if (pending) { await page.getByTestId('reward-0').click(); await page.getByTestId('reward-confirm').click() }
  await page.getByTestId('to-missions').click()
  await expect(page.getByTestId('missions')).toBeVisible()
  await expect(page.getByTestId('missions-weekly').locator('[data-testid^="mission-w-"]')).toHaveCount(7)
  await expect(page.getByTestId('mission-b-first-sortie')).toHaveAttribute('data-done', '1')
  await expect(page.getByTestId('claim-b-ladder')).toBeDisabled() // a skirmish is not a ladder win
  const parts0 = Number(await page.getByTestId('missions-parts').textContent())
  await page.getByTestId('claim-b-first-sortie').click()
  await expect(page.getByTestId('mission-paid')).toContainText('First sortie')
  await expect(page.getByTestId('mission-b-first-sortie')).toHaveAttribute('data-claimed', '1')
  expect(Number(await page.getByTestId('missions-parts').textContent())).toBeGreaterThan(parts0)
  await expect(page.getByTestId('claim-b-first-sortie')).toHaveCount(0)

  await page.reload()
  await expect(page.getByTestId('continue')).toBeVisible()
  await page.getByTestId('missions-entry').click()
  await expect(page.getByTestId('mission-b-first-sortie')).toHaveAttribute('data-claimed', '1')
  expect(errors).toEqual([])
})

test('How to Play opens from the title and from the match menu; each ladder rung has its briefing', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/?quality=low&coach=0&seed=7')
  await page.getByTestId('name-input').fill('Tester')
  await page.getByTestId('name-ok').click()
  await page.getByTestId('howto-entry').click()
  const how = page.getByTestId('howto')
  await expect(how).toBeVisible()
  await expect(how.locator('.how-sec')).toHaveCount(7)
  await expect(page.getByTestId('how-hvw')).toHaveText(/^×\d/)
  await expect(page.getByTestId('how-guard-mult')).toHaveText(/^×0\.\d/)
  // drawings are drawn (not collapsed) and nothing on the page is smaller than 12 px
  expect((await how.locator('.how-fig').first().boundingBox())!.height).toBeGreaterThan(120)
  expect(await how.evaluate((el) => Math.min(...[...el.querySelectorAll('p, span, h3, li')].map((n) => parseFloat(getComputedStyle(n).fontSize))))).toBeGreaterThanOrEqual(12)
  // the Back button sits under the page, never on top of it
  expect((await page.getByTestId('back').boundingBox())!.y).toBeGreaterThanOrEqual((await how.boundingBox())!.y + (await how.boundingBox())!.height - 1)
  if (process.env.SHOTS === '1') {
    await page.screenshot({ path: 'docs/status/client/35-how-to-play.png' })
    await how.evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await page.screenshot({ path: 'docs/status/client/35b-how-to-play-lower.png' })
  }
  await page.getByTestId('back').click()
  await expect(page.getByTestId('title')).toBeVisible()

  // the campaign briefing: the Commander's plan and how to beat it
  await page.getByTestId('new-game').click()
  await page.getByTestId('starter-concord').click()
  await page.getByTestId('starter-confirm').click()
  await page.getByTestId('mode-campaign').click()
  await expect(page.getByTestId('rung-plan')).toBeVisible()
  const lines = page.getByTestId('rung-counter').locator('li')
  expect(await lines.count()).toBeGreaterThanOrEqual(2)
  await expect(page.getByTestId('rung-counter')).toContainText('How to beat it')
  if (process.env.SHOTS === '1') await page.screenshot({ path: 'docs/status/client/36-rung-briefing.png' })
  // the briefing fits its plate on the smallest supported screen too
  await page.setViewportSize({ width: 1280, height: 720 })
  const plate = (await page.getByTestId('dossier').boundingBox())!, last = (await lines.last().boundingBox())!
  expect(last.y + last.height).toBeLessThanOrEqual(720); expect(last.x + last.width).toBeLessThanOrEqual(plate.x + plate.width + 1)
  await page.setViewportSize({ width: 1600, height: 900 })

  // in a match: the menu opens the same page over the held field, and Esc steps back to the menu
  await page.getByTestId('mode-skirmish').click()
  await page.getByTestId('level-easy').click()
  await expect(page.getByTestId('launch-match')).toBeEnabled({ timeout: 60_000 })
  await page.getByTestId('launch-match').click()
  await expect(page.getByTestId('match-loading')).toHaveCount(0, { timeout: 90_000 })
  await page.getByTestId('pause').click()
  await page.getByTestId('menu-howto').click()
  await expect(page.getByTestId('howto')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('howto')).toHaveCount(0)
  await expect(page.getByTestId('pause-menu')).toBeVisible()
})

test('coach hints: an idle hand under full Supply gets a tip, the tip can be dismissed, and the setting switches them off', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await toMatch(page, 'quality=low&coach=0&hints=1&seed=7')
  type H = { __blc: { advance(sec: number): number; hints(): { log: string[]; up: string | null } } }
  // the hand is left alone: Supply climbs to its cap and the coach says so
  await expect.poll(() => page.evaluate(() => { const b = (window as unknown as H).__blc; if (!b.hints().up) b.advance(2); return b.hints().up }), { timeout: 60_000 }).not.toBeNull()
  const strip = page.getByTestId('hint')
  await expect(strip).toBeVisible()
  await expect(strip).toHaveAttribute('data-hint', 'supplyFull')
  await expect(strip).toContainText('Supply is nearly full')
  const box = (await strip.boundingBox())!
  // just above the hand, clear of the bridge caption under the clock, the orders on the left and the callouts on the right
  const hand = (await page.getByTestId('hand').boundingBox())!
  expect(box.y).toBeGreaterThan(300); expect(box.y + box.height).toBeLessThanOrEqual(hand.y + 60); expect(box.x).toBeGreaterThan(330); expect(box.x + box.width).toBeLessThan(1600 - 330)
  expect((await page.getByTestId('hint-dismiss').boundingBox())!.width).toBeGreaterThanOrEqual(40)
  expect(await strip.evaluate((e) => getComputedStyle(e).opacity)).toBe('1')
  if (process.env.SHOTS === '1') await page.screenshot({ path: 'docs/status/client/34-coach-hint.png' })
  await page.getByTestId('hint-dismiss').click()
  await expect(strip).toHaveCount(0)
  // Settings: Coach hints off, and no further tip comes however long the hand idles
  await page.keyboard.press('Escape')
  await page.getByTestId('pause-menu').getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByTestId('set-coachHints')).toHaveClass(/\bon\b/)
  await page.getByTestId('set-coachHints').click()
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
  const n = await page.evaluate(() => (window as unknown as H).__blc.hints().log.length)
  await page.evaluate(() => (window as unknown as H).__blc.advance(90))
  expect(await page.evaluate(() => (window as unknown as H).__blc.hints().log.length)).toBe(n)
  await expect(strip).toHaveCount(0)
})

test('?autoplay=1&speed=20 reaches the result without input', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await toMatch(page, 'quality=low&coach=0&autoplay=1&speed=20&seed=3')
  await expect(page.getByTestId('after-action')).toBeVisible({ timeout: 150_000 })
  await page.getByTestId('aa-continue').click()
  await expect(page.getByTestId('result')).toBeVisible()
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
