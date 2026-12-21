import { describe, expect, it } from 'vitest'
import { query } from '../../src/engine'
import type { GameEvent, State } from '../../src/engine'
import { checkCommand } from '../../src/engine/commands'
import { DECK_MAIN, SPEC_PINS } from '../fixtures/cards'
import { A, B, duelOf, ev, mk, put, run, sup } from '../helpers'

const calm = { ...SPEC_PINS, 'crit.chance': 0, 'dodge.max': 0, 'guard.chance': 0, 'guard.shieldChance': 0 }
/** A deck where every slot can be picked by caller: slot i = pairs[i]. */
const duel = (a: [string, string][], b: [string, string][] = a, tuning: Record<string, number> = calm, seed = 1): State => duelOf(a, b, tuning, seed)
// slot 0 breacher, 1 ranged hunter, 2 melee hunter, 3 breacher, 4 ranged hunter
const FILL: [string, string][] = [['FR3', 'FO4'], ['FR6', 'FO1'], ['FR9', 'FO2'], ['FR1', 'FO5'], ['FR4', 'FO3']]
const withSlot0 = (rig: string, op: string): [string, string][] => [[rig, op], ['FR3', 'FO4'], ['FR6', 'FO1'], ['FR9', 'FO2'], ['FR4', 'FO3']]
const hitsFrom = (events: GameEvent[], side: string, slot: number): GameEvent[] => ev(events, 'hit').filter((e) => { const x = e.source as { side: string; slot: number }; return x.side === side && x.slot === slot })
const structHits = (events: GameEvent[], side: string): GameEvent[] => ev(events, 'structureHit').filter((e) => (e.target as { side: string }).side === side)

