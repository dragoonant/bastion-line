import { describe, expect, it } from 'vitest'
import { advance, createMatch, hashState, legalCommands, query, replay, view } from '../../src/engine'
import { DECK_ALT, DECK_MAIN, fixtureDb, fixtureSetup } from '../fixtures/cards'
import { A, B, ev, mk, playAi, put, run, sup } from '../helpers'

describe('engine contract', () => {
  it('ARCH-1 createMatch builds a state from seed, env, decks and tuning, and throws on an illegal deck', () => {
    const s = mk({ tuning: { 'supply.start': 9 } })
    expect(s.sides.A.supply).toBe(9)
    expect(s.env).toBe('ground')
    expect(s.sides.A.sorties).toHaveLength(5)
    const bad = { ...DECK_MAIN, sorties: DECK_MAIN.sorties.slice(0, 4) }
    expect(() => createMatch(fixtureSetup({ decks: { A: bad, B: DECK_MAIN } }))).toThrow(/illegal deck/)
  })
  it('ARCH-2 advance moves exactly one tick, never mutates its input, drops bad commands with a rejected event, and sorts A before B', () => {
    const s = mk()
    const snap = JSON.stringify(s)
    const r = advance(s, [B({ type: 'launch', slot: 0, lane: 0 }), A({ type: 'launch', slot: 0, lane: 1 }), A({ type: 'launch', slot: 99, lane: 0 }), A({ nonsense: true }), null as never])
    expect(JSON.stringify(s)).toBe(snap)
    expect(r.state.tick).toBe(1)
    expect(ev(r.events, 'rejected').length).toBeGreaterThanOrEqual(3)
    expect(r.state.log.map((c) => c.side)).toEqual(['A', 'B'])
    expect(() => advance(s, [{ side: 'A', type: 'tactic', index: 0, point: NaN } as never])).not.toThrow()
  })
  it('ARCH-3 legalCommands lists exactly the commands that advance accepts, and may be empty', () => {
    const s = mk()
    const legal = legalCommands(s, 'A')
    expect(legal.filter((c) => c.type === 'launch')).toHaveLength(10)
    expect(legal.filter((c) => c.type === 'tactic')).toHaveLength(22 + 2)
    for (const c of legal) expect(ev(advance(s, [A(c)]).events, 'rejected'), JSON.stringify(c)).toHaveLength(0)
    expect(ev(advance(s, [A({ type: 'ability', slot: 0 })]).events, 'rejected')).toHaveLength(1)
    const done = run(s, 2400).state
    expect(legalCommands(done, 'A')).toEqual([])
    const broke = mk(); sup(broke, 'A', 0)
    expect(legalCommands(broke, 'A').filter((c) => c.type === 'launch')).toHaveLength(0)
  })
  it('ARCH-4 query owns the numbers the UI shows', () => {
    const s = mk()
    expect(query.launchCost(s, 'A', 0)).toBe(4)
    expect(query.supply(s, 'A')).toBe(15)
    expect(query.gauge(s, 'A')).toBe(100)
    expect(query.timeLeft(s)).toBe(240)
    expect(query.surge(s)).toBe(false)
    expect(query.classEdge(s, 'brawler', 'raider')).toBe(1.25)
    expect(query.classEdge(s, 'raider', 'brawler')).toBe(1)
    expect(query.cardText(s, 'FR1')).toContain('Plate Up')
    const st = query.sortieStats(s, 'A', 2)
    expect(st.links).toEqual(['Wingmates'])
    expect(st.speed).toBe(84)
    put(s, 'A', 1, { x: 40, lane: 0, gauge: 100 }); put(s, 'B', 1, { x: 60, lane: 0 })
    const p = query.strikePreview(s, 'A', 1, 'perfect')
    expect(p.legal).toBe(true)
    expect(p.damage.perfect).toBeLessThan(p.damage.none)
    expect(query.timeLeft(run(s, 15).state)).toBe(239)
  })
  it('ARCH-5 view hides only the opponent brace input', () => {
    const s = mk()
    put(s, 'A', 1, { x: 40, lane: 0, gauge: 100 }); put(s, 'B', 1, { x: 60, lane: 0 })
    let r = run(s, 1, [A({ type: 'strike', slot: 1, timing: 'good' })])
    r = run(r.state, 1, [B({ type: 'brace', timing: 'perfect' })])
    expect(r.state.strikes[0]!.brace).toBe('perfect')
    expect(view(r.state, 'A').strikes[0]!.brace).toBeNull()
    expect(view(r.state, 'B').strikes[0]!.brace).toBe('perfect')
    expect(view(r.state, 'A').sides).toBe(r.state.sides)
  })
  it('ARCH-6 state is plain JSON', () => {
    const r = playAi(mk(), 700)
    expect(JSON.parse(JSON.stringify(r.state))).toStrictEqual(r.state)
  })
  it('ARCH-7 same seed, decks and commands give the same match; another seed differs', () => {
    const a = playAi(mk({ seed: 4 }), 600, 9).state, b = playAi(mk({ seed: 4 }), 600, 9).state, c = playAi(mk({ seed: 5 }), 600, 9).state
    expect(hashState(a)).toBe(hashState(b))
    expect(hashState(a)).not.toBe(hashState(c))
  })
  it('ARCH-8 every roll emits its inputs and result inside the hit event', () => {
    const s = mk()
    put(s, 'A', 1, { x: 50, lane: 0 }); put(s, 'B', 1, { x: 52, lane: 0 })
    const hits = ev(run(s, 30).events, 'hit').filter((e) => typeof e.roll === 'number')
    expect(hits.length).toBeGreaterThan(0)
    for (const h of hits) expect(h).toMatchObject({ roll: expect.any(Number), crit: expect.any(Boolean), edge: expect.any(Number), aptitude: expect.any(Number), amount: expect.any(Number) })
  })
  it('ARCH-9 state.log is the accepted command list and replay reproduces the match', () => {
    const setup = fixtureSetup({ seed: 12, decks: { A: DECK_MAIN, B: DECK_ALT } })
    let s = createMatch(setup)
    s = playAi(s, 900, 3).state
    expect(s.log.length).toBeGreaterThan(5)
    expect(s.log.every((c) => typeof c.tick === 'number' && (c.side === 'A' || c.side === 'B'))).toBe(true)
    expect(hashState(replay(setup, s.log, s.tick))).toBe(hashState(s))
    void fixtureDb
  })
})
