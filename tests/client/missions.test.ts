// Missions (PROG-5), the after-action numbers and the bridge announcer.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { allLines, Announcer, ANNOUNCER, momentsOf } from '../../src/client/announcer'
import { starters, starterIds, db } from '../../src/client/data'
import { applyMatch, board, claim, cleanMissions, emptyMissions, factsOf, MISSIONS, rollWeek, unclaimed, weekEnds, weekOf, weeklyFor, type MatchFacts } from '../../src/client/missions'
import { freshSave, migrate, SAVE_VERSION } from '../../src/client/save'
import { MatchSim } from '../../src/client/sim'
import { emptyStats, foldStats, mvp } from '../../src/client/stats'
import { strikeLine, strikeShape } from '../../src/client/text'
import type { GameEvent, Setup, State } from '../../src/engine'

const MON = Date.UTC(2026, 11, 21, 0, 0, 0) // a Monday
const zero = (): MatchFacts => factsOf({ outcome: 'loss', rung: false, stats: emptyStats(), deck: { sorties: [], tactics: {} } })
function played(seed = 3): { sim: MatchSim; setup: Setup } {
  const setup: Setup = { seed, env: 'ground', decks: { A: starters[starterIds[0]!]!, B: starters[starterIds[1]!]! }, cards: db }
  const sim = MatchSim.start(setup, 'normal', 11)
  sim.autopilot = true
  while (!sim.ended) sim.tick()
  return { sim, setup }
}

describe('missions (PROG-5)', () => {
  it('PROG-5 the data is well formed: unique ids, known metrics, a reward each, seven weekly on the board', () => {
    const all = [...MISSIONS.beginner, ...MISSIONS.weekly]
    expect(new Set(all.map((m) => m.id)).size).toBe(all.length)
    const facts = zero()
    for (const m of all) {
      expect(m.metric in facts, m.id).toBe(true)
      expect(m.goal).toBeGreaterThan(0)
      expect((m.reward.parts ?? 0) > 0 || !!m.reward.card, m.id).toBe(true)
    }
    expect(MISSIONS.weeklyCount).toBe(7)
    expect(MISSIONS.weekly.length).toBeGreaterThanOrEqual(7)
    for (const topic of ['doctrine', 'guarding', 'Strikes', 'links']) expect(MISSIONS.beginner.some((m) => m.teaches === topic), topic).toBe(true)
  })
  it('PROG-5 a week runs Monday to Sunday (UTC) and has the same seven missions for everyone', () => {
    expect(weekOf(MON)).toBe(weekOf(MON + 6.9 * 86400000))
    expect(weekOf(MON - 1)).toBe(weekOf(MON) - 1)
    expect(weekEnds(MON + 5000)).toBe(MON + 7 * 86400000)
    const a = weeklyFor(weekOf(MON)), b = weeklyFor(weekOf(MON))
    expect(a.map((m) => m.id)).toEqual(b.map((m) => m.id))
    expect(a).toHaveLength(7)
    const seen = new Set<string>()
    for (let w = 0; w < 30; w++) for (const m of weeklyFor(weekOf(MON) + w)) seen.add(m.id)
    expect(seen.size).toBe(MISSIONS.weekly.length) // every mission of the pool comes up
  })
  it('PROG-5 a match moves the missions it counts for, stops at the goal, and a finished one is paid once', () => {
    let st = emptyMissions()
    const f = { ...zero(), strikes: 2, matches: 1 }
    const r1 = applyMatch(st, f, MON)
    st = r1.state
    expect(r1.progressed.find((p) => p.id === 'b-first-sortie')).toMatchObject({ before: 0, after: 1, done: true })
    expect(r1.progressed.find((p) => p.id === 'b-strike')).toMatchObject({ after: 2, goal: 3, done: false })
    expect(claim(st, 'b-strike', MON)).toBeNull() // not finished
    st = applyMatch(st, f, MON).state
    expect(board(st, MON).find((r) => r.def.id === 'b-strike')).toMatchObject({ n: 3, done: true, claimed: false })
    expect(unclaimed(st, MON)).toBeGreaterThanOrEqual(2)
    const paid = claim(st, 'b-strike', MON)!
    expect(paid.reward).toEqual(MISSIONS.beginner.find((m) => m.id === 'b-strike')!.reward)
    expect(claim(paid.state, 'b-strike', MON)).toBeNull() // only once
    expect(applyMatch(paid.state, f, MON).progressed.some((p) => p.id === 'b-strike')).toBe(false) // a finished mission no longer moves
    expect(claim(st, 'no-such-mission', MON)).toBeNull()
  })
  it('PROG-5 a mission with a floor counts a match once when the floor is met in that match', () => {
    const st = applyMatch(emptyMissions(), { ...zero(), doctrines: 3, links: 1 }, MON).state
    expect(st.beginner['b-three-doctrines']).toEqual({ n: 1, claimed: false })
    expect(st.beginner['b-links']).toBeUndefined()
  })
  it('PROG-5 weekly progress starts again in a new week; beginner progress stays', () => {
    const wk = weeklyFor(weekOf(MON))[0]!
    const f = { ...zero(), [wk.metric]: wk.min ?? 1 } as MatchFacts
    const st = applyMatch(emptyMissions(), f, MON).state
    expect(st.weekly[wk.id]?.n).toBeGreaterThan(0)
    const next = rollWeek(st, MON + 8 * 86400000)
    expect(next.weekly).toEqual({})
    expect(next.beginner).toEqual(st.beginner)
    expect(rollWeek(st, MON + 1000)).toBe(st)
  })
  it('PROG-5 the facts of a real match come from its event statistics and the deck flown', () => {
    const { sim, setup } = played()
    const e = sim.state.ended!
    const f = factsOf({ outcome: e.winner === 'A' ? 'win' : e.winner === 'B' ? 'loss' : 'draw', rung: false, stats: sim.stats, deck: setup.decks.A })
    expect(f.matches).toBe(1)
    expect(f.launches).toBe(sim.stats.A.launches)
    expect(f.bastions).toBe(sim.stats.B.bastionsLost)
    expect(f.timedStrikes).toBe(sim.stats.A.perfectStrikes + (sim.stats.A.goodStrikes ?? 0))
    expect(f.wardens + f.hunters + f.breachers).toBe(setup.decks.A.sorties.length)
    expect(f.links).toBeGreaterThan(0)
    const moved = applyMatch(emptyMissions(), f, MON)
    expect(moved.progressed.length).toBeGreaterThan(0)
  })
  it('SAVE a version 3 save gains empty missions; stored progress is read defensively', () => {
    expect(SAVE_VERSION).toBe(4)
    const old = { ...freshSave(), v: 3 } as Record<string, unknown>
    delete old.missions
    expect(migrate(old).missions).toEqual(emptyMissions())
    const dirty = migrate({ ...freshSave(), missions: { beginner: { a: { n: 2.7, claimed: 1 }, b: 'x', c: { n: -1 } }, week: 'soon', weekly: [] } })
    expect(dirty.missions).toEqual({ beginner: { a: { n: 2, claimed: false } }, week: 0, weekly: {} })
    expect(cleanMissions(null)).toEqual(emptyMissions())
  })
})

