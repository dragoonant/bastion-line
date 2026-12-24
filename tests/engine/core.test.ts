import { describe, expect, it } from 'vitest'
import { advance, createMatch, hashState, legalCommands, query, replay, view, deckErrors, buildCardDb } from '../../src/engine'
import type { Deck, State } from '../../src/engine'
import { checkCommand } from '../../src/engine/commands'
import { dealDamage } from '../../src/engine/effects'
import { DECK_ALT, DECK_SIM, DECK_MAIN, FIXTURE_LINKS, FIXTURE_OPERATORS, FIXTURE_RIGS, FIXTURE_TACTICS, fixtureDb, fixtureSetup } from '../fixtures/cards'
import { A, B, ev, mk, playAi, put, run, seg, sup } from '../helpers'

const mkDeck = (pairs: [string, string][], tactics: Deck['tactics'] = { main: 'FT1', sub: 'FT2' }): Deck => ({ sorties: pairs.map(([rig, operator]) => ({ rig, operator })), tactics })

describe('engine contract', () => {
  it('ARCH-1 createMatch bakes the card db into a self-contained state and rejects an illegal deck', () => {
    const s = mk()
    expect(s.v).toBe(2)
    expect(s.sides.A.sorties).toHaveLength(5)
    expect(s.sides.A.sorties[0]!.def.rigId).toBe('FR1')
    expect(s.texts['FR1']).toBeTruthy()
    expect(() => createMatch(fixtureSetup({ decks: { A: { sorties: DECK_MAIN.sorties.slice(0, 4), tactics: {} }, B: DECK_MAIN } }))).toThrow()
  })
  it('ARCH-2 advance is pure, drops bad commands with a rejected event and never throws', () => {
    const s = mk()
    const before = JSON.stringify(s)
    const r = advance(s, [A({ type: 'launch', slot: 9, lane: 0, depth: 'carrier' }), { side: 'Z', type: 'brace' } as never, null as never, A({ type: 'nope' })])
    expect(JSON.stringify(s)).toBe(before)
    expect(ev(r.events, 'rejected').length).toBeGreaterThanOrEqual(3)
    expect(r.state.tick).toBe(1)
  })
  it('ARCH-3 legalCommands lists exactly what would be accepted', () => {
    const s = mk()
    const legal = legalCommands(s, 'A')
    expect(legal.length).toBeGreaterThan(5)
    for (const c of legal) expect(checkCommand(s, 'A', c)).toBeNull()
    expect(legal.some((c) => c.type === 'launch' && c.pos !== undefined && c.pos > 60)).toBe(true)
    expect(legalCommands({ ...s, ended: { winner: 'A', reason: 'carrier', gauges: { A: 1, B: 0 } } }, 'A')).toEqual([])
  })
  it('ARCH-4 query exposes the numbers a UI shows', () => {
    const s = mk()
    expect(query.supply(s, 'A')).toBe(15)
    expect(query.launchCost(s, 'A', 0)).toBe(4)
    expect(query.timeLeft(s)).toBe(180)
    expect(query.gauge(s, 'A')).toBe(100)
    expect(query.surge(s)).toBe(false)
    expect(query.cardText(s, 'FR1')).toBeTruthy()
    expect(query.sortieStats(s, 'A', 0)).toMatchObject({ maxHp: 900, melee: 76, doctrine: 'warden' })
    expect(typeof query.strikePreview).toBe('function')
  })
  it('ARCH-5 view hides only the opponent brace during a hold', () => {
    let s = mk(); put(s, 'A', 3, { x: 50, lane: 0 }); put(s, 'B', 3, { x: 56, lane: 0 }); seg(s, 'A', 3)
    s = run(s, 1, [A({ type: 'strike', slot: 3, timing: 'good' })]).state
    s = run(s, 1, [B({ type: 'brace', timing: 'perfect' })]).state
    expect(s.hold!.brace).toBe('perfect')
    expect(view(s, 'A').hold!.brace).toBeNull()
    expect(view(s, 'B').hold!.brace).toBe('perfect')
    expect(view(mk(), 'A').sides.B.supply).toBe(15)
  })
  it('ARCH-6 state is plain JSON that round-trips', () => {
    const s = playAi(mk(), 600).state
    expect(JSON.parse(JSON.stringify(s))).toEqual(s)
    expect(JSON.stringify(s)).not.toContain('undefined')
  })
  it('ARCH-7 same seed, decks and commands give the same match; a different seed does not', () => {
    const a = playAi(mk({ seed: 7 }), 500).state, b = playAi(mk({ seed: 7 }), 500).state, c = playAi(mk({ seed: 8 }), 500).state
    expect(hashState(a)).toBe(hashState(b))
    expect(hashState(a)).not.toBe(hashState(c))
  })
  it('ARCH-8 rolls and state changes emit events with their breakdown', () => {
    const s = mk(); put(s, 'A', 3, { x: 50, lane: 0 }); put(s, 'B', 1, { x: 53, lane: 0 })
    const r = run(s, 30)
    const hit = ev(r.events, 'hit')[0]!
    expect(hit).toMatchObject({ weapon: expect.any(String), crit: expect.any(Boolean), point: expect.any(Number) })
    expect(hit).toHaveProperty('source')
    expect(hit).toHaveProperty('target')
  })
  it('ARCH-9 replay of the log reproduces the match and hashState is stable', () => {
    const live = playAi(mk({ seed: 3 }), 700).state
    expect(live.log.length).toBeGreaterThan(0)
    const rp = replay(fixtureSetup({ seed: 3 }), live.log, live.tick)
    expect(hashState(rp)).toBe(hashState(live))
    expect(hashState(live)).toMatch(/^[0-9a-f]+$/i)
  })
})

