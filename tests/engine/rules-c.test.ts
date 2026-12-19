import { describe, expect, it } from 'vitest'
import { aiCommands, query, seedRng } from '../../src/engine'
import type { Effect, GameEvent, State } from '../../src/engine'
import { applyEffect, dealDamage } from '../../src/engine/effects'
import type { Ctx } from '../../src/engine/effects'
import { DECK_ALT, DECK_MAIN } from '../fixtures/cards'
import { A, B, ev, mk, put, run, sup } from '../helpers'

const altB = (): State => mk({ decks: { A: DECK_MAIN, B: DECK_ALT } })
const ctxA = (slot: number | null, lane: 0 | 1 | null = 0, point: number | null = null, target: Ctx['target'] = null): Ctx => ({ side: 'A', slot, lane, point, target, tag: '' })
const fx = (s: State, e: Effect, c: Ctx): GameEvent[] => { const out: GameEvent[] = []; applyEffect(s, out, e, c); return out }
const strikeEvt = (events: GameEvent[]): GameEvent => ev(events, 'strike')[0]!

describe('strikes', () => {
  it('STRIKE-1 the gauge gains 2.5 per second and 1.5 per attack landed', () => {
    const s = mk(); put(s, 'A', 2, { x: 50, lane: 0, stun: 1e9 })
    expect(run(s, 10).state.sides.A.sorties[2]!.gauge).toBeCloseTo(2.5, 5)
    const t = mk(); put(t, 'A', 3, { x: 75, lane: 0 })
    expect(run(t, 1).state.sides.A.sorties[3]!.gauge).toBeCloseTo(0.25 + 1.5, 5)
  })
  it('STRIKE-2 a Strike needs a full gauge and a legal target within 30 under the Sortie doctrine', () => {
    const rej = (s: State, slot: number): string | undefined => (ev(run(s, 1, [A({ type: 'strike', slot, timing: 'good' })]).events, 'rejected')[0] as { reason?: string } | undefined)?.reason
    const s = mk(); put(s, 'A', 1, { x: 60, lane: 0, gauge: 99 })
    expect(rej(s, 1)).toBe('gauge not full')
    put(s, 'A', 1, { x: 40, lane: 0, gauge: 100 })
    expect(rej(s, 1)).toBe('no target') // structure is 38 away
    put(s, 'A', 1, { x: 60, lane: 0, gauge: 100 })
    expect(rej(s, 1)).toBeUndefined() // Hunter with no Sortie in the lane: the structure
    put(s, 'B', 3, { x: 45, lane: 0 })
    expect(rej(s, 1)).toBeUndefined() // nearest Sortie is 15 away
    put(s, 'B', 3, { x: 20, lane: 0 })
    expect(rej(s, 1)).toBe('no target') // nearest Sortie is 40 away
  })
  it('STRIKE-2 doctrines: Breacher strikes structures, Hunter Sorties, Warden only Sorties in its zone', () => {
    const ok = (s: State, slot: number): boolean => ev(run(s, 1, [A({ type: 'strike', slot, timing: 'good' })]).events, 'strikeStart').length === 1
    const s = mk(); put(s, 'A', 2, { x: 60, lane: 0, gauge: 100 }); put(s, 'B', 3, { x: 62, lane: 0 })
    expect(ok(s, 2)).toBe(true) // Breacher: structure at 78
    put(s, 'A', 0, { x: 27, lane: 0, gauge: 100 })
    expect(ok(s, 0)).toBe(false) // Warden: no enemy Sortie in its zone
    put(s, 'B', 3, { x: 40, lane: 0 })
    expect(ok(s, 0)).toBe(true)
    put(s, 'A', 3, { x: 40, lane: 0, gauge: 100 }); put(s, 'B', 3, { x: 60, lane: 0 })
    expect(ok(s, 3)).toBe(true) // Hunter: a Sortie within 30
  })
  it('STRIKE-3 the gauge empties, the Strike is pending 1.5 s, and attacker and target freeze and are immune', () => {
    const s = mk(); put(s, 'A', 1, { x: 40, lane: 0, gauge: 100 }); put(s, 'B', 3, { x: 60, lane: 0 })
    let r = run(s, 1, [A({ type: 'strike', slot: 1, timing: 'perfect' })])
    expect(r.state.sides.A.sorties[1]!.gauge).toBeLessThan(1)
    expect(ev(r.events, 'strikeStart')).toHaveLength(1)
    const xa = r.state.sides.A.sorties[1]!.x, xb = r.state.sides.B.sorties[3]!.x
    const target = { kind: 'sortie' as const, side: 'B' as const, slot: 3 }
    expect(dealDamage(r.state, [], target, 500, null)).toBe(0)
    r = run(r.state, 14)
    expect(r.state.strikes).toHaveLength(1)
    expect([r.state.sides.A.sorties[1]!.x, r.state.sides.B.sorties[3]!.x]).toEqual([xa, xb])
    expect(ev(r.events, 'hit')).toHaveLength(0)
    r = run(r.state, 1)
    expect(ev(r.events, 'strike')).toHaveLength(1)
    expect(r.state.strikes).toHaveLength(0)
  })
  it('STRIKE-4 the defender may brace once, including a structure target', () => {
    const s = mk(); put(s, 'A', 2, { x: 60, lane: 0, gauge: 100 })
    let r = run(s, 1, [A({ type: 'strike', slot: 2, timing: 'good' })])
    expect(r.state.strikes[0]!.target.kind).toBe('bastion')
    r = run(r.state, 1, [B({ type: 'brace', timing: 'perfect' })])
    expect(ev(r.events, 'brace')).toHaveLength(1)
    expect(ev(run(r.state, 1, [B({ type: 'brace', timing: 'good' })]).events, 'rejected')).toHaveLength(1)
    expect(ev(run(s, 1, [B({ type: 'brace', timing: 'good' })]).events, 'rejected')).toHaveLength(1)
  })
  it('STRIKE-5 damage = power x attack timing x brace x class edge x aptitude; extra effects then apply; never crits', () => {
    const go = (timing: 'miss' | 'good' | 'perfect', brace?: 'miss' | 'good' | 'perfect'): GameEvent => {
      const s = mk(); put(s, 'A', 1, { x: 40, lane: 0, gauge: 100 }); put(s, 'B', 3, { x: 60, lane: 0, hp: 99999 })
      let r = run(s, 1, [A({ type: 'strike', slot: 1, timing })])
      if (brace) r = run(r.state, 1, [B({ type: 'brace', timing: brace })])
      return strikeEvt(run(r.state, 20).events)
    }
    expect(go('perfect').amount).toBe(Math.round(560 * 1.5 * 1.25))
    expect(go('good').amount).toBe(Math.round(560 * 1.25 * 1.25))
    expect(go('miss').amount).toBe(Math.round(560 * 1.25))
    expect(go('perfect', 'good').amount).toBe(Math.round(560 * 1.5 * 0.85 * 1.25))
    expect(go('perfect', 'perfect').amount).toBe(Math.round(560 * 1.5 * 0.7 * 1.25))
    expect(go('perfect', 'miss').amount).toBe(Math.round(560 * 1.5 * 1.25))
    const e = go('good')
    expect(e).not.toHaveProperty('crit')
    const st = mk(); put(st, 'A', 0, { x: 27, lane: 0, gauge: 100 }); put(st, 'B', 3, { x: 40, lane: 0, hp: 99999 })
    const r = run(run(st, 1, [A({ type: 'strike', slot: 0, timing: 'good' })]).state, 20)
    expect(ev(r.events, 'strike')).toHaveLength(1)
    expect(r.state.sides.B.sorties[3]!.stun).toBeGreaterThan(0) // Ram Strike's stun applied after the damage
  })
  it('STRIKE-6 an AI side with no timing input chooses timing by difficulty', () => {
    const s = mk(); put(s, 'A', 1, { x: 40, lane: 0, gauge: 100 }); put(s, 'B', 3, { x: 60, lane: 0 })
    const share = (d: 'easy' | 'normal' | 'hard'): number => {
      let perfect = 0, n = 0
      for (let i = 1; i <= 300; i++) for (const c of aiCommands(s, 'A', d, seedRng(i)).commands) if (c.type === 'strike') { n++; if (c.timing === 'perfect') perfect++ }
      return perfect / n
    }
    expect(share('hard')).toBeGreaterThan(share('normal'))
    expect(share('normal')).toBeGreaterThan(share('easy'))
  })
})

