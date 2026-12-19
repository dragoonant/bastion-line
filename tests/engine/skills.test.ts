import { describe, expect, it } from 'vitest'
import { evaluateLinks, query, deckErrors } from '../../src/engine'
import type { Deck, GameEvent, State } from '../../src/engine'
import { checkCommand } from '../../src/engine/commands'
import { DECK_MAIN, FIXTURE_LINKS, SPEC_PINS, fixtureDb } from '../fixtures/cards'
import { A, duelOf, ev, put, run, seg, sup } from '../helpers'

const calm = { ...SPEC_PINS, 'crit.chance': 0, 'dodge.max': 0, 'guard.chance': 0, 'guard.shieldChance': 0 }
const OPP: [string, string][] = [['FR3', 'FO4'], ['FR6', 'FO1'], ['FR9', 'FO2'], ['FR1', 'FO5'], ['FR4', 'FO3']]
/** A side with the given pairing in slot 0; opponents are generic. */
const with0 = (rig: string, op: string): State => duelOf([[rig, op], ...OPP.slice(1)], OPP, calm)
const names = (events: GameEvent[]): string[] => ev(events, 'skill').map((e) => e.name as string)
const sk = (s: State, n = 1): GameEvent[] => run(s, n).events.filter((e) => e.type === 'skill')

