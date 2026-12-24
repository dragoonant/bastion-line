// The guided first match, played through the real screen: each step is done the way the lesson asks for it
// (the marked card, the marked spot, the Strike button, the ring), and the lesson ends with the Bastion down.
import { expect, test, type Page } from '@playwright/test'

interface Lesson { phase: string; waiting: boolean; target: { cards: number[]; strike?: number; spot?: unknown; strip?: unknown }; bastionDown: boolean }
const lesson = (page: Page): Promise<Lesson | null> => page.evaluate(() => (window as unknown as { __blc: { tutorial(): Lesson | null } }).__blc.tutorial())
const forward = (page: Page, sec: number): Promise<number> => page.evaluate((s) => (window as unknown as { __blc: { advance(n: number): number } }).__blc.advance(s), sec)
const shot = async (page: Page, name: string): Promise<void> => { if (process.env.SHOTS === '1') await page.screenshot({ path: `docs/status/client/${name}.png` }) }

test('guided first match: offered on a first visit, flown step by step to a fallen Bastion, and remembered', async ({ page }) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/?quality=low')
  await page.getByTestId('name-input').fill('Tester')
  await page.getByTestId('name-ok').click()
  // a first visit: the guided match is the marked item, and it can be turned down
  await expect(page.getByTestId('tutorial-entry')).toBeVisible()
  await expect(page.getByTestId('tutorial-skip')).toBeVisible()
  await expect(page.getByTestId('tutorial-entry')).toContainText('New on deck?')
  await shot(page, '37-tutorial-offer')
  await page.getByTestId('tutorial-entry').click()
  await expect(page.getByTestId('match-loading')).toHaveCount(0, { timeout: 90_000 })
  const plate = page.getByTestId('tutor')
  await expect(plate).toBeVisible()
  await expect(page.getByTestId('tutor-step')).toHaveText('Step 1 of 6')

  // the clock waits: nothing moves until the Commander acts
  const tick0 = await page.evaluate(() => (window as unknown as { __blc: { state(): { tick: number } } }).__blc.state().tick)
  await page.waitForTimeout(1200)
  expect(await page.evaluate(() => (window as unknown as { __blc: { state(): { tick: number } } }).__blc.state().tick)).toBe(tick0)
  // a card the step does not ask for is turned down in words
  const first = (await lesson(page))!
  const other = [0, 1, 2, 3, 4].find((i) => !first.target.cards.includes(i))!
  await page.getByTestId(`hand-${other}`).click()
  await expect(page.locator('.toast')).toContainText(/Warden/)

  const seen: string[] = []
  const t0 = Date.now()
  const shots = new Set<string>()
  let braceRings = 0
  for (let i = 0; i < 400; i++) {
    const l = (await lesson(page))!
    if (seen[seen.length - 1] !== l.phase) { seen.push(l.phase); console.log('lesson', i, ((Date.now() - t0) / 1000).toFixed(1), l.phase, l.waiting, JSON.stringify(l.target), 'rings', braceRings) }
    if (l.phase === 'done') break
    if (l.waiting && l.target.cards.length) {
      // the marked card is lit, the field shows where to land: arm the card, click the mark
      const slot = l.target.cards[0]!
      const mark = page.getByTestId('tutor-mark')
      if (!(await mark.isVisible())) { await page.waitForTimeout(150); continue } // a close-up has the screen for a moment
      await expect(page.getByTestId(`hand-${slot}`)).toHaveClass(/tpick/)
      await expect(page.getByTestId('tutor-arrow').first()).toBeVisible()
      if (!shots.has(l.phase)) { shots.add(l.phase); await shot(page, `38-tutorial-${l.phase}`) }
      await page.getByTestId(`hand-${slot}`).click()
      const x = Number(await mark.getAttribute('data-x')), y = Number(await mark.getAttribute('data-y'))
      await page.mouse.click(x, y)
      await page.waitForTimeout(250)
      continue
    }
    if (l.waiting && l.target.strike !== undefined) {
      const btn = page.getByTestId(`strike-${l.target.strike}`)
      await expect(btn).toHaveClass(/tpick/)
      if (!shots.has('strike')) { shots.add('strike'); await shot(page, '39-tutorial-strike') }
      await btn.click()
      await expect(page.getByTestId('timing-ring')).toBeVisible({ timeout: 10_000 })
      await page.waitForTimeout(700)
      if (!shots.has('ring')) { shots.add('ring'); await shot(page, '40-tutorial-ring') }
      await page.keyboard.press('Space')
      await page.waitForTimeout(600)
      continue
    }
    if (l.phase === 'brace') {
      // real time: the range Hunter flies in and Strikes; brace on its ring
      const ring = page.getByTestId('timing-ring')
      if (await ring.isVisible()) { braceRings++; await page.waitForTimeout(500); await page.keyboard.press('Space'); await page.waitForTimeout(900) } else await page.waitForTimeout(200)
      continue
    }
    if (l.phase === 'finish' && l.target.strike !== undefined && !(await page.getByTestId('timing-ring').isVisible())) {
      await page.getByTestId(`strike-${l.target.strike}`).click().catch(() => undefined)
      await page.waitForTimeout(400)
      if (await page.getByTestId('timing-ring').isVisible()) { await page.waitForTimeout(500); await page.keyboard.press('Space') }
      continue
    }
    // nothing to do but watch: run the clock on (the lesson stops it again at the next step)
    if (await page.getByTestId('timing-ring').isVisible()) await page.waitForTimeout(300); else await forward(page, 1)
    await page.waitForTimeout(60)
  }
  expect(seen, seen.join(' ')).toEqual(['warden', 'hunter', 'breachers', 'strike', 'brace', 'finish', 'done'])
  expect(braceRings).toBeGreaterThan(0)
  expect((await lesson(page))!.bastionDown).toBe(true)
  await expect(page.getByTestId('tutor-finish')).toBeVisible({ timeout: 20_000 })
  await expect(plate).toContainText('Bastion down')
  // the last Strike's film hands back before the plate is read
  await expect(page.locator('.match.cut, .match.held')).toHaveCount(0, { timeout: 40_000 })
  await page.waitForTimeout(800)
  await shot(page, '41-tutorial-done')
  await page.getByTestId('tutor-finish').click()

  // back on the title: flown, no longer pressed on the Commander, nothing awarded, and it stays on the menu
  await expect(page.getByTestId('title')).toBeVisible()
  await expect(page.getByTestId('tutorial-entry')).toHaveAttribute('data-state', 'done')
  await expect(page.getByTestId('tutorial-skip')).toHaveCount(0)
  const save = await page.evaluate(() => JSON.parse(localStorage.getItem('bl-save') ?? '{}') as { tutorial?: string; history?: unknown[]; collection?: Record<string, number>; match?: unknown })
  expect(save.tutorial).toBe('done'); expect(save.history).toEqual([]); expect(Object.keys(save.collection ?? {})).toEqual([]); expect(save.match ?? null).toBeNull()
  await page.reload()
  await expect(page.getByTestId('tutorial-entry')).toHaveAttribute('data-state', 'done')
})

test('guided first match: "Not now" turns the offer down, and the lesson can be left midway', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/?quality=low')
  await page.getByTestId('name-input').fill('Tester')
  await page.getByTestId('name-ok').click()
  // the menu still fits the smallest supported window with the extra item
  const settings = (await page.getByTestId('settings').boundingBox())!
  expect(settings.y + settings.height).toBeLessThanOrEqual(720)
  expect((await page.getByTestId('title').locator('.logo').boundingBox())!.y).toBeGreaterThanOrEqual(0) // and nothing is pushed off the top (tests/e2e/layout.spec.ts checks every screen)
  await page.getByTestId('tutorial-skip').click()
  await expect(page.getByTestId('tutorial-skip')).toHaveCount(0)
  await page.getByTestId('tutorial-entry').click()
  await expect(page.getByTestId('match-loading')).toHaveCount(0, { timeout: 90_000 })
  const plate = (await page.getByTestId('tutor').boundingBox())!
  const hand = (await page.getByTestId('hand').boundingBox())!
  expect(plate.y + plate.height).toBeLessThanOrEqual(hand.y) // the lesson plate never covers the hand
  await page.getByTestId('tutor-leave').click()
  await expect(page.getByTestId('title')).toBeVisible()
})
