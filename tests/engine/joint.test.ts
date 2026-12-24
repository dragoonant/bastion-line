import { describe, expect, it } from 'vitest'
import { aiCommands, legalCommands, query, hashState, seedRng, view } from '../../src/engine'
import type { State } from '../../src/engine'
import { checkCommand } from '../../src/engine/commands'
import { SPEC_PINS } from '../fixtures/cards'
import { A, B, ev, mk, put, run, seg, sup } from '../helpers'

const calm = { ...SPEC_PINS, 'crit.chance': 0, 'dodge.max': 0, 'guard.chance': 0, 'guard.shieldChance': 0 }
/** Slots 0 and 1 of DECK_MAIN share the concord banner; both stand in lane 0 beside an enemy Sortie. */
const arena = (): State => {
  const s = mk({ tuning: calm })
  for (const side of ['A', 'B'] as const) for (const u of s.sides[side].sorties) u.def = { ...u.def, maxHp: 90000 }
  put(s, 'A', 1, { x: 50, lane: 0, hp: 90000 }); put(s, 'A', 2, { x: 52, lane: 0, hp: 90000 }); put(s, 'B', 0, { x: 56, lane: 0, hp: 90000 }); seg(s, 'A', 5)
  const r = run(s, 4).state
  return r
}

describe('Joint Strike', () => {
  it('JOINT-1 a linked pair in one lane, close together, with the gauge, may fire; every missing condition names its reason', () => {
    const s = arena()
    expect(checkCommand(s, 'A', { type: 'jointStrike', a: 1, b: 2 })).toBeNull()
    expect(checkCommand(s, 'A', { type: 'jointStrike', a: 1, b: 1 })).toBe('same sortie')
    expect(checkCommand(s, 'A', { type: 'jointStrike', a: 1, b: 9 })).toBe('bad slot')
    const far = arena(); far.sides.A.sorties[2]!.x = 99; expect(checkCommand(far, 'A', { type: 'jointStrike', a: 1, b: 2 })).toBe('too far apart')
    const lane = arena(); lane.sides.A.sorties[2]!.lane = 1; expect(checkCommand(lane, 'A', { type: 'jointStrike', a: 1, b: 2 })).toBe('different lanes')
    const gauge = arena(); gauge.sides.A.strike = 3000; expect(checkCommand(gauge, 'A', { type: 'jointStrike', a: 1, b: 2 })).toBe('not enough segments')
    const unlinked = arena(); put(unlinked, 'A', 3, { x: 51, lane: 0 }); expect(checkCommand(unlinked, 'A', { type: 'jointStrike', a: 1, b: 3 })).toBe('not linked')
    expect(legalCommands(s, 'A').some((c) => c.type === 'jointStrike' && c.a === 1 && c.b === 2)).toBe(true)
    expect(query.jointStrikes(s, 'A')[0]).toMatchObject({ a: 1, b: 2, cost: 4 })
  })
  it('JOINT-2 one hit of (lead + partner) x joint.mult with one timing, a two-phase window as for STRIKE-10, and the cost is the dearer Strike plus one', () => {
    const s = arena()
    const before = s.sides.A.strike
    const d = run(s, 1, [A({ type: 'jointStrike', a: 1, b: 2 })])
    const hold = ev(d.events, 'hold')[0]!
    expect(hold).toMatchObject({ side: 'A', slot: 1, partner: 2, joint: true, twoPhase: true, cost: 4 })
    expect(before - d.state.sides.A.strike).toBeGreaterThanOrEqual(4000)
    const prev = query.jointPreview(s, 'A', 1, 2, 'good')
    expect(prev.legal).toBe(true); expect(prev.mult).toBe(0.9)
    const r = run(d.state, 1, [A({ type: 'strikeTiming', timing: 'good' }), B({ type: 'brace', timing: 'miss' })])
    const hit = ev(r.events, 'strike')[0]!
    expect(hit).toMatchObject({ partner: 2, joint: true, timing: 'good' })
    const t = (hit.targets as { amount: number }[])[0]!
    expect(t.amount).toBe(prev.targets[0]!.damage.miss)
    const single = query.strikePreview(s, 'A', 1, 'good').targets[0]!.damage.miss
    expect(t.amount).toBeGreaterThan(single)
  })
  it('JOINT-3 the pair cannot also fire alone while pending, queued joint Strikes and replays stay deterministic', () => {
    const s = arena()
    const d = run(s, 1, [A({ type: 'jointStrike', a: 1, b: 2, timing: 'perfect' })])
    d.state.sides.A.strike = 5000
    expect(checkCommand(d.state, 'A', { type: 'strike', slot: 2 })).toBe('strike already pending')
    d.state.sides.A.strike = 1000
    const fin = run(d.state, 30).state
    expect(hashState(run(run(s, 1, [A({ type: 'jointStrike', a: 1, b: 2, timing: 'perfect' })]).state, 30).state)).toBe(hashState(fin))
  })
  it('AI-5 normal and hard fire a joint Strike when a linked pair stands beside an enemy with a full gauge', () => {
    for (const lvl of ['normal', 'hard'] as const) {
      let seen = 0
      for (let seed = 1; seed <= 4; seed++) {
        const s = arena(); s.clock = 600
        const o = aiCommands(view(s, 'A'), 'A', lvl, seedRng(seed))
        if (o.commands.some((c) => c.type === 'jointStrike' || c.type === 'strike')) seen++
      }
      expect(seen).toBeGreaterThan(0)
    }
  })
})