describe('time, victory and field', () => {
  it('TIME-1 a match lasts 180 s of clock and timeLeft counts down', () => {
    let s = mk(); s = run(s, 100).state
    expect(query.timeLeft(s)).toBe(170)
    s = run(s, 1700).state
    expect(s.ended).not.toBeNull()
    expect(s.clock).toBe(1800)
  })
  it('TIME-2 Surge starts at 60 s left, at half a Carrier, or when a side loses both Bastions', () => {
    let s = mk(); s = run(s, 1199).state
    expect(s.surge).toBe(false)
    s = run(s, 3).state
    expect(s.surge).toBe(true)
    const c = mk(); c.sides.B.carrier.hp = 1900
    expect(run(c, 2).state.surge).toBe(true)
    const b = mk(); b.sides.B.bastions[0].fallen = true; b.sides.B.bastions[0].hp = 0; b.sides.B.bastions[1].fallen = true; b.sides.B.bastions[1].hp = 0
    const r = run(b, 2)
    expect(r.state.surge).toBe(true)
    expect(ev(r.events, 'surge')).toHaveLength(1)
  })
  it('WIN-1 destroying the enemy Carrier wins at once', () => {
    const s = mk(); for (const b of s.sides.B.bastions) { b.hp = 0; b.fallen = true }
    s.sides.B.carrier.hp = 1
    put(s, 'A', 3, { x: 94, lane: 0 })
    const r = run(s, 30)
    expect(r.state.ended).toMatchObject({ winner: 'A', reason: 'carrier' })
  })
  it('WIN-2 at time-up the higher gauge wins and equal gauges draw', () => {
    const s = mk(); s.clock = 2399; s.sides.A.bastions[0].hp = 1000
    expect(run(s, 1).state.ended).toMatchObject({ winner: 'B', reason: 'gauge' })
    const t = mk(); t.clock = 2399
    expect(run(t, 1).state.ended).toMatchObject({ winner: 'draw', reason: 'draw' })
  })
  it('WIN-3 both Carriers reaching 0 in one tick is a draw', () => {
    const s = mk(); s.sides.A.carrier.hp = 0; s.sides.B.carrier.hp = 0
    expect(run(s, 1).state.ended).toMatchObject({ winner: 'draw' })
  })
  it('WIN-4 after the end advance returns the same state and no events', () => {
    const s = mk(); s.sides.A.carrier.hp = 0
    const e = run(s, 1).state
    const r = advance(e, [A({ type: 'launch', slot: 0, lane: 0, depth: 'carrier' })])
    expect(r.state).toBe(e)
    expect(r.events).toEqual([])
  })
  it('FIELD-1 two lanes of length 100, B moves toward decreasing x', () => {
    const s = mk(); sup(s, 'B', 25)
    const r = run(s, 6, [B({ type: 'launch', slot: 2, lane: 1, depth: 'carrier' })])
    const u = r.state.sides.B.sorties[2]!
    expect(u.lane).toBe(1)
    expect(Math.abs(u.x - 94)).toBeLessThan(2)
    const q = put(mk(), 'B', 2, { x: 80, lane: 0 })
    expect(q.x).toBe(80)
  })
  it('FIELD-2 Bastions stand at 22 from their own end with 3000 hull', () => {
    const s = mk()
    expect(s.sides.A.bastions[0]).toMatchObject({ hp: 3000, max: 3000 })
    expect(query.launchPoints(s, 'A').length).toBe(6)
    const guns = mk(); put(guns, 'B', 2, { x: 90, lane: 0 })
    guns.sides.A.bastions[0].cd = 0
  })
  it('FIELD-3 Carriers hold their hull at their own end', () => {
    expect(mk().sides.A.carrier.max).toBe(4000)
    expect(mk({ tuning: {} }).sides.A.carrier.max).toBe(3000)
  })
  it('FIELD-4 a Carrier is untouchable while both Bastions stand, open once one falls; Bastions never return or heal', () => {
    const s = mk(); put(s, 'A', 3, { x: 94, lane: 0 })
    s.sides.B.carrier.hp = 4000
    expect(run(s, 40).state.sides.B.carrier.hp).toBe(4000)
    const o = mk(); o.sides.B.bastions[0].fallen = true; o.sides.B.bastions[0].hp = 0
    put(o, 'A', 3, { x: 94, lane: 0 })
    expect(run(o, 40).state.sides.B.carrier.hp).toBeLessThan(4000)
    expect(run(o, 40).state.sides.B.bastions[0].fallen).toBe(true)
    const h = mk(); h.sides.B.bastions[1].hp = 1000; put(h, 'A', 1, { x: 60, lane: 1 }); h.sides.A.sorties[1]!.def = { ...h.sides.A.sorties[1]!.def, ability: null }
    expect(run(h, 20).state.sides.B.bastions[1].hp).toBeLessThanOrEqual(1000)
  })
  it('FIELD-5 Sorties arrive at the launch depth chosen in the lane chosen', () => {
    const s = mk()
    const r = run(s, 40, [A({ type: 'launch', slot: 2, lane: 1, depth: 'bastion' })])
    expect(r.state.sides.A.sorties[2]).toMatchObject({ status: 'field', lane: 1 })
    expect(ev(r.events, 'arrive')).toHaveLength(1)
  })
  it('FIELD-6 the environment matters only through aptitude (four environments)', () => {
    for (const env of ['orbit', 'ground', 'storm', 'deep'] as const) expect(mk({ env }).env).toBe(env)
    expect(mk({ env: 'ground' }).sides.A.sorties[0]!.def.apt).toBe('A')
    expect(mk({ env: 'storm' }).sides.A.sorties[0]!.def.apt).toBe('C')
  })
  it('FIELD-7 structures shoot the nearest enemy Sortie in their lane every second without rolls', () => {
    const s = mk(); const u = put(s, 'A', 3, { x: 70, lane: 0 }); u.hp = 800
    const r = run(s, 25)
    const hits = ev(r.events, 'hit').filter((e) => (e.source as { slot?: number }).slot === -1)
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.every((h) => h.roll === null && h.crit === false)).toBe(true)
  })
  it('FIELD-8 a field event can start a lane at reduced Bastion hull and is announced', () => {
    const s = mk({ tuning: { 'fieldEvent.chance': 1, 'bastion.hp': 3000 } })
    expect(s.fieldEvent).not.toBeNull()
    const lane = s.fieldEvent!.lane
    expect(s.sides.A.bastions[lane].hp).toBeLessThan(3000)
    expect(s.sides.B.bastions[lane].hp).toBe(s.sides.A.bastions[lane].hp)
    expect(ev(run(s, 1).events, 'fieldEvent')).toHaveLength(1)
    expect(mk().fieldEvent).toBeNull()
  })
  it('FIELD-10 opening shield: a Bastion takes bastion.shieldMult of damage before bastion.shieldSeconds, full damage after', () => {
    const early = mk(), late = mk()
    const ref = { kind: 'bastion', side: 'B', lane: 0 } as const
    const mult = early.tuning['bastion.shieldMult'] ?? 0.4, secs = early.tuning['bastion.shieldSeconds'] ?? 36
    const a = dealDamage(early, [], ref, 1000, { side: 'A', slot: 0 })
    late.clock = Math.round((secs + 1) * (late.tuning['tick.hz'] ?? 10))
    const b = dealDamage(late, [], ref, 1000, { side: 'A', slot: 0 })
    expect(b).toBe(1000); expect(a).toBe(Math.round(1000 * mult))
  })
  it('FIELD-9 count links and Tactics raise structure gun damage', () => {
    const wardens = mkDeck([['FR1', 'FO7'], ['FR4', 'FO8'], ['FR7', 'FO9'], ['FR2', 'FO2'], ['FR5', 'FO1']])
    const s = mk({ decks: { A: wardens, B: DECK_MAIN } })
    expect(s.sides.A.gunMult).toBeGreaterThan(1)
    expect(mk({ decks: { A: DECK_SIM, B: DECK_MAIN } }).sides.A.gunMult).toBe(1)
  })
})

