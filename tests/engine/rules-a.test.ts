import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import Ajv from 'ajv'
import { describe, expect, it } from 'vitest'
import { advance, deckErrors, query, statScore, targetScore, budgetDeviation } from '../../src/engine'
import { dealDamage } from '../../src/engine/effects'
import { DECK_MAIN, FIXTURE_OPERATORS, FIXTURE_RIGS, FIXTURE_TACTICS, fixtureDb } from '../fixtures/cards'
import { A, B, ev, mk, put, run, sup } from '../helpers'

const root = join(__dirname, '..', '..')
const schema = (n: string): object => JSON.parse(readFileSync(join(root, `src/data/schema/${n}.schema.json`), 'utf8'))
const ajv = new Ajv({ allErrors: true, strict: false })

describe('clock and victory', () => {
  it('TIME-1 a match lasts 240 s: ends at tick 2400 and timeLeft counts down in whole seconds', () => {
    const s = mk()
    expect(query.timeLeft(s)).toBe(240)
    const mid = run(s, 2399).state
    expect(mid.ended).toBeNull()
    expect(query.timeLeft(mid)).toBe(1)
    const end = run(mid, 1).state
    expect(end.ended).not.toBeNull()
    expect(end.tick).toBe(2400)
    expect(query.timeLeft(end)).toBe(0)
  })
  it('TIME-2 Surge begins at 60 s left, at 50% Carrier hull, or when a side has lost both Bastions', () => {
    expect(run(mk(), 1800).state.surge).toBe(false)
    const t = run(mk(), 1801)
    expect(t.state.surge).toBe(true)
    expect(ev(t.events, 'surge')).toHaveLength(1)
    const c = mk(); c.sides.B.carrier.hp = 3000
    expect(run(c, 1).state.surge).toBe(true)
    const b = mk(); for (const x of b.sides.A.bastions) { x.fallen = true; x.hp = 0 }
    expect(run(b, 1).state.surge).toBe(true)
    const none = mk(); none.sides.A.bastions[0].fallen = true; none.sides.A.bastions[0].hp = 0
    expect(run(none, 1).state.surge).toBe(false)
  })
  it('WIN-1 a side wins at once when the enemy Carrier hull reaches 0', () => {
    const s = mk()
    s.sides.B.bastions[0].fallen = true; s.sides.B.bastions[0].hp = 0; s.sides.B.carrier.hp = 20
    put(s, 'A', 2, { x: 90, lane: 0 })
    const r = run(s, 5)
    expect(r.state.ended).toMatchObject({ winner: 'A', reason: 'carrier' })
    expect(ev(r.events, 'end')).toHaveLength(1)
  })
  it('WIN-2 at time-up the higher gauge wins; equal gauges draw', () => {
    const s = mk(); s.tick = 2399; s.sides.B.bastions[1].hp = 1000
    const r = run(s, 1)
    expect(r.state.ended).toMatchObject({ winner: 'A', reason: 'gauge' })
    expect(r.state.ended!.gauges.B).toBeLessThan(r.state.ended!.gauges.A)
    expect(query.gauge(r.state, 'A')).toBe(100)
    const eq = mk(); eq.tick = 2399
    expect(run(eq, 1).state.ended).toMatchObject({ winner: 'draw' })
  })
  it('WIN-3 both Carriers reaching 0 in the same tick is a draw', () => {
    const s = mk(); s.sides.A.carrier.hp = 0; s.sides.B.carrier.hp = 0
    expect(run(s, 1).state.ended).toMatchObject({ winner: 'draw', reason: 'draw' })
  })
  it('WIN-4 after the match ends advance returns the same state and no events', () => {
    const e = run(mk(), 2400).state
    const r = advance(e, [A({ type: 'launch', slot: 0, lane: 0 })])
    expect(r.state).toBe(e)
    expect(r.events).toEqual([])
  })
})