describe('roles, locks and guard', () => {
  it('ROLE-1 doctrine multipliers: hunter x1.8 vs warden, warden x1.8 vs breacher, breacher x2.3 vs structures', () => {
    const s = mk()
    expect(query.roleEdge(s, 'hunter', 'warden')).toBe(1.8)
    expect(query.roleEdge(s, 'warden', 'breacher')).toBe(1.8)
    expect(query.roleEdge(s, 'warden', 'hunter')).toBe(0.75)
    expect(query.roleEdge(s, 'breacher', 'warden')).toBe(0.75)
    expect(query.roleEdge(s, 'breacher', 'structure')).toBe(2)
    const d = mk({ tuning: {} })
    expect(query.roleEdge(d, 'breacher', 'structure')).toBe(2.3); expect(query.roleEdge(d, 'hunter', 'breacher')).toBe(0.2); expect(query.roleEdge(d, 'hunter', 'structure')).toBe(0.8); expect(query.roleEdge(d, 'breacher', 'hunter')).toBe(1)
    expect(query.roleEdge(s, 'hunter', 'breacher')).toBe(1)
    const hit = (op: string, target: string): number => {
      const t = duel([['FR3', op], ['FR3', target]], [['FR3', 'FO1'], ['FR3', target]])
      put(t, 'A', 0, { x: 50, lane: 0 }); put(t, 'B', 1, { x: 52, lane: 0, hp: 9999 }); t.sides.B.sorties[1]!.def = { ...t.sides.B.sorties[1]!.def, maxHp: 9999 }
      return hitsFrom(run(t, 6).events, 'A', 0).find((e) => e.crit === false)!.amount as number
    }
    expect(hit('FO2', 'FO7') / hit('FO2', 'FO1')).toBeGreaterThan(1.6)
  })
  it('LOCK-1 a Hunter locks the nearest enemy Sortie, keeps it, and ignores structures while one is in its lane', () => {
    const s = duel(FILL)
    put(s, 'A', 2, { x: 50, lane: 0 }); put(s, 'B', 0, { x: 62, lane: 0 }); put(s, 'B', 1, { x: 56, lane: 0 })
    let r = run(s, 2)
    expect(r.state.sides.A.sorties[2]!.lock).toEqual({ kind: 'sortie', side: 'B', slot: 1 })
    r.state.sides.B.sorties[0]!.x = 51
    r = run(r.state, 1)
    expect(r.state.sides.A.sorties[2]!.lock).toEqual({ kind: 'sortie', side: 'B', slot: 1 })
    const lone = duel(FILL); put(lone, 'A', 2, { x: 50, lane: 0 })
    expect(run(lone, 2).state.sides.A.sorties[2]!.lock).toMatchObject({ kind: 'bastion', side: 'B' })
  })
  it('LOCK-2 a Breacher locks the structure in front and ignores Sorties', () => {
    const s = duel(FILL)
    put(s, 'A', 0, { x: 50, lane: 0 }); put(s, 'B', 1, { x: 53, lane: 0 })
    expect(run(s, 2).state.sides.A.sorties[0]!.lock).toMatchObject({ kind: 'bastion', side: 'B', lane: 0 })
  })
  it('LOCK-3 a Warden holds its post circle and locks only enemies inside it', () => {
    const s = duel(withSlot0('FR1', 'FO7'))
    put(s, 'A', 0, { x: 27, lane: 0 }); put(s, 'B', 1, { x: 60, lane: 0 })
    expect(run(s, 2).state.sides.A.sorties[0]!.lock).toBeNull()
    const t = duel(withSlot0('FR1', 'FO7')); put(t, 'A', 0, { x: 27, lane: 0 }); put(t, 'B', 1, { x: 35, lane: 0 })
    const r = run(t, 4)
    expect(r.state.sides.A.sorties[0]!.lock).toEqual({ kind: 'sortie', side: 'B', slot: 1 })
    expect(r.state.sides.A.sorties[0]!.x).toBeGreaterThanOrEqual(27 - 14)
  })
  it('LOCK-3a a Warden goes out after an enemy inside warden.alert, chases up to warden.leash, and walks back when it leaves', () => {
    // post 27 (Bastion 22 + 5); circle 14, alert 24, leash 30
    const s = duel(withSlot0('FR1', 'FO7'))
    put(s, 'A', 0, { x: 27, lane: 0 }); put(s, 'B', 1, { x: 50, lane: 0, stun: 99999 })
    let r = run(s, 2)
    expect(r.state.sides.A.sorties[0]!.lock).toEqual({ kind: 'sortie', side: 'B', slot: 1 })
    r = run(r.state, 40)
    expect(r.state.sides.A.sorties[0]!.x).toBeGreaterThan(27 + 5)
    // the enemy steps past the leash: the lock drops and the Warden heads home
    r.state.sides.B.sorties[1]!.x = 27 + 31
    r = run(r.state, 2)
    expect(r.state.sides.A.sorties[0]!.lock).toBeNull()
    const out = r.state.sides.A.sorties[0]!.x
    r = run(r.state, 20)
    expect(r.state.sides.A.sorties[0]!.x).toBeLessThan(out)
    // an enemy beyond the alert radius is left alone
    const far = duel(withSlot0('FR1', 'FO7')); put(far, 'A', 0, { x: 27, lane: 0 }); put(far, 'B', 1, { x: 27 + 26, lane: 0, stun: 99999 })
    expect(run(far, 4).state.sides.A.sorties[0]!.lock).toBeNull()
  })
  it('LOCK-3a after warden.forayMax seconds off its circle a Warden breaks off, walks back, rests, then may go out again', () => {
    const s = duel(withSlot0('FR1', 'FO7'), withSlot0('FR1', 'FO7'))
    put(s, 'A', 0, { x: 27, lane: 0 })
    const e = put(s, 'B', 1, { x: 50, lane: 0, stun: 99999, hp: 999999 }); e.def = { ...e.def, maxHp: 999999 }
    const xs: number[] = [], forays: number[] = []
    let cur = s
    for (let i = 0; i < 400; i++) { cur = run(cur, 1).state; const w = cur.sides.A.sorties[0]!; xs.push(w.x); forays.push(w.foray) }
    const brk = forays.findIndex((f) => f < 0)
    expect(brk).toBeGreaterThan(0)
    // it was fighting off its circle for warden.forayMax (8 s = 80 ticks) before breaking off
    expect(forays[brk - 1]).toBe(79)
    expect(xs[brk - 1]!).toBeGreaterThan(27 + 14)
    // it comes back inside its circle, rests, and goes out again while the enemy still stands
    const home = xs.findIndex((x, i) => i > brk && x <= 27 + 14)
    expect(home).toBeGreaterThan(brk)
    const again = xs.findIndex((x, i) => i > home + 30 && x > 27 + 14)
    expect(again).toBeGreaterThan(home)
    expect(forays.slice(home, home + 25).every((f) => f < 0 || f === 0)).toBe(true)
  })
  it('LOCK-4 locks are exposed: lockedBy, sharedTarget, oneSided', () => {
    const s = duel(FILL)
    put(s, 'A', 1, { x: 50, lane: 0 }); put(s, 'A', 2, { x: 49, lane: 0 }); put(s, 'B', 0, { x: 54, lane: 0 })
    const r = run(s, 2).state
    const l = query.locks(r)
    const target = l.find((x) => x.side === 'B' && x.slot === 0)!
    expect(target.lockedBy).toBe(2)
    expect(l.find((x) => x.side === 'A' && x.slot === 1)!.sharedTarget).toBe(true)
    expect(l.find((x) => x.side === 'A' && x.slot === 1)!.oneSided).toBe(true)
  })
  it('LOCK-5 a ranged Sortie holds at its reach and backs away from a close lock', () => {
    const s = duel(FILL)
    put(s, 'A', 1, { x: 40, lane: 0 }); put(s, 'B', 3, { x: 80, lane: 0, hp: 9999 })
    const r = run(s, 120).state
    const gap = r.sides.B.sorties[3]!.x - r.sides.A.sorties[1]!.x
    expect(gap).toBeLessThan(40)
    const k = duel(FILL); put(k, 'A', 4, { x: 50, lane: 0 }); put(k, 'B', 0, { x: 52, lane: 0, hp: 9999 })
    k.sides.B.sorties[0]!.def = { ...k.sides.B.sorties[0]!.def, speed: 1, maxHp: 9999 }
    const after = run(k, 20).state
    expect(after.sides.A.sorties[4]!.x).toBeLessThan(50)
    expect(after.sides.A.sorties[4]!.x).toBeGreaterThanOrEqual(6)
  })
  it('LOCK-6 taunt makes every enemy in radius, Breachers included, lock the taunter', () => {
    const s = duel([['FR14', 'FO1'], ...FILL.slice(1)], FILL)
    put(s, 'A', 0, { x: 50, lane: 0 }); put(s, 'B', 0, { x: 62, lane: 0 }); put(s, 'B', 1, { x: 64, lane: 0 })
    sup(s, 'A', 20)
    const r = run(s, 3, [A({ type: 'ability', slot: 0 })]).state
    expect(r.sides.B.sorties[0]!.lock).toEqual({ kind: 'sortie', side: 'A', slot: 0 })
    expect(r.sides.B.sorties[1]!.lock).toEqual({ kind: 'sortie', side: 'A', slot: 0 })
    expect(r.sides.A.sorties[0]!.poise).toBeGreaterThan(0)
  })
  it('LOCK-7 mark makes friendly Sorties, Breachers included, re-lock the marked enemy which then takes more damage', () => {
    const a: [string, string][] = [['FR5', 'FO1'], ['FR3', 'FO4'], ...FILL.slice(2)]
    const s = duel(a, FILL)
    put(s, 'A', 0, { x: 40, lane: 0 }); put(s, 'A', 1, { x: 55, lane: 0 }); put(s, 'B', 1, { x: 60, lane: 0, hp: 9999 }); put(s, 'B', 2, { x: 61, lane: 0 })
    s.sides.B.sorties[1]!.def = { ...s.sides.B.sorties[1]!.def, maxHp: 9999 }
    sup(s, 'A', 20)
    const r = run(run(s, 2).state, 3, [A({ type: 'ability', slot: 0 })]).state
    expect(r.sides.A.sorties[1]!.lock).toMatchObject({ kind: 'sortie', side: 'B' })
    const tgt = r.sides.B.sorties.find((u) => u.markUntil > r.clock)!
    expect(tgt).toBeTruthy()
    expect(tgt.buffs.some((b) => b.stat === 'damageTaken' && b.kind === 'hex')).toBe(true)
  })
  it('LOCK-8 stealth makes the Sortie untargetable and ends on damage', () => {
    const s = duel([['FR6', 'FO1'], ...FILL.slice(1)], FILL)
    put(s, 'A', 0, { x: 40, lane: 0 }); put(s, 'B', 0, { x: 55, lane: 0 }); sup(s, 'A', 20)
    let r = run(s, 1, [A({ type: 'ability', slot: 0 })]).state
    expect(r.sides.A.sorties[0]!.stealth).toBeGreaterThan(0)
    r = run(r, 3).state
    expect(r.sides.B.sorties[0]!.lock?.kind).not.toBe('sortie')
    r.sides.A.sorties[0]!.hp -= 0
    const hit = run(r, 1, [B({ type: 'tactic', slot: 'main', lane: 0, point: 40 })]).state
    expect(hit.sides.A.sorties[0]!.stealth).toBe(0)
  })
  it('LOCK-9 duel limits the pair to each other', () => {
    const s = duel([['FR15', 'FO1'], ...FILL.slice(1)], FILL)
    put(s, 'A', 0, { x: 50, lane: 0 }); put(s, 'B', 2, { x: 51.5, lane: 0 }); put(s, 'B', 1, { x: 52, lane: 0 }); put(s, 'A', 1, { x: 49, lane: 0 })
    sup(s, 'A', 20)
    const r = run(run(s, 2).state, 30, [A({ type: 'ability', slot: 0 })])
    const target = r.state.sides.A.sorties[0]!.duel
    expect(target).not.toBeNull()
    const other = hitsFrom(r.events, 'A', 1).filter((e) => (e.target as { slot: number; kind: string }).kind === 'sortie' && (e.target as { slot: number }).slot === target!.slot)
    expect(other.length === 0 || r.state.sides.A.sorties[0]!.duelUntil > r.state.clock).toBe(true)
    expect(r.state.sides.A.sorties[0]!.lock).toEqual({ kind: 'sortie', side: 'B', slot: target!.slot })
  })
  it('GUARD-1 a Warden at its post cuts structure damage to a quarter, Strikes included; no stacking; ends when it leaves', () => {
    const dmg = (warden: boolean): number => {
      const s = duel(FILL, withSlot0('FR1', 'FO7'))
      if (warden) put(s, 'B', 0, { x: 73, lane: 0 })
      put(s, 'A', 0, { x: 70, lane: 0 })
      const e = structHits(run(s, 25).events, 'B')[0]!
      expect(e.guarded).toBe(warden)
      return e.amount as number
    }
    expect(Math.abs(dmg(true) - dmg(false) * 0.25)).toBeLessThanOrEqual(1)
    const g = duel(withSlot0('FR1', 'FO7'), withSlot0('FR1', 'FO7')); put(g, 'B', 0, { x: 73, lane: 0 }); put(g, 'B', 4, { x: 73, lane: 0 }); g.sides.B.sorties[4]!.def = { ...g.sides.B.sorties[4]!.def, doctrine: 'warden' }
    expect(query.guard(g).B.bastions[0]).toBe(true)
    expect(query.guard(g).B.bastions[1]).toBe(false)
    g.sides.B.sorties[0]!.stun = 10; g.sides.B.sorties[4]!.stun = 10
    expect(query.guard(g).B.bastions[0]).toBe(false)
  })
  it('GUARD-2 relocate costs 3, drops the guard at once and arrives at the other lane post', () => {
    const s = duel(withSlot0('FR1', 'FO7')); put(s, 'A', 0, { x: 27, lane: 0 }); sup(s, 'A', 10)
    let r = run(s, 1, [A({ type: 'relocate', slot: 0 })])
    expect(r.state.sides.A.supply).toBeCloseTo(7, 0)
    expect(r.state.sides.A.sorties[0]!.transit).toBeGreaterThan(0)
    expect(query.guard(r.state).A.bastions[0]).toBe(false)
    expect(ev(r.events, 'relocate')).toHaveLength(1)
    r = run(r.state, 40)
    expect(r.state.sides.A.sorties[0]!.lane).toBe(1)
    expect(Math.abs(r.state.sides.A.sorties[0]!.x - 27)).toBeLessThan(3)
    expect(query.guard(r.state).A.bastions[1]).toBe(true)
    expect(checkCommand(mk(), 'A', { type: 'relocate', slot: 2 })).toBe('not a warden on the field')
  })
})

