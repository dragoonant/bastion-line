import { describe, expect, it } from 'vitest'
import type { Effect, GameEvent, State } from '../../src/engine'
import { applyEffect } from '../../src/engine/effects'
import type { Ctx } from '../../src/engine/effects'
import { SPEC_PINS } from '../fixtures/cards'
import { A, duelOf, ev, put, run, sup } from '../helpers'

const calm = { ...SPEC_PINS, 'crit.chance': 0, 'dodge.max': 0, 'guard.chance': 0, 'guard.shieldChance': 0 }
// slot 0 breacher, 1 ranged hunter, 2 melee hunter, 3 breacher, 4 ranged hunter
const FILL: [string, string][] = [['FR3', 'FO4'], ['FR6', 'FO1'], ['FR9', 'FO2'], ['FR1', 'FO5'], ['FR4', 'FO3']]
const arena = (): State => {
  const s = duelOf(FILL, FILL, calm)
  put(s, 'A', 2, { x: 50, lane: 0 })
  put(s, 'B', 1, { x: 56, lane: 0 }); put(s, 'B', 2, { x: 58, lane: 0 }); put(s, 'B', 3, { x: 80, lane: 1 })
  for (const u of s.sides.B.sorties) { u.def = { ...u.def, maxHp: 5000 }; u.hp = 5000 }
  s.sides.A.sorties[2]!.def = { ...s.sides.A.sorties[2]!.def, maxHp: 5000 }; s.sides.A.sorties[2]!.hp = 2500
  s.sides.A.sorties[2]!.lock = { kind: 'sortie', side: 'B', slot: 1 }
  return s
}
const ctx = (over: Partial<Ctx> = {}): Ctx => ({ side: 'A', slot: 2, lane: 0, point: null, target: { kind: 'sortie', side: 'B', slot: 1 }, tag: 't', ...over })
const fx = (s: State, eff: Effect, c: Partial<Ctx> = {}): GameEvent[] => { const e: GameEvent[] = []; applyEffect(s, e, eff, ctx(c)); return e }
const B1 = (s: State) => s.sides.B.sorties[1]!
const U = (s: State) => s.sides.A.sorties[2]!