describe('battlefield', () => {
  it('FIELD-1 two lanes from x = 0 to 100; side B moves toward decreasing x', () => {
    const s = mk(); sup(s, 'B', 30)
    const r = run(s, 30, [B({ type: 'launch', slot: 2, lane: 1 })])
    const u = r.state.sides.B.sorties[2]!
    expect(u.lane).toBe(1)
    expect(u.x).toBeLessThan(94)
    expect(u.x).toBeGreaterThan(0)
  })
  it('FIELD-2 each side has a Bastion per lane at x = 22 / 78 with 3000 hull', () => {
    const s = mk()
    expect(s.sides.A.bastions.map((b) => b.hp)).toEqual([3000, 3000])
    const u = put(s, 'A', 1, { x: 40, lane: 0 })
    expect(run(s, 120).state.sides.A.sorties[1]!.x).toBeCloseTo(78 - 20, 1)
    expect(u.x).toBe(40)
    expect(run(s, 1).state.sides.A.bastions[0].hp).toBe(3000)
  })
  it('FIELD-3 each side has one Carrier at its own end with 6000 hull, reachable once a Bastion has fallen', () => {
    const s = mk(); s.sides.B.bastions[0].fallen = true; s.sides.B.bastions[0].hp = 0
    put(s, 'A', 2, { x: 70, lane: 0 })
    const r = run(s, 120).state
    expect(r.sides.A.sorties[2]!.x).toBeCloseTo(100 - 11, 1)
    expect(r.sides.B.carrier.hp).toBeLessThan(6000)
    expect(mk().sides.A.carrier.max).toBe(6000)
  })
  it('FIELD-4 a Carrier cannot be damaged while both Bastions stand; a fallen Bastion never returns', () => {
    const s = mk(); const ev0: never[] = []
    expect(dealDamage(s, ev0, { kind: 'carrier', side: 'B' }, 500, null)).toBe(0)
    s.sides.B.bastions[1].fallen = true; s.sides.B.bastions[1].hp = 0
    expect(dealDamage(s, ev0, { kind: 'carrier', side: 'B' }, 500, null)).toBe(500)
    const r = run(s, 50, [B({ type: 'launch', slot: 3, lane: 1 })])
    expect(r.state.sides.B.bastions[1].fallen).toBe(true)
    // a Hunter in a lane with a standing Bastion attacks the Bastion, never the Carrier
    const t = mk(); put(t, 'A', 3, { x: 80, lane: 0 })
    const r2 = run(t, 40)
    expect(r2.state.sides.B.carrier.hp).toBe(6000)
    expect(r2.state.sides.B.bastions[0].hp).toBeLessThan(3000)
  })
  it('FIELD-5 Sorties launch at x = 6 from their own end in the lane chosen', () => {
    const s = mk(); sup(s, 'B', 30)
    const r = advance(advance(s, [A({ type: 'launch', slot: 0, lane: 1 }), B({ type: 'launch', slot: 0, lane: 0 })]).state, []).state
    expect(r.sides.A.sorties[0]).toMatchObject({ lane: 1, status: 'field' })
    expect(r.sides.B.sorties[0]!.lane).toBe(0)
    const l = advance(s, [A({ type: 'launch', slot: 1, lane: 0 }), B({ type: 'launch', slot: 1, lane: 0 })]).state
    expect(l.sides.A.sorties[1]!.x).toBeCloseTo(6, 0)
    expect(l.sides.B.sorties[1]!.x).toBeCloseTo(94, 0)
  })
  it('FIELD-6 the environment only matters through aptitude', () => {
    const g = query.sortieStats(mk({ env: 'ground' }), 'A', 3), o = query.sortieStats(mk({ env: 'orbit' }), 'A', 3)
    expect(g.aptitude).toBe('S'); expect(o.aptitude).toBe('B')
    expect(g.aptMult).toBeGreaterThan(o.aptMult)
    expect({ ...g, aptitude: 0, aptMult: 0 }).toEqual({ ...o, aptitude: 0, aptMult: 0 })
  })
  it('FIELD-7 Bastions fire 45 dps within 14 and Carriers 90 dps per lane within 18, never crit, ignoring class and aptitude', () => {
    const s = mk(); put(s, 'B', 3, { x: 34, lane: 0 }); put(s, 'B', 2, { x: 38, lane: 1 })
    const r = run(s, 1)
    const hits = ev(r.events, 'hit').filter((e) => (e.source as { slot: number }).slot === -1)
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ amount: 45, crit: false, roll: null })
    const c = mk(); c.sides.A.bastions[0].fallen = true; c.sides.A.bastions[0].hp = 0
    put(c, 'B', 2, { x: 15, lane: 0 }); put(c, 'B', 1, { x: 15, lane: 1 }); put(c, 'B', 3, { x: 19, lane: 0 })
    const h2 = ev(run(c, 1).events, 'hit').filter((e) => (e.source as { slot: number }).slot === -1)
    expect(h2.map((h) => h.amount).sort((a, b) => (a as number) - (b as number))).toEqual([45, 90, 90])
  })
})

