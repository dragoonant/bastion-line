// Card faces sized to the room they have (src/client/components/useBox.ts): the starter pick and the launch orders
// use this so a deck never runs out of its plate (tests/e2e/layout.spec.ts checks the screens themselves).
import { describe, expect, it } from 'vitest'
import { fitBlocks } from '../../src/client/components/useBox'

const W = 240, H = 336
describe('fitBlocks', () => {
  it('the blocks it lays out fit the area, at every window the game supports', () => {
    for (const [w, h] of [[272, 300], [365, 350], [578, 710], [199, 640], [436, 360], [956, 9999]] as const) {
      for (const [blocks, per] of [[6, 2], [5, 2]] as const) {
        const f = fitBlocks(w, h, blocks, per, { maxPerRow: 3 })
        const rows = Math.ceil(blocks / f.perRow)
        expect(f.perRow * (per * W * f.scale + 8) + (f.perRow - 1) * 8, `${w}x${h} width`).toBeLessThanOrEqual(w)
        if (f.scale > 0.18) expect(rows * (H * f.scale + 8) + (rows - 1) * 8, `${w}x${h} height`).toBeLessThanOrEqual(h + 0.001)
        expect(f.rowWidth).toBeLessThanOrEqual(w)
      }
    }
  })
  it('picks the row length that gives the largest faces, and keeps a row length it is told to', () => {
    expect(fitBlocks(436, 360, 5, 2, { maxPerRow: 3 }).perRow).toBe(2)
    expect(fitBlocks(199, 640, 6, 2, { maxPerRow: 3 }).perRow).toBe(1)
    const across = fitBlocks(956, 9999, 5, 2, { perRow: 5, max: 0.45 })
    expect(across.perRow).toBe(5)
    expect(across.scale).toBeGreaterThan(0.3)
  })
  it('never goes above the largest scale asked for', () => {
    expect(fitBlocks(4000, 4000, 5, 2, { max: 0.5 }).scale).toBe(0.5)
  })
})