describe('after action', () => {
  it('the per-side and per-machine numbers are sums of the event log', () => {
    const { sim } = played(5)
    const fresh = emptyStats()
    let s: State = sim.state // (only for the type) the sums below are taken from a replayed log
    void s
    const { sim: again } = played(5)
    expect(again.stats).toEqual(sim.stats) // deterministic
    for (const side of ['A', 'B'] as const) {
      const st = sim.stats[side], ms = Object.values(st.machines ?? {})
      expect(ms.reduce((a, m) => a + m.launches, 0)).toBe(st.launches)
      expect(ms.reduce((a, m) => a + m.lost, 0)).toBe(st.lost)
      expect(ms.reduce((a, m) => a + m.unitDamage, 0)).toBeLessThanOrEqual(st.unitDamage ?? 0)
      expect(ms.reduce((a, m) => a + m.structureDamage, 0)).toBeLessThanOrEqual(st.structureDamage)
      expect(st.perfectStrikes + (st.goodStrikes ?? 0) + (st.missedStrikes ?? 0)).toBe(st.strikes)
      expect(st.launchSupply ?? 0).toBeGreaterThan(0)
      const best = mvp(sim.stats, side)
      if (best) for (const m of ms) expect(best.stats.unitDamage + best.stats.structureDamage).toBeGreaterThanOrEqual(m.unitDamage + m.structureDamage)
    }
    expect(fresh.A.machines).toEqual({})
  })
  it('folds hand-made events: a hit, a structure hit, a launch cost, a kill credit, Strike timings', () => {
    const ev: GameEvent[] = [
      { type: 'launch', tick: 1, side: 'A', slot: 2, cost: 4 },
      { type: 'hit', tick: 5, source: { side: 'A', slot: 2 }, target: { kind: 'sortie', side: 'B', slot: 0 }, amount: 120, sourceKind: 'sortie' },
      { type: 'hit', tick: 6, source: { side: 'B', slot: 0 }, target: { kind: 'sortie', side: 'A', slot: 2 }, amount: 30, sourceKind: 'structure' },
      { type: 'structureHit', tick: 7, source: { side: 'A', slot: 2 }, target: { kind: 'bastion', side: 'B', lane: 0 }, amount: 200 },
      { type: 'downed', tick: 8, side: 'B', slot: 0, by: { side: 'A', slot: 2 } },
      { type: 'strike', tick: 9, side: 'A', slot: 2, name: 'X', timing: 'good', brace: 'none', amount: 50 },
      { type: 'strike', tick: 10, side: 'A', slot: 2, name: 'X', timing: 'miss', brace: 'none', amount: 10 },
    ] as unknown as GameEvent[]
    const st = foldStats(emptyStats(), ev)
    expect(st.A).toMatchObject({ unitDamage: 120, launchSupply: 4, structureDamage: 200, downs: 1, goodStrikes: 1, missedStrikes: 1, strikes: 2 })
    expect(st.A.machines!['2']).toEqual({ unitDamage: 120, structureDamage: 200, downs: 1, launches: 1, lost: 0 })
    expect(st.B.unitDamage).toBe(30)
    expect(st.B.machines!['0']).toMatchObject({ unitDamage: 0, lost: 1 }) // a structure's hit is not a machine's
    expect(mvp(st, 'A')).toMatchObject({ slot: 2 })
    expect(mvp(st, 'B')).toBeNull()
  })
})

