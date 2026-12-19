import { describe, expect, it } from 'vitest'
import { advance, query } from '../../src/engine'
import { dealDamage } from '../../src/engine/effects'
import type { GameEvent } from '../../src/engine'
import { A, B, ev, mk, put, run, sup } from '../helpers'

const hitsBy = (events: GameEvent[], side: string, slot: number): GameEvent[] =>
  ev(events, 'hit').filter((e) => { const s = e.source as { side: string; slot: number } | string; return typeof s === 'object' && s !== null && s.side === side && s.slot === slot })
const plain = (events: GameEvent[]): GameEvent[] => events.filter((e) => e.crit === false && typeof e.roll === 'number')

describe('stats', () => {
  it('STAT-1 base stats are the Rig stats plus the Operator bonuses', () => {
    const st = query.sortieStats(mk(), 'A', 0)
    expect(st).toMatchObject({ maxHp: 900, melee: 76, ranged: 28, speed: 44 })
  })
  it('STAT-2 class sets reach and rhythm; melee is used within 4, otherwise ranged', () => {
    const s = mk()
    put(s, 'A', 3, { x: 75, lane: 0 }); put(s, 'A', 1, { x: 60, lane: 0 }); put(s, 'A', 2, { x: 70, lane: 0 })
    const r = run(s, 100)
    expect(hitsBy(r.events, 'A', 3)).toHaveLength(13) // brawler 0.8 s
    expect(hitsBy(r.events, 'A', 1)).toHaveLength(8) // marksman 1.4 s
    expect(hitsBy(r.events, 'A', 2)).toHaveLength(10) // raider 1.0 s
    expect(plain(hitsBy(r.events, 'A', 1))[0]!.amount).toBe(105)
    const m = mk(); put(m, 'A', 1, { x: 75, lane: 0 })
    expect(plain(hitsBy(run(m, 5).events, 'A', 1))[0]!.amount).toBe(26)
  })
  it('STAT-3 class edge: brawler beats raider beats marksman beats brawler, x1.25; structures have no class', () => {
    const dmg = (aSlot: number, bSlot: number): number => {
      const s = mk(); put(s, 'A', aSlot, { x: 70, lane: 0 }); put(s, 'B', bSlot, { x: 72, lane: 0, hp: 99999 })
      const r = run(s, 1)
      return plain(hitsBy(r.events, 'A', aSlot)).find((e) => (e.target as { kind: string }).kind === 'sortie')!.amount as number
    }
    expect(dmg(3, 2)).toBe(Math.round(95 * 1.12 * 1.25)) // brawler -> raider
    expect(dmg(3, 1)).toBe(Math.round(95 * 1.12)) // brawler -> marksman: no edge
    expect(dmg(1, 3)).toBe(Math.round(26 * 1.25)) // marksman -> brawler at melee range
    expect(query.classEdge(mk(), 'raider', 'marksman')).toBe(1.25)
    const st = mk(); put(st, 'A', 3, { x: 75, lane: 0 })
    expect(plain(hitsBy(run(st, 1).events, 'A', 3))[0]!.amount).toBe(Math.round(95 * 1.12))
  })
  it('STAT-4 aptitude multiplies damage dealt and speed (C .90, B 1.00, A 1.06, S 1.12)', () => {
    const at = (apt: 'C' | 'B' | 'A' | 'S'): number => {
      const s = mk(); const u = put(s, 'A', 3, { x: 75, lane: 0 }); u.def = { ...u.def, apt }
      return plain(hitsBy(run(s, 1).events, 'A', 3))[0]!.amount as number
    }
    expect([at('C'), at('B'), at('A'), at('S')]).toEqual([86, 95, 101, 106])
    const sp = (env: 'orbit' | 'ground'): number => { const s = mk({ env }); put(s, 'A', 3, { x: 6, lane: 0 }); return run(s, 10).state.sides.A.sorties[3]!.x }
    expect(sp('ground')).toBeCloseTo(6 + 35 * 0.05 * 1.12, 5)
    expect(sp('orbit')).toBeCloseTo(6 + 35 * 0.05, 5)
  })
  it('STAT-5 movement is speed x 0.05 units per second; an attacking Sortie does not move', () => {
    const s = mk(); put(s, 'A', 2, { x: 6, lane: 0 })
    expect(run(s, 10).state.sides.A.sorties[2]!.x).toBeCloseTo(6 + 84 * 0.05, 5)
    const t = mk(); put(t, 'A', 1, { x: 60, lane: 0 })
    expect(run(t, 30).state.sides.A.sorties[1]!.x).toBe(60)
  })
  it('STAT-6 multipliers of one stat multiply and the total is clamped to 0.5..2.0', () => {
    const s = mk(); const u = put(s, 'A', 2, { x: 10, lane: 0 })
    u.buffs = [{ stat: 'speed', mult: 1.5, until: 999, tag: '' }, { stat: 'speed', mult: 1.2, until: 999, tag: '' }]
    expect(query.sortieStats(s, 'A', 2).speedMult).toBeCloseTo(1.8)
    u.buffs.push({ stat: 'speed', mult: 1.5, until: 999, tag: '' })
    expect(query.sortieStats(s, 'A', 2).speedMult).toBe(2)
    u.buffs = [{ stat: 'speed', mult: 0.3, until: 999, tag: '' }]
    expect(query.sortieStats(s, 'A', 2).speedMult).toBe(0.5)
  })
})