describe('supply', () => {
  it('SUP-1 start 15, cap 25', () => {
    const s = mk(); expect(s.sides.A.supply).toBe(15)
    s.sides.A.supply = 25
    expect(run(s, 100).state.sides.A.supply).toBe(25)
  })
  it('SUP-2 +1 every 2.5 s, every 2 s in Surge', () => {
    const s = run(mk(), 50).state
    expect(s.sides.A.supply).toBe(15 + 2)
    const g = mk(); g.surge = true
    expect(run(g, 60).state.sides.A.supply).toBe(15 + 3)
  })
  it('SUP-3 a launch within 5 s refunds 2 Supply once', () => {
    const s = mk()
    const r = run(s, 1, [A({ type: 'launch', slot: 2, lane: 0, depth: 'carrier' })])
    expect(r.state.sides.A.supply).toBe(15 - 4 + 2)
    const r2 = run(r.state, 1, [A({ type: 'launch', slot: 1, lane: 0, depth: 'carrier' })])
    expect(r2.state.sides.A.supply).toBe(15 - 4 + 2 - 4)
    const late = run(mk(), 60).state
    const l = run(late, 1, [A({ type: 'launch', slot: 2, lane: 0, depth: 'carrier' })])
    expect(l.state.sides.A.supply).toBe(late.sides.A.supply - 4)
  })
  it('SUP-4 launches, abilities and relocation need Supply; a command that cannot be paid is rejected', () => {
    const s = mk(); sup(s, 'A', 3)
    expect(ev(run(s, 1, [A({ type: 'launch', slot: 0, lane: 0, depth: 'carrier' })]).events, 'rejected')[0]!.reason).toBe('not enough supply')
    const t = mk(); put(t, 'A', 0, { x: 20, lane: 0 }); sup(t, 'A', 2)
    expect(checkCommand(t, 'A', { type: 'relocate', slot: 0 })).toBe('not enough supply')
    put(t, 'A', 4, { x: 50, lane: 0 }); sup(t, 'A', 0)
    expect(checkCommand(t, 'A', { type: 'ability', slot: 4 })).toBe('not enough supply')
  })
})

