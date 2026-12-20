import { expect, test } from '@playwright/test'

type Bl = { seek(s: number): void; renderNow(): void; measure(): { machinePct: { pct: number }[]; key: { minX: number; maxX: number; minY: number; maxY: number } } }

test('battlefield.html boots, reaches ready and renders a non-blank canvas', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/battlefield.html?autoplay=0&quality=low&models=box')
  await page.waitForFunction(() => (window as unknown as { __blReady?: boolean }).__blReady === true, null, { timeout: 120_000 })
  await page.evaluate(() => { const b = (window as unknown as { __bl: Bl }).__bl; b.seek(26); b.renderNow() })
  // read pixels back from the canvas: count distinct bright/dark samples
  const stats = await page.evaluate(() => {
    const c = document.querySelector('canvas') as HTMLCanvasElement
    const t = document.createElement('canvas'); t.width = 64; t.height = 36
    const g = t.getContext('2d')!; g.drawImage(c, 0, 0, 64, 36)
    const d = g.getImageData(0, 0, 64, 36).data
    let sum = 0, min = 255, max = 0
    for (let i = 0; i < d.length; i += 4) { const l = (d[i]! + d[i + 1]! + d[i + 2]!) / 3; sum += l; min = Math.min(min, l); max = Math.max(max, l) }
    return { mean: sum / (d.length / 4), min, max }
  })
  expect(stats.max - stats.min).toBeGreaterThan(60)
  expect(stats.mean).toBeGreaterThan(5)
  // the overview frames both carriers and every bastion
  const m = await page.evaluate(() => (window as unknown as { __bl: Bl }).__bl.measure())
  expect(m.key.minX).toBeGreaterThan(-1); expect(m.key.maxX).toBeLessThan(1)
  expect(errors).toEqual([])
})

type Pt = { x: number; y: number; visible: boolean }
type Hit = { phase: string; lane: number; pos: number; lat: number; valid: boolean; rawPos: number }
type Bl2 = {
  seek(s: number): void; renderNow(): void
  setPlacement(s: unknown): void
  placementInfo(): { active: boolean; ghost: string | null; ghostVisible: boolean }
  projectLane(side: string, lane: number, pos: number, lat?: number, y?: number): Pt
  unprojectScreen(side: string, x: number, y: number): { lane: number; pos: number; lat: number; inside: boolean } | null
  setInsets(i: unknown): void
}

test('placement: pointer moves and release report lane/pos/lat, clamp to the legal range, ghost uses the chassis', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/battlefield.html?autoplay=0&quality=low&models=box')
  await page.waitForFunction(() => (window as unknown as { __blReady?: boolean }).__blReady === true, null, { timeout: 120_000 })
  await page.evaluate(() => {
    const b = (window as unknown as { __bl: Bl2 }).__bl
    b.seek(2)
    b.setPlacement({ side: 'A', ranges: [{ min: 0.15, max: 0.4 }, { min: 0.1, max: 0.5 }], ghost: { chassis: 'kestrel', faction: 'concord', class: 'marksman' }, engageRadius: 15, label: 'LANDS IN 1.5 S' })
    b.renderNow()
  })
  const info = await page.evaluate(() => (window as unknown as { __bl: Bl2 }).__bl.placementInfo())
  expect(info.active).toBe(true); expect(info.ghost).toBe('kestrel')
  const at = (lane: number, pos: number, lat: number) => page.evaluate(([l, p, a]) => (window as unknown as { __bl: Bl2 }).__bl.projectLane('A', l as number, p as number, a as number), [lane, pos, lat])
  // a point inside the legal range: reported unclamped and valid
  const p1 = await at(0, 0.25, 0.2)
  await page.mouse.move(p1.x, p1.y); await page.mouse.move(p1.x + 1, p1.y + 1)
  let hits = await page.evaluate(() => (window as unknown as { __placeHits: Hit[] }).__placeHits)
  let h = hits[hits.length - 1]!
  expect(h.phase).toBe('move'); expect(h.lane).toBe(0); expect(h.valid).toBe(true)
  expect(h.pos).toBeGreaterThan(0.2); expect(h.pos).toBeLessThan(0.3); expect(Math.abs(h.lat - 0.2)).toBeLessThan(0.15)
  // a point beyond the legal maximum: clamped to max, flagged invalid, raw position kept
  const p2 = await at(1, 0.8, 0)
  await page.mouse.move(p2.x, p2.y); await page.mouse.move(p2.x + 1, p2.y)
  hits = await page.evaluate(() => (window as unknown as { __placeHits: Hit[] }).__placeHits)
  h = hits[hits.length - 1]!
  expect(h.lane).toBe(1); expect(h.valid).toBe(false); expect(h.pos).toBeCloseTo(0.5, 2); expect(h.rawPos).toBeGreaterThan(0.7)
  // release reports phase 'release'
  await page.mouse.down(); await page.mouse.up()
  hits = await page.evaluate(() => (window as unknown as { __placeHits: Hit[] }).__placeHits)
  expect(hits[hits.length - 1]!.phase).toBe('release')
  expect((await page.evaluate(() => (window as unknown as { __bl: Bl2 }).__bl.placementInfo())).ghostVisible).toBe(true)
  // projection helpers round-trip
  const rt = await page.evaluate(() => { const b = (window as unknown as { __bl: Bl2 }).__bl; const p = b.projectLane('B', 1, 0.3, -0.4); return b.unprojectScreen('B', p.x, p.y) })
  expect(rt!.lane).toBe(1); expect(rt!.pos).toBeCloseTo(0.3, 2); expect(rt!.lat).toBeCloseTo(-0.4, 2)
  // view insets keep every key point out of the bottom 30%
  await page.evaluate(() => { const b = (window as unknown as { __bl: Bl2 }).__bl; b.setPlacement(null); b.setInsets({ top: 56, right: 0, bottom: 270, left: 0 }); b.seek(2); b.renderNow() })
  const m = await page.evaluate(() => (window as unknown as { __bl: { measure(): { key: { minX: number; maxX: number; minY: number; maxY: number } } } }).__bl.measure())
  // NDC y: the bottom 30% of the window is y < -0.4 and the top 56 px is y > 0.876
  expect(m.key.minY).toBeGreaterThan(-0.4); expect(m.key.maxY).toBeLessThan(0.876); expect(m.key.minX).toBeGreaterThan(-1); expect(m.key.maxX).toBeLessThan(1)
})
