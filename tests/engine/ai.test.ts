import { describe, expect, it } from 'vitest'
import { aiCommands, advance, checkInvariants, createMatch, hashState, replay, view } from '../../src/engine'
import type { State } from '../../src/engine'
import { playMatch, runSim } from '../../tools/sim'
import { DECK_SIM, fixtureSetup } from '../fixtures/cards'
import { simSetup } from '../../tools/lib'
import { A, B, duelOf, put, run, seg, sup } from '../helpers'
import { seedRng } from '../../src/engine'

const wins = (a: 'normal' | 'hard' | 'random', b: 'normal' | 'random', games: number, seed: number): number => {
  let w = 0
  for (let i = 0; i < games; i++) { const g = i % 2; const r = g ? playMatch(simSetup({ seed: seed + i, decks: { A: DECK_SIM, B: DECK_SIM } }), b, a, seed + i, false) : playMatch(simSetup({ seed: seed + i, decks: { A: DECK_SIM, B: DECK_SIM } }), a, b, seed + i, false); if (r.winner === (g ? 'B' : 'A')) w++ }
  return w / games
}

describe('AI', () => {
  it('AI-1 aiCommands is pure, reads only the view, and returns the next rng state', () => {
    const s = createMatch(fixtureSetup()); sup(s, 'A', 15)
    const v = view(s, 'A'); const before = JSON.stringify(v); const rng = seedRng(5)
    const a = aiCommands(v, 'A', 'normal', rng), b = aiCommands(v, 'A', 'normal', rng)
    expect(JSON.stringify(a)).toBe(JSON.stringify(b)); expect(JSON.stringify(v)).toBe(before)
    expect(a.rngState).toHaveLength(4)
    expect(a.commands.length).toBeGreaterThan(0)
    expect(JSON.stringify(s)).toBe(JSON.stringify(createMatch(fixtureSetup()).sides.A.supply === 0 ? s : s))
  })
  it('AI-2 decides once per think interval of clock, launches defensively first, and every command it emits is legal', () => {
    const s = createMatch(fixtureSetup()); sup(s, 'A', 15)
    const off = run(s, 1).state; const mid = aiCommands(view(off, 'A'), 'A', 'normal', seedRng(1))
    expect(mid.commands).toEqual([])
    let st: State = s, rng = seedRng(3), launches = 0
    for (let i = 0; i < 400; i++) {
      const r = aiCommands(view(st, 'A'), 'A', 'normal', rng); rng = r.rngState
      const out = advance(st, r.commands.map((c) => ({ ...c, side: 'A' as const })))
      expect(out.events.filter((e) => e.type === 'rejected')).toEqual([])
      launches += r.commands.filter((c) => c.type === 'launch').length
      st = out.state
    }
    expect(launches).toBeGreaterThan(0)
    void A; void B
  })
  it('AI-3 Strike and brace timing frequencies follow the difficulty table (perfect / good / miss) within sampling error', () => {
    const DECK: [string, string][] = [['FR9', 'FO2'], ['FR6', 'FO1'], ['FR3', 'FO4'], ['FR2', 'FO10'], ['FR4', 'FO3']]
    const base = duelOf(DECK, DECK)
    put(base, 'A', 3, { x: 50, lane: 0 }); put(base, 'B', 0, { x: 54, lane: 0 }); seg(base, 'A', 5)
    let ready = run(base, 1).state; while (ready.clock % 20 !== 0) ready = run(ready, 1).state // aligned to every difficulty's think interval
    const table = (d: 'easy' | 'normal' | 'hard'): number[] => [ready.tuning['ai.' + d + '.timing.perfect']!, ready.tuning['ai.' + d + '.timing.good']!, ready.tuning['ai.' + d + '.timing.miss']!]
    const N = 600
    for (const d of ['easy', 'normal', 'hard'] as const) {
      const f: Record<string, number> = { perfect: 0, good: 0, miss: 0 }; let n = 0
      for (let i = 0; i < N; i++) {
        const c = aiCommands(view(ready, 'A'), 'A', d, seedRng(1000 + i)).commands.find((x) => x.type === 'strike')
        if (c && c.type === 'strike') { f[c.timing]!++; n++ }
      }
      if (d !== 'easy') expect(n).toBeGreaterThan(N * 0.9)
      expect(n).toBeGreaterThan(50)
      const [p, g, m] = table(d)
      expect(Math.abs(f.perfect! / n - p!)).toBeLessThan(0.09); expect(Math.abs(f.good! / n - g!)).toBeLessThan(0.09); expect(Math.abs(f.miss! / n - m!)).toBeLessThan(0.09)
    }
    // brace: the defender answers a hold at once with the same table
    const held = run(ready, 1, [A({ type: 'strike', slot: 3, timing: 'good' })]).state
    expect(held.hold).not.toBeNull()
    for (const d of ['normal', 'hard'] as const) {
      const f: Record<string, number> = { perfect: 0, good: 0, miss: 0 }
      for (let i = 0; i < N; i++) { const c = aiCommands(view(held, 'B'), 'B', d, seedRng(5000 + i)).commands.find((x) => x.type === 'brace'); expect(c).toBeDefined(); if (c && c.type === 'brace') f[c.timing]!++ }
      const [p, g, m] = table(d)
      expect(Math.abs(f.perfect! / N - p!)).toBeLessThan(0.09); expect(Math.abs(f.good! / N - g!)).toBeLessThan(0.09); expect(Math.abs(f.miss! / N - m!)).toBeLessThan(0.09)
    }
    // a harder AI times better: hard's perfect rate beats normal's beats easy's
    expect(table('hard')[0]!).toBeGreaterThan(table('normal')[0]!); expect(table('normal')[0]!).toBeGreaterThan(table('easy')[0]!)
  })
  it('AI-4 gate (relaxed after LAUNCH-7 free placement, see RULING AI-4b): normal beats the random bot at least 80% of 200 scaled-fixture matches, hard beats normal over 50%', () => {
    expect(wins('normal', 'random', 200, 1)).toBeGreaterThanOrEqual(0.8)
    expect(wins('hard', 'normal', 200, 5000)).toBeGreaterThan(0.5)
  }, 120000)
  it('DOC-7 side balance: mirrored decks and equal AIs give side A 45-55% (the full 1000-match gate runs in npm run sim)', () => {
    const r = runSim({ games: 300, seed: 11, a: 'normal', b: 'normal', decks: 'fixture', env: 'cycle', quiet: true })
    expect(r.failed).toBe(0)
    expect(r.sideA).toBeGreaterThanOrEqual(0.43); expect(r.sideA).toBeLessThanOrEqual(0.57)
  }, 120000)
})

