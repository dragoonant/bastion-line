import { describe, expect, it } from 'vitest'
import { advance, aiCommands, checkInvariants, createMatch, hashState, replay, seedRng, view } from '../../src/engine'
import type { GameEvent, State } from '../../src/engine'
import { playMatch } from '../../tools/sim'
import { DECK_ALT, DECK_MAIN, DECK_SIM, fixtureSetup } from '../fixtures/cards'
import { A, ev, mk, playAi, put, run, sup } from '../helpers'

const KNOWN = new Set(['launch', 'hit', 'structureHit', 'downed', 'repaired', 'ability', 'skill', 'tactic', 'strikeStart', 'brace', 'strike', 'bastionFallen', 'carrierExposed', 'surge', 'supply', 'relocate', 'relocated', 'rejected', 'end'])

describe('events', () => {
  it('EVT-1 every event carries tick, arrives in order, and is of a documented type', () => {
    const all: GameEvent[] = []
    for (const seed of [1, 2, 3]) all.push(...playAi(mk({ seed, decks: { A: DECK_MAIN, B: DECK_ALT } }), 2400, seed).events)
    expect(all.length).toBeGreaterThan(300)
    expect(all.every((e) => typeof e.tick === 'number' && KNOWN.has(e.type))).toBe(true)
    const one = playAi(mk({ seed: 8 }), 2400, 8).events
    for (let i = 1; i < one.length; i++) expect(one[i]!.tick).toBeGreaterThanOrEqual(one[i - 1]!.tick)
    const types = new Set(all.map((e) => e.type))
    for (const t of ['launch', 'hit', 'downed', 'strike', 'ability', 'skill', 'end']) expect(types.has(t)).toBe(true)
  })
})

describe('AI', () => {
  it('AI-1 aiCommands is pure, uses its own RNG, and never touches the match state or RNG', () => {
    const s = mk(); const snap = JSON.stringify(s)
    const a = aiCommands(view(s, 'A'), 'A', 'normal', seedRng(5))
    const b = aiCommands(view(s, 'A'), 'A', 'normal', seedRng(5))
    expect(a).toEqual(b)
    expect(JSON.stringify(s)).toBe(snap)
    expect(a.rngState).not.toBe(s.rng)
    const rng = seedRng(5); const rngCopy = rng.slice()
    aiCommands(s, 'A', 'easy', rng)
    expect(rng).toEqual(rngCopy)
  })
  it('AI-2 it decides on its think cadence, launches within Supply keeping a reserve, and uses Tactics and abilities when they catch enough', () => {
    const s = mk()
    expect(aiCommands(s, 'A', 'normal', seedRng(1)).commands.some((c) => c.type === 'launch')).toBe(true)
    s.tick = 3
    expect(aiCommands(s, 'A', 'normal', seedRng(1)).commands.filter((c) => c.type !== 'brace')).toEqual([])
    s.tick = 10
    expect(aiCommands(s, 'A', 'normal', seedRng(1)).commands.some((c) => c.type === 'launch')).toBe(true)
    sup(s, 'A', 5)
    const poor = aiCommands(s, 'A', 'normal', seedRng(1)).commands.filter((c) => c.type === 'launch')
    expect(poor.length).toBeLessThanOrEqual(1)
    const t = mk(); for (const slot of [1, 2, 3]) put(t, 'B', slot, { x: 50, lane: 0 }); put(t, 'A', 1, { x: 40, lane: 0 })
    const cmds = aiCommands(t, 'A', 'hard', seedRng(2)).commands
    expect(cmds.some((c) => c.type === 'tactic' && c.index === 0 && c.point !== undefined && Math.abs(c.point - 50) <= 10)).toBe(true)
    expect(cmds.some((c) => c.type === 'ability' && c.slot === 1)).toBe(true)
    expect(aiCommands(mk(), 'A', 'hard', seedRng(2)).commands.every((c) => c.type === 'launch' || c.type === 'brace')).toBe(true)
    const u = advance(t, cmds.map((c) => A(c))).events
    expect(ev(u, 'rejected')).toHaveLength(0)
  })
  it('AI-3 timing skill by difficulty applies to Strikes and braces', () => {
    const s = mk(); put(s, 'A', 1, { x: 40, lane: 0, gauge: 100 }); put(s, 'B', 3, { x: 60, lane: 0 })
    let st = run(s, 1, [A({ type: 'strike', slot: 1, timing: 'good' })]).state
    const share = (d: 'easy' | 'hard'): number => {
      let p = 0, n = 0
      for (let i = 1; i <= 400; i++) for (const c of aiCommands(st, 'B', d, seedRng(i)).commands) if (c.type === 'brace') { n++; if (c.timing === 'perfect') p++ }
      return p / n
    }
    expect(share('hard')).toBeGreaterThan(0.35)
    expect(share('easy')).toBeLessThan(0.2)
    st = run(st, 1).state
  })
  it('AI-4 gate: normal beats a random-legal bot at least 95% of 200 matches; hard beats normal more than 55%', () => {
    let nWins = 0, hWins = 0
    for (let i = 0; i < 200; i++) {
      const flip = i % 2 === 1
      const setup = fixtureSetup({ seed: 1000 + i, decks: { A: DECK_SIM, B: DECK_SIM }, tuning: {} })
      const r = playMatch(setup, flip ? 'random' : 'normal', flip ? 'normal' : 'random', 1000 + i, false)
      if (r.winner === (flip ? 'B' : 'A')) nWins++
      const q = playMatch(setup, flip ? 'normal' : 'hard', flip ? 'hard' : 'normal', 1000 + i, false)
      if (q.winner === (flip ? 'B' : 'A')) hWins++
    }
    expect(nWins / 200).toBeGreaterThanOrEqual(0.95)
    expect(hWins / 200).toBeGreaterThan(0.55)
  }, 120000)
})