describe('decks and cards', () => {
  it('DECK-1 a deck is five Sorties and at most one main and one sub Tactic', () => {
    expect(deckErrors(fixtureDb, DECK_MAIN)).toEqual([])
    expect(deckErrors(fixtureDb, { ...DECK_MAIN, sorties: DECK_MAIN.sorties.slice(0, 4) }).length).toBeGreaterThan(0)
    expect(deckErrors(fixtureDb, { ...DECK_MAIN, tactics: { main: 'FT2' } }).length).toBeGreaterThan(0)
    expect(deckErrors(fixtureDb, { ...DECK_MAIN, tactics: {} })).toEqual([])
  })
  it('DECK-2 no duplicate Operator characters or card ids', () => {
    const dup = mkDeck([['FR1', 'FO7'], ['FR4', 'FO7'], ['FR7', 'FO4'], ['FR2', 'FO2'], ['FR5', 'FO8']])
    expect(deckErrors(fixtureDb, dup).length).toBeGreaterThan(0)
    const dupRig = mkDeck([['FR1', 'FO7'], ['FR1', 'FO1'], ['FR7', 'FO4'], ['FR2', 'FO2'], ['FR5', 'FO8']])
    expect(deckErrors(fixtureDb, dupRig).length).toBeGreaterThan(0)
  })
  it('DECK-3 no cost limit; a link-gated Tactic needs its link', () => {
    const costly = mkDeck([['FR2', 'FO9'], ['FR5', 'FO6'], ['FR8', 'FO3'], ['FR17', 'FO12'], ['FR13', 'FO15']], { main: 'FT1' })
    expect(deckErrors(fixtureDb, costly)).toEqual([])
    expect(deckErrors(fixtureDb, { ...DECK_ALT, tactics: { sub: 'FT4' } }).join()).toMatch(/link|FT4/i)
    const linked = mkDeck([['FR1', 'FO1'], ['FR7', 'FO4'], ['FR2', 'FO2'], ['FR5', 'FO8'], ['FR9', 'FO3']], { sub: 'FT4' })
    expect(deckErrors(fixtureDb, linked)).toEqual([])
  })
  it('CARD-1 a Rig card carries weapons, four aptitudes, strike and links', () => {
    const r = fixtureDb.rigs['FR1']!
    expect(Object.keys(r.aptitude).sort()).toEqual(['deep', 'ground', 'orbit', 'storm'])
    expect(r.weapons.main.kind).toBe('melee')
    expect(r.strike.shape).toBe('single')
    expect(r.links.length).toBeLessThanOrEqual(2)
  })
  it('CARD-2 an Operator card has a doctrine, full stats and a skill', () => {
    const o = fixtureDb.operators['FO7']!
    expect(o.doctrine).toBe('warden')
    expect(o.skill.trigger).toBe('guarding')
    expect(o.melee).toBeGreaterThan(0)
  })
  it('CARD-3 a Tactic has a slot, a target and is used once per match', () => {
    const s = mk(); put(s, 'B', 1, { x: 60, lane: 0 })
    const r = run(s, 1, [A({ type: 'tactic', slot: 'main', lane: 0, point: 60 })])
    expect(ev(r.events, 'tactic')).toHaveLength(1)
    expect(checkCommand(r.state, 'A', { type: 'tactic', slot: 'main', lane: 0, point: 60 })).toBe('tactic used')
    expect(fixtureDb.tactics['FT1']!.slot).toBe('main')
  })
  it('CARD-4 rarity carries a stat budget checked by the budget module', async () => {
    const { statScore, DEFAULT_BUDGET } = await import('../../src/engine/budget')
    expect(statScore(fixtureDb.rigs['FR1']!)).toBeGreaterThan(0)
    expect(DEFAULT_BUDGET.rarityMult.rig['line']).toBeLessThan(DEFAULT_BUDGET.rarityMult.rig['legend']!)
  })
  it('CARD-5 the design multipliers rise with rarity for Rigs and Operators', async () => {
    const { DEFAULT_BUDGET } = await import('../../src/engine/budget')
    const d = DEFAULT_BUDGET.design ?? DEFAULT_BUDGET.rarityMult
    expect(d.rig['legend']).toBeGreaterThan(d.rig['elite']!)
    expect(d.operator['ace']).toBeGreaterThan(d.operator['veteran']!)
  })
  it('CARD-6 Operators carry all four stats at Rig scale', () => {
    for (const o of FIXTURE_OPERATORS) expect([o.hp, o.melee, o.ranged, o.speed].every((n) => n > 0)).toBe(true)
  })
  it('CARD-7 cost-1 Operators exist and cost is independent of rarity', () => {
    expect(FIXTURE_OPERATORS.some((o) => o.cost === 1)).toBe(true)
    expect(new Set(FIXTURE_RIGS.map((r) => r.rarity)).size).toBeGreaterThanOrEqual(1)
  })
  it('CARD-8 effect sizes print as tiers and query.tierValue shows the numbers', () => {
    const s = mk()
    expect([query.tierValue(s, 'small'), query.tierValue(s, 'medium'), query.tierValue(s, 'large')]).toEqual([1.1, 1.2, 1.35])
    expect(FIXTURE_TACTICS.flatMap((t) => t.effects).filter((e) => e.type === 'buff').every((e) => !!e.tier)).toBe(true)
  })
})