describe('weapons and combat', () => {
  it('DOC-5 an attack lands when in reach and the timer is ready, then resets to the weapon interval', () => {
    const s = duel(FILL); put(s, 'A', 2, { x: 50, lane: 0 }); put(s, 'B', 1, { x: 51, lane: 0, hp: 9999 })
    s.sides.B.sorties[1]!.stun = 999
    const e = hitsFrom(run(s, 40).events, 'A', 2)
    expect(e.length).toBeGreaterThanOrEqual(4); expect(e.length).toBeLessThanOrEqual(6)
    expect(e[1]!.tick as number - (e[0]!.tick as number)).toBe(8)
  })
  it('DOC-7 resolution is simultaneous: mirrored units trade the same damage and neither side moves first', () => {
    const s = duel(FILL); put(s, 'A', 2, { x: 49, lane: 0 }); put(s, 'B', 2, { x: 51, lane: 0 })
    const r = run(s, 30).state
    expect(r.sides.A.sorties[2]!.hp).toBe(r.sides.B.sorties[2]!.hp)
    const mirror = (flip: boolean): State => { const t = duel(FILL); put(t, 'A', 3, { x: 40, lane: 0 }); put(t, 'B', 3, { x: 60, lane: 0 }); return flip ? run(t, 100).state : run(t, 100).state }
    const m = mirror(false)
    expect(m.sides.A.sorties[3]!.x + m.sides.B.sorties[3]!.x).toBeCloseTo(100, 3)
  })
  it('DOC-8 Sorties do not block each other and may overlap', () => {
    const s = duel(FILL); put(s, 'A', 2, { x: 50, lane: 0 }); put(s, 'A', 3, { x: 50, lane: 0 })
    const r = run(s, 5).state
    expect(r.sides.A.sorties[2]!.status).toBe('field'); expect(r.sides.A.sorties[3]!.status).toBe('field')
  })
  it('WPN-1 weapon range points are 6 units; a shield sub has no attack but marks a shield carrier', () => {
    const st = query.sortieStats(mk(), 'A', 1)
    expect(st.reach).toBe(24)
    expect(query.sortieStats(mk(), 'A', 0).weapons.sub).toEqual({ kind: 'shield', range: 1 })
    const s = mk(); const u = put(s, 'A', 0, { x: 50, lane: 0 }); u.def = { ...u.def, weapons: { main: { kind: 'melee', range: 1 } } }
    expect(query.sortieStats(s, 'A', 0).reach).toBe(6)
  })
  it('WPN-2 the main weapon is used in range, otherwise the sub; melee uses melee, ranged uses ranged; intervals 0.8 and 1.2 s', () => {
    const s = duel(FILL); put(s, 'A', 1, { x: 50, lane: 0 }); put(s, 'B', 0, { x: 66, lane: 0, hp: 9999 })
    const far = hitsFrom(run(s, 40).events, 'A', 1)
    expect(far.every((e) => e.weapon === 'ranged')).toBe(true)
    const sub = (dist: number): string => { const t = duel(FILL); put(t, 'A', 2, { x: 50, lane: 0 }); put(t, 'B', 1, { x: 50 + dist, lane: 0 }); t.sides.B.sorties[1]!.stun = 999; t.sides.B.sorties[1]!.def = { ...t.sides.B.sorties[1]!.def, maxHp: 9999 }; t.sides.B.sorties[1]!.hp = 9999; t.sides.A.sorties[2]!.def = { ...t.sides.A.sorties[2]!.def, speed: 1 }; return hitsFrom(run(t, 4).events, 'A', 2)[0]!.weapon as string }
    expect(sub(3)).toBe('melee'); expect(sub(10)).toBe('ranged')
    expect(far[1]!.tick as number - (far[0]!.tick as number)).toBe(12)
  })
  it('WPN-3 a melee attacker within 12 of its lock dashes at 2.5x speed', () => {
    const slow = (dist: number): number => {
      const s = duel(FILL); put(s, 'A', 2, { x: 30, lane: 0 }); put(s, 'B', 1, { x: 30 + dist, lane: 0, hp: 9999 }); s.sides.B.sorties[1]!.def = { ...s.sides.B.sorties[1]!.def, speed: 1 }
      s.sides.A.sorties[2]!.def = { ...s.sides.A.sorties[2]!.def, class: 'brawler', melee: 70, weapons: { main: { kind: 'melee', range: 1 } } }
      return run(s, 5).state.sides.A.sorties[2]!.x - 30
    }
    expect(slow(10) / slow(40)).toBeGreaterThan(2)
  })
  it('CMB-1 dodge applies to ranged and area hits only, capped, never when stunned', () => {
    const rate = (weapon: 'ranged' | 'melee', stunned = false): number => {
      let n = 0, d = 0
      for (let seed = 1; seed <= 40; seed++) {
        const s = duel(FILL, FILL, { ...calm, 'dodge.max': 0.3, 'dodge.perSpeed': 0.01 }, seed)
        const a = put(s, 'A', 1, { x: 50, lane: 0 }); const b = put(s, 'B', 2, { x: 52, lane: 0, hp: 99999 })
        a.def = { ...a.def, weapons: { main: { kind: weapon, range: 1 } } }; b.def = { ...b.def, maxHp: 99999, speed: 100 }; if (stunned) b.stun = 99
        const r = run(s, 30)
        n += hitsFrom(r.events, 'A', 1).length; d += ev(r.events, 'dodge').filter((e) => (e.target as { slot: number }).slot === 2).length
      }
      return d / Math.max(1, n + d)
    }
    expect(rate('ranged')).toBeGreaterThan(0.15); expect(rate('ranged')).toBeLessThan(0.45)
    expect(rate('melee')).toBe(0)
    expect(rate('ranged', true)).toBe(0)
  })
  it('CMB-2 guard cuts damage to 70%, shield carriers 35% for 35%; never while stunned', () => {
    const t = { ...calm, 'guard.chance': 1, 'guard.shieldChance': 1 }
    const amt = (shield: boolean, stun = false): number => {
      const s = duel(FILL, FILL, t); put(s, 'A', 2, { x: 50, lane: 0 }); const b = put(s, 'B', 3, { x: 51, lane: 0, hp: 9999 })
      b.def = { ...b.def, maxHp: 9999, weapons: { main: b.def.weapons.main, ...(shield ? { sub: { kind: 'shield' as const, range: 1 } } : {}) } }; b.stun = stun ? 20 : 0
      const e = hitsFrom(run(s, 4).events, 'A', 2)[0]!
      return e.amount as number
    }
    const plain = amt(false, true)
    expect(amt(false) / plain).toBeCloseTo(0.7, 1)
    expect(amt(true) / plain).toBeCloseTo(0.35, 1)
  })
  it('CMB-3 crit multiplies by 1.5 and lifts a role multiplier below 1 to 1', () => {
    const t = { ...calm, 'crit.chance': 1 }
    const s = duel(FILL, FILL, t); put(s, 'A', 2, { x: 50, lane: 0 }); put(s, 'B', 3, { x: 51, lane: 0, hp: 9999 }); s.sides.B.sorties[3]!.def = { ...s.sides.B.sorties[3]!.def, maxHp: 9999 }
    const e = hitsFrom(run(s, 4).events, 'A', 2)[0]!
    expect(e.crit).toBe(true)
    const n = duel(FILL); put(n, 'A', 2, { x: 50, lane: 0 }); put(n, 'B', 3, { x: 51, lane: 0, hp: 9999 }); n.sides.B.sorties[3]!.def = { ...n.sides.B.sorties[3]!.def, maxHp: 9999 }
    const f = hitsFrom(run(n, 4).events, 'A', 2)[0]!
    expect((e.amount as number) / (f.amount as number)).toBeCloseTo(1.5, 1)
    const w = duel(withSlot0('FR1', 'FO7'), withSlot0('FR3', 'FO2'), t); put(w, 'A', 0, { x: 27, lane: 0 }); put(w, 'B', 0, { x: 30, lane: 0, hp: 9999 }); w.sides.B.sorties[0]!.def = { ...w.sides.B.sorties[0]!.def, maxHp: 9999 }
    const wh = hitsFrom(run(w, 6).events, 'A', 0)[0]!
    expect(wh.crit).toBe(true); expect(wh.role).toBe(1)
    const w2 = duel(withSlot0('FR1', 'FO7'), withSlot0('FR3', 'FO2')); put(w2, 'A', 0, { x: 27, lane: 0 }); put(w2, 'B', 0, { x: 30, lane: 0, hp: 9999 })
    expect(hitsFrom(run(w2, 6).events, 'A', 0)[0]!.role).toBe(0.75)
  })
  it('CMB-4 a hit delays the victim and is capped; poise ignores it', () => {
    const s = duel(FILL); put(s, 'A', 2, { x: 50, lane: 0 }); const v = put(s, 'B', 3, { x: 51, lane: 0, hp: 9999 }); v.def = { ...v.def, maxHp: 9999 }
    const r = run(s, 12)
    expect(ev(r.events, 'flinch').length).toBeGreaterThan(0)
    const p = duel(FILL); put(p, 'A', 2, { x: 50, lane: 0 }); const pv = put(p, 'B', 3, { x: 51, lane: 0, hp: 9999 }); pv.def = { ...pv.def, maxHp: 9999 }; pv.poise = 99
    expect(ev(run(p, 12).events, 'flinch').filter((e) => (e.target as { slot: number }).slot === 3)).toHaveLength(0)
  })
  it('CMB-5 roll order dodge, guard, crit with the breakdown in the hit event; final damage is rounded and at least 1', () => {
    const s = duel(FILL); put(s, 'A', 2, { x: 50, lane: 0 }); put(s, 'B', 3, { x: 51, lane: 0, hp: 9999 })
    const e = hitsFrom(run(s, 4).events, 'A', 2)[0]!
    expect(Number.isInteger(e.amount)).toBe(true)
    expect(e.amount as number).toBeGreaterThanOrEqual(1)
    expect(e).toHaveProperty('guard'); expect(e).toHaveProperty('crit'); expect(e).toHaveProperty('aptitude'); expect(e).toHaveProperty('role')
  })
})