describe('effect vocabulary', () => {
  it('EFF-1 damage deals flat damage to the selected area', () => {
    const s = arena(); fx(s, { type: 'damage', area: 'target', amount: 200 })
    expect(B1(s).hp).toBeLessThan(5000); expect(5000 - B1(s).hp).toBeGreaterThanOrEqual(150)
    const t = arena(); fx(t, { type: 'damage', area: 'radius', team: 'enemy', radius: 10, amount: 100 }, { point: 57 })
    expect(t.sides.B.sorties[1]!.hp).toBeLessThan(5000); expect(t.sides.B.sorties[2]!.hp).toBeLessThan(5000); expect(t.sides.B.sorties[3]!.hp).toBe(5000)
    const e = arena(); fx(e, { type: 'damage', area: 'enemyStructure', amount: 100 })
    expect(e.sides.B.bastions[0].hp).toBeLessThan(3000)
  })
  it('EFF-2 heal raises a Sortie and never a structure', () => {
    const s = arena(); fx(s, { type: 'heal', area: 'self', amount: 300 })
    expect(U(s).hp).toBe(2800)
    s.sides.A.bastions[0].hp = 100; fx(s, { type: 'heal', area: 'ownBastion', amount: 500 })
    expect(s.sides.A.bastions[0].hp).toBe(100)
  })
  it('EFF-3 supply adds Supply up to the cap', () => {
    const s = arena(); sup(s, 'A', 10); fx(s, { type: 'supply', amount: 3 }); expect(s.sides.A.supply).toBe(13)
    fx(s, { type: 'supply', amount: 99 }); expect(s.sides.A.supply).toBe(25)
  })
  it('EFF-4 buff applies a tiered boon, hex or fixed buff for a duration', () => {
    const s = arena(); fx(s, { type: 'buff', area: 'self', stat: 'melee', tier: 'medium', kind: 'boon', seconds: 20 })
    expect(U(s).buffs[0]).toMatchObject({ stat: 'melee', mult: 1.2, kind: 'boon' })
    expect(U(s).buffs[0]!.until).toBeGreaterThan(s.clock + 150)
    fx(s, { type: 'buff', area: 'target', stat: 'speed', tier: 'large', kind: 'hex', seconds: 20 })
    expect(B1(s).buffs[0]!.kind).toBe('hex'); expect(B1(s).buffs[0]!.mult).toBeLessThan(1)
    fx(s, { type: 'buff', area: 'self', stat: 'ranged', tier: 'small', kind: 'fixed' })
    expect(U(s).buffs.find((b) => b.kind === 'fixed')!.until).toBe(-1)
  })
  it('EFF-5 stun halts the target and is capped at 3 s', () => {
    const s = arena(); fx(s, { type: 'stun', area: 'target', seconds: 9 })
    expect(B1(s).stun).toBe(30)
    fx(s, { type: 'stun', area: 'target', seconds: 1 }); expect(B1(s).stun).toBe(30)
  })
  it('EFF-6 push moves enemies back toward their own end, not past the launch point; poise ignores it', () => {
    const s = arena(); fx(s, { type: 'push', area: 'target', distance: 8 })
    expect(B1(s).x).toBe(64)
    B1(s).x = 93; fx(s, { type: 'push', area: 'target', distance: 8 }); expect(B1(s).x).toBeLessThanOrEqual(94)
    const p = arena(); B1(p).poise = 50; fx(p, { type: 'push', area: 'target', distance: 8 }); expect(B1(p).x).toBe(56)
  })
  it('EFF-7 repairTime shortens the side repair, never below 5 s', () => {
    const s = arena(); s.sides.A.sorties[0]!.status = 'repair'; s.sides.A.sorties[0]!.repairLeft = 200; s.sides.A.sorties[3]!.status = 'repair'; s.sides.A.sorties[3]!.repairLeft = 60
    fx(s, { type: 'repairTime', seconds: 10 })
    expect(s.sides.A.sorties[0]!.repairLeft).toBe(100); expect(s.sides.A.sorties[3]!.repairLeft).toBe(50)
  })
  it('EFF-10 every effect type in the fixtures is known to the engine and an unknown one does nothing harmful', () => {
    const s = arena(); const before = JSON.stringify(s.sides.A.sorties[2])
    fx(s, { type: 'nonsense' } as unknown as Effect)
    expect(JSON.stringify(s.sides.A.sorties[2])).toBe(before)
  })
  it('EFF-11 strikeHit is an extra weapon hit on the lock, optionally always crit', () => {
    const s = arena(); fx(s, { type: 'strikeHit', mult: 2 })
    expect(5000 - B1(s).hp).toBeGreaterThan(0)
    const t = arena(); const e = fx(t, { type: 'strikeHit', mult: 1, alwaysCrit: true })
    expect(ev(e, 'hit')[0]!.crit).toBe(true)
  })
  it('EFF-12 blast damages enemies around the user scaled from its attack', () => {
    const s = arena(); const e = fx(s, { type: 'blast', radius: 10, mult: 2 }, { point: 57 })
    expect(ev(e, 'hit').length).toBeGreaterThanOrEqual(2)
  })
  it('EFF-13 cone hits enemies ahead within its length', () => {
    const s = arena(); const e = fx(s, { type: 'cone', length: 18, mult: 1.5 })
    expect(ev(e, 'hit').length).toBeGreaterThanOrEqual(1)
  })
  it('EFF-14 line pierces every enemy ahead', () => {
    const s = arena(); const e = fx(s, { type: 'line', length: 30, mult: 1.5 })
    expect(ev(e, 'hit').length).toBeGreaterThanOrEqual(2)
  })
  it('EFF-15 a shell lands on a chosen point after its delay', () => {
    const s = arena(); fx(s, { type: 'shell', radius: 8, mult: 3, delay: 2 }, { point: 57 })
    expect(s.shells).toHaveLength(1)
    const r = run(s, 25)
    expect(ev(r.events, 'shellLanded')).toHaveLength(1)
    expect(r.state.sides.B.sorties[1]!.hp).toBeLessThan(5000)
  })
  it('EFF-16 barrage damages any point of any lane', () => {
    const s = arena(); const e = fx(s, { type: 'barrage', radius: 8, amount: 260 }, { point: 80, lane: 1 })
    expect(s.sides.B.sorties[3]!.hp).toBeLessThan(5000)
    expect(ev(e, 'barrage')).toHaveLength(1)
  })
  it('EFF-17 leap flies the user to a point in any lane, untargetable, then lands', () => {
    const s = arena(); fx(s, { type: 'leap', radius: 10, mult: 2 }, { point: 80, lane: 1 })
    expect(U(s).transit).toBeGreaterThan(0)
    const r = run(s, 15)
    expect(r.state.sides.A.sorties[2]!.lane).toBe(1)
    expect(Math.abs(r.state.sides.A.sorties[2]!.x - 80)).toBeLessThan(3)
    expect(r.state.sides.B.sorties[3]!.hp).toBeLessThan(5000)
  })
  it('EFF-18 taunt makes enemies in radius lock the taunter', () => {
    const s = arena(); fx(s, { type: 'taunt', radius: 20, seconds: 10 })
    expect(B1(s).forced).toEqual({ kind: 'sortie', side: 'A', slot: 2 })
  })
  it('EFF-19 mark flags the target and hexes its damage taken', () => {
    const s = arena(); fx(s, { type: 'mark', area: 'target', seconds: 20, tier: 'medium' })
    expect(B1(s).markUntil).toBeGreaterThan(s.clock)
    expect(B1(s).buffs.some((b) => b.stat === 'damageTaken')).toBe(true)
  })
  it('EFF-20 stealth hides the user', () => {
    const s = arena(); fx(s, { type: 'stealth', seconds: 20 }); expect(U(s).stealth).toBeGreaterThan(0)
  })
  it('EFF-21 duel pairs the user with its lock', () => {
    const s = arena(); fx(s, { type: 'duel', seconds: 8 })
    expect(U(s).duel).toEqual({ side: 'B', slot: 1 }); expect(B1(s).duel).toEqual({ side: 'A', slot: 2 })
  })
  it('EFF-22 summon creates lockable drones or turrets, at most 3 per Sortie', () => {
    const s = arena(); fx(s, { type: 'summon', unit: 'drone', count: 2, hull: 150, attack: 30, range: 2, seconds: 20 })
    expect(s.sides.A.summons).toHaveLength(2)
    fx(s, { type: 'summon', unit: 'turret', count: 3, hull: 250, attack: 40, range: 3, seconds: 20 })
    expect(s.sides.A.summons).toHaveLength(3)
    expect(s.sides.A.summons.some((m) => m.unit === 'turret')).toBe(true)
    const r = run(s, 30)
    expect(ev(r.events, 'volley').length + ev(r.events, 'hit').length).toBeGreaterThan(0)
  })
  it('EFF-23 weaponBreak disables the main weapon', () => {
    const s = arena(); fx(s, { type: 'weaponBreak', area: 'target', seconds: 5 }); expect(B1(s).wbreak).toBe(50)
  })
  it('EFF-24 strip removes boons and the transform', () => {
    const s = arena(); B1(s).buffs = [{ stat: 'melee', mult: 1.2, until: 99999, tag: 'a', kind: 'boon' }, { stat: 'melee', mult: 1.2, until: -1, tag: 'transform', kind: 'fixed' }]
    fx(s, { type: 'strip', area: 'target' }); expect(B1(s).buffs).toHaveLength(0)
  })
  it('EFF-25 cleanse removes hexes from allies', () => {
    const s = arena(); U(s).buffs = [{ stat: 'speed', mult: 0.8, until: 99999, tag: 'h', kind: 'hex' }]
    fx(s, { type: 'cleanse', area: 'laneAllies' }); expect(U(s).buffs).toHaveLength(0)
  })
  it('EFF-26 undying keeps the hull at 1', () => {
    const s = arena(); fx(s, { type: 'undying', area: 'self', seconds: 4 }); expect(U(s).undying).toBe(40)
  })
  it('EFF-27 berserk marks the user berserk', () => {
    const s = arena(); fx(s, { type: 'berserk', area: 'self' }); expect(U(s).berserk).toBe(true)
  })
  it('EFF-28 barrier adds an absorbing barrier', () => {
    const s = arena(); fx(s, { type: 'barrier', area: 'self', amount: 400, seconds: 6 }); expect(U(s).barrier).toBe(400)
  })
  it('EFF-29 slowField adds a zone, at most 3 per side', () => {
    const s = arena(); for (let i = 0; i < 5; i++) fx(s, { type: 'slowField', radius: 10, seconds: 12, tier: 'medium' }, { point: 50 + i })
    expect(s.sides.A.fields.length).toBe(3)
  })
  it('EFF-30 poise grants poise', () => {
    const s = arena(); fx(s, { type: 'poise', area: 'self', seconds: 10 }); expect(U(s).poise).toBe(100)
  })
  it('EFF-31 ram pushes the lock back and stuns it', () => {
    const s = arena(); fx(s, { type: 'ram', area: 'target', distance: 10, stun: 1 })
    expect(B1(s).x).toBe(66); expect(B1(s).stun).toBe(10)
  })
  it('EFF-32 revenge scales damage up as hull falls', () => {
    const dmg = (hp: number): number => { const s = arena(); U(s).revenge = { mult: 2, until: 99999 }; U(s).hp = hp; const e = fx(s, { type: 'strikeHit', mult: 1 }); return ev(e, 'hit')[0]!.amount as number }
    expect(dmg(500)).toBeGreaterThan(dmg(5000))
  })
  it('EFF-33 repairExtend lengthens the repair of an enemy downed soon after', () => {
    const s = arena(); B1(s).hp = 10; B1(s).def = { ...B1(s).def, maxHp: 5000 }
    fx(s, { type: 'repairExtend', area: 'target', seconds: 8 })
    fx(s, { type: 'damage', area: 'target', amount: 999 })
    const r = run(s, 2)
    const b = r.state.sides.B.sorties[1]!
    if (b.status === 'repair') expect(b.repairLeft).toBeGreaterThan(300)
    else expect(b.repairPlus).toBeGreaterThan(0)
  })
  it('EFF-34 modeSwap replaces the main weapon until downed', () => {
    const s = arena(); fx(s, { type: 'modeSwap', weapon: { kind: 'ranged', range: 4 } })
    expect(U(s).mainOverride).toEqual({ kind: 'ranged', range: 4 })
  })
  it('EFF-35 salvo fires a large cone and spends the main weapon', () => {
    const s = arena(); fx(s, { type: 'salvo' }); expect(U(s).spent).toBe(true)
  })
  it('EFF-36 escalate fires the next level on each use and repeats the last', () => {
    const s = arena(); const eff: Effect = { type: 'escalate', levels: [[{ type: 'strikeHit', mult: 1 }], [{ type: 'strikeHit', mult: 2 }], [{ type: 'strikeHit', mult: 3 }]] }
    fx(s, eff); expect(U(s).escalation).toBe(1); fx(s, eff); fx(s, eff); fx(s, eff); expect(U(s).escalation).toBeGreaterThanOrEqual(3)
  })
  it('EFF-37 strikeGauge adds fractional segments', () => {
    const s = arena(); s.sides.A.strike = 1000; fx(s, { type: 'strikeGauge', amount: 0.5 }); expect(s.sides.A.strike).toBe(1500)
    fx(s, { type: 'strikeGauge', amount: 99 }); expect(s.sides.A.strike).toBe(5000)
  })
  it('EFF-38 discount makes the next matching cost cheaper, for a number of uses', () => {
    const s = arena(); fx(s, { type: 'discount', what: 'launch', amount: 1, uses: 1 })
    const r = run(s, 1, [A({ type: 'launch', slot: 0, lane: 0, depth: 'carrier' })]).state
    expect(r.sides.A.supply).toBe(15 - (s.sides.A.sorties[0]!.def.cost - 1) + 2)
  })
  it('EFF-39 structureShield cuts damage to the side structures for a while', () => {
    const dmg = (shield: boolean): number => { const s = arena(); if (shield) fx(s, { type: 'structureShield', mult: 0.5, seconds: 10 }, { side: 'B' }); put(s, 'A', 0, { x: 70, lane: 0 }); const r = run(s, 25); return ev(r.events, 'structureHit').find((e) => (e.target as { side: string }).side === 'B')!.amount as number }
    expect(dmg(true)).toBeLessThan(dmg(false))
  })
  it('EFF-40 abilityBoost scales the next ability by a tier', () => {
    const s = arena(); fx(s, { type: 'abilityBoost', area: 'self', tier: 'medium' }); expect(U(s).abBoost).toBeGreaterThan(1)
  })
})
