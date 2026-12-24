import { describe, expect, it } from 'vitest'
import { createMatch, deckErrors, query, RARITIES } from '../../src/engine'
import { allCardIds, cardOf, db, starterIds, starters } from '../../src/client/data'
import {
  completion, scrapSpare, spareValue, tacticsOpen, craftCard, craftCost, craftProblem, deckSlots, grantCard, levelInfo, nextRandom, PROGRESSION, rarityOf, REWARDS, rollOffer,
  RUNGS, rungDeck, rungState, starterCollection, TIERS, titleAt, unlocksAt, xpFor, type RewardTables,
} from '../../src/client/progress'
import { migrate, SAVE_VERSION } from '../../src/client/save'
import { matchXp } from '../../src/client/xp'
import { layoutTags } from '../../src/client/match/tagLayout'

const cardOfRarity = (r: string): string => allCardIds().find((id) => cardOf(id)!.rarity === r)!

describe('reward tables', () => {
  it('have odds, duplicate values and build prices for every rarity in the card files', () => {
    for (const r of RARITIES) {
      for (const o of ['win', 'draw', 'loss'] as const) expect(REWARDS.odds[o][r], `${o} ${r}`).toBeGreaterThanOrEqual(0)
      expect(REWARDS.partsForDuplicate[r]).toBeGreaterThan(0)
      expect(REWARDS.craftCost[r]).toBeGreaterThan(REWARDS.partsForDuplicate[r]) // breaking a card down never pays for building it
    }
    expect(REWARDS.winChoices).toBeGreaterThanOrEqual(2); expect(REWARDS.copyCap).toBeGreaterThanOrEqual(1)
  })
  it('rarer cards cost more to build and give more Parts (D7)', () => {
    for (let i = 1; i < RARITIES.length; i++) {
      expect(REWARDS.craftCost[RARITIES[i]!]).toBeGreaterThan(REWARDS.craftCost[RARITIES[i - 1]!])
      expect(REWARDS.partsForDuplicate[RARITIES[i]!]).toBeGreaterThan(REWARDS.partsForDuplicate[RARITIES[i - 1]!])
    }
  })
})

describe('reward rolls', () => {
  it('are fixed by the seed: the same state gives the same offer and the same next state', () => {
    for (const seed of [1, 42, 0xdeadbeef]) {
      const a = rollOffer(seed, 'win'), b = rollOffer(seed, 'win')
      expect(a).toEqual(b)
      expect(a.rng).not.toBe(seed)
      expect(rollOffer(a.rng, 'win').offer).not.toEqual(undefined)
    }
    expect(nextRandom(7)).toEqual(nextRandom(7))
  })
  it('a win offers winChoices different real cards; a loss or a draw gives one', () => {
    let rng = 99
    for (let n = 0; n < 200; n++) {
      const w = rollOffer(rng, 'win'); rng = w.rng
      expect(w.offer.options).toHaveLength(REWARDS.winChoices)
      expect(new Set(w.offer.options).size).toBe(REWARDS.winChoices)
      for (const id of w.offer.options) expect(cardOf(id)).toBeDefined()
      const l = rollOffer(rng, 'loss'); rng = l.rng
      expect(l.offer.options).toHaveLength(1)
      expect(rollOffer(rng, 'draw').offer.options).toHaveLength(1)
    }
  })
  it('follow the odds table: a rarity with weight 0 never drops, and common beats rare over many rolls', () => {
    const only: RewardTables = { ...REWARDS, odds: { ...REWARDS.odds, loss: { line: 0, veteran: 1, elite: 0, ace: 0, legend: 0 } } }
    let rng = 5
    const seen = new Map<string, number>()
    for (let n = 0; n < 300; n++) {
      const a = rollOffer(rng, 'loss', allCardIds(), only); rng = a.rng
      expect(rarityOf(a.offer.options[0]!)).toBe('veteran')
      const b = rollOffer(rng, 'loss'); rng = b.rng
      const r = rarityOf(b.offer.options[0]!)!
      seen.set(r, (seen.get(r) ?? 0) + 1)
    }
    expect(seen.get('line') ?? 0).toBeGreaterThan(seen.get('elite') ?? 0)
  })
})