describe('launching', () => {
  it('LAUNCH-1 launch is legal only for a ready Sortie', () => {
    const s = mk(); sup(s, 'A', 30)
    const r = run(s, 1, [A({ type: 'launch', slot: 0, lane: 0 })])
    expect(r.state.sides.A.sorties[0]!.status).toBe('field')
    expect(ev(run(r.state, 1, [A({ type: 'launch', slot: 0, lane: 1 })]).events, 'rejected')).toHaveLength(1)
    r.state.sides.A.sorties[1]!.status = 'repair'; r.state.sides.A.sorties[1]!.repairLeft = 5
    expect(ev(run(r.state, 1, [A({ type: 'launch', slot: 1, lane: 1 })]).events, 'rejected')).toHaveLength(1)
    expect(ev(run(s, 1, [A({ type: 'launch', slot: 2, lane: 2 })]).events, 'rejected')).toHaveLength(1)
  })
  it('LAUNCH-2 cost is the Rig cost plus the Operator cost', () => {
    const s = mk(); s.tick = 100
    expect(run(s, 1, [A({ type: 'launch', slot: 3, lane: 0 })]).state.sides.A.supply).toBe(15 - 6)
    expect(query.launchCost(s, 'A', 3)).toBe(4 + 2)
  })
  it('LAUNCH-3 a launched Sortie has full hull, an empty gauge, a ready ability, and onLaunch skills fire', () => {
    const s = mk()
    const r = run(s, 1, [A({ type: 'launch', slot: 1, lane: 1 })])
    const u = r.state.sides.A.sorties[1]!
    expect(u).toMatchObject({ hp: u.def.maxHp, abCd: 0, lane: 1 })
    expect(u.gauge).toBeCloseTo(20.25, 5) // First In: +20, plus one tick of passive gain
    expect(ev(r.events, 'skill')).toHaveLength(1)
  })
  it('LAUNCH-4 a Sortie at 0 hull is downed, repairs for 30 s, then is ready again', () => {
    const s = mk(); put(s, 'A', 3, { x: 70, lane: 0, hp: 5 })
    const r = run(s, 10)
    expect(ev(r.events, 'downed')).toHaveLength(1)
    const u = r.state.sides.A.sorties[3]!
    expect(u.status).toBe('repair')
    expect(u.repairLeft).toBeGreaterThan(280)
    const later = run(r.state, 300)
    expect(ev(later.events, 'repaired')).toHaveLength(1)
    expect(later.state.sides.A.sorties[3]!.status).toBe('ready')
  })
  it('LAUNCH-5 a Sortie stays on the field and there is no recall', () => {
    const s = mk(); sup(s, 'A', 30)
    let r = run(s, 1, [A({ type: 'launch', slot: 1, lane: 0 })])
    r = run(r.state, 20, [A({ type: 'recall', slot: 1 })])
    expect(ev(r.events, 'rejected')[0]).toMatchObject({ reason: 'unknown command' })
    expect(r.state.sides.A.sorties[1]!.status).toBe('field')
  })
  it('LAUNCH-6 at most 5 Sorties per side are on the field and any number may share a lane', () => {
    const s = mk(); sup(s, 'A', 30); s.sides.A.supply = 30
    let st = s
    for (let i = 0; i < 5; i++) { st = run(st, 1, [A({ type: 'launch', slot: i, lane: 0 })]).state; st.sides.A.supply = 30 }
    expect(st.sides.A.sorties.filter((u) => u.status === 'field' && u.lane === 0)).toHaveLength(5)
    expect(st.sides.A.sorties).toHaveLength(5)
  })
})

