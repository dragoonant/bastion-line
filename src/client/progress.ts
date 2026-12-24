// The reward loop (PLAN D6, D7; spec PROG): the collection, match rewards, Parts and crafting, Commander level
// and the campaign ladder. Pure functions over plain data; every number comes from `data/rewards.json`,
// `data/progression.json` and `data/ladder.json`. Nothing here can be bought: cards and Parts come from play only.
import { deckErrors, query, RARITIES } from '../engine'
import type { Deck, Env, Faction, Rarity } from '../engine'
import ladderJson from './data/ladder.json'
import progressionJson from './data/progression.json'
import rewardsJson from './data/rewards.json'
import { allCardIds, cardOf, db, starters } from './data'
import type { AiLevel } from './save'
import { matchXp } from './xp'

export type Outcome = 'win' | 'loss' | 'draw'
type ByRarity = Record<Rarity, number>
export interface RewardTables {
  version: number; winChoices: number; copyCap: number; concedeMinSeconds: number
  odds: Record<Outcome, ByRarity>; partsForDuplicate: ByRarity; craftCost: ByRarity; firstClear: { parts: number; xp: number }
}
export type Unlock = { level: number; kind: 'title'; name: string } | { level: number; kind: 'deckSlot' }
export interface ProgressionTables { xp: Record<Outcome, number>; level: { base: number; step: number; max: number }; deckSlots: { base: number }; tacticsUnlock: { level: number; enforced: boolean }; unlocks: Unlock[] }
export interface Tier { id: string; name: string; needLevel: number }
/** The difficulty dial of a rung: the AI level, plus per-side modifiers reserved for when the engine's match setup takes them (null = none). */
export interface Handicap { level: AiLevel; supplyPct: number | null; hullPct: number | null }
export interface Rung { id: string; tier: string; faction: Faction; env: Env; commander: string; title: string; line: string; /** the Commander's plan in a word, and in a sentence */ plan: string; /** the briefing's "How to beat it": two or three lines written from this rung's deck and plan */ counter: string[]; planText: string; handicap: Handicap; deck: Deck }

export const REWARDS = rewardsJson as unknown as RewardTables
export const PROGRESSION = progressionJson as unknown as ProgressionTables
export const TIERS = (ladderJson as unknown as { tiers: Tier[] }).tiers
export const RUNGS = (ladderJson as unknown as { rungs: Rung[] }).rungs

/** Owned copies by card id. */
export type Collection = Record<string, number>
export const rarityOf = (id: string): Rarity | null => cardOf(id)?.rarity ?? null

// ---- seeded reward rolls -------------------------------------------------------------------------------------------
/** One step of the reward generator (mulberry32). The state lives in the save, so a reload cannot reroll. */
export function nextRandom(state: number): { state: number; value: number } {
  const s = (state + 0x6d2b79f5) >>> 0
  let t = Math.imul(s ^ (s >>> 15), 1 | s)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return { state: s, value: ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
export const seedFromText = (text: string): number => { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) } return h >>> 0 }

export interface Offer { outcome: Outcome; /** the card faces on offer: one for a loss or a draw, several for a win */ options: string[] }
/** Rolls the reward for a match: `winChoices` different cards for a win, one card otherwise. Returns the advanced generator state. */
export function rollOffer(rng: number, outcome: Outcome, pool: readonly string[] = allCardIds(), tables: RewardTables = REWARDS): { offer: Offer; rng: number } {
  const want = outcome === 'win' ? tables.winChoices : 1
  const options: string[] = []
  let state = rng >>> 0
  for (let n = 0; n < want; n++) {
    const left = pool.filter((id) => !options.includes(id))
    const by = new Map<Rarity, string[]>()
    for (const id of left) { const r = rarityOf(id); if (r) by.set(r, [...(by.get(r) ?? []), id]) }
    const open = RARITIES.filter((r) => (by.get(r)?.length ?? 0) > 0 && (tables.odds[outcome][r] ?? 0) > 0)
    if (!open.length) break
    const total = open.reduce((a, r) => a + tables.odds[outcome][r], 0)
    let roll = nextRandom(state); state = roll.state
    let at = roll.value * total
    let rarity = open[open.length - 1]!
    for (const r of open) { at -= tables.odds[outcome][r]; if (at < 0) { rarity = r; break } }
    const cards = by.get(rarity)!
    roll = nextRandom(state); state = roll.state
    options.push(cards[Math.min(cards.length - 1, Math.floor(roll.value * cards.length))]!)
  }
  return { offer: { outcome, options }, rng: state }
}

