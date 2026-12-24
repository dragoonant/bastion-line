// The guided first match, flown by a player who does exactly what each step asks.
import { describe, expect, it } from 'vitest'
import { query } from '../../src/engine'
import type { Command } from '../../src/engine'
import { STEPS, tutorialDecks, tutorialSetup } from '../../src/client/tutorial/script'
import { TutorialSim } from '../../src/client/tutorial/sim'
import { freshSave, migrate } from '../../src/client/save'
import { MatchSim } from '../../src/client/sim'
import { db, starterIds, starters } from '../../src/client/data'

/** Do what the lesson points at. Returns false when there was nothing to do. */
function obey(sim: TutorialSim): boolean {
  const v = sim.lesson, t = v.target
  let c: Command | null = null
  if (t.cards.length && (t.spot || t.strip)) c = { type: 'launch', slot: t.cards[0]!, lane: (t.spot ?? t.strip)!.lane, pos: t.spot ? t.spot.pos : Math.round((t.strip!.from + t.strip!.to) / 2) }
  else if (t.strike !== undefined) c = { type: 'strike', slot: t.strike }
  if (!c) return false
  return sim.submit(c) === null
}
function fly(sim: TutorialSim, brace: boolean, maxSeconds = 600): string[] {
  const log: string[] = []
  let guard = 0
  while (sim.script.phase !== 'done' && !sim.ended && guard++ < maxSeconds * 10) {
    const before = sim.script.phase + (sim.script.waiting ? '?' : '')
    if (log[log.length - 1] !== before) log.push(before)
    if (sim.script.waiting) { if (!obey(sim)) throw new Error(`stuck waiting at ${before}`); sim.run(0.1); continue }
    const h = sim.state.hold
    if (h) { if (h.side === 'A') sim.submit({ type: 'strikeTiming', timing: 'perfect' }); else if (brace) sim.submit({ type: 'brace', timing: 'perfect' }) }
    else if (sim.script.phase === 'finish') obey(sim)
    sim.tick()
  }
  log.push(sim.script.phase)
  return log
}

describe('the guided first match', () => {
  it('picks its decks from the starters by what they field', () => {
    const d = tutorialDecks()
    expect(d).not.toBeNull()
    const sim = new TutorialSim()
    expect(sim.script.wardens.length).toBeGreaterThanOrEqual(1); expect(sim.script.hunters.length).toBeGreaterThanOrEqual(1); expect(sim.script.breachers.length).toBe(2)
    expect(tutorialSetup()!.seed).toBe(tutorialSetup()!.seed)
  })
  it('the clock waits for the Commander: no tick runs until the asked-for launch, and other commands are turned down in words', () => {
    const sim = new TutorialSim()
    expect(sim.lesson.phase).toBe('warden'); expect(sim.lesson.waiting).toBe(true)
    expect(sim.run(5)).toBe(0); expect(sim.state.tick).toBe(0)
    const hunter = sim.script.hunters[0]!, breacher = sim.script.breachers[0]!
    expect(sim.submit({ type: 'launch', slot: hunter, lane: 0, pos: 30 })).toMatch(/First the Warden/)
    expect(sim.check({ type: 'launch', slot: breacher, lane: 0, pos: 30 })).toMatch(/First the Warden/)
    expect(sim.submit({ type: 'launch', slot: sim.script.wardens[0]!, lane: 1, pos: 20 })).toMatch(/lane 1/)
    expect(sim.state.tick).toBe(0)
    expect(obey(sim)).toBe(true)
    expect(sim.lesson.waiting).toBe(false)
    expect(sim.run(0.3)).toBeGreaterThan(0)
  })
  it('flown as asked it runs every step in order and ends with the Bastion down, braced or not', () => {
    for (const brace of [true, false]) {
      const sim = new TutorialSim()
      const log = fly(sim, brace)
      const steps = sim.script.trail
      expect(steps, log.join(' ')).toEqual([...STEPS, 'done'])
      expect(sim.script.bastionDown).toBe(true)
      expect(query.fieldLayout(sim.state).B.bastions[0]!.fallen).toBe(true)
      expect(sim.ended).toBe(false) // the lesson stops at the Bastion; the match itself is not played out
      expect(sim.lesson.waiting).toBe(true)
      // the Commander's own Bastions were never touched: the opponent is passive
      for (const b of query.fieldLayout(sim.state).A.bastions) expect(b.hp).toBe(b.max)
      // eslint-disable-next-line no-console
      console.log(brace ? 'braced' : 'unbraced', 'clock', (sim.state.clock / sim.hz).toFixed(1), 's:', log.join(' '))
    }
  })
  it('the save remembers the lesson (flown, turned down, or not yet offered) and an older save reads as not yet offered', () => {
    expect(freshSave().tutorial).toBeNull()
    const old = { ...freshSave() } as Record<string, unknown>
    delete old.tutorial
    expect(migrate(old).tutorial).toBeNull()
    expect(migrate({ ...freshSave(), tutorial: 'done' }).tutorial).toBe('done')
    expect(migrate({ ...freshSave(), tutorial: 'skipped' }).tutorial).toBe('skipped')
    expect(migrate({ ...freshSave(), tutorial: 'nonsense' }).tutorial).toBeNull()
  })
  it('an ordinary match is untouched by the lesson hooks: no gate, the AI plays side B', () => {
    const sim = MatchSim.start({ seed: 5, env: 'orbit', decks: { A: starters[starterIds[0]!]!, B: starters[starterIds[1]!]! }, cards: db }, 'normal', 9)
    expect(sim.gate).toBeNull(); expect(sim.opponent).toBeNull()
    expect(sim.advanceSeconds(30)).toBe(300)
    expect(sim.state.sides.B.sorties.some((u) => u.status !== 'ready')).toBe(true)
  })
  it('the two Breachers go in on the same tick, on the marked stretch outside the guns', () => {
    const sim = new TutorialSim()
    let g = 0
    while (!(sim.script.phase === 'breachers' && sim.script.waiting) && g++ < 6000) { if (sim.script.waiting) obey(sim); sim.run(0.1); if (!sim.script.waiting) sim.tick() }
    const strip = sim.lesson.target.strip!
    const b = query.fieldLayout(sim.state).B.bastions[0]!
    expect(strip.to).toBeLessThan(b.x - b.range)
    const [b1, b2] = sim.script.breachers as [number, number]
    expect(sim.submit({ type: 'launch', slot: b1, lane: 0, pos: strip.to + 6 })).toMatch(/Too close/)
    expect(sim.submit({ type: 'launch', slot: b1, lane: 0, pos: strip.to })).toBeNull()
    sim.run(0.1)
    expect(sim.lesson.waiting).toBe(true) // still waiting for the second
    expect(sim.lesson.target.cards).toEqual([b2])
    const t0 = sim.state.tick
    expect(sim.run(3)).toBe(0); expect(sim.state.tick).toBe(t0)
    expect(sim.submit({ type: 'launch', slot: b2, lane: 0, pos: strip.to - 2 })).toBeNull()
    expect(sim.lesson.waiting).toBe(false)
    sim.run(0.1)
    const u1 = sim.state.sides.A.sorties[b1]!, u2 = sim.state.sides.A.sorties[b2]!
    expect(u1.status).toBe('field'); expect(u2.status).toBe('field')
    expect(sim.state.tick - t0).toBeLessThanOrEqual(2)
  })
})