describe('collection, Parts and the workshop', () => {
  it('keeps a new card and turns a copy over the cap into Parts of its rarity', () => {
    for (const r of RARITIES) {
      const id = cardOfRarity(r)
      let col = {}, parts = 0
      for (let n = 0; n < REWARDS.copyCap; n++) { const g = grantCard(col, parts, id); expect(g.converted).toBe(0); col = g.collection; parts = g.parts }
      expect((col as Record<string, number>)[id]).toBe(REWARDS.copyCap); expect(parts).toBe(0)
      const dup = grantCard(col, parts, id)
      expect(dup.converted).toBe(REWARDS.partsForDuplicate[r]); expect(dup.parts).toBe(REWARDS.partsForDuplicate[r]); expect(dup.collection).toEqual(col)
    }
  })
  it('builds a missing card for exactly its rarity price, and refuses without the Parts or when owned', () => {
    for (const r of RARITIES) {
      const id = cardOfRarity(r), cost = REWARDS.craftCost[r]
      expect(craftCost(id)).toBe(cost)
      expect(craftCard({}, cost - 1, id)).toBeNull(); expect(craftProblem({}, cost - 1, id)).toMatch(/Needs/)
      const made = craftCard({}, cost + 5, id)!
      expect(made.parts).toBe(5); expect(made.collection[id]).toBe(1)
      // a deck fields a card once, so an owned card is never built again whatever the copy cap is
      expect(craftCard(made.collection, 99999, id)).toBeNull(); expect(craftProblem(made.collection, 99999, id)).toMatch(/already own/)
    }
    expect(craftCost('nope')).toBeNull(); expect(craftCard({}, 99999, 'nope')).toBeNull()
  })
  it('a spare copy can be broken down for its rarity value, but never the last copy', () => {
    const id = cardOfRarity('veteran')
    expect(spareValue({ [id]: 1 }, id)).toBeNull(); expect(scrapSpare({ [id]: 1 }, 0, id)).toBeNull()
    expect(scrapSpare({ [id]: 2 }, 5, id)).toEqual({ collection: { [id]: 1 }, parts: 5 + REWARDS.partsForDuplicate.veteran })
  })
  it('a starter collection is exactly that starter deck, and completion counts it', () => {
    for (const k of starterIds) {
      const col = starterCollection(k)
      const d = starters[k]!
      expect(Object.keys(col).sort()).toEqual([...d.sorties.flatMap((s) => [s.rig, s.operator]), d.tactics.main, d.tactics.sub].filter((x): x is string => !!x).sort())
      const c = completion(new Set(Object.keys(col)))
      expect(c.total.have).toBe(Object.keys(col).length); expect(c.total.of).toBe(allCardIds().length)
      expect(Object.values(c.rarity).reduce((a, x) => a + x.of, 0)).toBe(c.total.of)
    }
  })
})

describe('Commander level (PROG-1, PROG-2)', () => {
  it('PROG-1 match XP comes from the table and a first ladder win adds its bonus', () => {
    for (const o of ['win', 'draw', 'loss'] as const) { expect(xpFor(o, false)).toBe(matchXp(o)); expect(matchXp(o)).toBeGreaterThan(0) }
    expect(matchXp('win')).toBeGreaterThan(matchXp('loss'))
    expect(xpFor('win', true)).toBe(matchXp('win') + REWARDS.firstClear.xp)
    // PROG-2 Tactics gate follows the data flag
    expect(tacticsOpen(PROGRESSION.tacticsUnlock.level)).toBe(true)
    expect(tacticsOpen(1, { ...PROGRESSION, tacticsUnlock: { level: 5, enforced: true } })).toBe(false)
    expect(tacticsOpen(1, { ...PROGRESSION, tacticsUnlock: { level: 5, enforced: false } })).toBe(true)
  })
  it('levels follow the curve and stop at the top level', () => {
    expect(levelInfo(0)).toMatchObject({ level: 1, into: 0, need: PROGRESSION.level.base })
    expect(levelInfo(PROGRESSION.level.base - 1).level).toBe(1)
    expect(levelInfo(PROGRESSION.level.base).level).toBe(2)
    expect(levelInfo(1e9)).toMatchObject({ level: PROGRESSION.level.max, need: 0 })
    let last = 0
    for (let xp = 0; xp < 5000; xp += 7) { const l = levelInfo(xp).level; expect(l).toBeGreaterThanOrEqual(last); last = l }
  })
  it('PROG-2 unlocks: deck slots grow with level, titles change, and every ladder tier is announced', () => {
    expect(deckSlots(1)).toBe(PROGRESSION.deckSlots.base)
    expect(deckSlots(PROGRESSION.level.max)).toBe(PROGRESSION.deckSlots.base + PROGRESSION.unlocks.filter((u) => u.kind === 'deckSlot').length)
    expect(titleAt(1)).not.toBe(''); expect(titleAt(PROGRESSION.level.max)).not.toBe(titleAt(1))
    for (const t of TIERS) if (t.needLevel > 1) expect(unlocksAt(t.needLevel).join(' ')).toContain(t.name)
    for (const u of PROGRESSION.unlocks) expect(u.level).toBeLessThanOrEqual(PROGRESSION.level.max)
  })
})

