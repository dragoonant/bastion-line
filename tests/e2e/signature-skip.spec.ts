// Tap-to-skip on a signature attack in a real local match: a tap before the hit does nothing, a tap after it ends the
// film, the hint shows only once the film can be skipped, and the match clock runs again straight after.
import { expect, test, type Page } from '@playwright/test'

const run = <T,>(page: Page, body: string) => page.evaluate(`(() => { const b = window.__blc; ${body} })()`) as Promise<T>
/** the signature playing now, read from the scene runtime behind the match controller */
const SIG = 'const rt = b.ctl() && b.ctl().handle && b.ctl().handle.rt; const s = rt ? rt.sigInfo() : null;'

test('a signature attack can be skipped once its hit has landed', async ({ page }) => {
  test.setTimeout(600_000)
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/?quality=low&seed=11&unlock=all')
  await page.getByTestId('name-input').fill('evilgouki')
  await page.getByTestId('name-ok').click()
  await page.getByTestId('new-game').click()
  await page.getByTestId('starter-dominion').click()
  await page.getByTestId('starter-confirm').click()
  await expect(page.getByTestId('launch-match')).toBeEnabled({ timeout: 60_000 })
  await page.getByTestId('launch-match').click()
  await expect(page.getByTestId('match-loading')).toHaveCount(0, { timeout: 120_000 })
  await run(page, 'b.freeze(true)')

  // step until the player may declare a Strike, then press its button and take the ring
  let ringOpen = false
  for (let i = 0; i < 2300 && !ringOpen; i++) {
    const st = await run<string>(page, "const s = b.state(); if (!s || s.ended) return 'ended'; const d = b.ctl().driver; if (!s.hold && (!b.ui().aim || b.ui().aim.result) && s.sides.A.sorties.some((u) => d.check({ type: 'strike', slot: u.slot }) === null)) return 'ready'; b.autopilot(true); b.advance(0.1); b.autopilot(false); return 'no'")
    if (st === 'ended') break
    if (st !== 'ready') continue
    await page.locator('[data-testid^="strike-"].on').first().click()
    await run(page, 'b.advance(0.1)')
    ringOpen = (await run<string | null>(page, 'return b.ui().aim && !b.ui().aim.result ? b.ui().aim.kind : null')) === 'strike'
  }
  expect(ringOpen, 'the Strike ring opened').toBe(true)
  await page.keyboard.press('Space')
  // the hold's last ticks resolve the Strike in real time (a debug step plays no scene); the signature starts on that tick
  await run(page, 'b.freeze(false)')
  await expect.poll(() => run<boolean>(page, `${SIG} return !!s`), { timeout: 60_000, intervals: [100] }).toBe(true)

  // before the hit: a tap does nothing and there is no hint
  const before = await run<{ t: number; hitAt: number }>(page, `${SIG} return { t: s.t, hitAt: s.hitAt }`)
  expect(before.t).toBeLessThan(before.hitAt)
  await expect(page.locator('.bl-skip')).toBeHidden()
  await page.mouse.click(640, 360)
  expect(await run<boolean>(page, `${SIG} return !!s`), 'a tap before the hit does not skip').toBe(true)

  // after the hit (and the half second the result takes to go through): the hint shows and a tap ends the film
  await expect.poll(() => run<number>(page, `${SIG} return s ? s.t - s.hitAt : -9`), { timeout: 300_000, intervals: [250] }).toBeGreaterThan(0.8)
  await expect(page.locator('.bl-skip')).toBeVisible()
  const left = await run<number>(page, `${SIG} return s.duration - s.t`)
  expect(left, 'there is film left to skip').toBeGreaterThan(0.5)
  await page.mouse.click(640, 360)
  await expect.poll(() => run<boolean>(page, `${SIG} return !!s`), { timeout: 5000 }).toBe(false)
  await expect(page.locator('.bl-skip')).toBeHidden()
  // the skip tap did nothing else: no card armed, no unit selected, no follow camera
  const ui = await run<{ targeting: unknown; selected: unknown; following: unknown }>(page, 'const u = b.ui(); return { targeting: u.targeting, selected: u.selected, following: u.following }')
  expect(ui.targeting).toBeNull()
  expect(ui.selected).toBeNull()
  expect(ui.following).toBeNull()
  // the signature's clock hold is gone: the engine moves on its own
  const t0 = await run<number>(page, 'return b.state().tick')
  await expect.poll(() => run<number>(page, 'return b.state().tick'), { timeout: 20_000 }).toBeGreaterThan(t0)
})