describe('supply', () => {
  it('SUP-1 starts at 15 and holds at most 30', () => {
    const s = mk(); expect(s.sides.A.supply).toBe(15)
    s.sides.A.supply = 30
    expect(run(s, 100).state.sides.A.supply).toBe(30)
  })
  it('SUP-2 grows by 1 every 4 s, every 2 s during Surge', () => {
    expect(run(mk(), 39).state.sides.A.supply).toBe(15)
    expect(run(mk(), 40).state.sides.A.supply).toBe(16)
    const s = mk(); s.surge = true
    expect(run(s, 20).state.sides.A.supply).toBe(16)
    expect(run(s, 40).state.sides.A.supply).toBe(17)
  })
  it('SUP-3 the first launch within 5 s refunds 2 Supply; later or second launches do not', () => {
    const s = mk()
    const r = run(s, 1, [A({ type: 'launch', slot: 0, lane: 0 }), A({ type: 'launch', slot: 1, lane: 0 })])
    expect(r.state.sides.A.supply).toBe(15 - 4 - 4 + 2)
    const late = mk(); late.tick = 60
    expect(run(late, 1, [A({ type: 'launch', slot: 0, lane: 0 })]).state.sides.A.supply).toBe(11)
  })
  it('SUP-4 launching, abilities and relocating cost Supply and an unaffordable command is rejected', () => {
    const s = mk(); sup(s, 'A', 3)
    expect(ev(run(s, 1, [A({ type: 'launch', slot: 0, lane: 0 })]).events, 'rejected')[0]).toMatchObject({ reason: 'not enough supply' })
    const a = mk(); put(a, 'A', 0, { x: 27, lane: 0 }); sup(a, 'A', 10)
    const r = run(a, 1, [A({ type: 'ability', slot: 0 })])
    expect(r.state.sides.A.supply).toBe(8)
    const w = run(r.state, 1, [A({ type: 'relocate', slot: 0 })])
    expect(w.state.sides.A.supply).toBe(6)
    sup(a, 'A', 1)
    expect(ev(run(a, 1, [A({ type: 'relocate', slot: 0 })]).events, 'rejected')).toHaveLength(1)
  })
})