describe('skills and links', () => {
  it('SKILL-1 every trigger fires: onLaunch, onKill, hullBelow, allyDowned, guarding, surge, bastionLost', () => {
    // onLaunch (covered by LAUNCH-3) and Quick Start
    const l = mk(); expect(run(l, 1, [A({ type: 'launch', slot: 2, lane: 0 })]).state.sides.A.sorties[2]!.buffs.some((b) => b.stat === 'speed')).toBe(true)
    // onKill
    const k = mk(); put(k, 'A', 3, { x: 50, lane: 0, hp: 1000 }); put(k, 'B', 2, { x: 52, lane: 0, hp: 1 })
    const kr = run(k, 1)
    expect(ev(kr.events, 'skill').filter((e) => e.trigger === 'onKill')).toHaveLength(1)
    expect(kr.state.sides.A.sorties[3]!.hp).toBe(1150)
    // hullBelow
    const h = altB(); put(h, 'B', 2, { x: 60, lane: 1, hp: 100 })
    const hr = run(h, 3)
    expect(ev(hr.events, 'skill').filter((e) => e.trigger === 'hullBelow')).toHaveLength(1)
    expect(hr.state.sides.B.sorties[2]!.shield).toBeGreaterThan(0)
    // allyDowned
    const a = mk(); put(a, 'A', 3, { x: 50, lane: 0, hp: 100 }); put(a, 'A', 4, { x: 30, lane: 0, hp: 500 })
    const ar = run(a, 1, [B({ type: 'tactic', index: 0, lane: 0, point: 50 })])
    expect(ev(ar.events, 'skill').filter((e) => e.trigger === 'allyDowned')).toHaveLength(1)
    expect(ar.state.sides.A.sorties[4]!.hp).toBe(700)
    // guarding: continuous while at the post
    const g = mk(); put(g, 'A', 0, { x: 27, lane: 0 })
    expect(query.sortieStats(run(g, 1).state, 'A', 0).damageTaken).toBeCloseTo(0.9)
    const away = mk(); put(away, 'A', 0, { x: 45, lane: 0, stun: 1e9 })
    expect(query.sortieStats(run(away, 5).state, 'A', 0).damageTaken).toBe(1)
    // surge, on start and on launch during Surge
    const su = altB(); put(su, 'B', 3, { x: 60, lane: 1 }); su.tick = 1799
    const sr = run(su, 3)
    expect(ev(sr.events, 'skill').filter((e) => e.trigger === 'surge').length).toBeGreaterThanOrEqual(1)
    const late = altB(); late.surge = true; sup(late, 'B', 30)
    expect(ev(run(late, 1, [B({ type: 'launch', slot: 3, lane: 0 })]).events, 'skill').filter((e) => e.trigger === 'surge')).toHaveLength(1)
    // bastionLost
    const bl = altB(); put(bl, 'B', 0, { x: 70, lane: 0 }); bl.sides.B.bastions[1].hp = 0
    const br = run(bl, 1)
    expect(ev(br.events, 'bastionFallen')).toHaveLength(1)
    expect(ev(br.events, 'skill').filter((e) => e.trigger === 'bastionLost')).toHaveLength(1)
    expect(br.state.sides.B.sorties[0]!.buffs.some((b) => b.stat === 'melee')).toBe(true)
  })
  it('SKILL-2 skills fire automatically and emit skill; the player has no command for them', () => {
    const s = mk()
    expect(ev(run(s, 1, [A({ type: 'skill', slot: 0 })]).events, 'rejected')).toHaveLength(1)
    expect(ev(run(s, 1, [A({ type: 'launch', slot: 1, lane: 0 })]).events, 'skill')[0]).toMatchObject({ name: 'First In', side: 'A', slot: 1 })
  })
  it('LINK-1 links by faction count, partner and same Sortie raise stats by a percentage', () => {
    const fc = query.sortieStats(mk(), 'A', 2) // 3 Concord Rigs in the deck
    expect(fc.speed).toBe(Math.round(78 * 1.08))
    const noFc = query.sortieStats(altB(), 'A', 2)
    expect(noFc.speed).toBe(Math.round(78 * 1.08))
    const bDeck = query.sortieStats(altB(), 'B', 0)
    expect(bDeck.links).toEqual([])
    const pa = { sorties: [['FR8', 'FO7'], ['FR4', 'FO3'], ['FR7', 'FO4'], ['FR2', 'FO2'], ['FR5', 'FO8']].map(([rig, operator]) => ({ rig: rig!, operator: operator! })), tactics: ['FT1'] }
    const p = query.sortieStats(mk({ decks: { A: pa, B: pa } }), 'A', 0)
    expect(p.links).toEqual(['Hunt Pair'])
    expect(p.maxHp).toBe(Math.round((750 + 100) * 1.1))
    const ss = { sorties: [['FR1', 'FO1'], ['FR4', 'FO3'], ['FR7', 'FO4'], ['FR2', 'FO2'], ['FR5', 'FO8']].map(([rig, operator]) => ({ rig: rig!, operator: operator! })), tactics: ['FT1'] }
    expect(query.sortieStats(mk({ decks: { A: ss, B: ss } }), 'A', 0).maxHp).toBe(Math.round((800 + 100) * 1.1))
    const rs = { sorties: [['FR9', 'FO9'], ['FR4', 'FO3'], ['FR7', 'FO4'], ['FR2', 'FO2'], ['FR5', 'FO8']].map(([rig, operator]) => ({ rig: rig!, operator: operator! })), tactics: ['FT1'] }
    expect(query.sortieStats(mk({ decks: { A: rs, B: rs } }), 'A', 0).melee).toBe(Math.round((45 + 10) * 1.15))
  })
  it('LINK-2 links are baked at createMatch and listed by query.sortieStats', () => {
    const s = mk()
    const before = query.sortieStats(s, 'A', 2)
    s.sides.A.sorties[0]!.status = 'repair'; s.sides.A.sorties[1]!.status = 'repair'
    const after = query.sortieStats(s, 'A', 2)
    expect(after.speed).toBe(before.speed)
    expect(after.links).toEqual(['Wingmates'])
  })
})