describe('the ladder', () => {
  it('every rung has a briefing: two or three lines on how to beat it, true to the deck it describes', () => {
    for (const r of RUNGS) {
      expect(r.counter.length, r.id).toBeGreaterThanOrEqual(2); expect(r.counter.length, r.id).toBeLessThanOrEqual(3)
      for (const line of r.counter) { expect(line.length, `${r.id}: ${line}`).toBeGreaterThan(40); expect(line.length, `${r.id}: ${line}`).toBeLessThan(200); expect(line, r.id).not.toMatch(/\d/) }
      // what the lines say about Wardens and Breachers matches the doctrines the engine gives that deck
      const s = createMatch({ seed: 1, env: r.env, decks: { A: r.deck, B: r.deck }, cards: db })
      const of = (d: string): string[] => s.sides.A.sorties.filter((u) => u.def.doctrine === d).map((u) => u.def.rigName)
      const text = r.counter.join(' ')
      expect(/fields no Warden/.test(text), `${r.id} Wardens: ${of('warden').join(', ')}`).toBe(of('warden').length === 0)
      for (const m of text.matchAll(/([A-Z][a-z]+(?: [A-Z][a-z]+)?) (?:is|are) (?:his|her) (?:only |two )?Breachers?/g)) expect(of('breacher').some((n) => m[1]!.endsWith(n)), `${r.id}: ${m[0]}`).toBe(true)
      if (/only Breacher/.test(text)) expect(of('breacher').length, r.id).toBe(1)
      if (/only Warden/.test(text)) expect(of('warden').length, r.id).toBe(1)
    }
  })
  it('every ladder deck is legal against the real card files', () => {
    expect(RUNGS.length).toBeGreaterThanOrEqual(10)
    for (const r of RUNGS) {
      expect(deckErrors(db, r.deck), `${r.id} ${r.commander}`).toEqual([])
      expect(rungDeck(r)).toBe(r.deck)
      expect(['easy', 'normal', 'hard']).toContain(r.handicap.level)
      expect(r.plan.length).toBeGreaterThan(2); expect(r.planText.length).toBeGreaterThan(20)
      // themed: at least two links switched on, all five Rigs and Operators from the Commander's own faction
      expect(query.links(db, r.deck).active.length, `${r.commander} links`).toBeGreaterThanOrEqual(2)
      expect(r.deck.sorties.every((s) => db.rigs[s.rig]!.faction === r.faction && db.operators[s.operator]!.faction === r.faction)).toBe(true)
      expect(TIERS.some((t) => t.id === r.tier)).toBe(true)
      expect(r.commander.length).toBeGreaterThan(3); expect(r.line.length).toBeGreaterThan(10)
      // themed: most Rigs come from the Commander's own faction
      expect(r.deck.sorties.filter((s) => db.rigs[s.rig]!.faction === r.faction).length).toBeGreaterThanOrEqual(3)
    }
    expect(new Set(RUNGS.map((r) => r.id)).size).toBe(RUNGS.length)
    expect(new Set(RUNGS.map((r) => r.commander)).size).toBe(RUNGS.length)
    expect(new Set(RUNGS.map((r) => r.faction)).size).toBe(3)
  })
  it('later rungs field rarer decks (D7) and never an easier AI', () => {
    const power = (i: number): number => RUNGS[i]!.deck.sorties.reduce((a, s) => a + RARITIES.indexOf(db.rigs[s.rig]!.rarity) + RARITIES.indexOf(db.operators[s.operator]!.rarity), 0)
    const third = Math.floor(RUNGS.length / 3)
    const avg = (from: number, to: number): number => { let a = 0; for (let i = from; i < to; i++) a += power(i); return a / (to - from) }
    expect(avg(third, 2 * third)).toBeGreaterThan(avg(0, third)); expect(avg(2 * third, RUNGS.length)).toBeGreaterThan(avg(third, 2 * third))
    const lv = ['easy', 'normal', 'hard']
    for (let i = 1; i < RUNGS.length; i++) expect(lv.indexOf(RUNGS[i]!.handicap.level)).toBeGreaterThanOrEqual(lv.indexOf(RUNGS[i - 1]!.handicap.level))
  })
  it('opens in order, and a tier also waits for its Commander level', () => {
    expect(rungState(0, 0, 1).state).toBe('open')
    expect(rungState(1, 0, 20)).toMatchObject({ state: 'locked' })
    expect(rungState(0, 1, 1).state).toBe('cleared'); expect(rungState(1, 1, 1).state).toBe('open')
    const i = RUNGS.findIndex((r) => TIERS.find((t) => t.id === r.tier)!.needLevel > 1)
    const need = TIERS.find((t) => t.id === RUNGS[i]!.tier)!.needLevel
    expect(rungState(i, i, need - 1).state).toBe('locked'); expect(rungState(i, i, need - 1).why).toMatch(/level/)
    expect(rungState(i, i, need).state).toBe('open')
  })
})

