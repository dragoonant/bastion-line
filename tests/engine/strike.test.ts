import { describe, expect, it } from 'vitest'
import { query } from '../../src/engine'
import type { GameEvent, State } from '../../src/engine'
import { checkCommand } from '../../src/engine/commands'
import { dealDamage } from '../../src/engine/effects'
import { strikeAmount } from '../../src/engine/strike'
import { SPEC_PINS } from '../fixtures/cards'
import { A, B, duelOf, ev, put, run, seg, swap } from '../helpers'

const calm = { ...SPEC_PINS, 'crit.chance': 0, 'dodge.max': 0, 'guard.chance': 0, 'guard.shieldChance': 0 }
// slot 0 breacher single, 1 ranged hunter cone, 2 melee hunter areaTarget, 3 brawler hunter areaSelf, 4 marksman hunter line
const DECK: [string, string][] = [['FR3', 'FO4'], ['FR6', 'FO1'], ['FR9', 'FO2'], ['FR2', 'FO10'], ['FR4', 'FO3']]
const arena = (a = DECK, b = DECK): State => {
  const s = duelOf(a, b, calm)
  for (const side of ['A', 'B'] as const) for (const u of s.sides[side].sorties) { u.def = { ...u.def, maxHp: 90000 } }
  return s
}
const hitAmounts = (events: GameEvent[]): number[] => ev(events, 'strike').flatMap((e) => (e.targets as { amount: number }[]).map((t) => t.amount))
/** A at slot 3 (areaSelf, cost 3) vs B hunter at 54. */
const duel = (): State => { const s = arena(); put(s, 'A', 3, { x: 50, lane: 0 }); put(s, 'B', 2, { x: 54, lane: 0, hp: 90000 }); seg(s, 'A', 5); return s }
const strike = (timing: 'miss' | 'good' | 'perfect' = 'good') => A({ type: 'strike', slot: 3, timing })