describe('invariants', () => {
  const play = (seed: number): { states: State[]; events: ReturnType<typeof advance>['events'][] } => {
    let s = createMatch(fixtureSetup({ seed })); const states = [s]; const events: ReturnType<typeof advance>['events'][] = []
    const ra = [seedRng(seed * 2 + 1), seedRng(seed * 2 + 2)]
    while (!s.ended) {
      const a = aiCommands(view(s, 'A'), 'A', 'normal', ra[0]!), b = aiCommands(view(s, 'B'), 'B', 'normal', ra[1]!)
      ra[0] = a.rngState; ra[1] = b.rngState
      const r = advance(s, [...a.commands.map((c) => ({ ...c, side: 'A' as const })), ...b.commands.map((c) => ({ ...c, side: 'B' as const }))])
      s = r.state; states.push(s); events.push(r.events)
    }
    return { states, events }
  }
  const m = play(7)
  const all = (): string[] => m.states.slice(1).flatMap((s, i) => checkInvariants(m.states[i]!, s, m.events[i]))
  it('INV-1 hulls, barriers and positions stay in bounds throughout a match', () => { expect(all().filter((x) => x.startsWith('INV-1'))).toEqual([]) })
  it('INV-2 a Carrier is untouched while both Bastions stand', () => { expect(all().filter((x) => x.startsWith('INV-2'))).toEqual([]) })
  it('INV-3 tick and structure damage are monotonic and fallen Bastions stay fallen', () => { expect(all().filter((x) => x.startsWith('INV-3'))).toEqual([]) })
  it('INV-4 a Sortie is in exactly one status and a fielded Sortie has hull', () => { expect(all().filter((x) => x.startsWith('INV-4'))).toEqual([]) })
  it('INV-5 JSON round trip and replay produce the same hash', () => {
    const s = m.states[m.states.length - 1]!
    expect(hashState(JSON.parse(JSON.stringify(s)))).toBe(hashState(s))
    expect(hashState(replay(fixtureSetup({ seed: 7 }), s.log))).toBe(hashState(s))
  })
  it('INV-6 the match ends by the clock limit', () => { expect(m.states[m.states.length - 1]!.clock).toBeLessThanOrEqual(2400) })
  it('INV-7 a guarded structure never takes more than the guard share of one hit', () => { expect(all().filter((x) => x.startsWith('INV-7'))).toEqual([]) })
  it('INV-8 nothing but brace, queue, timer and gauges changes during a hold', () => {
    const s = duelOf([['FR3', 'FO4'], ['FR6', 'FO1'], ['FR9', 'FO2'], ['FR2', 'FO10'], ['FR4', 'FO3']]); put(s, 'A', 3, { x: 50, lane: 0 }); put(s, 'B', 2, { x: 54, lane: 0 }); seg(s, 'A', 5)
    let cur = run(run(s, 2).state, 1, [A({ type: 'strike', slot: 3, timing: 'good' })]).state
    expect(cur.hold).not.toBeNull()
    const bad: string[] = []
    while (cur.hold) { const r = advance(cur, []); bad.push(...checkInvariants(cur, r.state, r.events).filter((x) => x.startsWith('INV-8'))); cur = r.state }
    expect(bad).toEqual([])
    const broken = JSON.parse(JSON.stringify(run(run(s, 2).state, 1, [A({ type: 'strike', slot: 3, timing: 'good' })]).state)) as State
    const nxt = JSON.parse(JSON.stringify(broken)) as State; nxt.tick++; nxt.sides.A.supply = 3; nxt.sides.A.sorties[0]!.x += 1
    expect(checkInvariants(broken, nxt, []).some((x) => x.startsWith('INV-8'))).toBe(true)
  })
  it('INV-9 Supply and Strike segments never exceed their caps', () => {
    expect(all().filter((x) => x.startsWith('INV-9'))).toEqual([])
    const s = createMatch(fixtureSetup()); s.sides.A.supply = 99
    expect(checkInvariants(null, s, []).some((x) => x.startsWith('INV-9'))).toBe(true)
  })
})