describe('save migration to the reward loop', () => {
  it('a version 2 save keeps its decks and gains a collection, XP from its history and a reward seed', () => {
    const k = starterIds[0]!
    const d = starters[k]!
    const draft = { sorties: d.sorties.map((s) => ({ ...s })), tactics: { ...d.tactics } }
    const extra = allCardIds().find((id) => !starterIds.some((s) => Object.keys(starterCollection(s)).includes(id)) && db.rigs[id])!
    draft.sorties[0] = { rig: extra, operator: draft.sorties[0]!.operator }
    const v2 = {
      v: 2, commander: 'Old Hand', starter: k, decks: [{ id: 'a', name: 'Mine', draft }], selectedDeck: 'a', coachSeen: ['launch'], coachOff: false, match: null,
      history: [{ at: 1, result: 'win', reason: 'carrier', env: 'orbit', level: 'easy', deck: 'Mine', seconds: 100 }, { at: 2, result: 'loss', reason: 'time', env: 'orbit', level: 'easy', deck: 'Mine', seconds: 240 }],
    }
    const s = migrate(JSON.parse(JSON.stringify(v2)))
    expect(s.v).toBe(SAVE_VERSION); expect(s.commander).toBe('Old Hand'); expect(s.decks[0]!.draft).toEqual(draft)
    // what M2 allowed: the cards of all three starters, plus anything already in a saved deck
    for (const st of starterIds) for (const id of Object.keys(starterCollection(st))) expect(s.collection[id]).toBe(1)
    expect(s.collection[extra]).toBe(1)
    expect(s.xp).toBe(matchXp('win') + matchXp('loss'))
    expect(s.parts).toBe(0); expect(s.ladder).toEqual({ cleared: 0 }); expect(s.pendingReward).toBeNull()
    expect(s.rewardRng).toBe(migrate(JSON.parse(JSON.stringify(v2))).rewardRng) // the same save always gets the same seed
    expect(s.rewardRng).toBeGreaterThan(0)
    expect(migrate(s)).toEqual(s) // already current: unchanged
  })
  it('repairs bad reward fields', () => {
    const s = migrate({ v: SAVE_VERSION, collection: { a: 2, b: -1, c: 'x' }, parts: -5, xp: 'lots', ladder: null, pendingReward: { options: [] }, rewardRng: 12.7 })
    expect(s.collection).toEqual({ a: 2 }); expect(s.parts).toBe(0); expect(s.xp).toBe(0); expect(s.ladder.cleared).toBe(0); expect(s.pendingReward).toBeNull(); expect(s.rewardRng).toBe(12)
  })
})

describe('field tag layout', () => {
  it('stacks tags so none overlap and all stay inside the field area', () => {
    const bounds = { left: 0, top: 100, right: 800, bottom: 500 }
    let seed = 3
    const rnd = (): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
    for (let round = 0; round < 40; round++) {
      // a crowd around one point, some at the edges and above the top bar
      const items = Array.from({ length: 10 }, (_, i) => ({ w: 40 + Math.floor(rnd() * 60), h: 18 + Math.floor(rnd() * 30), x: 380 + rnd() * 60 - (i === 0 ? 400 : 0) + (i === 1 ? 420 : 0), y: 90 + rnd() * 80, priority: i % 3 }))
      const placed = layoutTags(items, bounds)
      const boxes = placed.map((p, i) => ({ left: p.left, top: p.top, right: p.left + items[i]!.w, bottom: p.top + items[i]!.h }))
      for (const b of boxes) { expect(b.left).toBeGreaterThanOrEqual(bounds.left); expect(b.right).toBeLessThanOrEqual(bounds.right); expect(b.top).toBeGreaterThanOrEqual(bounds.top); expect(b.bottom).toBeLessThanOrEqual(bounds.bottom) }
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!, c = boxes[j]!
        expect(a.left < c.right && a.right > c.left && a.top < c.bottom && a.bottom > c.top, `round ${round}: ${i} over ${j}`).toBe(false)
      }
    }
  })
  it('leaves a lone tag centred above its anchor', () => {
    expect(layoutTags([{ w: 40, h: 20, x: 300, y: 250, priority: 1 }], { left: 0, top: 0, right: 800, bottom: 500 })).toEqual([{ left: 280, top: 230 }])
  })
})