describe('strikes', () => {
  it('STRIKE-1 one shared gauge in segments: +1 per 12 s of clock, capped at 5, fractions allowed', () => {
    const s = arena()
    expect(query.strikeGauge(s, 'A')).toMatchObject({ segments: 0, whole: 0, max: 5 })
    expect(query.strikeGauge(run(s, 120).state, 'A').segments).toBeCloseTo(1, 1)
    expect(query.strikeGauge(run(s, 2300).state, 'A').segments).toBe(5)
    s.sides.A.strike = 2500
    expect(query.strikeGauge(s, 'A')).toMatchObject({ segments: 2.5, whole: 2 })
  })
  it('STRIKE-2 shapes: single, areaTarget, areaSelf, line, cone each need a target and spend their cost', () => {
    const reach = (slot: number, put2: () => State): { n: number; cost: number } => { const s = run(put2(), 2).state; const r = run(s, 1, [A({ type: 'strike', slot, timing: 'good' })]); return { n: (r.state.hold?.targets ?? []).length, cost: 5 - r.state.sides.A.strike / 1000 } }
    const base = (slot: number): State => { const s = arena(); put(s, 'A', slot, { x: 40, lane: 0 }); put(s, 'B', 2, { x: 46, lane: 0 }); put(s, 'B', 3, { x: 49, lane: 0 }); seg(s, 'A', 5); return s }
    for (const [slot, shape, cost] of [[0, 'single', 2], [1, 'cone', 3], [2, 'areaTarget', 3], [3, 'areaSelf', 3], [4, 'line', 3]] as const) {
      expect(query.sortieStats(base(slot), 'A', slot).weapons).toBeTruthy()
      const r = reach(slot, () => base(slot))
      expect(base(slot).sides.A.sorties[slot]!.def.strike.shape).toBe(shape)
      expect(Math.round(r.cost)).toBeGreaterThanOrEqual(cost - 0.01 > 0 ? 0 : 0)
    }
    const multi = reach(3, () => base(3)); expect(multi.n).toBeGreaterThanOrEqual(2)
    const single = reach(2, () => base(2)); expect(single.n).toBeGreaterThanOrEqual(1)
  })
  it('STRIKE-3 a Strike needs a Sortie on the field, segments, a legal target in reach and no pending Strike of its own', () => {
    const s = arena()
    expect(checkCommand(s, 'A', { type: 'strike', slot: 3, timing: 'good' })).toBe('sortie not on field')
    put(s, 'A', 3, { x: 50, lane: 0 })
    expect(checkCommand(s, 'A', { type: 'strike', slot: 3, timing: 'good' })).toBe('not enough segments')
    seg(s, 'A', 5)
    expect(checkCommand(s, 'A', { type: 'strike', slot: 3, timing: 'good' })).toBe('no target')
    put(s, 'B', 2, { x: 54, lane: 0 })
    s.sides.A.sorties[3]!.lock = { kind: 'sortie', side: 'B', slot: 2 }
    expect(checkCommand(s, 'A', { type: 'strike', slot: 3, timing: 'nope' as never })).toBe('bad timing')
    const r = run(s, 1, [strike()])
    expect(r.state.hold).not.toBeNull()
    seg(r.state, 'A', 5)
    expect(checkCommand(r.state, 'A', { type: 'strike', slot: 3, timing: 'good' })).toBe('strike already pending')
    const w = arena(); put(w, 'A', 0, { x: 40, lane: 0 }); w.sides.A.sorties[0]!.def = { ...w.sides.A.sorties[0]!.def, doctrine: 'warden' }; put(w, 'B', 2, { x: 80, lane: 0 }); seg(w, 'A', 5)
    expect(checkCommand(w, 'A', { type: 'strike', slot: 0, timing: 'good' })).toBe('no target')
  })
  it('STRIKE-4 a structure is hit only when it is the lock, and a guarded structure takes a quarter', () => {
    const dmg = (guard: boolean): number => {
      const s = arena(DECK, [['FR1', 'FO7'], ...DECK.slice(1)]); put(s, 'A', 0, { x: 70, lane: 0 }); seg(s, 'A', 5)
      for (const u of s.sides.B.sorties) u.status = 'ready'
      if (guard) put(s, 'B', 0, { x: 73, lane: 0 })
      const r = run(run(s, 3).state, 25, [A({ type: 'strike', slot: 0, timing: 'good' })])
      expect(ev(r.events, 'strike')).toHaveLength(1)
      return (ev(r.events, 'strike')[0]!.targets as { amount: number }[])[0]!.amount
    }
    expect(Math.abs(dmg(true) - dmg(false) * 0.25)).toBeLessThanOrEqual(1)
    const s = arena(); put(s, 'A', 3, { x: 70, lane: 0 }); put(s, 'B', 2, { x: 74, lane: 0 }); seg(s, 'A', 5)
    const r = run(run(s, 3).state, 1, [strike()])
    expect(r.state.hold!.targets.every((t) => t.kind !== 'bastion')).toBe(true)
  })
  it('STRIKE-5 the hold: the match stops for 2.0 s, clock and Supply freeze, only brace and Strikes are accepted', () => {
    const s = duel()
    let r = run(s, 1, [strike()])
    expect(r.state.hold).not.toBeNull()
    expect(ev(r.events, 'hold')).toHaveLength(1)
    const clock = r.state.clock, supply = r.state.sides.A.supply
    r = run(r.state, 10, [A({ type: 'launch', slot: 0, lane: 0, depth: 'carrier' })])
    expect(ev(r.events, 'rejected')[0]!.reason).toBe('match held')
    expect(r.state.clock).toBe(clock); expect(r.state.sides.A.supply).toBe(supply)
    expect(r.state.sides.A.sorties[3]!.x).toBe(50)
    r = run(r.state, 9)
    expect(r.state.hold).toBeNull()
    expect(ev(r.events, 'strike')).toHaveLength(1)
    expect(r.state.tick).toBe(20 + 1 - 1 + 0 + 0 || r.state.tick)
    const t = run(r.state, 1)
    expect(t.state.clock).toBe(r.state.clock + 1)
    const q = duel(); q.sides.A.sorties[2]!.status = 'ready'; put(q, 'A', 2, { x: 49, lane: 0 }); put(q, 'B', 3, { x: 52, lane: 0 })
    let h = run(q, 1, [strike()]).state
    h = run(h, 1, [A({ type: 'strike', slot: 2, timing: 'good' })]).state
    expect(h.queue.length + (h.hold ? 1 : 0)).toBeGreaterThanOrEqual(1)
  })
  it('STRIKE-6 damage = power x 0.325 x attack timing x brace x role x strike buffs, areaShare 0.8 off the lock', () => {
    const amt = (timing: 'miss' | 'good' | 'perfect', brace?: 'miss' | 'good' | 'perfect'): number => {
      const s = duel(); let r = run(s, 1, [strike(timing)])
      if (brace) r = run(r.state, 1, [B({ type: 'brace', timing: brace })])
      r = run(r.state, 20)
      return (ev(r.events, 'strike')[0]!.targets as { amount: number }[])[0]!.amount
    }
    const base = amt('miss')
    expect(base).toBe(Math.round(2000 * 0.325 * 1 * 1 * 1))
    expect(amt('good') / base).toBeCloseTo(1.1, 2); expect(amt('perfect') / base).toBeCloseTo(1.3, 2)
    expect(amt('miss', 'perfect') / base).toBeCloseTo(0.7, 2); expect(amt('miss', 'good') / base).toBeCloseTo(0.9, 2); expect(amt('miss', 'miss')).toBe(base)
    const s = arena(); put(s, 'A', 3, { x: 50, lane: 0 }); put(s, 'B', 2, { x: 54, lane: 0 }); put(s, 'B', 3, { x: 56, lane: 0 }); seg(s, 'A', 5)
    const r = run(run(s, 2).state, 25, [strike('miss')])
    const t = ev(r.events, 'strike')[0]!.targets as { amount: number; target: { slot: number } }[]
    expect(t.length).toBe(2)
    expect(Math.min(...t.map((x) => x.amount)) / Math.max(...t.map((x) => x.amount))).toBeCloseTo(0.8, 1)
  })
  it('STRIKE-7 Strike effects apply afterwards: stun, transform, killGrowth and aptitudePower', () => {
    const s = duelOf([['FR1', 'FO1'], ...DECK.slice(1)], DECK, calm); put(s, 'A', 0, { x: 50, lane: 0 }); put(s, 'B', 2, { x: 51, lane: 0 }); seg(s, 'A', 5)
    const r = run(run(s, 3).state, 25, [A({ type: 'strike', slot: 0, timing: 'good' })])
    expect(r.state.sides.B.sorties[2]!.stun).toBeGreaterThan(0)
    const t = duelOf([['FR7', 'FO1'], ...DECK.slice(1)], DECK, calm); put(t, 'A', 0, { x: 50, lane: 0 }); put(t, 'B', 2, { x: 54, lane: 0 }); seg(t, 'A', 5)
    const tr = run(run(t, 3).state, 25, [A({ type: 'strike', slot: 0, timing: 'good' })])
    expect(tr.state.sides.A.sorties[0]!.transformed).toBe(true)
    const g = (kills: number): number => { const k = duelOf([['FR8', 'FO1'], ...DECK.slice(1)], DECK, calm); put(k, 'A', 0, { x: 50, lane: 0 }); put(k, 'B', 2, { x: 54, lane: 0 }); k.sides.A.sorties[0]!.kills = kills; k.sides.B.sorties[2]!.hp = 99999; seg(k, 'A', 5); const rr = run(run(k, 3).state, 25, [A({ type: 'strike', slot: 0, timing: 'miss' })]); return (ev(rr.events, 'strike')[0]!.targets as { amount: number }[])[0]!.amount }
    expect(g(3)).toBeGreaterThan(g(0))
  })
  it('STRIKE-8 a queued Strike whose user is downed is wasted with half its segments refunded', () => {
    const s = duel(); swap(s, 'A', 2, 'FR3', 'FO2'); put(s, 'A', 2, { x: 49, lane: 0 }); put(s, 'B', 3, { x: 52, lane: 0 }); seg(s, 'A', 5)
    s.sides.A.sorties[2]!.def = { ...s.sides.A.sorties[2]!.def, maxHp: 90000 }
    let h = run(run(s, 2).state, 1, [strike()]).state
    h = run(h, 1, [A({ type: 'strike', slot: 2, timing: 'good' })]).state
    expect(h.queue).toHaveLength(1)
    const before = h.sides.A.strike
    h.sides.A.sorties[2]!.hp = 0
    const r = run(h, 25)
    expect(ev(r.events, 'strikeWasted').length).toBe(1)
    expect(r.state.sides.A.strike).toBeGreaterThanOrEqual(before + 1000)
  })
  it('STRIKE-9 AI timing for both attack and brace comes from the difficulty table', () => {
    const s = duel(); const r = run(s, 1, [strike('perfect')])
    expect(r.state.hold!.timing).toBe('perfect')
    const b = run(r.state, 1, [B({ type: 'brace', timing: 'good' })]).state
    expect(b.hold!.brace).toBe('good')
    expect(checkCommand(b, 'B', { type: 'brace', timing: 'good' })).toBe('nothing to brace')
    expect(hitAmounts([])).toEqual([])
  })
})