describe('decks and cards', () => {
  const pairs = DECK_MAIN.sorties
  it('DECK-1 a deck is exactly 5 Sorties plus 1 or 2 Tactics', () => {
    expect(deckErrors(fixtureDb, DECK_MAIN)).toEqual([])
    expect(deckErrors(fixtureDb, { sorties: pairs.slice(0, 4), tactics: ['FT1'] }).length).toBeGreaterThan(0)
    expect(deckErrors(fixtureDb, { sorties: pairs, tactics: [] }).length).toBeGreaterThan(0)
    expect(deckErrors(fixtureDb, { sorties: pairs, tactics: ['FT1', 'FT2', 'FT3'] }).length).toBeGreaterThan(0)
    expect(deckErrors(fixtureDb, { sorties: pairs, tactics: ['FT1'] })).toEqual([])
  })
  it('DECK-2 no repeated Operator character, Rig card id or Tactic', () => {
    const dupOp = { sorties: [pairs[0]!, pairs[1]!, pairs[2]!, pairs[3]!, { rig: 'FR5', operator: 'FO7' }], tactics: ['FT1'] }
    expect(deckErrors(fixtureDb, dupOp).join()).toMatch(/DECK-2/)
    const dupRig = { sorties: [pairs[0]!, pairs[1]!, pairs[2]!, pairs[3]!, { rig: 'FR1', operator: 'FO8' }], tactics: ['FT1'] }
    expect(deckErrors(fixtureDb, dupRig).join()).toMatch(/rig FR1 twice/)
    expect(deckErrors(fixtureDb, { sorties: pairs, tactics: ['FT1', 'FT1'] }).join()).toMatch(/tactic FT1 twice/)
  })
  it('DECK-3 there is no deck cost limit', () => {
    const dear = { sorties: [['FR2', 'FO3'], ['FR5', 'FO9'], ['FR8', 'FO8'], ['FR4', 'FO6'], ['FR1', 'FO5']].map(([rig, operator]) => ({ rig: rig!, operator: operator! })), tactics: ['FT1'] }
    expect(deckErrors(fixtureDb, dear)).toEqual([])
  })
  it('CARD-1 a Rig card has the specified fields (schema)', () => {
    const v = ajv.compile(schema('rig'))
    for (const r of FIXTURE_RIGS) expect(v(r), JSON.stringify(v.errors)).toBe(true)
    expect(v({ ...FIXTURE_RIGS[0]!, class: 'tank' })).toBe(false)
    const { ability: _a, ...noAbility } = FIXTURE_RIGS[0]!
    expect(v(noAbility)).toBe(false)
  })
  it('CARD-2 an Operator card has the specified fields (schema)', () => {
    const v = ajv.compile(schema('operator'))
    for (const o of FIXTURE_OPERATORS) expect(v(o), JSON.stringify(v.errors)).toBe(true)
    expect(v({ ...FIXTURE_OPERATORS[0]!, doctrine: 'sniper' })).toBe(false)
    expect(v({ ...FIXTURE_OPERATORS[0]!, cost: 7 })).toBe(false)
  })
  it('CARD-3 a Tactic card has effects and a target (schema)', () => {
    const v = ajv.compile(schema('tactic'))
    for (const t of FIXTURE_TACTICS) expect(v(t), JSON.stringify(v.errors)).toBe(true)
    expect(v({ ...FIXTURE_TACTICS[0]!, target: 'everywhere' })).toBe(false)
    expect(v({ ...FIXTURE_TACTICS[0]!, effects: [{ type: 'explode' }] })).toBe(false)
  })
  it('CARD-4 rarer cards have higher stat budgets, checked within the tolerance', () => {
    const b = JSON.parse(readFileSync(join(root, 'src/data/budget.json'), 'utf8'))
    const order = ['line', 'veteran', 'elite', 'ace', 'legend'] as const
    for (let i = 1; i < order.length; i++) expect(targetScore('rig', 3, order[i]!, b)).toBeGreaterThan(targetScore('rig', 3, order[i - 1]!, b))
    const r = { ...FIXTURE_RIGS[0]!, rarity: 'line' as const, cost: 3, hp: 900, melee: 55, ranged: 60, speed: 70 }
    expect(statScore(r)).toBeCloseTo(r.hp * 0.1 + r.melee + r.ranged + r.speed * 0.5)
    expect(Math.abs(budgetDeviation(r, 'rig'))).toBeLessThan(0.06)
    expect(Math.abs(budgetDeviation({ ...r, melee: r.melee + 100 }, 'rig'))).toBeGreaterThan(0.06)
  })
})
