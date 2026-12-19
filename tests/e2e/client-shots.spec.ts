// Status screenshots for docs/status/client (1600x900). Skipped unless SHOTS=1: `SHOTS=1 npx playwright test client-shots --trace off`.
import { expect, test, type Page } from '@playwright/test'

interface Ui { aim: { kind: string } | null }
interface St { tick: number; ended: unknown; sides: Record<'A' | 'B', { gauge: number; bastions: { hp: number }[]; sorties: { status: string }[] }> }
interface Blc { state(): St | null; advance(sec: number): number; autopilot(on: boolean): void; screen(): string; ui(): Ui; freeze(on: boolean): void }
const W = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env
const dir = 'docs/status/client/'
const size = { width: Number(W.SHOT_W ?? 1600), height: Number(W.SHOT_H ?? 900) }
const tag = size.width === 1600 ? '' : `-${size.width}`

test.skip(!W.SHOTS, 'screenshots only on request')
test.use({ viewport: size, deviceScaleFactor: 1 })

const run = <T,>(page: Page, body: string) => page.evaluate(`(() => { const b = window.__blc; ${body} })()`) as Promise<T>
// `hold` freezes the simulation while the scene catches up, so the picture shows the moment that was asked for
const shot = async (page: Page, name: string, hold = false) => {
  if (hold) {
    // not in the middle of a Strike cut-in: play on until no hold is running, let the camera come back, then stop the clock
    for (let i = 0; i < 40; i++) {
      await run(page, 'for (let n = 0; n < 60 && b.state() && b.state().hold; n++) { b.autopilot(true); b.advance(0.1); b.autopilot(false) }')
      await page.waitForTimeout(1800)
      if (!(await run<boolean>(page, 'return !!(b.state() && b.state().hold)'))) break
    }
    await run(page, 'b.freeze(true)')
  }
  // the scene caps its frame step, so under software rendering a camera beat needs many frames to play out
  await page.waitForTimeout(hold ? 30_000 : 2500)
  await page.screenshot({ path: `${dir}${name}${tag}.png` })
  if (hold) await run(page, 'b.freeze(false)')
}

test('client screenshots', async ({ page }) => {
  test.setTimeout(900_000)
  await page.goto('/?quality=medium&seed=11&unlock=all')
  await page.getByTestId('name-input').fill('evilgouki')
  await page.getByTestId('name-ok').click()
  await shot(page, '01-title')
  await page.getByTestId('new-game').click()
  await page.getByTestId('starter-dominion').click()
  await shot(page, '02-starter-pick')
  await page.getByTestId('starter-confirm').click()
  await shot(page, '03-setup')
  await page.getByTestId('edit-deck').click()
  await shot(page, '04-deck-builder')
  await page.locator('.gc.free').first().click({ button: 'right' })
  await shot(page, '04b-inspect')
  await page.keyboard.press('Escape')
  await page.mouse.click(5, 5)
  await page.getByTestId('back').click()
  await expect(page.getByTestId('launch-match')).toBeEnabled({ timeout: 60_000 })
  await page.getByTestId('launch-match').click()
  await expect(page.getByTestId('match-loading')).toHaveCount(0, { timeout: 120_000 })
  await shot(page, '05-match-start')

  // arm a card: launch zones
  await run(page, 'b.advance(10)')
  await page.locator('[data-testid^="hand-"][data-status="ready"]:not(.cant)').first().click()
  const zb = (await page.locator('[data-testid^="zone-"]:not(.no) polygon').first().boundingBox())!
  await page.mouse.move(zb.x + zb.width * 0.62, zb.y + zb.height / 2)
  await shot(page, '06-launch-placement')
  await page.keyboard.press('Escape')

  // mid-match: let the autopilot fight for a while
  await run(page, 'b.autopilot(true); b.advance(25); b.autopilot(false)')
  await shot(page, '07-mid-match', true)

  // a Bastion down, with the field in view (no Strike cut-in running)
  for (let i = 0; i < 200; i++) {
    const down = await run<boolean>(page, 'b.autopilot(true); b.advance(1); b.autopilot(false); const s = b.state(); return !s || !!s.ended || (!s.hold && [...s.sides.A.bastions, ...s.sides.B.bastions].some((x) => x.hp <= 0))')
    if (down) break
  }
  await shot(page, '10-bastion-down', true)

  // Strike timing: play on until side A can Strike, then press the button
  for (let i = 0; i < 60; i++) {
    if (await page.locator('[data-testid^="strike-"].on').count()) break
    await run(page, 'b.autopilot(true); b.advance(2); b.autopilot(false)')
    await page.waitForTimeout(300)
  }
  if (await page.locator('[data-testid^="strike-"].on').count()) {
    await page.locator('[data-testid^="strike-"].on').first().click()
    await page.waitForTimeout(450)
    await page.screenshot({ path: `${dir}08-strike-timing${tag}.png` })
    await page.keyboard.press('Space')
    await page.waitForTimeout(300)
  }

  // brace: step in short slices until the enemy starts a Strike hold
  for (let i = 0; i < 1500; i++) {
    const kind = await run<string | null>(page, "b.autopilot(true); b.advance(0.1); b.autopilot(false); const k = b.ui().aim ? b.ui().aim.kind : null; if (k === 'brace') b.freeze(true); return !b.state() || b.state().ended ? 'ended' : k")
    if (kind === 'brace' || kind === 'ended') break
  }
  await page.screenshot({ path: `${dir}09-brace${tag}.png` })
  await run(page, 'b.freeze(false)')
  await page.keyboard.press('Space')

  await run(page, 'b.autopilot(true)')
  for (let i = 0; i < 100; i++) {
    const done = await run<boolean>(page, "if (b.screen() !== 'match') return true; b.advance(10); return false")
    if (done) break
    await page.waitForTimeout(200)
  }
  await expect(page.getByTestId('result')).toBeVisible({ timeout: 60_000 })
  await shot(page, '11-result')
})