// ---- collection, Parts, crafting -------------------------------------------------------------------------------------
export interface Grant { id: string; collection: Collection; parts: number; /** Parts received because the copy was over the cap (0 when the card was kept) */ converted: number }
/** Adds one copy of a card; a copy over the cap becomes Parts instead. */
export function grantCard(collection: Collection, parts: number, id: string, tables: RewardTables = REWARDS): Grant {
  const have = collection[id] ?? 0
  const r = rarityOf(id)
  if (!r) return { id, collection, parts, converted: 0 }
  if (have >= tables.copyCap) { const converted = tables.partsForDuplicate[r]; return { id, collection, parts: parts + converted, converted } }
  return { id, collection: { ...collection, [id]: have + 1 }, parts, converted: 0 }
}
export const craftCost = (id: string, tables: RewardTables = REWARDS): number | null => { const r = rarityOf(id); return r ? tables.craftCost[r] : null }
/** Why a card cannot be built right now (null when it can). */
export function craftProblem(collection: Collection, parts: number, id: string, tables: RewardTables = REWARDS): string | null {
  const cost = craftCost(id, tables)
  if (cost === null) return 'That card is not in the card files.'
  if ((collection[id] ?? 0) > 0) return 'You already own this card.' // a deck fields a card once (DECK-2): a second copy is never built
  if (parts < cost) return `Needs ${cost} Parts; you have ${parts}.`
  return null
}
export function craftCard(collection: Collection, parts: number, id: string, tables: RewardTables = REWARDS): { collection: Collection; parts: number } | null {
  if (craftProblem(collection, parts, id, tables) !== null) return null
  return { collection: { ...collection, [id]: (collection[id] ?? 0) + 1 }, parts: parts - craftCost(id, tables)! }
}
/** Parts for breaking down one spare copy (a copy beyond the one a deck can field), or null when there is no spare. */
export function spareValue(collection: Collection, id: string, tables: RewardTables = REWARDS): number | null {
  const r = rarityOf(id)
  return r && (collection[id] ?? 0) > 1 ? tables.partsForDuplicate[r] : null
}
export function scrapSpare(collection: Collection, parts: number, id: string, tables: RewardTables = REWARDS): { collection: Collection; parts: number } | null {
  const v = spareValue(collection, id, tables)
  if (v === null) return null
  return { collection: { ...collection, [id]: (collection[id] ?? 0) - 1 }, parts: parts + v }
}
export const starterCollection = (starterId: string): Collection => {
  const out: Collection = {}
  const d = starters[starterId]
  if (!d) return out
  for (const s of d.sorties) { out[s.rig] = 1; out[s.operator] = 1 }
  if (d.tactics.main) out[d.tactics.main] = 1
  if (d.tactics.sub) out[d.tactics.sub] = 1
  return out
}
export interface Completion { have: number; of: number }
/** Set completion by faction (Tactics have none and are counted under 'tactics') and by rarity. */
export function completion(owned: ReadonlySet<string>): { total: Completion; faction: Record<string, Completion>; rarity: Record<Rarity, Completion> } {
  const total = { have: 0, of: 0 }
  const faction: Record<string, Completion> = {}
  const rarity = Object.fromEntries(RARITIES.map((r) => [r, { have: 0, of: 0 }])) as Record<Rarity, Completion>
  for (const id of allCardIds()) {
    const c = cardOf(id)!
    const f = 'faction' in c ? c.faction : 'tactics'
    const slots = [total, (faction[f] ??= { have: 0, of: 0 }), rarity[c.rarity]]
    for (const s of slots) { s.of++; if (owned.has(id)) s.have++ }
  }
  return { total, faction, rarity }
}