describe('named Strikes (D30)', () => {
  it('every Rig has a named Strike with a known shape, a power and a cost, and reads as one line', () => {
    for (const r of Object.values(db.rigs)) {
      expect(r.strike.name.length, r.id).toBeGreaterThan(2)
      expect(strikeShape(r.strike.shape).word, r.id).not.toBe('')
      expect(strikeShape(r.strike.shape).phrase, `${r.id} ${r.strike.shape}`).not.toBe(r.strike.shape) // every shape in the data has its own wording
      expect(strikeLine(r.strike)).toContain(r.strike.name)
      expect(strikeLine(r.strike)).toContain(String(r.strike.power))
    }
  })
})

describe('bridge announcer (D29)', () => {
  const st = (tick: number, ended = false): State => ({ tick, tuning: { 'tick.hz': 10 }, ended: ended ? { winner: 'A' } : null }) as unknown as State
  const e = (o: Record<string, unknown>): GameEvent => o as unknown as GameEvent
  it('every event has lines for each of its voices, ids are unique, and the script document matches the data', () => {
    const lines = allLines()
    expect(new Set(lines.map((l) => l.id)).size).toBe(lines.length)
    for (const [name, ev] of Object.entries(ANNOUNCER.events)) {
      const voices = ev.who === 'intercept' ? ['intercept'] : ['concord', 'dominion', 'league']
      for (const v of voices) expect(ev.lines[v]?.length ?? 0, `${name} ${v}`).toBeGreaterThan(0)
    }
    const doc = readFileSync('docs/audio-lines-announcers.md', 'utf8')
    for (const l of lines) { expect(doc, l.id).toContain('`' + l.id + '`'); expect(doc, l.id).toContain(l.text) }
    for (const need of ['launch', 'firstContact', 'bastionHit', 'bastionFallenOwn', 'carrierExposedOwn', 'surge', 'strikePerfect', 'overdrive', 'jointStrike', 'victory', 'defeat']) expect(ANNOUNCER.events[need], need).toBeDefined()
  })
  it('maps game events to moments from the player side', () => {
    const seen = { contact: false }
    expect(momentsOf(e({ type: 'launch', side: 'A' }), 'A', seen)).toEqual(['launch'])
    expect(momentsOf(e({ type: 'launch', side: 'B' }), 'A', seen)).toEqual([])
    expect(momentsOf(e({ type: 'structureHit', target: { kind: 'bastion', side: 'A' } }), 'A', seen)).toEqual(['firstContact', 'bastionHit'])
    expect(momentsOf(e({ type: 'hit' }), 'A', seen)).toEqual([])
    expect(momentsOf(e({ type: 'bastionFallen', side: 'B' }), 'A', seen)).toEqual(['bastionFallenEnemy', 'enemyBastionLost'])
    expect(momentsOf(e({ type: 'hold', side: 'B' }), 'A', seen)).toEqual(['enemyStrike'])
    expect(momentsOf(e({ type: 'strike', side: 'A', timing: 'perfect' }), 'A', seen)).toEqual(['strikePerfect'])
    expect(momentsOf(e({ type: 'strike', side: 'A', timing: 'good' }), 'A', seen)).toEqual([])
    expect(momentsOf(e({ type: 'overdrive', side: 'A' }), 'A', seen)).toEqual(['overdrive'])
    expect(momentsOf(e({ type: 'hold', side: 'B', joint: true, partner: 1 }), 'A', seen)).toEqual(['enemyJointStrike'])
    expect(momentsOf(e({ type: 'hold', side: 'A', joint: true, partner: 1 }), 'A', seen)).toEqual(['jointStrike'])
    expect(momentsOf(e({ type: 'hold', side: 'A' }), 'A', seen)).toEqual([])
    expect(momentsOf(e({ type: 'end', winner: 'B' }), 'A', seen)).toEqual(['defeat'])
  })
  it('speaks in the deck faction voice, opens the match, and keeps a routine line on its cooldown', () => {
    const a = new Announcer('dominion')
    const first = a.feed(st(1), [])
    expect(first).toMatchObject({ event: 'matchStart', voice: 'dominion' })
    expect(first!.id).toBe('vo.bridge.dominion.matchStart.1')
    expect(a.feed(st(2), [e({ type: 'launch', side: 'A' })])).toBeNull() // the channel is busy with a higher line
    const l1 = a.feed(st(100), [e({ type: 'launch', side: 'A' })])
    expect(l1).toMatchObject({ event: 'launch', id: 'vo.bridge.dominion.launch.1' })
    expect(a.feed(st(200), [e({ type: 'launch', side: 'A' })])).toBeNull() // 10 s later: still cooling down
    expect(a.feed(st(100 + 221), [e({ type: 'launch', side: 'A' })])).toMatchObject({ id: 'vo.bridge.dominion.launch.2' }) // the next variant
  })
  it('a higher priority takes the channel, the enemy reaction follows the officer, and once-only lines stay once', () => {
    const a = new Announcer('concord')
    a.feed(st(1), [])
    const fall = a.feed(st(3), [e({ type: 'bastionFallen', side: 'B' })])
    expect(fall).toMatchObject({ event: 'bastionFallenEnemy', who: 'officer' }) // cuts in over the opening line
    let follow = null
    for (let t = 4; t < 120 && !follow; t++) follow = a.feed(st(t), [])
    expect(follow).toMatchObject({ event: 'enemyBastionLost', who: 'intercept', voice: 'intercept' })
    expect(a.feed(st(500), [e({ type: 'surge' })])).toMatchObject({ event: 'surge' })
    expect(a.feed(st(900), [e({ type: 'surge' })])).toBeNull()
    expect(a.feed(st(1200, true), [e({ type: 'end', winner: 'A' })])).toMatchObject({ event: 'victory' })
  })
})