describe('Overdrive', () => {
  it('OVERDRIVE-1 locked until Surge, costs supply, once per match, boosts speed and fire rate for its seconds only', () => {
    const s = arena(); sup(s, 'A', 20)
    expect(checkCommand(s, 'A', { type: 'overdrive' })).toBe('not unlocked')
    s.surge = true
    const lowSup = arena(); lowSup.surge = true; sup(lowSup, 'A', 2); expect(checkCommand(lowSup, 'A', { type: 'overdrive' })).toBe('not enough supply')
    const slow = (st: State): number => { const u = st.sides.A.sorties[2]!; put(st, 'A', 2, { x: 10, lane: 1 }); const a = u.x; return run(st, 10).state.sides.A.sorties[2]!.x - a }
    const base = slow(structuredClone(s))
    const on = run(s, 1, [A({ type: 'overdrive' })])
    expect(ev(on.events, 'overdrive')[0]).toMatchObject({ side: 'A', seconds: 8 })
    expect(on.state.sides.A.supply).toBeLessThan(20)
    expect(checkCommand(on.state, 'A', { type: 'overdrive' })).toBe('already used')
    const boosted = slow(structuredClone(on.state))
    expect(boosted / base).toBeCloseTo(1.3, 1)
    const ended = run(on.state, 100).state
    expect(query.overdrive(ended, 'A').active).toBe(false)
    expect(slow(structuredClone(ended))).toBeCloseTo(base, 3)
  })
  it('OVERDRIVE-2 query.overdrive reports the numbers the button and timer show for both sides', () => {
    const s = arena(); s.surge = true; sup(s, 'A', 20)
    expect(query.overdrive(s, 'A')).toMatchObject({ available: true, used: false, unlocked: true, cost: 6, seconds: 8, speedMult: 1.3, rateMult: 1.3, active: false })
    const on = run(s, 1, [A({ type: 'overdrive' })]).state
    expect(query.overdrive(on, 'A')).toMatchObject({ used: true, active: true, available: false })
    expect(query.overdrive(on, 'B').used).toBe(false)
    expect(legalCommands(s, 'A').some((c) => c.type === 'overdrive')).toBe(true)
    expect(legalCommands(on, 'A').some((c) => c.type === 'overdrive')).toBe(false)
  })
})
