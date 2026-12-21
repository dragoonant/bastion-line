// The View buttons, the V key, dragging and turning the field, and tapping a machine on the field (either side's) to follow it.
import { expect, test, type Page } from '@playwright/test'

type U = { following: number | null; followSide: 'A' | 'B'; cam: string; state: { sides: Record<'A' | 'B', { sorties: { status: string; transit: number; slot: number }[] }> } }
type W = { __blc: { advance(s: number): number; autopilot(on: boolean): void; freeze(on: boolean): void; ui(): U; ctl(): { handle: { projectEntity(id: string, part: string): { x: number; y: number; visible: boolean } | null; rt: { following: string | null; rig: { cmd: { yaw: number } } } } } } }

async function toMatch(page: Page) {
  await page.goto('/?quality=low&coach=0&seed=7')
  await page.getByTestId('name-input').fill('Tester'); await page.getByTestId('name-ok').click()
  await page.getByTestId('new-game').click()
  await page.getByTestId('starter-concord').click(); await page.getByTestId('starter-confirm').click()
  await page.getByTestId('mode-skirmish').click(); await page.getByTestId('level-easy').click()
  await expect(page.getByTestId('launch-match')).toBeEnabled({ timeout: 60_000 })
  await page.getByTestId('launch-match').click()
  await expect(page.getByTestId('hand')).toBeVisible({ timeout: 90_000 })
  await expect(page.getByTestId('match-loading')).toHaveCount(0, { timeout: 90_000 })
}
const cam = (page: Page) => page.evaluate(() => (window as unknown as W).__blc.ui().cam)
const fol = (page: Page) => page.evaluate(() => { const u = (window as unknown as W).__blc.ui(); return { slot: u.following, side: u.followSide, rt: (window as unknown as W).__blc.ctl().handle.rt.following } })

test('camera: View buttons, V, drag back to commander, turn, tap an enemy machine to follow it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await toMatch(page)
  await page.evaluate(() => { const b = (window as unknown as W).__blc; b.autopilot(true); b.advance(25); b.autopilot(false); b.freeze(true) })
  await page.waitForTimeout(6000) // let a Bastion-fall camera beat run out
  const bar = page.getByTestId('camera-bar')
  await expect(bar).toBeVisible()
  expect(await cam(page)).toBe('commander')
  await expect(page.getByTestId('cam-commander')).toHaveAttribute('aria-pressed', 'true')

  for (const v of ['overview', 'lane0', 'lane1', 'carrierOwn', 'carrierEnemy', 'follow']) {
    await page.getByTestId(`cam-${v}`).click()
    await expect.poll(() => cam(page)).toBe(v)
    await expect(page.getByTestId(`cam-${v}`)).toHaveAttribute('aria-pressed', 'true')
  }
  // V steps on (wrapping to the commander view), Shift+V back
  await page.keyboard.press('v'); await expect.poll(() => cam(page)).toBe('commander')
  await page.keyboard.press('v'); await expect.poll(() => cam(page)).toBe('overview')
  await page.keyboard.press('Shift+V'); await expect.poll(() => cam(page)).toBe('commander')

  // any drag of the field takes the camera back from a fixed shot
  await page.getByTestId('cam-lane0').click(); await expect.poll(() => cam(page)).toBe('lane0')
  await page.mouse.move(700, 330); await page.mouse.down(); await page.mouse.move(640, 360, { steps: 6 }); await page.mouse.up()
  await expect.poll(() => cam(page)).toBe('commander')

  // ] turns the view
  const yaw = () => page.evaluate(() => (window as unknown as W).__blc.ctl().handle.rt.rig.cmd.yaw)
  const y0 = await yaw()
  await page.keyboard.press(']'); await page.keyboard.press(']')
  await expect.poll(async () => Math.abs((await yaw()) - y0)).toBeGreaterThan(0.3)
  await page.keyboard.press('c'); await expect.poll(async () => Math.abs(await yaw())).toBeLessThan(0.05)
  await page.waitForTimeout(1500)

  // tap an enemy machine on the field: the camera follows it (the player's selection is untouched)
  const at = await page.evaluate(() => {
    const b = (window as unknown as W).__blc, s = b.ui().state, h = b.ctl().handle
    for (const u of s.sides.B.sorties) if (u.status === 'field' && u.transit === 0) { const q = h.projectEntity(`B-${u.slot}`, 'chest'); if (q && q.visible && q.y > 140 && q.y < 540 && q.x > 300 && q.x < 1000) return { x: q.x, y: q.y, slot: u.slot } }
    return null
  })
  expect(at).not.toBeNull()
  await page.mouse.click(at!.x, at!.y)
  await expect.poll(() => fol(page)).toEqual({ slot: at!.slot, side: 'B', rt: `B-${at!.slot}` })
  await expect(page.getByTestId('follow-bar')).toContainText(/enemy/i)
  // a fixed shot ends the follow
  await page.getByTestId('cam-overview').click()
  await expect.poll(async () => (await fol(page)).slot).toBe(null)
  await expect.poll(() => cam(page)).toBe('overview')
})