describe('invariants', () => {
  const matches: State[] = []
  const trace = (seed: number, deckB = DECK_MAIN): string[] => {
    let s = createMatch(fixtureSetup({ seed, decks: { A: DECK_MAIN, B: deckB } }))
    const fails: string[] = []
    const ra = seedRng(seed), rb = seedRng(seed + 99)
    let a = ra, b = rb
    while (!s.ended) {
      const x = aiCommands(s, 'A', 'hard', a); a = x.rngState
      const y = aiCommands(s, 'B', 'normal', b); b = y.rngState
      const prev = s
      s = advance(s, [...x.commands.map((c) => ({ ...c, side: 'A' as const })), ...y.commands.map((c) => ({ ...c, side: 'B' as const }))]).state
      fails.push(...checkInvariants(prev, s))
    }
    matches.push(s)
    return fails
  }
  it('INV-1 hulls, shields, Supply, gauges and positions stay within bounds', () => {
    expect(trace(21)).toEqual([])
    const s = mk(); put(s, 'A', 3, { x: 50, lane: 0 })
    s.sides.A.sorties[3]!.hp = s.sides.A.sorties[3]!.def.maxHp + 1
    expect(checkInvariants(null, s).join()).toMatch(/INV-1/)
    const t = mk(); t.sides.A.supply = 31
    expect(checkInvariants(null, t).join()).toMatch(/INV-1/)
  })
  it('INV-2 a Carrier hull never changes while both Bastions stand', () => {
    expect(trace(22, DECK_ALT)).toEqual([])
    const p = mk(), q = mk(); q.sides.B.carrier.hp -= 1
    expect(checkInvariants(p, { ...q, tick: 1 }).join()).toMatch(/INV-2/)
  })
  it('INV-3 tick and structure damage are monotonic and a fallen Bastion stays fallen', () => {
    expect(trace(23)).toEqual([])
    const p = mk(); p.sides.A.bastions[0].fallen = true
    const q = advance(mk()).state
    expect(checkInvariants(p, q).join()).toMatch(/INV-3/)
    const skip = { ...advance(mk()).state, tick: 5 }
    expect(checkInvariants(mk(), skip).join()).toMatch(/INV-3 tick/)
  })
  it('INV-4 a Sortie is in exactly one of ready, field, repair', () => {
    expect(trace(24)).toEqual([])
    const s = mk(); s.sides.A.sorties[0]!.status = 'gone' as never
    expect(checkInvariants(null, s).join()).toMatch(/INV-4/)
    const r = mk(); put(r, 'A', 0, { x: 30, lane: 0 })
    const down = run(r, 1).state
    for (const u of down.sides.A.sorties) expect(['ready', 'field', 'repair']).toContain(u.status)
  })
  it('INV-5 save then load round-trips and replay hashes equal to the live state', () => {
    for (const seed of [31, 32, 33]) {
      const setup = fixtureSetup({ seed, decks: { A: DECK_MAIN, B: DECK_ALT } })
      const s = playAi(createMatch(setup), 2400, seed).state
      expect(JSON.parse(JSON.stringify(s))).toStrictEqual(s)
      expect(hashState(JSON.parse(JSON.stringify(s)))).toBe(hashState(s))
      expect(hashState(replay(setup, s.log))).toBe(hashState(s))
    }
  })
  it('INV-6 every match ends by tick 2400', () => {
    for (const m of matches) expect(m.ended).not.toBeNull()
    expect(matches.every((m) => m.tick <= 2400)).toBe(true)
    const idle = run(mk(), 2400).state
    expect(idle.tick).toBe(2400)
    expect(idle.ended).not.toBeNull()
  })
})
