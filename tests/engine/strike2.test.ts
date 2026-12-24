import { describe, expect, it } from 'vitest'
import { advance, checkInvariants, createMatch, hashState, replay, view } from '../../src/engine'
import { checkCommand } from '../../src/engine/commands'
import { fixtureSetup } from '../fixtures/cards'
import { A, B, duelOf, ev, mk, put, run, seg, sup } from '../helpers'

const DECK: [string, string][] = [['FR9', 'FO2'], ['FR6', 'FO1'], ['FR3', 'FO4'], ['FR2', 'FO10'], ['FR4', 'FO3']]
const staged = () => { const s = duelOf(DECK, DECK); put(s, 'A', 3, { x: 50, lane: 0 }); put(s, 'B', 0, { x: 54, lane: 0 }); s.sides.B.sorties[0]!.hp = 99999; seg(s, 'A', 5); return run(s, 1).state }

describe('two-phase Strike, view, concede, handicap, sound events', () => {
  it('STRIKE-10 a Strike declared without a timing waits for strikeTiming and brace inside the window, resolves when both are in, and a missing input is mistimed / unbraced', () => {
    const s = staged()
    const d = run(s, 1, [A({ type: 'strike', slot: 3 })])
    const hold = ev(d.events, 'hold')[0]!
    expect(hold).toMatchObject({ side: 'A', slot: 3, twoPhase: true, timing: null, awaiting: ['strikeTiming', 'brace'] })
    expect(hold.window).toBe(hold.ticks); expect(hold.window as number).toBeGreaterThan(0)
    expect(d.state.hold!.timing).toBeNull()
    // the attacker's timing and the defender's brace are accepted from the right sides only
    expect(checkCommand(d.state, 'A', { type: 'strikeTiming', timing: 'perfect' })).toBeNull()
    expect(checkCommand(d.state, 'B', { type: 'strikeTiming', timing: 'perfect' })).toBe('no timing awaited')
    expect(checkCommand(d.state, 'B', { type: 'brace', timing: 'good' })).toBeNull()
    // both in: it resolves on the next call, well before the window ends
    const both = run(d.state, 1, [A({ type: 'strikeTiming', timing: 'perfect' }), B({ type: 'brace', timing: 'miss' })])
    const hit = ev(both.events, 'strike')[0]!
    expect(hit).toMatchObject({ timing: 'perfect', brace: 'miss', timed: true, braced: true }); expect(both.state.hold).toBeNull()
    // only the timing: it waits for the brace until the window ends, then resolves unbraced
    const half = run(d.state, 1, [A({ type: 'strikeTiming', timing: 'good' })]); expect(half.state.hold).not.toBeNull()
    const end = run(half.state, hold.window as number)
    expect(ev(end.events, 'strike')[0]).toMatchObject({ timing: 'good', brace: 'none', braced: false })
    // neither: mistimed (miss) and unbraced
    const none = run(d.state, hold.window as number)
    expect(ev(none.events, 'strike')[0]).toMatchObject({ timing: 'miss', timed: false, brace: 'none' })
    expect((hit.amount as number)).toBeGreaterThan(ev(none.events, 'strike')[0]!.amount as number)
  })
  it('STRIKE-10 the single-call path (strike with a timing) still works as before and replays', () => {
    const s = staged()
    const d = run(s, 1, [A({ type: 'strike', slot: 3, timing: 'perfect' })])
    expect(d.state.hold).toMatchObject({ timing: 'perfect', twoPhase: false })
    const end = run(d.state, d.state.hold!.ticksLeft + 1)
    expect(ev(end.events, 'strike')[0]).toMatchObject({ timing: 'perfect' })
    const setup = fixtureSetup({ seed: 5 })
    let m = createMatch(setup); const hz = [] as number[]; void hz
    for (let i = 0; i < 40; i++) m = advance(m, i === 3 ? [A({ type: 'launch', slot: 2, lane: 0, pos: 30 })] : []).state
    expect(hashState(replay(setup, m.log, m.tick))).toBe(hashState(m))
  })
  it('VIEW-1 a view carries no log or RNG and hides the opponent\'s pending timing and brace, but not its own', () => {
    let s = staged()
    s = run(s, 1, [A({ type: 'strike', slot: 3 })]).state
    s = run(s, 1, [A({ type: 'strikeTiming', timing: 'perfect' })]).state
    expect(s.log.length).toBeGreaterThan(0); expect(s.rng.length).toBeGreaterThan(0)
    const vb = view(s, 'B'), va = view(s, 'A')
    expect(vb.log).toEqual([]); expect(vb.rng).toEqual([]); expect(va.log).toEqual([])
    expect(vb.hold!.timing).toBe('miss')            // B only learns that A has submitted, not what
    expect(va.hold!.timing).toBe('perfect')
    const braced = run(s, 1, [B({ type: 'brace', timing: 'perfect' })]).state
    expect(braced.hold === null || braced.hold.brace === 'perfect').toBe(true)
    const s2 = run(staged(), 1, [A({ type: 'strike', slot: 3 })]).state
    const s3 = run(s2, 1, [B({ type: 'brace', timing: 'good' })]).state
    if (s3.hold) { expect(view(s3, 'A').hold!.brace).toBeNull(); expect(view(s3, 'B').hold!.brace).toBe('good') }
    expect(JSON.stringify(view(mk(), 'A'))).not.toContain('"rng":[1')
  })
  it('CONCEDE-1 a side may concede at any time, even during a Strike hold; the other side wins with reason concede and the match is over', () => {
    const s = mk()
    const r = run(s, 1, [B({ type: 'concede' })])
    expect(r.state.ended).toMatchObject({ winner: 'A', reason: 'concede' })
    expect(ev(r.events, 'concede')[0]).toMatchObject({ side: 'B' }); expect(ev(r.events, 'end')[0]).toMatchObject({ winner: 'A', reason: 'concede' })
    expect(checkInvariants(s, r.state, r.events)).toEqual([])
    const held = run(staged(), 1, [A({ type: 'strike', slot: 3 })]).state
    expect(run(held, 1, [A({ type: 'concede' })]).state.ended).toMatchObject({ winner: 'B', reason: 'concede' })
    expect(run(r.state, 1, [A({ type: 'concede' })]).state.ended!.winner).toBe('A')
    expect(checkCommand(r.state, 'A', { type: 'concede' })).toBe('match over')
  })
  it('HANDI-1 a per-side handicap scales Supply income and Bastion and Carrier hull, and is absent (and the state unchanged) by default', () => {
    const plain = mk()
    expect(plain.handicap).toBeUndefined()
    const h = mk({ handicap: { A: { hullMult: 1.5 }, B: { supplyRate: 2 } } })
    expect(h.sides.A.carrier.max).toBe(Math.round(plain.sides.A.carrier.max * 1.5)); expect(h.sides.A.bastions[0].max).toBe(Math.round(plain.sides.A.bastions[0].max * 1.5))
    expect(h.sides.B.carrier.max).toBe(plain.sides.B.carrier.max)
    expect(h.handicap).toEqual({ A: { supplyRate: 1, hullMult: 1.5 }, B: { supplyRate: 2, hullMult: 1 } })
    const income = (st: typeof h, side: 'A' | 'B'): number => { sup(st, side, 0); return run(st, 120).state.sides[side].supply }
    expect(income(h, 'B')).toBeGreaterThan(income(h, 'A') * 1.6)
    expect(hashState(replay(fixtureSetup({ handicap: { B: { supplyRate: 2 } } }), [], 0))).toBe(hashState(createMatch(fixtureSetup({ handicap: { B: { supplyRate: 2 } } }))))
  })
  it('FX-SND barrierEnd is emitted when a barrier expires or is broken, and hit events carry class, weapon range and slot for sound', () => {
    const s = mk(); put(s, 'A', 3, { x: 50, lane: 0 }); put(s, 'B', 0, { x: 52, lane: 0 })
    const u = s.sides.B.sorties[0]!; u.barrier = 5; u.barrierUntil = 999999
    const r = run(s, 30)
    expect(ev(r.events, 'barrierEnd')[0]).toMatchObject({ side: 'B', slot: 0, reason: 'broken' })
    const h = ev(r.events, 'hit').find((e) => (e.source as { side: string }).side === 'A')!
    expect(h).toMatchObject({ sourceKind: 'sortie', weapon: expect.stringMatching(/melee|ranged/), weaponSlot: expect.stringMatching(/main|sub/) })
    expect(typeof h.rigClass).toBe('string'); expect(typeof h.weaponRange).toBe('number')
    const t = mk(); put(t, 'A', 3, { x: 50, lane: 0 }); const w = t.sides.A.sorties[3]!; w.barrier = 100000; w.barrierUntil = t.clock + 3
    expect(ev(run(t, 6).events, 'barrierEnd')[0]).toMatchObject({ side: 'A', slot: 3, reason: 'time' })
    void sup
  })
})