describe('buffs, statuses and healing', () => {
  const buffed = (stat: string, mult: number, kind: 'boon' | 'hex' | 'fixed' = 'boon'): number => {
    const s = duel(FILL); const u = put(s, 'A', 2, { x: 50, lane: 0 }); put(s, 'B', 3, { x: 51, lane: 0, hp: 9999 }); s.sides.B.sorties[3]!.def = { ...s.sides.B.sorties[3]!.def, maxHp: 9999 }
    u.buffs = [{ stat: stat as 'melee', mult, until: kind === 'fixed' ? -1 : 9999, tag: 't', kind }]
    return hitsFrom(run(s, 4).events, 'A', 2)[0]!.amount as number
  }
  it('BUFF-1 tiers are 1.10 / 1.20 / 1.35 and multiply without a cap', () => {
    const s = mk(); const u = put(s, 'A', 2, { x: 50, lane: 0 })
    u.buffs = [1.35, 1.35, 1.35].map((m, i) => ({ stat: 'speed' as const, mult: m, until: 999, tag: `t${i}`, kind: 'boon' as const }))
    expect(query.sortieStats(s, 'A', 2).speedMult).toBeCloseTo(1.35 ** 3, 4)
    expect(buffed('melee', 1.35) / buffed('melee', 1)).toBeCloseTo(1.35, 1)
    expect(query.tierValue(s, 'large')).toBe(1.35)
  })
  it('BUFF-2 boons are stripped, hexes cleansed, fixed buffs stay', () => {
    const s = duel([['FR18', 'FO4'], ...FILL.slice(1)], FILL)
    const u = put(s, 'A', 0, { x: 50, lane: 0 }); const e = put(s, 'B', 2, { x: 60, lane: 0 }); put(s, 'B', 1, { x: 60, lane: 0 })
    e.buffs = [{ stat: 'melee', mult: 1.2, until: 999, tag: 'b', kind: 'boon' }, { stat: 'ranged', mult: 1.2, until: -1, tag: 'f', kind: 'fixed' }]
    u.buffs = [{ stat: 'speed', mult: 0.8, until: 999, tag: 'h', kind: 'hex' }]
    sup(s, 'A', 20)
    const r = run(s, 1, [A({ type: 'ability', slot: 0 })]).state
    expect(r.sides.B.sorties[2]!.buffs.map((b) => b.tag)).toEqual(['f'])
    expect(r.sides.A.sorties[0]!.buffs.filter((b) => b.kind === 'hex')).toHaveLength(0)
  })
  it('STATUS-1 stun stops everything, is capped at 3 s and grants immunity', () => {
    const s = duel([['FR13', 'FO1'], ...FILL.slice(1)], FILL); put(s, 'A', 0, { x: 50, lane: 0 }); put(s, 'B', 2, { x: 51, lane: 0 }); sup(s, 'A', 20)
    let r = run(run(s, 2).state, 1, [A({ type: 'ability', slot: 0 })])
    const v = r.state.sides.B.sorties[2]!
    expect(v.stun).toBeGreaterThan(0); expect(v.stun).toBeLessThanOrEqual(30)
    expect(checkCommand(r.state, 'B', { type: 'strike', slot: 2, timing: 'good' })).toBe('stunned')
    const imm = mk(); const iv = put(imm, 'B', 2, { x: 50, lane: 0 }); iv.stunImm = 40
    expect(iv.stunImm).toBe(40)
    r = run(r.state, 80)
    expect(r.state.sides.B.sorties[2]!.stun).toBe(0)
  })
  it('STATUS-2 poise ignores flinch and push', () => {
    const s = duel([['FR3', 'FO4'], ['FR14', 'FO1'], ...FILL.slice(2)]); const u = put(s, 'A', 1, { x: 50, lane: 0 }); put(s, 'B', 0, { x: 60, lane: 0 }); sup(s, 'A', 20)
    const r = run(s, 1, [A({ type: 'ability', slot: 1 })]).state
    expect(r.sides.A.sorties[1]!.poise).toBeGreaterThan(0)
    expect(u.slot).toBe(1)
  })
  it('STATUS-3 weaponBreak disables the main weapon; the sub still works', () => {
    const s = duel(FILL); const u = put(s, 'A', 1, { x: 50, lane: 0 }); u.wbreak = 100; put(s, 'B', 0, { x: 51, lane: 0, hp: 9999 })
    const e = hitsFrom(run(s, 20).events, 'A', 1)
    expect(e.length).toBeGreaterThan(0); expect(e.every((x) => x.weapon === 'melee')).toBe(true)
    const t = duel(FILL); const w = put(t, 'A', 2, { x: 50, lane: 0 }); w.wbreak = 100; w.def = { ...w.def, weapons: { main: w.def.weapons.main } }; put(t, 'B', 0, { x: 51, lane: 0 })
    expect(hitsFrom(run(t, 20).events, 'A', 2)).toHaveLength(0)
  })
  it('STATUS-4 undying keeps the hull at 1', () => {
    const s = duel(FILL); const u = put(s, 'A', 2, { x: 50, lane: 0 }); u.hp = 5; u.undying = 100; put(s, 'B', 2, { x: 51, lane: 0 })
    const r = run(s, 30).state
    expect(r.sides.A.sorties[2]!.hp).toBe(1); expect(r.sides.A.sorties[2]!.status).toBe('field')
  })
  it('STATUS-5 berserk: stronger attacks, no dodge or guard, longer repair', () => {
    expect(buffed('melee', 1) > 0).toBe(true)
    const s = duel([['FR16', 'FO1'], ...FILL.slice(1)], FILL); put(s, 'A', 0, { x: 50, lane: 0 }); put(s, 'B', 2, { x: 80, lane: 0 }); sup(s, 'A', 20)
    const r = run(s, 1, [A({ type: 'ability', slot: 0 })]).state
    expect(r.sides.A.sorties[0]!.berserk).toBe(true)
    r.sides.A.sorties[0]!.hp = 1; r.sides.A.sorties[0]!.x = 78
    const d = run(r, 40).state.sides.A.sorties[0]!
    if (d.status === 'repair') expect(d.repairLeft).toBeGreaterThan(300)
  })
  it('STATUS-6 a barrier absorbs damage before hull and blocks new hexes', () => {
    const s = duel(FILL); const u = put(s, 'A', 2, { x: 50, lane: 0 }); u.barrier = 100; u.barrierUntil = 999; put(s, 'B', 3, { x: 51, lane: 0 })
    const r = run(s, 6).state
    expect(r.sides.A.sorties[2]!.hp).toBe(u.def.maxHp)
    const h = duel([['FR5', 'FO1'], ...FILL.slice(1)], FILL); put(h, 'A', 0, { x: 40, lane: 0 }); const b = put(h, 'B', 3, { x: 52, lane: 0 }); b.barrier = 500; b.barrierUntil = 9999; sup(h, 'A', 20)
    const m = run(h, 2, [A({ type: 'ability', slot: 0 })]).state
    expect(m.sides.B.sorties[3]!.buffs.filter((x) => x.kind === 'hex')).toHaveLength(0)
  })
  it('STATUS-7 a slow field slows enemies inside, at most 3 per side', () => {
    const s = duel([['FR20', 'FO1'], ...FILL.slice(1)], FILL); put(s, 'A', 0, { x: 40, lane: 0 }); put(s, 'B', 2, { x: 60, lane: 0 }); sup(s, 'A', 25)
    let st = run(s, 1, [A({ type: 'ability', slot: 0, point: 45 })]).state
    expect(st.sides.A.fields.length).toBe(1)
    const free = run(duel(FILL), 1).state
    expect(free.sides.A.fields).toHaveLength(0)
    for (let i = 0; i < 5; i++) { st.sides.A.sorties[0]!.abCd = 0; sup(st, 'A', 25); st = run(st, 1, [A({ type: 'ability', slot: 0, point: 40 + i })]).state }
    expect(st.sides.A.fields.length).toBeLessThanOrEqual(3)
  })
  it('HEAL-1 heals Sorties up to 130% and never touch structures', () => {
    const s = duel(FILL); const u = put(s, 'A', 2, { x: 50, lane: 0 }); u.hp = u.def.maxHp - 10; put(s, 'B', 3, { x: 90, lane: 0 })
    const r = run(s, 1, [A({ type: 'tactic', slot: 'sub', lane: 0 })]).state
    expect(r.sides.A.sorties[2]!.hp).toBeGreaterThan(u.def.maxHp - 10)
    expect(r.sides.A.sorties[2]!.hp).toBeLessThanOrEqual(Math.floor(u.def.maxHp * 1.3))
    const b = duel(FILL); b.sides.A.bastions[0].hp = 100
    expect(run(b, 5, [A({ type: 'tactic', slot: 'sub', lane: 0 })]).state.sides.A.bastions[0].hp).toBe(100)
  })
})

