import { describe, expect, it } from 'vitest'
import { db, starters, starterIds } from '../../src/client/data'
import { MatchSim } from '../../src/client/sim'
import { localDriver, resumeLocalDriver, type MatchDriver } from '../../src/client/driver'
import { SceneAdapter, bastionId, carrierId, sortieId } from '../../src/client/sceneAdapter'
import { hashState, legalCommands, query, type Setup } from '../../src/engine'

const setup = (seed = 7): Setup => ({ seed, env: 'orbit', decks: { A: starters[starterIds[0]!]!, B: starters[starterIds[1]!]! }, cards: db })

describe('sim loop', () => {
  it('N ticks advance exactly N', () => {
    const sim = MatchSim.start(setup(), 'normal', 3)
    for (let i = 0; i < 25; i++) sim.tick()
    expect(sim.state.tick).toBe(25)
    expect(sim.advanceSeconds(3)).toBe(30)
    expect(sim.state.tick).toBe(55)
  })
  it('the accumulator turns real time into whole ticks and keeps the remainder', () => {
    const sim = MatchSim.start(setup(), 'normal', 3)
    expect(sim.run(0.05)).toBe(0)
    expect(sim.run(0.05)).toBe(1)
    expect(sim.run(0.25)).toBe(2)
    expect(sim.run(0.05)).toBe(1)
    expect(sim.state.tick).toBe(4)
    let n = 0
    for (let i = 0; i < 60; i++) n += sim.run(1 / 60)
    expect(n).toBe(10)
  })
  it('does not run while frozen, and speed multiplies time', () => {
    const sim = MatchSim.start(setup(), 'normal', 3)
    sim.frozen = true
    expect(sim.run(0.4)).toBe(0)
    sim.frozen = false; sim.speed = 20
    expect(sim.run(0.1)).toBe(20)
  })
  it('is deterministic for the same seeds and commands', () => {
    const a = MatchSim.start(setup(11), 'hard', 5), b = MatchSim.start(setup(11), 'hard', 5)
    a.autopilot = b.autopilot = true
    a.advanceSeconds(40); b.advanceSeconds(40)
    expect(hashState(a.state)).toBe(hashState(b.state))
  })
  it('queues a legal player command and reports the reason for an illegal one', () => {
    const sim = MatchSim.start(setup(), 'easy', 3)
    const launch = legalCommands(sim.state, 'A').find((c) => c.type === 'launch')!
    expect(sim.submit(launch)).toBeNull()
    const ev = sim.tick()
    expect(ev.some((e) => e.type === 'launch' && e.side === 'A')).toBe(true)
    expect(sim.submit({ type: 'strike', slot: 4, timing: 'good' })).toBeTruthy()
    expect(sim.stats.A.launches).toBe(1)
  })
  it('autopilot reaches the end of a match and stops ticking', () => {
    const sim = MatchSim.start(setup(2), 'normal', 9)
    sim.autopilot = true
    sim.advanceSeconds(400)
    expect(sim.ended).toBe(true)
    const t = sim.state.tick
    expect(sim.tick()).toEqual([])
    expect(sim.state.tick).toBe(t)
  })
})

describe('engine to scene adapter', () => {
  it('frames stay consistent with the state through a whole match', () => {
    const sim = MatchSim.start(setup(4), 'normal', 6)
    sim.autopilot = true
    const ad = new SceneAdapter(db)
    const known = new Set<string>()
    for (const side of ['A', 'B'] as const) { known.add(carrierId(side)); known.add(bastionId(side, 0)); known.add(bastionId(side, 1)); for (let i = 0; i < 5; i++) known.add(sortieId(side, i)) }
    const types = new Set<string>()
    let lastT = -1
    sim.onTick = (state, events) => {
      const f = ad.frame(state)
      expect(f.time).toBeGreaterThan(lastT); lastT = f.time
      expect(f.structures).toHaveLength(6)
      const onField = (['A', 'B'] as const).flatMap((s) => state.sides[s].sorties.filter((u) => u.status === 'field').map((u) => sortieId(s, u.slot)))
      expect(f.sorties.map((s) => s.id).sort()).toEqual(onField.sort())
      for (const s of f.sorties) {
        expect(s.hullPct).toBeGreaterThanOrEqual(0); expect(s.hullPct).toBeLessThanOrEqual(100)
        expect(s.x).toBeGreaterThanOrEqual(0); expect(s.x).toBeLessThanOrEqual(query.fieldLayout(state).length)
        expect([0, 1]).toContain(s.lane)
      }
      for (const st of f.structures) expect(st.fallen).toBe(st.kind === 'bastion' ? state.sides[st.side].bastions[st.lane!].fallen : state.sides[st.side].carrier.hp <= 0)
      for (const e of ad.events(state, events)) {
        types.add(e.type)
        expect(e.t).toBeCloseTo(state.tick / 10 - 0.1, 5)
        const ids = e.type === 'hit' || e.type === 'structureHit' || e.type === 'strike' || e.type === 'strikeStart' ? [e.source, e.target] : e.type === 'downed' || e.type === 'launch' || e.type === 'bastionFallen' || e.type === 'carrierExposed' ? [e.id] : []
        for (const id of ids) expect(known.has(id) || /-summon-\d+$/.test(id), `${e.type} ${id}`).toBe(true)
      }
    }
    sim.advanceSeconds(400)
    expect(sim.ended).toBe(true)
    for (const t of ['launch', 'hit', 'structureHit', 'downed', 'strikeStart', 'strike', 'end']) expect(types.has(t), t).toBe(true)
  })
})

describe('match driver seam', () => {
  it('the local driver takes commands in and gives state and events out, tick by tick', () => {
    const d: MatchDriver = localDriver(setup(8), 'normal', 4)
    expect(d.side).toBe('A'); expect(d.canHold).toBe(true)
    let ticks = 0, lastPrev = d.state
    d.onTick = (state, events, prev) => { ticks++; expect(prev).toBe(lastPrev); expect(Array.isArray(events)).toBe(true); lastPrev = state }
    expect(d.run(0.5) + d.run(0.5)).toBe(d.hz); expect(ticks).toBe(d.hz); expect(d.state).toBe(lastPrev)
    // an illegal command is refused with the engine's reason and nothing is queued; brace is a plain command too
    expect(typeof d.submit({ type: 'brace', timing: 'good' })).toBe('string')
    expect(d.check({ type: 'strike', slot: 0, timing: 'good' })).not.toBeNull()
    d.frozen = true; expect(d.run(1)).toBe(0); d.frozen = false
  })
  it('a snapshot resumes to the same match', () => {
    const a = localDriver(setup(8), 'hard', 4)
    a.advanceSeconds(12)
    const snap = a.snapshot()
    expect(snap).not.toBeNull()
    const b = resumeLocalDriver(JSON.parse(JSON.stringify(snap)) as NonNullable<typeof snap>, 'hard')
    a.advanceSeconds(20); b.advanceSeconds(20)
    expect(hashState(b.state)).toBe(hashState(a.state))
    a.dispose(); expect(a.onTick).toBeNull()
  })
})
