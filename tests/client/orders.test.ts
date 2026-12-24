// Joint Strike (JOINT-1) and Overdrive (OVERDRIVE-1) through the client: the local driver, the panel rows, the stats,
// missions, announcer and sound mapping, the seat-B mirror, and the 130-long field against query.fieldLayout.
import { describe, expect, it } from 'vitest'
import { db, starters, starterIds } from '../../src/client/data'
import { MatchSim } from '../../src/client/sim'
import { jointRows } from '../../src/client/match/Orders'
import { foldStats, emptyStats } from '../../src/client/stats'
import { factsOf, MISSIONS } from '../../src/client/missions'
import { momentsOf } from '../../src/client/announcer'
import { callout, whyNot } from '../../src/client/text'
import { launchRange } from '../../src/client/launchApi'
import { toFrame } from '../../src/client/sceneAdapter'
import { mirrorCommand, mirrorEvents, mirrorState } from '../../src/client/online/mirror'
import { createMatch, query, tn, type GameEvent, type Setup } from '../../src/engine'

const setup = (seed: number, a = 0, b = 1): Setup => ({ seed, env: 'orbit', decks: { A: starters[starterIds[a]!]!, B: starters[starterIds[b]!]! }, cards: db })

/** A match staged for a Joint Strike: every machine stands in lane 1 at mid-field with a full gauge on side A, so the
 *  first starter with a linked pair has a legal one. (Staged, not flown: a balance pass must not decide whether a
 *  client test finds its pair.) Side A is then the test's to command. */
function untilJoint(): { sim: MatchSim; a: number; b: number; seen: GameEvent[] } {
  for (let d = 0; d < starterIds.length; d++) {
    const sim = MatchSim.start(setup(1, d, (d + 1) % starterIds.length), 'normal', 3)
    const s = sim.state, mid = tn(s, 'field.length') / 2
    for (const side of ['A', 'B'] as const) for (const u of s.sides[side].sorties) Object.assign(u, { status: 'field', lane: 0, x: side === 'A' ? mid - 2 : mid + 2, transit: 0, recover: 0, landed: -100000, hp: u.def.maxHp })
    s.sides.A.strike = tn(s, 'strike.maxSegments') * 1000
    const seen: GameEvent[] = []
    for (let i = 0; i < 3 && !sim.ended; i++) seen.push(...sim.tick())
    if (sim.state.hold) continue
    const j = query.jointStrikes(sim.state, 'A')[0]
    if (j) return { sim, a: j.a, b: j.b, seen }
  }
  throw new Error('no starter deck has a pair for a Joint Strike')
}
function untilSurge(): MatchSim {
  const sim = MatchSim.start(setup(3), 'easy', 3)
  for (let i = 0; i < 6000 && !sim.ended && !sim.state.surge; i++) sim.tick()
  if (!sim.state.surge) throw new Error('no Surge')
  return sim
}