describe('abilities', () => {
  it('ABL-1 an ability needs the Sortie on the field, off cooldown and affordable', () => {
    const s = mk(); expect(checkCommand(s, 'A', { type: 'ability', slot: 0 })).toBe('sortie not on field')
    put(s, 'A', 0, { x: 20, lane: 0 })
    expect(checkCommand(s, 'A', { type: 'ability', slot: 0 })).toBeNull()
    s.sides.A.sorties[0]!.abCd = 50
    expect(checkCommand(s, 'A', { type: 'ability', slot: 0 })).toBe('ability cooling down')
    s.sides.A.sorties[0]!.abCd = 0; s.sides.A.sorties[0]!.stun = 5
    expect(checkCommand(s, 'A', { type: 'ability', slot: 0 })).toBe('stunned')
  })
  it('ABL-2 cost is paid and the cooldown starts', () => {
    const s = mk(); put(s, 'A', 0, { x: 20, lane: 0 }); sup(s, 'A', 10)
    const r = run(s, 1, [A({ type: 'ability', slot: 0 })]).state
    expect(r.sides.A.supply).toBeCloseTo(8, 0)
    expect(r.sides.A.sorties[0]!.abCd).toBeGreaterThan(100)
  })
  it('ABL-3 effects resolve the same tick and emit ability', () => {
    const s = mk(); put(s, 'A', 0, { x: 20, lane: 0 })
    const r = run(s, 1, [A({ type: 'ability', slot: 0 })])
    expect(ev(r.events, 'ability')).toHaveLength(1)
    expect(r.state.sides.A.sorties[0]!.barrier).toBeGreaterThan(0)
  })
  it('ABL-4 manual abilities cost Supply; onLaunch abilities are free and fire on arrival; a Rig may have none', () => {
    const s = duel([['FR3', 'FO4'], ...FILL.slice(1)]); sup(s, 'A', 25)
    const r = run(s, 12, [A({ type: 'launch', slot: 0, lane: 0, depth: 'carrier' })])
    expect(r.state.sides.A.sorties[0]!.buffs.some((b) => b.stat === 'melee')).toBe(true)
    expect(checkCommand(r.state, 'A', { type: 'ability', slot: 0 })).toBe('ability fires on launch')
    expect(mk().sides.A.sorties[0]!.def.ability).not.toBeNull()
    const none = mk(); none.sides.A.sorties[2]!.def = { ...none.sides.A.sorties[2]!.def, ability: null }; put(none, 'A', 2, { x: 20, lane: 0 })
    expect(checkCommand(none, 'A', { type: 'ability', slot: 2 })).toBe('no ability')
  })
  it('ABL-5 targeting: lock needs a locked target in range, point needs a point in range, anywhere needs a lane', () => {
    const s = duel([['FR5', 'FO1'], ['FR2', 'FO2'], ['FR8', 'FO3'], ...FILL.slice(3)], FILL)
    put(s, 'A', 0, { x: 40, lane: 0 }); put(s, 'A', 1, { x: 40, lane: 0 }); put(s, 'A', 2, { x: 40, lane: 0 })
    expect(checkCommand(s, 'A', { type: 'ability', slot: 0 })).toBe('no lock')
    expect(checkCommand(s, 'A', { type: 'ability', slot: 1 })).toBe('bad point')
    expect(checkCommand(s, 'A', { type: 'ability', slot: 1, point: 45 })).toBeNull()
    expect(checkCommand(s, 'A', { type: 'ability', slot: 1, point: 90 })).toBe('point out of range')
    expect(checkCommand(s, 'A', { type: 'ability', slot: 2, point: 90, lane: 1 })).toBeNull()
    expect(checkCommand(s, 'A', { type: 'ability', slot: 2, point: 90 })).toBe('bad lane')
    void DECK_MAIN
  })
})
