// Live coach hints: each trigger, and the pacing (one tip in 20 s, each tip twice a match at most).
import { describe, expect, it } from 'vitest'
import { db, starters, starterIds } from '../../src/client/data'
import { HINT_IDS, HINT_RULES, hintText, newHintMemory, stepHints, type HintMemory } from '../../src/client/match/hints'
import { advance, createMatch, query, tn, type Doctrine, type GameEvent, type State } from '../../src/engine'

const fresh = (): State => createMatch({ seed: 3, env: 'orbit', decks: { A: starters[starterIds[0]!]!, B: starters[starterIds[1]!]! }, cards: db })
const hz = (s: State): number => tn(s, 'tick.hz')
const later = (s: State, seconds: number): void => { s.tick += Math.round(seconds * hz(s)) }
const role = (s: State, side: 'A' | 'B', slot: number, d: Doctrine): void => { const u = s.sides[side].sorties[slot]!; u.def = { ...u.def, doctrine: d } }
const field = (s: State, side: 'A' | 'B', slot: number, lane: 0 | 1, x: number): void => { const u = s.sides[side].sorties[slot]!; Object.assign(u, { status: 'field', lane, x, transit: 0, recover: 0, landed: -100000, hp: u.def.maxHp }) }
/** The enemy Warden of `lane` stands at its post: the Bastion there is guarded (GUARD-1). */
function guardedLane(s: State, lane: 0 | 1): void {
  role(s, 'B', 0, 'warden'); field(s, 'B', 0, lane, query.fieldLayout(s).B.wardenPostX[lane]!)
  expect(query.guard(s).B.bastions[lane]).toBe(true)
}
const ev = (s: State, type: string, slot: number, lane = 0): GameEvent => ({ type, tick: s.tick, side: 'A', slot, lane }) as GameEvent
const step = (m: HintMemory, s: State, events: GameEvent[] = [], canShow = true): string | null => stepHints(m, s, events, canShow)?.id ?? null

describe('coach hints: triggers', () => {
  it('two Wardens on the field', () => {
    const s = fresh(), m = newHintMemory()
    role(s, 'A', 0, 'warden'); field(s, 'A', 0, 0, 10)
    expect(step(m, s)).toBeNull()
    role(s, 'A', 1, 'warden'); field(s, 'A', 1, 1, 10)
    expect(step(m, s)).toBe('twoWardens')
  })
  it('a Breacher launched alone at a Bastion whose Warden is at its post; a pair, or an unguarded Bastion, is not a mistake', () => {
    const launch = (pair: boolean, guarded: boolean): string | null => {
      let s = fresh(); const m = newHintMemory()
      if (guarded) guardedLane(s, 0)
      role(s, 'A', 0, 'breacher'); role(s, 'A', 1, 'breacher'); s.sides.A.supply = tn(s, 'supply.max')
      const r = query.launchRange(s, 'A', 0)
      const go = (slot: number): GameEvent[] => { const out = advance(s, [{ side: 'A', type: 'launch', slot, lane: 0, pos: r.max }]); s = out.state; return out.events }
      const e1 = go(0)
      expect(e1.some((e) => e.type === 'launch')).toBe(true)
      expect(step(m, s, e1)).toBeNull() // not yet: a partner may follow
      if (pair) expect(step(m, s, go(1))).toBeNull()
      // the enemy Warden is kept at its post for the check (it may have stepped out to meet the landing)
      if (guarded) guardedLane(s, 0)
      later(s, HINT_RULES.pairWindow)
      const got = stepHints(m, s, [])
      if (got) expect(got.lane).toBe(0)
      return got?.id ?? null
    }
    expect(launch(false, true)).toBe('loneBreacher')
    expect(launch(true, true)).toBeNull()
    expect(launch(false, false)).toBeNull()
  })
  it('a Breacher downed within 6 s of landing, but not one that lasted longer, and not a Hunter', () => {
    const run = (d: Doctrine, lived: number): string | null => {
      const s = fresh(), m = newHintMemory()
      role(s, 'A', 2, d); field(s, 'A', 2, 1, 60)
      expect(step(m, s, [ev(s, 'arrive', 2, 1)])).toBeNull()
      later(s, lived)
      return step(m, s, [ev(s, 'downed', 2, 1)])
    }
    expect(run('breacher', 3)).toBe('breacherDown')
    expect(run('breacher', HINT_RULES.shortLife + 1)).toBeNull()
    expect(run('hunter', 3)).toBeNull()
  })
  it('sitting on near-full Supply with a card ready', () => {
    const s = fresh(), m = newHintMemory()
    expect(step(m, s)).toBeNull()
    s.sides.A.supply = tn(s, 'supply.max')
    expect(step(m, s)).toBeNull() // it has to sit there a moment first
    later(s, HINT_RULES.supplyHold)
    expect(step(m, s)).toBe('supplyFull')
  })
  it('the enemy Warden left its post: the Bastion was guarded, now is not, and the Warden still stands', () => {
    const s = fresh(), m = newHintMemory()
    guardedLane(s, 1)
    expect(step(m, s)).toBeNull()
    s.sides.B.sorties[0]!.x = query.fieldLayout(s).length / 2
    expect(query.guard(s).B.bastions[1]).toBe(false)
    const h = stepHints(m, s, [])
    expect(h?.id).toBe('wardenAway'); expect(h?.lane).toBe(1)
    expect(hintText('wardenAway', 1).body).toContain('lane 2')
    // a Warden that was downed did not "leave": no tip
    const s2 = fresh(), m2 = newHintMemory()
    guardedLane(s2, 1); step(m2, s2)
    s2.sides.B.sorties[0]!.status = 'repair'
    expect(step(m2, s2)).toBeNull()
  })
  it('the Strike gauge full and unused, with a machine out to use it', () => {
    const s = fresh(), m = newHintMemory()
    s.sides.A.strike = query.strikeGauge(s, 'A').max * 1000
    later(s, HINT_RULES.strikeHold); expect(step(m, s)).toBeNull() // nothing on the field to Strike with
    field(s, 'A', 3, 0, 20)
    expect(step(m, s)).toBeNull()
    later(s, HINT_RULES.strikeHold)
    expect(step(m, s)).toBe('strikeFull')
  })
  it('Surge started', () => {
    const s = fresh(), m = newHintMemory()
    expect(step(m, s, [{ type: 'surge', tick: s.tick, why: 'time' } as GameEvent])).toBe('surge')
  })
})

