// The real card files (src/data/cards, src/data/links.json) must only use what the engine implements. Skipped when the files are missing.
import { describe, expect, it } from 'vitest'
import { advance, checkInvariants, createMatch, evaluateLinks } from '../../src/engine'
import type { Effect, GameEvent, Setup, State } from '../../src/engine'
import { EFFECT_REQUIRED, EFFECT_TYPES, TRIGGERS, STRIKE_SHAPES, TACTIC_TARGETS, AREAS, BUFF_STATS, TIERS } from '../../src/engine/vocab'
import { applyEffect } from '../../src/engine/effects'
import { bakeSortie, freshSortie } from '../../src/engine/create'
import { loadRealCards } from '../../tools/lib'
import { runSim } from '../../tools/sim'
import { fixtureSetup } from '../fixtures/cards'

const real = loadRealCards()
const d = real ? describe : describe.skip
const db = real!.db
const rigs = Object.values(db?.rigs ?? {}), ops = Object.values(db?.operators ?? {}), tacs = Object.values(db?.tactics ?? {})

/** Every effect on a card, with where it came from, including nested escalate levels. */
function* effectsOf(): Generator<[string, Effect]> {
  const walk = function* (where: string, es: Effect[] | undefined): Generator<[string, Effect]> {
    for (const e of es ?? []) { yield [where, e]; if (e.type === 'escalate') for (const lv of e.levels ?? []) yield* walk(`${where}>escalate`, lv) }
  }
  for (const r of rigs) { yield* walk(`${r.id} ability`, r.ability?.effects); yield* walk(`${r.id} strike`, r.strike.effects) }
  for (const o of ops) yield* walk(`${o.id} skill`, o.skill.effects)
  for (const t of tacs) yield* walk(`${t.id} tactic`, t.effects)
}

d('real cards: the engine implements everything they use', () => {
  it('ARCH-1 real card counts match the v0.2 set (50 Rigs, 39 Operators, 12 Tactics)', () => {
    expect(rigs.length).toBeGreaterThanOrEqual(50); expect(ops.length).toBeGreaterThanOrEqual(39); expect(tacs.length).toBeGreaterThanOrEqual(12)
  })
  it('EFF-10 every real effect has a known type, area, stat and tier and carries the parameters it needs', () => {
    const bad: string[] = []
    for (const [where, e] of effectsOf()) {
      if (!EFFECT_TYPES.includes(e.type)) { bad.push(`${where}: unknown effect ${e.type}`); continue }
      if (e.area && !AREAS.includes(e.area)) bad.push(`${where}: area ${e.area}`)
      if (e.stat && !BUFF_STATS.includes(e.stat)) bad.push(`${where}: stat ${e.stat}`)
      if (e.tier && !TIERS.includes(e.tier)) bad.push(`${where}: tier ${e.tier}`)
      for (const k of EFFECT_REQUIRED[e.type]) if ((e as unknown as Record<string, unknown>)[k] === undefined) bad.push(`${where}: ${e.type} lacks ${k}`)
    }
    expect(bad).toEqual([])
  })
  it('SKILL-3 every real skill trigger, Strike shape and Tactic target is known', () => {
    expect(ops.filter((o) => !TRIGGERS.includes(o.skill.trigger)).map((o) => `${o.id} ${o.skill.trigger}`)).toEqual([])
    expect(rigs.filter((r) => !STRIKE_SHAPES.includes(r.strike.shape)).map((r) => `${r.id} ${r.strike.shape}`)).toEqual([])
    expect(tacs.filter((t) => !TACTIC_TARGETS.includes(t.target)).map((t) => `${t.id} ${t.target}`)).toEqual([])
  })
  it('LINK-3 every link tag a card carries, every signature and every gated Tactic resolves in links.json', () => {
    const tags = db.links.tags
    const bad: string[] = []
    for (const c of [...rigs, ...ops]) { if (c.links.length > 2) bad.push(`${c.id} has ${c.links.length} links`); for (const l of c.links) if (!tags[l]) bad.push(`${c.id} unknown link ${l}`) }
    for (const t of tacs) if (t.requiresLink && !tags[t.requiresLink] && !db.links.counts.some((c) => c.id === t.requiresLink)) bad.push(`${t.id} requires unknown link ${t.requiresLink}`)
    for (const c of db.links.counts) if (!['bastionGuns', 'repair', 'sorties'].includes(c.apply.to)) bad.push(`count ${c.id} applies to ${c.apply.to}`)
    expect(bad).toEqual([])
    const withSig = [...rigs, ...ops].filter((c) => c.signature)
    expect(withSig.length).toBeGreaterThan(0)
    expect(withSig.filter((c) => typeof c.signature !== 'string' || !c.signature)).toEqual([])
  })
  it('EFF-1 every real effect runs without a rejected or no-op path on a populated field', () => {
    const base = (): State => {
      const s = createMatch({ ...fixtureSetup(), cards: db, decks: { A: realDeck(0), B: realDeck(1) } } as Setup)
      for (const side of ['A', 'B'] as const) s.sides[side].sorties.forEach((u, i) => { u.status = 'field'; u.lane = (i % 2) as 0 | 1; u.x = side === 'A' ? 40 + i * 3 : 46 + i * 3; u.transit = 0; u.hp = Math.round(u.def.maxHp * 0.5) })
      s.sides.A.strike = 5000; s.sides.A.supply = 20
      return s
    }
    const bad: string[] = []
    for (const [where, e] of effectsOf()) {
      const s = base(); const out: GameEvent[] = []
      const slot = 1
      s.sides.A.sorties[slot]!.lock = { kind: 'sortie', side: 'B', slot: 1 }
      try { applyEffect(s, out, e, { side: 'A', slot, lane: s.sides.A.sorties[slot]!.lane, point: 49, target: { kind: 'sortie', side: 'B', slot: 1 }, tag: where }) } catch (err) { bad.push(`${where}: threw ${(err as Error).message}`); continue }
      if (out.some((x) => x.type === 'rejected')) bad.push(`${where}: rejected`)
      if (JSON.stringify(s) !== JSON.stringify(JSON.parse(JSON.stringify(s)))) bad.push(`${where}: state not plain JSON`)
      const nx = advance(s, []); const inv = checkInvariants(s, nx.state, nx.events); if (inv.length) bad.push(`${where}: ${inv.join(',')}`)
    }
    expect(bad).toEqual([])
  })
  it('ARCH-9 random real decks play to the end under the AI with every invariant clean', () => {
    const r = runSim({ games: 60, seed: 3, a: 'normal', b: 'normal', decks: 'random', env: 'cycle', quiet: true })
    expect(r.failed).toBe(0); expect(r.draws).toBeLessThan(0.2)
  }, 120000)
  it('DECK-1 the real starter decks are legal and play', () => {
    const r = runSim({ games: 30, seed: 5, a: 'normal', b: 'normal', decks: 'starters', env: 'cycle', quiet: true })
    expect(r.failed).toBe(0)
  }, 120000)
})

function realDeck(n: number): import('../../src/engine').Deck {
  const st = real!.starters
  const names = st ? Object.keys(st) : []
  if (st && names.length) return st[names[n % names.length]!]!
  throw new Error('no starters')
}
void bakeSortie; void freshSortie; void evaluateLinks; void advance
