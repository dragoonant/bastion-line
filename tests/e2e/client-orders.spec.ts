// Joint Strike (JOINT-1) and Overdrive (OVERDRIVE-1) on the match screen: the panel, its ring, the plate and its
// states. With SHOTS=1 it also writes the status screenshots (docs/status/client/26..31).
import { expect, test, type Page } from '@playwright/test'

interface Row { a: number; b: number; legal: boolean; reason: string | null; cost: number; perfect: number; good: number; miss: number }
interface Od { available: boolean; reason: string | null; used: boolean; unlocked: boolean; cost: number; seconds: number; active: boolean; secondsLeft: number }
type W = { __blc: { advance(s: number): number; autopilot(on: boolean): void; freeze(on: boolean): void; orders(): { joint: Row[]; overdrive: Od } | null; state(): { ended: unknown; surge: boolean; hold: unknown; sides: { A: { strike: number; supply: number } } } | null; ui(): { killCam: boolean; aim: { kind: string; joint?: boolean; result: string | null } | null; feed: { text: string }[] }; bridge(): string[]; cues(): string[] } }
const ENV = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env
const SHOTS = !!ENV.SHOTS
const dir = 'docs/status/client/'

async function toMatch(page: Page, query: string) {
  await page.goto('/?' + query)
  await page.getByTestId('name-input').fill('Tester'); await page.getByTestId('name-ok').click()
  await page.getByTestId('new-game').click()
  await page.getByTestId('starter-concord').click(); await page.getByTestId('starter-confirm').click()
  await page.getByTestId('mode-skirmish').click(); await page.getByTestId('level-easy').click()
  await expect(page.getByTestId('launch-match')).toBeEnabled({ timeout: 60_000 })
  await page.getByTestId('launch-match').click()
  await expect(page.getByTestId('hand')).toBeVisible({ timeout: 90_000 })
  await expect(page.getByTestId('match-loading')).toHaveCount(0, { timeout: 90_000 })
}
const orders = (page: Page) => page.evaluate(() => (window as unknown as W).__blc.orders()!)
const shot = async (page: Page, name: string, settle = 6000) => { if (!SHOTS) return; await page.waitForTimeout(settle); await page.screenshot({ path: `${dir}${name}.png` }) }

/** the HUD's left column and the rails are dimmed and out of reach while a Strike cut-in or a hold has the screen */
const calm = (page: Page) => expect(page.getByTestId('match')).not.toHaveClass(/\b(held|cut|aiming)\b/, { timeout: 60_000 })

test.use({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })

test('Joint Strike: a short pair says why, a ready pair shows cost and preview and fires through one ring', async ({ page }) => {
  test.setTimeout(240_000)
  await toMatch(page, 'quality=low&coach=0&seed=3')
  await expect(page.getByTestId('joint-panel')).toHaveCount(0) // nothing fielded: no panel
  // fly on the autopilot until two linked machines share a lane, then leave the hand alone
  const found = await page.evaluate(() => { const b = (window as unknown as W).__blc; b.autopilot(true); for (let i = 0; i < 120 && !b.state()!.ended; i++) { b.advance(0.5); if (!b.state()!.hold && b.orders()!.joint.some((r) => r.reason === 'not enough segments')) { b.autopilot(false); b.freeze(true); return true } } return false })
  expect(found).toBe(true)
  const short = (await orders(page)).joint.find((r) => r.reason === 'not enough segments')!
  expect(short.legal).toBe(false)
  await expect(page.getByTestId('joint-panel')).toBeVisible()
  await expect(page.getByTestId(`joint-${short.a}-${short.b}`)).toHaveAttribute('data-legal', '0')
  await expect(page.getByTestId(`joint-why-${short.a}-${short.b}`)).toHaveText('Not enough Strike segments.')
  await expect(page.getByTestId(`joint-cost-${short.a}-${short.b}`)).toHaveText(String(short.cost))
  await calm(page)
  await shot(page, '26-joint-strike-short')
  // a press on a pair that cannot fire says why and spends nothing
  await calm(page)
  await page.getByTestId(`joint-${short.a}-${short.b}`).click()
  await expect(page.getByTestId('toast')).toHaveText('Not enough Strike segments.')
  await page.evaluate(() => (window as unknown as W).__blc.freeze(false))
  // The gauge is topped up to the pair's cost here rather than waited for: how the fight goes while the hand is left
  // alone depends on the ticks that ran in real time before the first hook call, and in some runs the pair was shot
  // down before the gauge filled (the test then failed with no pair ready).
  const ready = await page.evaluate(() => {
    const b = (window as unknown as W & { __blc: { ctl(): { driver: { state: { sides: { A: { strike: number } } } } } } }).__blc
    const st = b.ctl().driver.state, need = Math.max(...b.orders()!.joint.map((r) => r.cost)) * 1000
    if (st.sides.A.strike < need) st.sides.A.strike = need
    for (let i = 0; i < 100 && !b.state()!.ended; i++) { b.advance(0.1); if (!b.state()!.hold && b.orders()!.joint.some((r) => r.legal)) { b.freeze(true); return true } }
    return false
  })
  expect(ready).toBe(true)
  const o = await orders(page)
  const row = o.joint.find((r) => r.legal)!
  const key = `${row.a}-${row.b}`
  await expect(page.getByTestId(`joint-${key}`)).toHaveAttribute('data-legal', '1')
  await expect(page.getByTestId(`joint-cost-${key}`)).toHaveText(String(row.cost))
  await expect(page.getByTestId(`joint-preview-${key}`)).toHaveText(`Perfect ${row.perfect} · Good ${row.good} · Miss ${row.miss}`)
  // the panel clears the hand, the gauges and the feed
  const box = (await page.getByTestId('joint-panel').boundingBox())!
  const hand = (await page.getByTestId('strike-gauge').boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual(hand.y)
  for (const b of await page.getByTestId(`joint-${key}`).all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(40)
  await calm(page)
  await shot(page, '27-joint-strike-ready')
  if (SHOTS) for (const [w, h] of [[1280, 720], [1024, 768]] as const) { await page.setViewportSize({ width: w, height: h }); await shot(page, `27-joint-strike-ready-${w}`, 4000) }
  if (SHOTS) await page.setViewportSize({ width: 1600, height: 900 })
  const before = await page.evaluate(() => (window as unknown as W).__blc.state()!.sides.A.strike)
  // fire it: one ring, named as a Joint Strike with both machines
  await page.evaluate(() => (window as unknown as W).__blc.freeze(false))
  await page.getByTestId(`joint-${key}`).click()
  await expect(page.getByTestId('timing-ring')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('timing-ring')).toHaveAttribute('data-joint', '1')
  await expect(page.getByTestId('ring-title')).toContainText('Joint Strike')
  await expect(page.getByTestId('ring-title')).toContainText(' with ')
  // the ring itself is on screen, at full strength, clear of the panel's corner
  const ring = page.getByTestId('timing-ring')
  expect(await ring.evaluate((el) => getComputedStyle(el).opacity)).toBe('1')
  const rb = (await ring.locator('svg').boundingBox())!
  expect(rb.width).toBeGreaterThanOrEqual(160); expect(rb.x).toBeGreaterThan(0); expect(rb.x + rb.width).toBeLessThan(1600); expect(rb.y).toBeGreaterThan(0); expect(rb.y + rb.height).toBeLessThan(900)
  if (SHOTS) { // hold the ring still while the cut-in's opening wipe clears it
    await page.evaluate(() => (window as unknown as W).__blc.freeze(true))
    await page.waitForTimeout(2500)
    await page.screenshot({ path: `${dir}28-joint-strike-ring.png` })
    await page.evaluate(() => (window as unknown as W).__blc.freeze(false))
  }
  await page.keyboard.press('Space')
  await expect.poll(async () => page.evaluate(() => (window as unknown as W).__blc.ui().aim?.result ?? null), { timeout: 15_000 }).not.toBeNull()
  await expect.poll(async () => page.evaluate(() => (window as unknown as W).__blc.state()!.sides.A.strike), { timeout: 30_000 }).toBeLessThanOrEqual(before - row.cost * 1000 + 600)
  const after = await page.evaluate(() => { const b = (window as unknown as W).__blc; return { feed: b.ui().feed.map((f) => f.text) } })
  expect(after.feed.some((t) => t.startsWith('Joint Strike: '))).toBe(true)
  // the bridge officer calls it (after the line already on the channel, if one is)
  await expect.poll(async () => page.evaluate(() => (window as unknown as W).__blc.bridge().some((x) => x.includes('.jointStrike.'))), { timeout: 30_000 }).toBe(true)
  await expect.poll(async () => page.evaluate(() => (window as unknown as W).__blc.cues()), { timeout: 60_000 }).toContain('strike.joint')
})

test('Overdrive: locked until Surge, then ready with its cost, running with a countdown, then spent', async ({ page }) => {
  test.setTimeout(240_000)
  await toMatch(page, 'quality=low&coach=0&seed=7')
  const plate = page.getByTestId('overdrive')
  await expect(plate).toHaveAttribute('data-phase', 'locked')
  await expect(page.getByTestId('overdrive-state')).toHaveText('Unlocks at Surge')
  expect((await plate.boundingBox())!.height).toBeGreaterThanOrEqual(40)
  await page.evaluate(() => (window as unknown as W).__blc.freeze(true))
  await calm(page)
  await plate.click()
  await expect(page.getByTestId('toast')).toHaveText('Overdrive unlocks at Surge.')
  await page.evaluate(() => (window as unknown as W).__blc.freeze(false))
  await shot(page, '29-overdrive-locked', 4000)
  const surged = await page.evaluate(() => { const b = (window as unknown as W).__blc; b.autopilot(true); for (let i = 0; i < 2000 && !b.state()!.ended; i++) { b.advance(0.1); if (b.state()!.surge) { b.autopilot(false); return true } } return false })
  // (one tick at a time: in a longer step the autopilot could spend the Overdrive itself in the ticks after Surge began)
  expect(surged).toBe(true)
  // Supply comes back by itself while the hand is left alone
  const ok = await page.evaluate(() => { const b = (window as unknown as W).__blc; for (let i = 0; i < 200 && !b.state()!.ended; i++) { if (!b.state()!.hold && b.orders()!.overdrive.available) { b.freeze(true); return true } b.advance(0.2) } return JSON.stringify({ ended: b.state()!.ended, od: b.orders()!.overdrive }) })
  expect(ok).toBe(true)
  const od = (await orders(page)).overdrive
  await expect(plate).toHaveAttribute('data-phase', 'ready')
  await expect(plate).toContainText(String(od.cost))
  await expect(plate).toContainText(`for ${od.seconds} s`)
  await calm(page)
  await shot(page, '30-overdrive-ready')
  const supply = await page.evaluate(() => (window as unknown as W).__blc.state()!.sides.A.supply)
  await page.evaluate(() => (window as unknown as W).__blc.freeze(false))
  await page.keyboard.press('o')
  await expect(plate).toHaveAttribute('data-phase', 'active', { timeout: 15_000 })
  await expect(page.getByTestId('overdrive-state')).toHaveText(/^Running: \d+ s$/)
  await page.evaluate(() => (window as unknown as W).__blc.freeze(true))
  const mid = await page.evaluate(() => { const b = (window as unknown as W).__blc; return { od: b.orders()!.overdrive, supply: b.state()!.sides.A.supply, feed: b.ui().feed.map((f) => f.text), bridge: b.bridge(), cues: b.cues() } })
  expect(mid.od.used).toBe(true); expect(mid.od.active).toBe(true)
  expect(mid.supply).toBeLessThanOrEqual(supply - od.cost + 1)
  expect(mid.feed.some((t) => t.startsWith('Overdrive'))).toBe(true)
  expect(mid.cues).toContain('overdrive')
  if (SHOTS) await calm(page)
  await shot(page, '31-overdrive-running')
  // the bridge officer calls it (after the line already on the channel, if one is)
  await page.evaluate(() => (window as unknown as W).__blc.freeze(false))
  await expect.poll(async () => page.evaluate(() => (window as unknown as W).__blc.bridge().some((x) => x.includes('.overdrive.'))), { timeout: 20_000 }).toBe(true)
  // it runs out; a second call is refused in words
  const spent = await page.evaluate((sec) => { const b = (window as unknown as W).__blc; b.freeze(false); b.advance(sec + 1); b.freeze(true); return { ended: !!b.state()!.ended, od: b.orders()!.overdrive } }, od.seconds)
  if (!spent.ended) {
    expect(spent.od.active).toBe(false)
    await expect(plate).toHaveAttribute('data-phase', 'spent')
    await expect(page.getByTestId('overdrive-state')).toHaveText('Spent')
    await calm(page)
    await plate.click()
    await expect(page.getByTestId('toast')).toHaveText('Overdrive is spent for this match.')
    if (SHOTS) { await calm(page); await expect.poll(async () => page.evaluate(() => (window as unknown as W).__blc.ui().killCam), { timeout: 60_000 }).toBe(false) } // not in a kill-cam close-up
    await shot(page, '32-overdrive-spent', 4000)
  }
})