describe('doctrine', () => {
  it('DOC-1 a Hunter targets the nearest enemy Sortie in its lane, else the structure in front', () => {
    const s = mk(); put(s, 'A', 3, { x: 50, lane: 0 }); put(s, 'B', 2, { x: 50, lane: 1, hp: 99999 })
    const r = run(s, 30)
    expect(hitsBy(r.events, 'A', 3).every((e) => (e.target as { kind: string }).kind === 'bastion')).toBe(true)
    put(r.state, 'B', 3, { x: 60, lane: 0, hp: 99999 }); put(r.state, 'B', 1, { x: 40, lane: 0, hp: 99999 })
    const r2 = run(r.state, 20)
    const hs = hitsBy(r2.events, 'A', 3)
    expect(hs.length).toBeGreaterThan(0)
    expect(hs.every((e) => (e.target as { kind: string; slot?: number }).kind === 'sortie' && (e.target as { slot: number }).slot === 3)).toBe(true)
  })
  it('DOC-2 a Breacher never targets Sorties, only the structure, and can still be attacked', () => {
    const s = mk(); put(s, 'A', 2, { x: 70, lane: 0 }); put(s, 'B', 3, { x: 72, lane: 0, hp: 99999 })
    const r = run(s, 40)
    const hs = hitsBy(r.events, 'A', 2)
    expect(hs.length).toBeGreaterThan(0)
    expect(hs.every((e) => (e.target as { kind: string }).kind === 'bastion')).toBe(true)
    expect(r.state.sides.A.sorties[2]!.hp).toBeLessThan(r.state.sides.A.sorties[2]!.def.maxHp)
  })
  it('DOC-3 a Warden holds its post, never leaves its zone, and guards its Bastion (no stacking)', () => {
    const s = mk(); sup(s, 'A', 30); sup(s, 'B', 30)
    let r = run(s, 200, [A({ type: 'launch', slot: 0, lane: 0 })])
    expect(r.state.sides.A.sorties[0]!.x).toBeCloseTo(27, 1)
    put(r.state, 'B', 1, { x: 60, lane: 0, hp: 99999, stun: 1e9 }) // outside the zone (post 27 +- 22)
    r = run(r.state, 100)
    expect(r.state.sides.A.sorties[0]!.x).toBeCloseTo(27, 1)
    put(r.state, 'B', 3, { x: 45, lane: 0, hp: 99999, stun: 1e9 })
    r = run(r.state, 100)
    expect(r.state.sides.A.sorties[0]!.x).toBeGreaterThan(30)
    expect(r.state.sides.A.sorties[0]!.x).toBeLessThanOrEqual(49)
    const g = mk(); put(g, 'A', 0, { x: 27, lane: 0 })
    expect(dealDamage(g, [], { kind: 'bastion', side: 'A', lane: 0 }, 100, null)).toBe(70)
    put(g, 'A', 4, { x: 27, lane: 0 })
    expect(dealDamage(g, [], { kind: 'bastion', side: 'A', lane: 0 }, 100, null)).toBe(70)
    expect(dealDamage(g, [], { kind: 'bastion', side: 'A', lane: 1 }, 100, null)).toBe(100)
  })
  it('DOC-4 relocate moves a Warden to the other lane for 2 Supply after 3 s, untargetable while moving', () => {
    const s = mk(); put(s, 'A', 0, { x: 27, lane: 0 }); put(s, 'B', 1, { x: 30, lane: 0, hp: 99999 }); sup(s, 'A', 10)
    const r = run(s, 1, [A({ type: 'relocate', slot: 0 })])
    expect(r.state.sides.A.supply).toBe(8)
    const w = r.state.sides.A.sorties[0]!
    const hp0 = w.hp
    const mid = run(r.state, 20)
    expect(mid.state.sides.A.sorties[0]!.lane).toBe(0)
    expect(mid.state.sides.A.sorties[0]!.hp).toBe(hp0)
    const done = run(mid.state, 12)
    expect(done.state.sides.A.sorties[0]).toMatchObject({ lane: 1, reloc: 0 })
    expect(done.state.sides.A.sorties[0]!.x).toBeCloseTo(27, 1)
    expect(ev(done.events, 'relocated')).toHaveLength(1)
  })
  it('DOC-5 damage = attack x edge x aptitude x buffs x crit, rounded, minimum 1', () => {
    const s = mk(); const u = put(s, 'A', 3, { x: 75, lane: 0 })
    u.buffs = [{ stat: 'melee', mult: 1.5, until: 999, tag: '' }]
    expect(plain(hitsBy(run(s, 1).events, 'A', 3))[0]!.amount).toBe(Math.round(95 * 1.12 * 1.5))
    const z = mk(); const v = put(z, 'A', 3, { x: 75, lane: 0 }); v.def = { ...v.def, melee: 0 }
    expect(plain(hitsBy(run(z, 1).events, 'A', 3))[0]!.amount).toBe(1)
  })
  it('DOC-6 crit chance 0.06 multiplies damage by 1.5', () => {
    const always = mk({ tuning: { 'crit.chance': 1 } }); put(always, 'A', 3, { x: 75, lane: 0 })
    const h = hitsBy(run(always, 1).events, 'A', 3)[0]!
    expect(h.crit).toBe(true)
    expect(h.amount).toBe(Math.round(95 * 1.12 * 1.5))
    const never = mk({ tuning: { 'crit.chance': 0 } }); put(never, 'A', 3, { x: 75, lane: 0 })
    expect(hitsBy(run(never, 1).events, 'A', 3)[0]!.crit).toBe(false)
    const many = mk(); many.sides.B.bastions[0].hp = 1e9; many.sides.B.bastions[0].max = 1e9
    for (const slot of [1, 2, 3]) put(many, 'A', slot, { x: 74, lane: 0, hp: 1e9 })
    for (const u of many.sides.A.sorties) u.def = { ...u.def, maxHp: 1e9 }
    const hs = hitsBy(run(many, 4000).events, 'A', 3).concat(hitsBy([], 'A', 0))
    const rate = hs.filter((e) => e.crit).length / hs.length
    expect(rate).toBeGreaterThan(0.02); expect(rate).toBeLessThan(0.11)
  })
  it('DOC-7 damage within a tick is simultaneous; a Sortie downed before the tick does not act', () => {
    const s = mk(); put(s, 'A', 3, { x: 50, lane: 0, hp: 1 }); put(s, 'B', 3, { x: 52, lane: 0, hp: 1 })
    const r = run(s, 1)
    expect(ev(r.events, 'downed')).toHaveLength(2)
    const t = mk(); put(t, 'B', 3, { x: 50, lane: 0, hp: 100 }); put(t, 'A', 3, { x: 52, lane: 0 })
    const r2 = run(t, 1, [A({ type: 'tactic', index: 0, lane: 0, point: 50 })])
    expect(ev(r2.events, 'downed').some((e) => e.side === 'B')).toBe(true)
    expect(hitsBy(r2.events, 'B', 3)).toHaveLength(0)
  })
  it('DOC-8 Sorties do not block each other and positions may overlap', () => {
    const s = mk(); sup(s, 'A', 30)
    const r = run(s, 1, [A({ type: 'launch', slot: 1, lane: 0 }), A({ type: 'launch', slot: 2, lane: 0 })])
    expect(r.state.sides.A.sorties[1]!.x).toBeCloseTo(r.state.sides.A.sorties[2]!.x, 0)
    const t = mk(); put(t, 'A', 2, { x: 50, lane: 0 }); put(t, 'B', 2, { x: 50, lane: 0 })
    const r2 = run(t, 30)
    expect(r2.state.sides.A.sorties[2]!.x).toBeGreaterThan(50)
    expect(r2.state.sides.B.sorties[2]!.x).toBeLessThan(50)
  })
})