describe('tactics', () => {
  it('TAC-1 a Tactic is usable once, needs valid target fields and costs no Supply', () => {
    const s = mk(); put(s, 'B', 3, { x: 50, lane: 0 })
    const r = run(s, 1, [A({ type: 'tactic', index: 0, lane: 0, point: 50 })])
    expect(r.state.sides.A.supply).toBe(15)
    expect(ev(run(r.state, 1, [A({ type: 'tactic', index: 0, lane: 0, point: 50 })]).events, 'rejected')[0]).toMatchObject({ reason: 'tactic used' })
    expect(ev(run(s, 1, [A({ type: 'tactic', index: 0 })]).events, 'rejected')).toHaveLength(1)
    expect(ev(run(s, 1, [A({ type: 'tactic', index: 1 })]).events, 'rejected')).toHaveLength(1)
    expect(ev(run(s, 1, [A({ type: 'tactic', index: 1, lane: 1 })]).events, 'rejected')).toHaveLength(0)
    expect(ev(run(s, 1, [A({ type: 'tactic', index: 5 })]).events, 'rejected')).toHaveLength(1)
  })
  it('TAC-2 Tactic effects resolve the same tick and emit tactic', () => {
    const s = mk(); put(s, 'B', 3, { x: 50, lane: 0 }); put(s, 'B', 1, { x: 80, lane: 0 })
    const r = run(s, 1, [A({ type: 'tactic', index: 0, lane: 0, point: 50 })])
    expect(ev(r.events, 'tactic')[0]).toMatchObject({ id: 'FT1', side: 'A' })
    expect(r.state.sides.B.sorties[3]!.hp).toBeLessThan(r.state.sides.B.sorties[3]!.def.maxHp)
    expect(r.state.sides.B.sorties[1]!.hp).toBe(r.state.sides.B.sorties[1]!.def.maxHp)
  })
})