// ---- Commander level -------------------------------------------------------------------------------------------------
export interface LevelInfo { level: number; /** XP into the current level */ into: number; /** XP the current level needs (0 at the top level) */ need: number; title: string }
export function levelInfo(xp: number, t: ProgressionTables = PROGRESSION): LevelInfo {
  let level = 1, left = Math.max(0, Math.floor(xp))
  for (;;) {
    const need = t.level.base + t.level.step * (level - 1)
    if (level >= t.level.max) return { level, into: 0, need: 0, title: titleAt(level, t) }
    if (left < need) return { level, into: left, need, title: titleAt(level, t) }
    left -= need; level++
  }
}
export function titleAt(level: number, t: ProgressionTables = PROGRESSION): string {
  let name = ''
  for (const u of t.unlocks) if (u.kind === 'title' && u.level <= level) name = u.name
  return name
}
export const deckSlots = (level: number, t: ProgressionTables = PROGRESSION): number => t.deckSlots.base + t.unlocks.filter((u) => u.kind === 'deckSlot' && u.level <= level).length
/** What reaching a level opens, in words (deck slots, titles, ladder tiers). */
export function unlocksAt(level: number, t: ProgressionTables = PROGRESSION): string[] {
  const out: string[] = []
  for (const u of t.unlocks) if (u.level === level) out.push(u.kind === 'title' ? `Title: ${u.name}` : 'One more deck slot')
  for (const tier of TIERS) if (tier.needLevel === level && level > 1) out.push(`Ladder tier: ${tier.name}`)
  if (t.tacticsUnlock.enforced && t.tacticsUnlock.level === level && level > 1) out.push('Tactics')
  return out
}
/** The next few levels that open something, for the progress readout. */
export function comingUnlocks(level: number, count = 3, t: ProgressionTables = PROGRESSION): { level: number; what: string[] }[] {
  const out: { level: number; what: string[] }[] = []
  for (let l = level + 1; l <= t.level.max && out.length < count; l++) { const what = unlocksAt(l, t); if (what.length) out.push({ level: l, what }) }
  return out
}

/** PROG-2: whether Tactics may be issued at this Commander level (always, unless the data flag enforces the rule). */
export const tacticsOpen = (level: number, t: ProgressionTables = PROGRESSION): boolean => !t.tacticsUnlock.enforced || level >= t.tacticsUnlock.level

// ---- the ladder ------------------------------------------------------------------------------------------------------
export type RungState = 'cleared' | 'open' | 'locked'
export const tierOf = (r: Rung): Tier => TIERS.find((t) => t.id === r.tier) ?? TIERS[0]!
/** Rungs are beaten in order; a tier also needs its Commander level. `cleared` is how many rungs have been beaten. */
export function rungState(index: number, cleared: number, level: number): { state: RungState; why: string | null } {
  const r = RUNGS[index]
  if (!r) return { state: 'locked', why: 'No such Commander.' }
  if (index < cleared) return { state: 'cleared', why: null }
  const tier = tierOf(r)
  if (level < tier.needLevel) return { state: 'locked', why: `${tier.name} opens at Commander level ${tier.needLevel}.` }
  if (index > cleared) return { state: 'locked', why: `Beat ${RUNGS[index - 1]?.commander ?? 'the Commander before'} first.` }
  return { state: 'open', why: null }
}
/** A rung's deck, or the faction starter when the card files no longer accept it (never an illegal deck). */
export function rungDeck(r: Rung): Deck {
  if (deckErrors(db, r.deck).length === 0) return r.deck
  return starters[r.faction] ?? Object.values(starters)[0]!
}
export const rungLinks = (r: Rung): string[] => query.links(db, rungDeck(r)).tags.filter((t) => t.active).map((t) => t.name)

// ---- one match's gains -----------------------------------------------------------------------------------------------
export interface Gains {
  outcome: Outcome; xp: number; levelBefore: number; levelAfter: number; unlocked: string[]
  /** the ladder Commander beaten for the first time, with the bonus that came with it */
  firstClear: { commander: string; parts: number; xp: number } | null
  /** why no card was given (an early concede), else null */
  noCard: string | null
}
export function xpFor(outcome: Outcome, firstClear: boolean, t: ProgressionTables = PROGRESSION, r: RewardTables = REWARDS): number {
  void t
  return matchXp(outcome) + (firstClear ? r.firstClear.xp : 0)
}

/** The engine's per-side handicap for a rung (HANDI-1): the ladder Commander's Supply income and structure hull as
 *  fractions of the normal values. Undefined when the rung plays at par, so a par match hashes as a plain one. */
export function rungHandicap(r: Rung): { B: { supplyRate?: number; hullMult?: number } } | undefined {
  const { supplyPct, hullPct } = r.handicap
  const b: { supplyRate?: number; hullMult?: number } = {}
  if (typeof supplyPct === 'number' && supplyPct !== 100) b.supplyRate = supplyPct / 100
  if (typeof hullPct === 'number' && hullPct !== 100) b.hullMult = hullPct / 100
  return b.supplyRate === undefined && b.hullMult === undefined ? undefined : { B: b }
}