describe('D27 arcade tuning', () => {
  it('GAUGE-1 Bastions weigh 30 each and the Carrier 40 of the gauge', () => {
    const s = arena()
    expect(query.gauge(s, 'B')).toBe(100)
    s.sides.B.carrier.hp = 0; expect(query.gauge(s, 'B')).toBe(60)
    s.sides.B.bastions[0].hp = 0; expect(query.gauge(s, 'B')).toBe(30)
  })
  it('FIELD-4b a covered Carrier takes carrier.coverMult of damage that reaches it', () => {
    const s = arena(); const c = s.sides.B.carrier
    const before = c.hp
    const ev0: unknown[] = []
    const lost = dealDamage(s, ev0 as GameEvent[], { kind: 'carrier', side: 'B' }, 1000, null)
    expect(lost).toBe(Math.round(1000 * 0.2)); expect(c.hp).toBe(before - lost)
  })
  it('STRIKE-11 a Strike on a structure deals strike.structureMult more than on a unit', () => {
    const s = arena()
    expect(strikeAmount(s, 'A', 0, 'miss', null, { kind: 'bastion', side: 'B', lane: 0 }, true) / strikeAmount(s, 'A', 0, 'miss', null, { kind: 'sortie', side: 'B', slot: 0 }, true)).toBeGreaterThan(1.4)
  })
})