describe('effects', () => {
  it('EFF-1 damage is flat; class edge and aptitude apply only when the source is a Sortie', () => {
    const s = mk(); put(s, 'A', 3, { x: 50, lane: 0 }); put(s, 'B', 2, { x: 52, lane: 0 })
    const e = { type: 'damage', area: 'target', amount: 200 } as Effect
    const t = { kind: 'sortie' as const, side: 'B' as const, slot: 2 }
    fx(s, e, ctxA(3, 0, null, t))
    expect(s.sides.B.sorties[2]!.def.maxHp - s.sides.B.sorties[2]!.hp).toBe(Math.round(200 * 1.25 * 1.12))
    const hp = s.sides.B.sorties[2]!.hp
    fx(s, e, ctxA(null, 0, null, t))
    expect(hp - s.sides.B.sorties[2]!.hp).toBe(200)
  })
  it('EFF-2 heal restores up to maximum, on Sorties and Bastions, never a Carrier', () => {
    const s = mk(); put(s, 'A', 3, { x: 50, lane: 0, hp: 1100 })
    fx(s, { type: 'heal', area: 'self', amount: 250 }, ctxA(3))
    expect(s.sides.A.sorties[3]!.hp).toBe(1150)
    s.sides.A.bastions[0].hp = 100
    fx(s, { type: 'heal', area: 'ownBastion', amount: 500 }, ctxA(null, 0))
    expect(s.sides.A.bastions[0].hp).toBe(600)
    s.sides.A.carrier.hp = 100
    fx(s, { type: 'heal', area: 'target', amount: 500 }, ctxA(null, 0, null, { kind: 'carrier', side: 'A' }))
    expect(s.sides.A.carrier.hp).toBe(100)
  })
  it('EFF-3 shield absorbs damage first; one shield at a time, the larger amount wins; it expires', () => {
    const s = mk(); const u = put(s, 'A', 3, { x: 50, lane: 0 })
    const t = { kind: 'sortie' as const, side: 'A' as const, slot: 3 }
    fx(s, { type: 'shield', area: 'self', amount: 400, seconds: 6 }, ctxA(3))
    dealDamage(s, [], t, 300, null)
    expect([u.shield, u.hp]).toEqual([100, 1150])
    fx(s, { type: 'shield', area: 'self', amount: 50, seconds: 6 }, ctxA(3))
    expect(u.shield).toBe(100)
    fx(s, { type: 'shield', area: 'self', amount: 200, seconds: 6 }, ctxA(3))
    expect(u.shield).toBe(200)
    dealDamage(s, [], t, 250, null)
    expect([u.shield, u.hp]).toEqual([0, 1100])
    fx(s, { type: 'shield', area: 'self', amount: 200, seconds: 1 }, ctxA(3))
    expect(run(s, 12).state.sides.A.sorties[3]!.shield).toBe(0)
  })
  it('EFF-4 buff multiplies a named stat for a duration; below 1 on an enemy is a debuff', () => {
    const s = mk(); put(s, 'A', 3, { x: 50, lane: 0 }); put(s, 'B', 1, { x: 60, lane: 0 })
    fx(s, { type: 'buff', area: 'laneEnemies', stat: 'ranged', mult: 0.7, seconds: 2 }, ctxA(3))
    expect(query.sortieStats(s, 'B', 1).rangedNow).toBe(Math.round(105 * 0.7))
    expect(query.sortieStats(run(s, 25).state, 'B', 1).rangedNow).toBe(105)
    fx(s, { type: 'buff', area: 'target', stat: 'damageTaken', mult: 1.3, seconds: 5 }, ctxA(3, 0, null, { kind: 'sortie', side: 'B', slot: 1 }))
    const hp = s.sides.B.sorties[1]!.hp
    dealDamage(s, [], { kind: 'sortie', side: 'B', slot: 1 }, 100, null)
    expect(hp - s.sides.B.sorties[1]!.hp).toBe(130)
  })
  it('EFF-5 stun stops moving and attacking, is capped at 3 s, and grants 4 s of immunity', () => {
    const s = mk(); const u = put(s, 'B', 3, { x: 90, lane: 0 })
    const stun = { type: 'stun', area: 'target', seconds: 10 } as Effect
    const c = ctxA(null, 0, null, { kind: 'sortie', side: 'B', slot: 3 })
    fx(s, stun, c)
    expect(u.stun).toBe(30)
    const r = run(s, 20)
    expect(r.state.sides.B.sorties[3]!.x).toBe(90)
    expect(ev(r.events, 'hit').filter((e) => (e.source as { side: string }).side === 'B')).toHaveLength(0)
    const after = run(s, 31).state
    const v = after.sides.B.sorties[3]!
    expect(v.stun).toBe(0)
    fx(after, stun, c)
    expect(v.stun).toBe(0) // immune
    const later = run(after, 41).state
    fx(later, stun, c)
    expect(later.sides.B.sorties[3]!.stun).toBe(30)
  })
  it('EFF-6 supply adds Supply to the source side, up to the cap', () => {
    const s = mk()
    fx(s, { type: 'supply', amount: 3 }, ctxA(null)); expect(s.sides.A.supply).toBe(18)
    fx(s, { type: 'supply', amount: 99 }, ctxA(null)); expect(s.sides.A.supply).toBe(30)
  })
  it('EFF-7 gauge adds to the Strike gauge of the selected Sorties', () => {
    const s = mk(); put(s, 'A', 3, { x: 50, lane: 0, gauge: 10 }); put(s, 'A', 2, { x: 50, lane: 1, gauge: 10 })
    fx(s, { type: 'gauge', area: 'laneAllies', amount: 25 }, ctxA(3))
    expect([s.sides.A.sorties[3]!.gauge, s.sides.A.sorties[2]!.gauge]).toEqual([35, 10])
    fx(s, { type: 'gauge', area: 'allAllies', amount: 99 }, ctxA(3))
    expect(s.sides.A.sorties[3]!.gauge).toBe(100)
  })
  it('EFF-8 push moves enemy Sorties toward their own end, never past the launch point', () => {
    const s = mk(); put(s, 'B', 3, { x: 80, lane: 0 }); put(s, 'B', 2, { x: 90, lane: 0 })
    fx(s, { type: 'push', area: 'laneEnemies', distance: 8 }, ctxA(null, 0))
    expect([s.sides.B.sorties[3]!.x, s.sides.B.sorties[2]!.x]).toEqual([88, 94])
    put(s, 'A', 3, { x: 30, lane: 0 })
    fx(s, { type: 'push', area: 'laneEnemies', distance: 8 }, { ...ctxA(null, 0), side: 'B' })
    expect(s.sides.A.sorties[3]!.x).toBe(22)
  })
  it('EFF-9 repairTime shortens the remaining repair of downed Sorties, to a minimum of 1 s', () => {
    const s = mk(); s.sides.A.sorties[3]!.status = 'repair'; s.sides.A.sorties[3]!.repairLeft = 300
    s.sides.A.sorties[2]!.status = 'repair'; s.sides.A.sorties[2]!.repairLeft = 12
    fx(s, { type: 'repairTime', seconds: 5 }, ctxA(null))
    expect([s.sides.A.sorties[3]!.repairLeft, s.sides.A.sorties[2]!.repairLeft]).toEqual([250, 10])
    fx(s, { type: 'repairTime', seconds: 100 }, ctxA(null))
    expect([s.sides.A.sorties[3]!.repairLeft, s.sides.A.sorties[2]!.repairLeft]).toEqual([10, 10])
  })
  it('EFF-10 unknown effect types are a data error caught by validate:data, not at run time', async () => {
    const { validateCards } = await import('../../tools/validate-data')
    const bad = JSON.parse(JSON.stringify(mk().sides.A.sorties[0]!.def.ability))
    bad.effects = [{ type: 'explode' }]
    const rig = { id: 'ZZ1', name: 'Bad', chassis: 'bad', faction: 'concord', rarity: 'line', class: 'brawler', cost: 3, hp: 1400, melee: 70, ranged: 30, speed: 40, aptitude: { orbit: 'B', ground: 'B', storm: 'B' }, ability: bad, strike: { name: 's', power: 400, effects: [] } }
    const errors = validateCards([rig as never], [], [])
    expect(errors.join('\n')).toMatch(/allowed values/)
  })
})
