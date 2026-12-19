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
