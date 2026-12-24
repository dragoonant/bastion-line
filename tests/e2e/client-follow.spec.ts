// Camera follow: tapping a deployed card centres the view on that machine; the next tap elsewhere only returns the view.
import { expect, test, type Page } from '@playwright/test'

type W = { __blc: { advance(s: number): number; autopilot(on: boolean): void; freeze(on: boolean): void; ui(): { following: number | null; state: { sides: { A: { sorties: { status: string }[] } } } }; ctl(): { handle: { rt: { viewState: { x: number; z: number; zoom: number }; following: string | null; rig: { fol: unknown } } } } } }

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
const ui = (page: Page) => page.evaluate(() => { const u = (window as unknown as W).__blc.ui(); return { following: u.following, status: u.state.sides.A.sorties.map((s) => s.status) } })
const view = (page: Page) => page.evaluate(() => { const v = (window as unknown as W).__blc.ctl().handle.rt.viewState; return { x: v.x, z: v.z, zoom: v.zoom } })

for (const mode of ['mouse', 'touch'] as const) {
  test(`follow: tap a deployed card, tap away returns the same view (${mode}), nothing is launched`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: mode === 'touch' })
    const page = await ctx.newPage()
    await toMatch(page, 'quality=low&coach=0&seed=7' + (mode === 'touch' ? '&view=a' : ''))
    await page.evaluate(() => { const b = (window as unknown as W).__blc; b.autopilot(true); b.advance(30); b.autopilot(false); b.freeze(true) }) // held still: a machine downed mid-test would end its follow
    const st = await ui(page)
    const fielded = st.status.map((s, i) => (s === 'field' ? i : -1)).filter((i) => i >= 0)
    expect(fielded.length).toBeGreaterThan(1)
    const [a, b] = fielded as [number, number]
    // A fielded card lifts a few pixels with a CSS transition, and its control buttons sit just under its middle.
    // Under a slow renderer that lift is still running when the tap point is worked out, so a tap on the card's
    // middle could land on the ability button. Tap the picture (as a player does), once the cards have settled.
    const tap = (loc: ReturnType<Page['locator']>) => { const art = loc.locator('.hc-art'); return mode === 'touch' ? art.tap() : art.click() }
    const before = await view(page)
    await page.waitForFunction((slot) => {
      const el = document.querySelector(`[data-testid=hand-${slot}]`)
      return !!el && el.getAttribute('data-status') === 'field' && [...document.querySelectorAll('.hc')].every((c) => c.getAnimations().length === 0)
    }, a, { timeout: 20_000 })

    await tap(page.getByTestId(`hand-${a}`))
    await expect.poll(async () => (await ui(page)).following).toBe(a)
    await expect(page.getByTestId(`hand-${a}`)).toHaveAttribute('data-following', '1')
    await expect(page.getByTestId('follow-bar')).toBeVisible()
    await page.waitForTimeout(1500)
    expect(await page.evaluate(() => (window as unknown as W).__blc.ctl().handle.rt.following)).toBe(`A-${a}`)
    // another deployed card switches the target
    await tap(page.getByTestId(`hand-${b}`))
    await expect.poll(async () => (await ui(page)).following).toBe(b)
    const launchedBefore = (await ui(page)).status.filter((s) => s === 'ready').length
    await page.waitForTimeout(2500) // let the glide to the new target settle before picking an empty spot
    // a tap on the field only returns the view
    // (an empty bit of deck: a tap on a machine would follow that machine instead)
    const field = await page.evaluate(() => {
      const b = (window as unknown as W).__blc, h = b.ctl().handle as unknown as { projectEntity(id: string, part: string): { x: number; y: number; visible: boolean } | null }
      const s = b.ui().state as unknown as { sides: Record<'A' | 'B', { sorties: unknown[] }> }
      const pts: { x: number; y: number }[] = []
      for (const side of ['A', 'B'] as const) s.sides[side].sorties.forEach((_, i) => { for (const part of ['chest', 'ground', 'top']) { const q = h.projectEntity(`${side}-${i}`, part); if (q && q.visible) pts.push(q) } })
      for (const y of [300, 260, 340, 220, 380]) for (const x of [640, 560, 720, 480, 800, 400, 880]) if (pts.every((p) => Math.hypot(p.x - x, p.y - y) > 110)) return { x, y }
      return { x: 640, y: 300 }
    })
    if (mode === 'touch') await page.touchscreen.tap(field.x, field.y); else await page.mouse.click(field.x, field.y)
    await expect.poll(async () => (await ui(page)).following).toBe(null)
    await page.waitForTimeout(2500)
    const after = await view(page)
    expect(Math.abs(after.x - before.x)).toBeLessThan(0.5); expect(Math.abs(after.z - before.z)).toBeLessThan(0.5); expect(Math.abs(after.zoom - before.zoom)).toBeLessThan(0.01)
    expect((await ui(page)).status.filter((s) => s === 'ready').length).toBe(launchedBefore)

    // the same card again returns; Esc returns
    await tap(page.getByTestId(`hand-${a}`)); await expect.poll(async () => (await ui(page)).following).toBe(a)
    await tap(page.getByTestId(`hand-${a}`)); await expect.poll(async () => (await ui(page)).following).toBe(null)
    await tap(page.getByTestId(`hand-${a}`)); await expect.poll(async () => (await ui(page)).following).toBe(a)
    await page.keyboard.press('Escape'); await expect.poll(async () => (await ui(page)).following).toBe(null)
    // zooming while following ends it without snapping back
    await tap(page.getByTestId(`hand-${a}`)); await expect.poll(async () => (await ui(page)).following).toBe(a)
    await page.mouse.move(640, 300); await page.mouse.wheel(0, -200)
    await expect.poll(async () => (await ui(page)).following).toBe(null)
    await ctx.close()
  })
}

test('wheel zoom keeps the ground point under the cursor', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await toMatch(page, 'quality=low&coach=0&seed=7')
  const at = { x: 330, y: 330 }
  type H = { __blc: { ctl(): { handle: { unprojectScreen(side: string, x: number, y: number): { lane: number; pos: number; lat: number } | null } } } }
  const probe = () => page.evaluate(({ x, y }) => (window as unknown as H).__blc.ctl().handle.unprojectScreen('A', x, y), at)
  await page.mouse.move(at.x, at.y)
  await page.waitForTimeout(1500)
  const before = (await probe())!
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -120)
  await page.waitForTimeout(2200)
  const after = (await probe())!
  // a zoom about the screen centre slides this point by a fifth of the field; zooming at the cursor keeps it put
  expect(after.lane).toBe(before.lane)
  expect(Math.abs(after.pos - before.pos)).toBeLessThan(0.06); expect(Math.abs(after.lat - before.lat)).toBeLessThan(0.35)
})