describe('Joint Strike in the client (JOINT-1)', () => {
  it('JOINT-1 the panel lists the engine\'s pairs with the engine\'s cost and preview, and the pair fires through one ring', () => {
    const { sim, a, b } = untilJoint()
    const rows = jointRows(sim.state)
    const row = rows.find((r) => r.a === a && r.b === b)!
    expect(row.legal).toBe(true)
    const j = query.jointStrikes(sim.state, 'A').find((x) => x.a === a && x.b === b)!
    expect(row.cost).toBe(j.cost)
    expect(row.links).toEqual(j.links)
    const p = query.jointPreview(sim.state, 'A', a, b, 'perfect')
    expect(row.perfect).toBe(p.targets[0]!.damage.none)
    expect(row.miss).toBe(query.jointPreview(sim.state, 'A', a, b, 'miss').targets[0]!.damage.none)
    expect(row.perfect).toBeGreaterThanOrEqual(row.good); expect(row.good).toBeGreaterThanOrEqual(row.miss)
    // declare, then the timing: the same two commands as a Strike
    const before = query.strikeGauge(sim.state, 'A').whole
    expect(sim.submit({ type: 'jointStrike', a, b })).toBeNull()
    const ev = sim.tick()
    const hold = ev.find((e) => e.type === 'hold')!
    expect(hold.joint).toBe(true); expect(hold.partner).toBe(b); expect(hold.slot).toBe(a)
    expect(callout(sim.state, hold)?.text).toMatch(/^Joint Strike: /)
    expect(momentsOf(hold, 'A', { contact: true })).toContain('jointStrike')
    expect(sim.submit({ type: 'strikeTiming', timing: 'perfect' })).toBeNull()
    const all: GameEvent[] = [...ev]
    for (let i = 0; i < 80 && !all.some((e) => e.type === 'strike'); i++) all.push(...sim.tick())
    const strike = all.find((e) => e.type === 'strike')!
    expect(strike.joint).toBe(true); expect(strike.timing).toBe('perfect')
    expect(query.strikeGauge(sim.state, 'A').whole).toBe(before - row.cost)
    // counted for the missions
    const st = foldStats(emptyStats(), all)
    expect(st.A.jointStrikes).toBe(1); expect(st.A.strikes).toBe(1)
    const f = factsOf({ outcome: 'win', rung: false, stats: st, deck: starters[starterIds[0]!]! })
    expect(f.jointStrikes).toBe(1)
  })
  it('JOINT-1 a pair that is only short of something gets a row that says why, in words', () => {
    const { sim, a, b } = untilJoint()
    const s = JSON.parse(JSON.stringify(sim.state)) as typeof sim.state
    s.sides.A.strike = 0
    expect(query.jointStrikes(s, 'A')).toHaveLength(0)
    // the panel keeps its rows short: with several pairs near enough, this one is among them or others stand for it
    const rows = jointRows(s)
    expect(rows.length).toBeGreaterThan(0)
    const row = rows.find((r) => r.a === a && r.b === b) ?? rows[0]!
    expect(row.legal).toBe(false); expect(row.reason).toBe('not enough segments')
    expect(whyNot(row.reason!)).toBe('Not enough Strike segments.')
    for (const r of ['different lanes', 'not linked', 'too far apart', 'already used', 'not unlocked']) expect(whyNot(r), r).not.toBe(r.charAt(0).toUpperCase() + r.slice(1) + '.')
  })
  it('JOINT-1 seat B: the command needs no mirroring and the mirrored hold keeps its pair', () => {
    const { sim, a, b } = untilJoint()
    const len = tn(sim.state, 'field.length')
    expect(mirrorCommand({ type: 'jointStrike', a, b }, len)).toEqual({ type: 'jointStrike', a, b })
    expect(mirrorCommand({ type: 'overdrive' }, len)).toEqual({ type: 'overdrive' })
    sim.submit({ type: 'jointStrike', a, b })
    const hold = mirrorEvents(sim.tick(), len).find((e) => e.type === 'hold')!
    expect(hold.side).toBe('B'); expect(hold.joint).toBe(true); expect(hold.partner).toBe(b)
    // what side A may fire, the mirrored view offers to side B
    const m = mirrorState(sim.state)
    expect(query.overdrive(m, 'B')).toEqual(query.overdrive(sim.state, 'A'))
  })
})