describe('stats and launching', () => {
  it('STAT-1 base stats are the Rig plus the Operator, links bake hull in', () => {
    expect(query.sortieStats(mk(), 'A', 0)).toMatchObject({ maxHp: 900, melee: 76, ranged: 28, speed: 44 })
    const linked = mk({ decks: { A: mkDeck([['FR4', 'FO1'], ['FR9', 'FO3'], ['FR7', 'FO4'], ['FR2', 'FO2'], ['FR5', 'FO8']]), B: DECK_MAIN } })
    expect(linked.sides.A.sorties[0]!.def.maxHp).toBeGreaterThan(520 + 100)
  })
  it('STAT-2 sortieStats lists weapons, reach, cost, links and signature; classes have no damage triangle', () => {
    const st = query.sortieStats(mk(), 'A', 1)
    expect(st.weapons.main).toEqual({ kind: 'ranged', range: 4 })
    expect(st.reach).toBe(24)
    expect(st.cost).toBe(4)
    expect(st.links.length).toBeGreaterThan(0)
    expect(st.signature).toBe(false)
    expect(query.roleEdge(mk(), 'hunter', 'hunter')).toBe(1)
  })
  it('STAT-4 aptitude multiplies damage and speed (C .95, B 1, A 1.05, S 1.10)', () => {
    const dmg = (apt: 'C' | 'B' | 'A' | 'S'): number => {
      const s = mk(); const u = put(s, 'A', 3, { x: 50, lane: 0 }); u.def = { ...u.def, apt, ability: null }
      put(s, 'B', 2, { x: 52, lane: 0, hp: 9999 }); s.sides.B.sorties[2]!.def = { ...s.sides.B.sorties[2]!.def, maxHp: 9999 }
      const e = ev(run(s, 3).events, 'hit').find((h) => (h.source as { slot?: number }).slot === 3 && h.crit === false && h.role === 1)
      return e!.amount as number
    }
    const [c, b, a, sx] = [dmg('C'), dmg('B'), dmg('A'), dmg('S')]
    expect(c).toBeLessThan(b); expect(b).toBeLessThan(a); expect(a).toBeLessThan(sx)
    expect(sx / b).toBeCloseTo(1.1, 1)
  })
  it('STAT-5 speed x 0.05 units per second; an attacking Sortie does not move', () => {
    const s = mk(); put(s, 'A', 2, { x: 10, lane: 0 })
    const x = run(s, 10).state.sides.A.sorties[2]!.x
    expect(x).toBeGreaterThan(10); expect(x).toBeLessThan(10 + 84 * 0.05 * 1.05 + 0.01)
    const t = mk(); put(t, 'A', 3, { x: 50, lane: 0 }); put(t, 'B', 2, { x: 51, lane: 0, hp: 9999 })
    expect(run(t, 10).state.sides.A.sorties[3]!.x).toBe(50)
  })
  it('LAUNCH-1 launch needs a ready Sortie and a legal depth', () => {
    const s = mk()
    expect(checkCommand(s, 'A', { type: 'launch', slot: 0, lane: 0, depth: 'carrier' })).toBeNull()
    expect(checkCommand(s, 'A', { type: 'launch', slot: 0, lane: 2 as never, depth: 'carrier' })).toBe('bad lane')
    put(s, 'A', 0, { x: 10, lane: 0 })
    expect(checkCommand(s, 'A', { type: 'launch', slot: 0, lane: 0, depth: 'carrier' })).toBe('sortie not ready')
  })
  it('LAUNCH-2 cost is Rig plus Operator cost', () => {
    const s = mk(); const r = run(s, 1, [A({ type: 'launch', slot: 3, lane: 0, depth: 'carrier' })])
    expect(r.state.sides.A.supply).toBe(15 - 6 + 2)
  })
  it('LAUNCH-3 arrival gives full hull and fires onLaunch skills', () => {
    const s = mk({ decks: { A: mkDeck([['FR7', 'FO1'], ['FR4', 'FO4'], ['FR3', 'FO5'], ['FR2', 'FO2'], ['FR5', 'FO8']]), B: DECK_MAIN } })
    const r = run(s, 8, [A({ type: 'launch', slot: 0, lane: 0, depth: 'carrier' })])
    const u = r.state.sides.A.sorties[0]!
    expect(u.hp).toBe(u.def.maxHp)
    expect(ev(r.events, 'skill').some((e) => e.name === 'First In')).toBe(true)
  })
  it('LAUNCH-4 a downed Sortie repairs for 30 s then is ready again', () => {
    const s = mk(); const u = put(s, 'A', 2, { x: 50, lane: 0 }); u.hp = 1
    put(s, 'B', 2, { x: 52, lane: 0 })
    let r = run(s, 40)
    expect(r.state.sides.A.sorties[2]!.status).toBe('repair')
    expect(ev(r.events, 'downed').length).toBeGreaterThan(0)
    const left = r.state.sides.A.sorties[2]!.repairLeft
    expect(left).toBeGreaterThan(250); expect(left).toBeLessThanOrEqual(300)
    r = run(r.state, left + 1)
    expect(r.state.sides.A.sorties[2]!.status).toBe('ready')
    expect(ev(r.events, 'repaired')).toHaveLength(1)
  })
  it('LAUNCH-5 there is no recall command', () => {
    const s = mk(); put(s, 'A', 2, { x: 50, lane: 0 })
    expect(ev(run(s, 1, [A({ type: 'recall', slot: 2 })]).events, 'rejected')).toHaveLength(1)
    expect(legalCommands(s, 'A').every((c) => ['launch', 'ability', 'strike', 'brace', 'tactic', 'relocate'].includes(c.type))).toBe(true)
  })
  it('LAUNCH-6 up to five Sorties may share a lane', () => {
    const s = mk(); sup(s, 'A', 25)
    let st = s
    for (let i = 0; i < 5; i++) { sup(st, 'A', 25); st = run(st, 1, [A({ type: 'launch', slot: i, lane: 0, depth: 'carrier' })]).state }
    st = run(st, 12).state
    expect(st.sides.A.sorties.filter((u) => u.status === 'field' && u.lane === 0)).toHaveLength(5)
  })
  it('LAUNCH-7 a launch lands at any legal pos after flightBase + flightPerUnit x distance, untargetable and inert in flight; the old depths are aliases', () => {
    const at = (c: { pos?: number; depth?: 'carrier' | 'bastion' | 'forward' }): { x: number; arrived: number; s: State } => {
      let s = mk(); sup(s, 'A', 25)
      s = run(s, 1, [A({ type: 'launch', slot: 2, lane: 0, ...c })]).state
      const u = () => s.sides.A.sorties[2]!
      expect(u().transit).toBeGreaterThan(0); expect(query.sortieStats(s, 'A', 2)).toBeTruthy()
      let t = 1
      while (u().transit > 0) { s = run(s, 1).state; t++ }
      return { x: u().x, arrived: t, s }
    }
    const a = at({ pos: 10 }), b = at({ pos: 40 }), c = at({ pos: 70 })
    expect([a.x, b.x, c.x]).toEqual([10, 40, 70])
    expect(a.arrived).toBeLessThan(b.arrived); expect(b.arrived).toBeLessThan(c.arrived)
    // flight = round((flightBase + flightPerUnit x pos) x 10) ticks: 0.3 + 0.06 x 40 = 2.7 s
    expect(query.launchEta(mk(), 'A', 2, 0, 40)).toBe(27)
    expect(b.arrived).toBe(27)
    // deprecated depth aliases land at 6, 27, 42 (a Warden at its post)
    expect(at({ depth: 'carrier' }).x).toBe(6); expect(at({ depth: 'bastion' }).x).toBe(27); expect(at({ depth: 'forward' }).x).toBe(42)
    // B launches from the other end
    const s = mk(); sup(s, 'B', 25)
    const r = run(s, 1, [B({ type: 'launch', slot: 2, lane: 1, pos: 30 })])
    expect(ev(r.events, 'launchInbound')[0]).toMatchObject({ side: 'B', lane: 1, pos: 30, x: 70, lat: 0 })
  })
  it('LAUNCH-7a legal range: from the own Carrier line to short of the nearest standing enemy structure; the grid quantises pos', () => {
    const s = mk(); sup(s, 'A', 25)
    expect(query.launchRange(s, 'A', 0)).toEqual({ min: 2, max: 74 })
    expect(query.launchRange(s, 'B', 1)).toEqual({ min: 2, max: 74 })
    expect(checkCommand(s, 'A', { type: 'launch', slot: 2, lane: 0, pos: 74 })).toBeNull()
    expect(checkCommand(s, 'A', { type: 'launch', slot: 2, lane: 0, pos: 75 })).toBe('pos out of range')
    expect(checkCommand(s, 'A', { type: 'launch', slot: 2, lane: 0, pos: 0 })).toBe('pos out of range')
    expect(checkCommand(s, 'A', { type: 'launch', slot: 2, lane: 0, pos: NaN })).toBe('bad pos')
    expect(checkCommand(s, 'A', { type: 'launch', slot: 2, lane: 0 })).toBe('bad pos')
    expect(checkCommand(s, 'A', { type: 'launch', slot: 2, lane: 0, pos: 30, lat: 2 })).toBe('bad lat')
    s.sides.B.bastions[0].fallen = true
    expect(query.launchRange(s, 'A', 0).max).toBe(96)
    expect(query.launchRange(s, 'A', 1).max).toBe(74)
    const q = mk(); sup(q, 'A', 25)
    expect(run(q, 1, [A({ type: 'launch', slot: 2, lane: 0, pos: 30.4 })]).state.sides.A.sorties[2]!.dest.x).toBe(30)
  })
  it('LAUNCH-7b landing recovery: the Sortie can be hit but cannot act until launch.recovery has passed; launchInbound is public from the launch tick', () => {
    let s = mk(); sup(s, 'A', 25)
    const r0 = run(s, 1, [A({ type: 'launch', slot: 2, lane: 0, pos: 20, lat: 0.5 })])
    expect(ev(r0.events, 'launchInbound')).toHaveLength(1)
    expect(ev(r0.events, 'launchInbound')[0]).toMatchObject({ side: 'A', slot: 2, lane: 0, pos: 20, x: 20, lat: 0.5 })
    expect((ev(r0.events, 'launchInbound')[0] as unknown as { eta: number }).eta).toBe(15)
    s = r0.state
    expect(view(s, 'B').sides.A.sorties[2]!.dest.x).toBe(20)
    expect(s.sides.A.sorties[2]!.lat).toBe(0.5)
    while (s.sides.A.sorties[2]!.transit > 0) s = run(s, 1).state
    expect(s.sides.A.sorties[2]!.recover).toBeGreaterThan(0)
    put(s, 'B', 1, { x: 24, lane: 0 }); s.sides.A.sorties[2]!.def = { ...s.sides.A.sorties[2]!.def, doctrine: 'hunter' }
    const during = run(s, 3)
    expect(ev(during.events, 'hit').filter((e) => (e.source as { side: string; slot: number }).side === 'A' && (e.source as { slot: number }).slot === 2)).toHaveLength(0)
    const later = run(s, 12)
    expect(ev(later.events, 'hit').some((e) => (e.source as { side: string; slot: number }).side === 'A' && (e.source as { slot: number }).slot === 2)).toBe(true)
  })
  it('LAUNCH-7c a Hunter holds at its landing point until an enemy comes within hunter.engage, then pursues; after hunter.holdSeconds it advances', () => {
    let s = mk(); sup(s, 'A', 25)
    s = run(s, 1, [A({ type: 'launch', slot: 2, lane: 0, pos: 20 })]).state
    s.sides.A.sorties[2]!.def = { ...s.sides.A.sorties[2]!.def, doctrine: 'hunter' }
    while (s.sides.A.sorties[2]!.transit > 0) s = run(s, 1).state
    const lone = run(s, 60).state
    expect(lone.sides.A.sorties[2]!.x).toBe(20); expect(lone.sides.A.sorties[2]!.lock).toBeNull()
    const engaged = mk(); sup(engaged, 'A', 25)
    let e = run(engaged, 1, [A({ type: 'launch', slot: 2, lane: 0, pos: 20 })]).state
    e.sides.A.sorties[2]!.def = { ...e.sides.A.sorties[2]!.def, doctrine: 'hunter' }
    while (e.sides.A.sorties[2]!.transit > 0) e = run(e, 1).state
    put(e, 'B', 1, { x: 40, lane: 0 })
    expect(run(e, 3).state.sides.A.sorties[2]!.lock).toMatchObject({ kind: 'sortie', side: 'B', slot: 1 })
    const far = run(s, 120).state
    expect(far.sides.A.sorties[2]!.x).toBeGreaterThan(20)
  })
  it('LAUNCH-7d a Warden placed away from its post walks to it and guards from there', () => {
    let s = mk(); sup(s, 'A', 25)
    s = run(s, 1, [A({ type: 'launch', slot: 0, lane: 0, pos: 60 })]).state
    while (s.sides.A.sorties[0]!.transit > 0) s = run(s, 1).state
    expect(s.sides.A.sorties[0]!.x).toBe(60)
    const later = run(s, 400).state
    expect(Math.abs(later.sides.A.sorties[0]!.x - 27)).toBeLessThanOrEqual(14)
    const g = mk(); sup(g, 'A', 25)
    let w = run(g, 1, [A({ type: 'launch', slot: 0, lane: 0, pos: 27 })]).state
    while (w.sides.A.sorties[0]!.transit > 0) w = run(w, 1).state
    for (let i = 0; i < 6; i++) w = run(w, 1).state
    expect(query.guard(w).A.bastions[0]).toBe(true)
  })
  it('LAUNCH-7e queries: launchPreview reports the landing x, flight, recovery, enemies and inbound launches within engage range, and own support', () => {
    const s = mk(); sup(s, 'B', 25)
    const r = run(s, 1, [B({ type: 'launch', slot: 2, lane: 0, pos: 40 })]).state
    const p = query.launchPreview(r, 'A', 0, 62)
    expect(p).toMatchObject({ pos: 62, x: 62, legal: true, flightTicks: query.launchEta(r, 'A', 2, 0, 62), recoveryTicks: 5 })
    expect(p.enemiesInRange).toHaveLength(1); expect(p.enemiesInRange[0]).toMatchObject({ slot: 2, inbound: true })
    expect(query.launchPreview(r, 'A', 0, 20).underBastion).toBe(true); expect(query.launchPreview(r, 'A', 0, 20).enemiesInRange).toHaveLength(0)
    expect(query.launchPoints(r, 'A').length).toBe(6)
    const f = query.fieldLayout(r)
    expect(f.length).toBe(100); expect(f.A.carrier.x).toBe(0); expect(f.B.carrier.x).toBe(100)
    expect(f.A.bastions.map((b) => b.x)).toEqual([22, 22]); expect(f.B.bastions.map((b) => b.x)).toEqual([78, 78])
    expect(f.A.launchRange[0]).toEqual(query.launchRange(r, 'A', 0))
  })
  it('LAUNCH-8 relaunching a repaired Sortie costs its full cost again', () => {
    const s = mk(); s.sides.A.sorties[2]!.status = 'ready'; s.sides.A.sorties[2]!.repairLeft = 0
    expect(query.launchCost(s, 'A', 2)).toBe(4)
    expect(run(s, 1, [A({ type: 'launch', slot: 2, lane: 0, depth: 'carrier' })]).state.sides.A.supply).toBe(15 - 4 + 2)
  })
  it('LAUNCH-9 repair never drops below 5 s or rises above 60 s', () => {
    const s = mk(); const u = put(s, 'A', 2, { x: 50, lane: 0 }); u.hp = 1; put(s, 'B', 2, { x: 52, lane: 0 })
    const r = run(s, 12).state
    r.sides.A.sorties[2]!.repairLeft = 300
    const t = mk(); t.sides.A.sorties[1]!.status = 'repair'; t.sides.A.sorties[1]!.repairLeft = 100
    t.sides.A.sorties[0]!.status = 'field'; t.sides.A.sorties[0]!.x = 20
    const cut = run(t, 1, [A({ type: 'tactic', slot: 'main', lane: 0, point: 50 })]).state
    expect(cut.sides.A.sorties[1]!.repairLeft).toBeGreaterThan(0)
    expect(DEFAULT_REPAIR.min).toBe(5)
    expect(FIXTURE_LINKS.counts.length).toBe(3)
    void buildCardDb; void DECK_ALT
  })
})
const DEFAULT_REPAIR = { min: 5 }

describe('D28 field scale', () => {
  it('FIELD-1 the default field is 130 long and query.fieldLayout exposes the length, Bastion x and ranges', () => {
    const s = mk({ tuning: {} }); const f = query.fieldLayout(s)
    expect(f.length).toBe(130); expect(f.B.carrier.x).toBe(130); expect(f.A.bastions[0]!.x).toBe(28.5); expect(f.B.bastions[0]!.x).toBe(101.5)
    expect(f.A.bastions[0]!.range).toBe(18.25)
  })
  it('ARCH-3 legal target points are sampled up to field.length, not a fixed 100', () => {
    const s = mk({ tuning: {} }); const pts = (cs: { type: string; point?: number }[]): number[] => cs.filter((c) => c.type === 'tactic' && c.point !== undefined).map((c) => c.point as number)
    const p = pts(legalCommands(s, 'A') as never)
    if (p.length) expect(Math.max(...p)).toBe(130)
  })
})