describe('coach hints: pacing', () => {
  it('at most one tip in 20 s, the same tip only after a minute, and each tip twice a match at most', () => {
    const s = fresh(), m = newHintMemory()
    role(s, 'A', 0, 'warden'); field(s, 'A', 0, 0, 10); role(s, 'A', 1, 'warden'); field(s, 'A', 1, 1, 10)
    const shown: number[] = []
    for (let t = 0; t < 400; t++) { if (step(m, s) === 'twoWardens') shown.push(t); later(s, 1) }
    expect(shown).toEqual([0, HINT_RULES.repeat])
    expect(m.counts.twoWardens).toBe(HINT_RULES.perMatch)
  })
  it('two tips due together: the higher one is shown, the other waits out the gap (and a stale moment is dropped)', () => {
    const s = fresh(), m = newHintMemory()
    role(s, 'A', 0, 'warden'); field(s, 'A', 0, 0, 10); role(s, 'A', 1, 'warden'); field(s, 'A', 1, 1, 10)
    expect(step(m, s, [{ type: 'surge', tick: s.tick, why: 'time' } as GameEvent])).toBe('surge')
    const seen: [number, string][] = []
    for (let t = 1; t <= 30; t++) { later(s, 1); const h = step(m, s); if (h) seen.push([t, h]) }
    expect(seen).toEqual([[HINT_RULES.gap, 'twoWardens']])
    // a moment that could not be shown in time is not shown late
    const s2 = fresh(), m2 = newHintMemory()
    expect(step(m2, s2, [{ type: 'surge', tick: s2.tick, why: 'time' } as GameEvent], false)).toBeNull()
    later(s2, HINT_RULES.momentLife + 1)
    expect(step(m2, s2)).toBeNull()
  })
  it('a tip waits while it cannot be shown (a ring is open, a Strike holds) and comes when it can', () => {
    const s = fresh(), m = newHintMemory()
    expect(step(m, s, [{ type: 'surge', tick: s.tick, why: 'time' } as GameEvent], false)).toBeNull()
    later(s, 2)
    expect(step(m, s)).toBe('surge')
  })
  it('every tip has a title and a short body', () => {
    for (const id of HINT_IDS) { const t = hintText(id, 0); expect(t.title.length).toBeGreaterThan(3); expect(t.body.length).toBeGreaterThan(20); expect(t.body.length).toBeLessThan(190) }
  })
})