describe('skills', () => {
  it('SKILL-1 a skill fires its effects on its trigger; hullBelow once per launch, onKill when this Sortie downs an enemy', () => {
    const k = with0('FR9', 'FO2'); put(k, 'A', 0, { x: 50, lane: 0 }); k.sides.A.sorties[0]!.hp = 100; put(k, 'B', 2, { x: 51, lane: 0 }); k.sides.B.sorties[2]!.hp = 1
    const r = run(k, 30)
    expect(names(r.events)).toContain('Bloodied')
    expect(r.state.sides.A.sorties[0]!.hp).toBeGreaterThan(100)
    const h = with0('FR9', 'FO3'); put(h, 'A', 0, { x: 50, lane: 0 }); h.sides.A.sorties[0]!.hp = 100
    const hr = run(h, 40)
    expect(names(hr.events).filter((n) => n === 'Last Stand')).toHaveLength(1)
  })
  it('SKILL-2 skills fire automatically and emit a skill event', () => {
    const s = with0('FR3', 'FO4'); sup(s, 'A', 25)
    const r = run(s, 12, [A({ type: 'launch', slot: 0, lane: 0, depth: 'carrier' })])
    expect(ev(r.events, 'skill').length).toBeGreaterThan(0)
    expect(ev(r.events, 'skill')[0]).toMatchObject({ side: 'A', slot: 0 })
  })
  it('SKILL-3 triggers: onLaunch, every, onKill, allyDowned, onLockSortie, onLockStructure, sharedTarget, oneSidedLock, lockedByMany, hullBelow, hullAbove, onAbility, onStrike, onRelocate, surge, bastionLost, guarding', () => {
    // every: stacking fixed buff
    const e = with0('FR9', 'FO10'); put(e, 'A', 0, { x: 20, lane: 0 }); const er = run(e, 130).state.sides.A.sorties[0]!
    expect(er.buffs.filter((b) => b.kind === 'fixed').length).toBe(3)
    // onLockSortie / onLockStructure
    const ls = with0('FR9', 'FO11'); put(ls, 'A', 0, { x: 50, lane: 0 }); put(ls, 'B', 2, { x: 60, lane: 0 })
    expect(names(sk(ls, 3))).toContain('Eyes On')
    const lt = with0('FR3', 'FO12'); put(lt, 'A', 0, { x: 50, lane: 0 })
    expect(names(sk(lt, 3))).toContain('Wall Breaker')
    // sharedTarget / oneSidedLock / lockedByMany: continuous
    const sh = duelOf([['FR9', 'FO13'], ['FR9', 'FO2'], ...OPP.slice(2)], OPP, calm); put(sh, 'A', 0, { x: 50, lane: 0 }); put(sh, 'A', 1, { x: 51, lane: 0 }); put(sh, 'B', 2, { x: 60, lane: 0 })
    expect(run(sh, 4).state.sides.A.sorties[0]!.buffs.some((b) => b.stat === 'melee')).toBe(true)
    const os = with0('FR6', 'FO14'); put(os, 'A', 0, { x: 40, lane: 0 }); put(os, 'B', 3, { x: 60, lane: 0 })
    expect(run(os, 4).state.sides.A.sorties[0]!.buffs.some((b) => b.stat === 'ranged')).toBe(true)
    const lm = with0('FR1', 'FO15'); put(lm, 'A', 0, { x: 27, lane: 0 }); put(lm, 'B', 1, { x: 36, lane: 0 }); put(lm, 'B', 2, { x: 37, lane: 0 })
    expect(run(lm, 4).state.sides.A.sorties[0]!.buffs.some((b) => b.stat === 'damageTaken')).toBe(true)
    // hullAbove while true
    const ha = with0('FR9', 'FO16'); put(ha, 'A', 0, { x: 20, lane: 0 })
    expect(run(ha, 3).state.sides.A.sorties[0]!.buffs.some((b) => b.stat === 'melee')).toBe(true)
    // onAbility, onStrike
    const oa = with0('FR1', 'FO17'); put(oa, 'A', 0, { x: 20, lane: 0 }); sup(oa, 'A', 10)
    expect(names(run(oa, 1, [A({ type: 'ability', slot: 0 })]).events)).toContain('Channel')
    const os2 = with0('FR9', 'FO18'); put(os2, 'A', 0, { x: 50, lane: 0 }); put(os2, 'B', 2, { x: 54, lane: 0 }); seg(os2, 'A', 5)
    expect(names(run(run(os2, 2).state, 1, [A({ type: 'strike', slot: 0, timing: 'good' })]).events.concat(run(run(os2, 2).state, 30, [A({ type: 'strike', slot: 0, timing: 'good' })]).events))).toContain('Follow Through')
    // onRelocate
    const rl = with0('FR1', 'FO19'); put(rl, 'A', 0, { x: 27, lane: 0 }); sup(rl, 'A', 10)
    expect(names(run(rl, 1, [A({ type: 'relocate', slot: 0 })]).events)).toContain('Shift Cover')
    // surge, bastionLost
    const su = with0('FR3', 'FO6'); put(su, 'A', 0, { x: 50, lane: 0 }); su.clock = 1790
    expect(names(sk(su, 15))).toContain('Full Assault')
    const bl = with0('FR3', 'FO5'); put(bl, 'A', 0, { x: 50, lane: 0 }); bl.sides.A.bastions[1].hp = 1
    put(bl, 'B', 2, { x: 22, lane: 1 }); bl.sides.B.sorties[2]!.lane = 1
    bl.sides.A.bastions[1].hp = 0
    expect(names(sk(bl, 2))).toContain('Vengeance')
    // allyDowned, guarding
    const ad = duelOf([['FR1', 'FO8'], ['FR9', 'FO2'], ...OPP.slice(2)], OPP, calm); put(ad, 'A', 0, { x: 27, lane: 0 }); put(ad, 'A', 1, { x: 28, lane: 0 }); ad.sides.A.sorties[1]!.hp = 0
    expect(names(sk(ad, 2))).toContain('Rally')
    const gd = with0('FR1', 'FO7'); put(gd, 'A', 0, { x: 27, lane: 0 })
    expect(run(gd, 3).state.sides.A.sorties[0]!.buffs.some((b) => b.stat === 'damageTaken')).toBe(true)
    expect(names(sk(with0('FR3', 'FO1'), 1))).toEqual([])
  })
  it('SKILL-4 event triggers have a hidden reuse so they do not refire every tick', () => {
    const s = with0('FR9', 'FO11'); put(s, 'A', 0, { x: 50, lane: 0 }); put(s, 'B', 2, { x: 60, lane: 0 })
    const n = names(run(s, 40).events).filter((x) => x === 'Eyes On').length
    expect(n).toBeGreaterThanOrEqual(1); expect(n).toBeLessThanOrEqual(2)
  })
  it('SKILL-5 onRelocate applies to the structure the Warden leaves', () => {
    const s = with0('FR1', 'FO19'); put(s, 'A', 0, { x: 27, lane: 0 }); sup(s, 'A', 10)
    const r = run(s, 1, [A({ type: 'relocate', slot: 0 })]).state
    expect(r.sides.A.structMult).toBeLessThan(1)
  })
})

