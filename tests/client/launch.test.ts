// Free placement seam: field x <-> engine position, landing preview and inbound markers.
import { describe, expect, it } from 'vitest'
import { advance, checkCommand, createMatch, query, tn } from '../../src/engine'
import type { Lane, Setup } from '../../src/engine'
import { db, starters, starterIds } from '../../src/client/data'
import { inboundOf, landing, launchBlock, launchCommand, launchRange } from '../../src/client/launchApi'

const setup: Setup = { seed: 5, env: 'orbit', decks: { A: starters[starterIds[0]!]!, B: starters[starterIds[1]!]! }, cards: db }
function ready() {
  let s = createMatch(setup)
  for (let i = 0; i < 150; i++) s = advance(s, []).state // let Supply build
  return s
}

describe('launchApi', () => {
  it('gives each lane a legal stretch in field x that matches the engine range', () => {
    const s = ready()
    for (const lane of [0, 1] as Lane[]) {
      const r = launchRange(s, 'A', lane)!
      expect(r.hi).toBeGreaterThan(r.lo)
      const e = query.launchRange(s, 'A', lane)
      expect([r.posAtLo, r.posAtHi].sort((a, b) => a - b)).toEqual([e.min, e.max])
    }
  })
  it('any point of the stretch makes a command the engine accepts, and points outside clamp to its ends', () => {
    const s = ready()
    const slot = s.sides.A.sorties.map((u) => u.slot).sort((a, b) => query.launchCost(s, 'A', a) - query.launchCost(s, 'A', b))[0]!
    const check = (c: Parameters<typeof checkCommand>[2]) => checkCommand(s, 'A', c)
    expect(launchBlock(s, 'A', slot, check)).toBeNull()
    const r = launchRange(s, 'A', 0)!
    for (const x of [r.lo, r.lo + (r.hi - r.lo) * 0.37, r.hi, -50, 500]) {
      const c = launchCommand(s, 'A', slot, 0, x, 0.4)!
      expect(checkCommand(s, 'A', c)).toBeNull()
      const l = landing(s, 'A', slot, 0, x, check)!
      expect(l.why).toBeNull()
      expect(l.x).toBeGreaterThanOrEqual(r.lo)
      expect(l.x).toBeLessThanOrEqual(r.hi)
      expect(l.eta).toBeGreaterThan(0)
    }
    // further forward flies longer, and the unit lands where the preview said
    const near = landing(s, 'A', slot, 1, r.lo, check)!, far = landing(s, 'A', slot, 1, r.hi, check)!
    expect(far.eta).toBeGreaterThan(near.eta)
    const out = advance(s, [{ ...launchCommand(s, 'A', slot, 1, r.hi)!, side: 'A' }])
    const ib = out.events.map((e) => inboundOf(out.state, e)).find((m) => m !== null)!
    expect(ib).toMatchObject({ side: 'A', lane: 1 })
    expect(ib.x).toBeCloseTo(far.x, 5)
    expect((ib.landsAtTick - out.state.tick) / tn(s, 'tick.hz')).toBeCloseTo(far.eta, 5)
  })
})
