// Two-phase Strike on the local driver, ladder handicaps, and what the scene's staged cut-in is told.
import { describe, expect, it } from 'vitest'
import { db, starters, starterIds } from '../../src/client/data'
import { MatchSim } from '../../src/client/sim'
import { SceneAdapter } from '../../src/client/sceneAdapter'
import { RUNGS, rungDeck, rungHandicap } from '../../src/client/progress'
import { createMatch, query, type GameEvent, type Setup } from '../../src/engine'

const setup = (seed = 7): Setup => ({ seed, env: 'orbit', decks: { A: starters[starterIds[0]!]!, B: starters[starterIds[1]!]! }, cards: db })

/** Flies both sides on the AI until side A may declare a Strike, then hands side A to the test. */
function untilStrikeLegal(seed: number): { sim: MatchSim; slot: number } | null {
  const sim = MatchSim.start(setup(seed), 'normal', 3)
  sim.autopilot = true
  for (let i = 0; i < 2400 && !sim.ended; i++) {
    if (!sim.state.hold) {
      const slot = sim.state.sides.A.sorties.findIndex((u) => sim.check({ type: 'strike', slot: u.slot }) === null)
      if (slot >= 0) { sim.autopilot = false; return { sim, slot } }
    }
    sim.tick()
  }
  return null
}
function first(): { sim: MatchSim; slot: number } {
  for (let seed = 1; seed < 12; seed++) { const r = untilStrikeLegal(seed); if (r) return r }
  throw new Error('no seed reached a legal Strike')
}

describe('two-phase Strike on the local driver (STRIKE-10)', () => {
  it('declaring opens a hold that waits for the timing; the timing is a second command and the Strike reports it', () => {
    const { sim, slot } = first()
    expect(sim.submit({ type: 'strike', slot })).toBeNull()
    const ev: GameEvent[] = sim.tick()
    const hold = ev.find((e) => e.type === 'hold')
    expect(hold?.side).toBe('A'); expect(hold?.twoPhase).toBe(true); expect(hold?.timing).toBeNull()
    expect(typeof hold?.window).toBe('number')
    expect(sim.state.hold).not.toBeNull()
    // a second declaration is refused while the hold is open; the timing is accepted
    expect(sim.check({ type: 'strike', slot })).not.toBeNull()
    expect(sim.submit({ type: 'strikeTiming', timing: 'perfect' })).toBeNull()
    const all: GameEvent[] = []
    for (let i = 0; i < 40 && !all.some((e) => e.type === 'strike'); i++) all.push(...sim.tick())
    expect(all.some((e) => e.type === 'strikeTiming' && e.side === 'A' && e.timing === 'perfect')).toBe(true)
    const strike = all.find((e) => e.type === 'strike')
    expect(strike?.timing).toBe('perfect'); expect(strike?.timed).toBe(true)
  })
  it('a ring nobody presses resolves as a miss when the window runs out', () => {
    const { sim, slot } = first()
    sim.submit({ type: 'strike', slot })
    const all: GameEvent[] = []
    for (let i = 0; i < 80 && !all.some((e) => e.type === 'strike'); i++) all.push(...sim.tick())
    const strike = all.find((e) => e.type === 'strike')
    expect(strike?.timing).toBe('miss'); expect(strike?.timed).toBe(false)
  })
  it('the cut-in is told the Operator, the wind-up kind and the hold length', () => {
    const { sim, slot } = first()
    const ad = new SceneAdapter(db)
    ad.frame(sim.state)
    sim.submit({ type: 'strike', slot })
    const ev = sim.tick()
    const start = ad.events(sim.state, ev).find((e) => e.type === 'strikeStart')
    expect(start && start.type === 'strikeStart' ? start.operator : null).toBe(sim.state.sides.A.sorties[slot]!.def.opName)
    expect(start && start.type === 'strikeStart' ? ['melee', 'ranged'].includes(start.kind ?? '') : false).toBe(true)
    expect(start && start.type === 'strikeStart' ? (start.hold ?? 0) > 0 : false).toBe(true)
  })
})

describe('ladder handicap (HANDI-1)', () => {
  it('a rung at par passes no handicap; a rung with percentages passes them as fractions for side B only', () => {
    for (const r of RUNGS) {
      const h = rungHandicap(r)
      const par = (r.handicap.supplyPct ?? 100) === 100 && (r.handicap.hullPct ?? 100) === 100
      expect(h === undefined, r.id).toBe(par)
      if (h) {
        expect(Object.keys(h)).toEqual(['B'])
        if (r.handicap.supplyPct != null && r.handicap.supplyPct !== 100) expect(h.B.supplyRate).toBeCloseTo(r.handicap.supplyPct / 100)
        if (r.handicap.hullPct != null && r.handicap.hullPct !== 100) expect(h.B.hullMult).toBeCloseTo(r.handicap.hullPct / 100)
      }
    }
  })
  it('the engine applies the rung handicap to the ladder Commander only', () => {
    const r = RUNGS.find((x) => rungHandicap(x)?.B.hullMult !== undefined)
    expect(r, 'some rung changes hull').toBeTruthy()
    const base: Setup = { seed: 3, env: r!.env, decks: { A: starters[starterIds[0]!]!, B: rungDeck(r!) }, cards: db }
    const plain = query.fieldLayout(createMatch(base)), hard = query.fieldLayout(createMatch({ ...base, handicap: rungHandicap(r!)! }))
    expect(hard.A.carrier.max).toBe(plain.A.carrier.max)
    expect(hard.B.carrier.max / plain.B.carrier.max).toBeCloseTo(rungHandicap(r!)!.B.hullMult!, 2)
  })
  it('the AI level never falls from one rung to the next, and every percentage is in a sane band', () => {
    const lv = (i: number): number => ['easy', 'normal', 'hard'].indexOf(RUNGS[i]!.handicap.level)
    for (let i = 0; i < RUNGS.length; i++) {
      if (i > 0) expect(lv(i), RUNGS[i]!.id).toBeGreaterThanOrEqual(lv(i - 1))
      for (const v of [RUNGS[i]!.handicap.supplyPct, RUNGS[i]!.handicap.hullPct]) if (v != null) { expect(v).toBeGreaterThanOrEqual(40); expect(v).toBeLessThanOrEqual(200) }
    }
  })
})