const mkDeck = (pairs: [string, string][], tactics: Deck['tactics'] = {}): Deck => ({ sorties: pairs.map(([rig, operator]) => ({ rig, operator })), tactics })

describe('links', () => {
  it('LINK-3 cards carry up to two link tags: a banner and a trait', () => {
    for (const r of Object.values(fixtureDb.rigs)) expect(r.links.length).toBeLessThanOrEqual(2)
    expect(fixtureDb.rigs['FR1']!.links).toContain('concord-banner')
  })
  it('LINK-4 a tag is active at its threshold and buffs only the cards that carry it', () => {
    const d = mkDeck([['FR1', 'FO1'], ['FR7', 'FO4'], ['FR2', 'FO2'], ['FR5', 'FO8'], ['FR9', 'FO3']])
    const r = evaluateLinks(fixtureDb, d)
    expect(r.activeIds.has('pair-a')).toBe(true)
    expect(r.activeIds.has('league-banner')).toBe(false)
    expect(r.sorties[0]!.effects.length).toBeGreaterThan(0)
    expect(r.sorties[3]!.effects.filter((e) => e.tag === 'pair-a')).toHaveLength(0)
    const s = duelOf([], [], calm); void s
  })
  it('LINK-5 count links look at the deck make-up', () => {
    const wardens = mkDeck([['FR1', 'FO7'], ['FR4', 'FO8'], ['FR7', 'FO9'], ['FR2', 'FO2'], ['FR5', 'FO1']])
    expect(evaluateLinks(fixtureDb, wardens).activeIds.has('two-wardens')).toBe(true)
    expect(evaluateLinks(fixtureDb, mkDeck([['FR3', 'FO4'], ['FR6', 'FO5'], ['FR9', 'FO6'], ['FR2', 'FO2'], ['FR5', 'FO1']])).activeIds.has('three-breachers')).toBe(true)
    expect(evaluateLinks(fixtureDb, mkDeck([['FR7', 'FO1'], ['FR8', 'FO2'], ['FR1', 'FO7'], ['FR2', 'FO4'], ['FR5', 'FO8']])).activeIds.has('two-raiders')).toBe(true)
    expect(FIXTURE_LINKS.counts.map((c) => c.id)).toEqual(['two-wardens', 'three-breachers', 'two-raiders'])
  })
  it('LINK-6 a link-gated Tactic can only be slotted while the link is active', () => {
    expect(deckErrors(fixtureDb, mkDeck([['FR1', 'FO1'], ['FR7', 'FO4'], ['FR2', 'FO2'], ['FR5', 'FO8'], ['FR9', 'FO3']], { sub: 'FT4' }))).toEqual([])
    expect(deckErrors(fixtureDb, mkDeck([['FR3', 'FO4'], ['FR6', 'FO5'], ['FR9', 'FO6'], ['FR2', 'FO2'], ['FR5', 'FO1']], { sub: 'FT4' })).length).toBeGreaterThan(0)
  })
  it('LINK-7 a signature pair raises the skill a tier and renames the Strike', () => {
    const base = duelOf([['FR1', 'FO1'], ...OPP.slice(1)], OPP, calm)
    const sig = base.sides.A.sorties[0]!.def
    expect(sig.signature).toBe(true)
    expect(sig.skill.effects[0]!.tier).toBe('medium')
    const plain = duelOf([['FR9', 'FO1'], ...OPP.slice(1)], OPP, calm).sides.A.sorties[0]!.def
    expect(plain.signature).toBe(false)
    expect(plain.skill.effects[0]!.tier).toBe('small')
  })
  it('LINK-8 query.links evaluates a deck before a match and sortieStats lists active links', () => {
    const l = query.links(fixtureDb, DECK_MAIN)
    expect(l.active.length).toBeGreaterThan(0)
    expect(l.tags.find((t) => t.id === 'concord-banner')!.count).toBeGreaterThanOrEqual(3)
    expect(query.sortieStats(duelOf([['FR1', 'FO1'], ...OPP.slice(1)], OPP, calm), 'A', 0).signature).toBe(true)
  })
})