describe('painted card frames', () => {
  it('the client copy of the frame windows is the art manifest, and every frame image is there', async () => {
    const fs = await import('node:fs')
    const pub = JSON.parse(fs.readFileSync('public/art/frames/manifest.json', 'utf8')) as { frames: Record<string, { file: string }> }
    const mine = JSON.parse(fs.readFileSync('src/client/data/frames.json', 'utf8')) as unknown
    expect(mine).toEqual(pub)
    for (const f of Object.values(pub.frames)) expect(fs.existsSync(`public/art/frames/${f.file}`), f.file).toBe(true)
  })
  it('a card of each rarity wears its frame, and falls back to the drawn plate when the image is gone', async () => {
    const { frameFailed, frameOf } = await import('../../src/client/art')
    const { CardFace } = await import('../../src/client/components/CardFace')
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const rarities = [...new Set(Object.values(db.rigs).map((r) => r.rarity))]
    for (const r of rarities) {
      const rig = Object.values(db.rigs).find((x) => x.rarity === r)!
      expect(frameOf(r), r).not.toBeNull()
      const h = renderToStaticMarkup(createElement(CardFace, { id: rig.id }))
      expect(h).toContain(`data-frame="${r}"`); expect(h).toContain('class="card-frame"'); expect(h).toContain(rig.strike.name)
    }
    const r0 = rarities[0]!
    frameFailed(r0)
    expect(frameOf(r0)).toBeNull()
    const h = renderToStaticMarkup(createElement(CardFace, { id: Object.values(db.rigs).find((x) => x.rarity === r0)!.id }))
    expect(h).toContain('data-frame="drawn"'); expect(h).not.toContain('card-frame')
  })
})