describe('Overdrive in the client (OVERDRIVE-1)', () => {
  it('OVERDRIVE-1 locked before Surge with the reason, ready at Surge, then running with a countdown, then spent', () => {
    const fresh = createMatch(setup(3))
    const o0 = query.overdrive(fresh, 'A')
    expect(o0.available).toBe(false); expect(o0.unlocked).toBe(false); expect(o0.reason).toBe('not unlocked')
    expect(whyNot(o0.reason!)).toBe('Overdrive unlocks at Surge.')
    const sim = untilSurge()
    const s = sim.state
    s.sides.A.supply = tn(s, 'supply.max')
    const o1 = query.overdrive(s, 'A')
    expect(o1.unlocked).toBe(true); expect(o1.available).toBe(true); expect(o1.cost).toBe(tn(s, 'overdrive.cost'))
    expect(sim.check({ type: 'overdrive' })).toBeNull()
    expect(sim.submit({ type: 'overdrive' })).toBeNull()
    const ev = sim.tick()
    const e = ev.find((x) => x.type === 'overdrive')!
    expect(e.side).toBe('A')
    expect(callout(sim.state, e)?.text).toMatch(/^Overdrive/)
    expect(momentsOf(e, 'A', { contact: true })).toContain('overdrive')
    expect(momentsOf(mirrorEvents([e], tn(s, 'field.length'))[0]!, 'A', { contact: true })).toContain('enemyOverdrive')
    const o2 = query.overdrive(sim.state, 'A')
    expect(o2.active).toBe(true); expect(o2.used).toBe(true); expect(o2.secondsLeft).toBeGreaterThan(0); expect(o2.secondsLeft).toBeLessThanOrEqual(o2.seconds)
    expect(sim.check({ type: 'overdrive' })).toBe('already used')
    expect(toFrame(db, sim.state).fieldLength).toBe(query.fieldLayout(sim.state).length)
    for (let i = 0; i < (o2.seconds + 1) * sim.hz * 4 && !sim.ended && query.overdrive(sim.state, 'A').active; i++) sim.tick() // a Strike hold pauses the clock, so count live ticks, not wall ticks
    if (!sim.ended) { const o3 = query.overdrive(sim.state, 'A'); expect(o3.active).toBe(false); expect(o3.used).toBe(true); expect(o3.reason).toBe('already used') }
    const st = foldStats(emptyStats(), ev)
    expect(st.A.overdrives).toBe(1)
    expect(factsOf({ outcome: 'loss', rung: false, stats: st, deck: starters[starterIds[0]!]! }).overdrives).toBe(1)
  })
  it('OVERDRIVE-1 short of Supply says how much it needs', () => {
    const sim = untilSurge()
    sim.state.sides.A.supply = 0
    const o = query.overdrive(sim.state, 'A')
    expect(o.available).toBe(false); expect(o.reason).toBe('not enough supply'); expect(o.cost).toBeGreaterThan(0)
  })
})

describe('missions for the new orders (PROG-5)', () => {
  it('PROG-5 a beginner and a weekly mission each for Joint Strikes and Overdrive', () => {
    for (const metric of ['jointStrikes', 'overdrives'] as const) {
      expect(MISSIONS.beginner.some((m) => m.metric === metric), metric).toBe(true)
      expect(MISSIONS.weekly.some((m) => m.metric === metric), metric).toBe(true)
    }
    // statistics saved before these counts existed read as zero
    const old = emptyStats(); delete old.A.jointStrikes; delete old.A.overdrives
    const f = factsOf({ outcome: 'win', rung: false, stats: old, deck: starters[starterIds[0]!]! })
    expect(f.jointStrikes).toBe(0); expect(f.overdrives).toBe(0)
  })
})

describe('the field length comes from the rules (FIELD-1)', () => {
  it('FIELD-1 launch stretches, the scene frame and the seat-B mirror all use query.fieldLayout', () => {
    const s = createMatch(setup(5))
    const lay = query.fieldLayout(s)
    expect(lay.length).toBe(tn(s, 'field.length'))
    expect(toFrame(db, s).fieldLength).toBe(lay.length)
    for (const lane of [0, 1] as const) {
      const r = launchRange(s, 'A', lane)!
      expect(r.lo).toBeGreaterThanOrEqual(0); expect(r.hi).toBeLessThanOrEqual(lay.length)
    }
    // mirrored, side B's Carrier line sits where side A's was: at length - x
    const m = mirrorState(s)
    expect(query.fieldLayout(m).length).toBe(lay.length)
    expect(query.fieldLayout(m).A.carrier.x).toBeCloseTo(lay.length - lay.B.carrier.x, 6)
    expect(lay.length).toBeGreaterThan(lay.B.bastions[0]!.x)
  })
})