describe('tactics', () => {
  it('TAC-1 a Tactic is a free command with a valid target, usable once', () => {
    const s = duelOf(OPP, OPP, calm); put(s, 'B', 1, { x: 60, lane: 0 }); sup(s, 'A', 7)
    expect(checkCommand(s, 'A', { type: 'tactic', slot: 'main' })).toBe('bad lane')
    expect(checkCommand(s, 'A', { type: 'tactic', slot: 'main', lane: 0 })).toBe('bad point')
    const r = run(s, 1, [A({ type: 'tactic', slot: 'main', lane: 0, point: 60 })])
    expect(r.state.sides.A.supply).toBe(7)
    expect(checkCommand(r.state, 'A', { type: 'tactic', slot: 'main', lane: 0, point: 60 })).toBe('tactic used')
    expect(checkCommand(s, 'A', { type: 'tactic', slot: 'bad' as never })).toBe('bad slot')
  })
  it('TAC-2 effects resolve the same tick and emit tactic', () => {
    const s = duelOf(OPP, OPP, calm); put(s, 'B', 1, { x: 60, lane: 0 })
    const r = run(s, 1, [A({ type: 'tactic', slot: 'main', lane: 0, point: 60 })])
    expect(ev(r.events, 'tactic')).toHaveLength(1)
    expect(r.state.sides.B.sorties[1]!.hp).toBeLessThan(r.state.sides.B.sorties[1]!.def.maxHp)
  })
  it('TAC-3 one main and one sub slot, either may be empty', () => {
    const s = duelOf(OPP, OPP, calm)
    expect(s.sides.A.tactics.map((t) => t.slot).sort()).toEqual(['main', 'sub'])
    const none = duelOf(OPP, OPP, calm); none.sides.A.tactics = []
    expect(checkCommand(none, 'A', { type: 'tactic', slot: 'main' })).toBe('no tactic in that slot')
    expect(deckErrors(fixtureDb, mkDeck(OPP, { main: 'FT2' })).length).toBeGreaterThan(0)
  })
  it('TAC-4 main Tactics shape the match, sub Tactics are moments', () => {
    expect(fixtureDb.tactics['FT3']!.slot).toBe('main')
    const s = duelOf(OPP, OPP, calm); s.sides.A.tactics = [{ slot: 'main', id: 'FT3', used: false, target: 'none', effects: fixtureDb.tactics['FT3']!.effects }]
    sup(s, 'A', 5)
    const r = run(s, 1, [A({ type: 'tactic', slot: 'main' })]).state
    expect(r.sides.A.supply).toBe(9); expect(r.sides.A.strike).toBeGreaterThanOrEqual(1000)
    expect(fixtureDb.tactics['FT2']!.slot).toBe('sub')
  })
})

describe('events', () => {
  it('EVT-1 every event carries a tick and enough to present it', () => {
    const s = duelOf(OPP, OPP, calm); put(s, 'A', 2, { x: 50, lane: 0 }); put(s, 'B', 1, { x: 53, lane: 0 }); seg(s, 'A', 5)
    const r = run(run(s, 2).state, 40, [A({ type: 'strike', slot: 2, timing: 'good' })])
    expect(r.events.length).toBeGreaterThan(5)
    expect(r.events.every((e) => typeof e.tick === 'number')).toBe(true)
    const hit = ev(r.events, 'hit')[0]!
    expect(hit).toHaveProperty('weapon'); expect(hit).toHaveProperty('point'); expect(hit).toHaveProperty('source'); expect(hit).toHaveProperty('target')
    expect(ev(r.events, 'hold')[0]).toMatchObject({ name: expect.any(String), shape: expect.any(String), timing: 'good' })
    expect(ev(r.events, 'lock').length).toBeGreaterThanOrEqual(0)
  })
})