describe('abilities', () => {
  it('ABL-1 an ability is legal when on the field, off cooldown and affordable', () => {
    const s = mk(); sup(s, 'A', 30)
    expect(ev(run(s, 1, [A({ type: 'ability', slot: 2 })]).events, 'rejected')).toHaveLength(1)
    put(s, 'A', 2, { x: 30, lane: 0 })
    const r = run(s, 1, [A({ type: 'ability', slot: 2 })])
    expect(ev(r.events, 'ability')).toHaveLength(1)
    expect(ev(run(r.state, 1, [A({ type: 'ability', slot: 2 })]).events, 'rejected')[0]).toMatchObject({ reason: 'ability cooling down' })
    const early = run(r.state, 118)
    expect(ev(run(early.state, 1, [A({ type: 'ability', slot: 2 })]).events, 'rejected')).toHaveLength(1)
    expect(ev(run(early.state, 2, [A({ type: 'ability', slot: 2 })]).events, 'rejected')).toHaveLength(1)
    expect(ev(run(run(early.state, 1).state, 1, [A({ type: 'ability', slot: 2 })]).events, 'rejected')).toHaveLength(0)
  })
  it('ABL-2 an ability has cost, cooldown and target; point abilities need a point in 0..100', () => {
    const s = mk(); put(s, 'A', 1, { x: 40, lane: 0 })
    expect(ev(run(s, 1, [A({ type: 'ability', slot: 1 })]).events, 'rejected')[0]).toMatchObject({ reason: 'bad point' })
    expect(ev(run(s, 1, [A({ type: 'ability', slot: 1, point: 120 })]).events, 'rejected')).toHaveLength(1)
    const r = run(s, 1, [A({ type: 'ability', slot: 1, point: 60 })])
    expect(r.state.sides.A.supply).toBe(13)
    expect(r.state.sides.A.sorties[1]!.abCd).toBe(119)
  })
  it('ABL-3 effects resolve the same tick and emit ability', () => {
    const s = mk(); put(s, 'A', 2, { x: 30, lane: 0 })
    const r = run(s, 1, [A({ type: 'ability', slot: 2 })])
    expect(r.state.sides.A.sorties[2]!.buffs.map((b) => b.stat)).toEqual(['speed'])
    expect(ev(r.events, 'ability')[0]).toMatchObject({ name: 'Vane Burst', side: 'A', slot: 2 })
    void advance; void B
  })
})
