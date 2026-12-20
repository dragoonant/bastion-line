// The server-side Commander: collection, Parts, decks, XP and rewards. The reward rules are the client's own
// (`src/client/progress.ts` and its data files, imported read-only), so a PvP match pays exactly what a local one does;
// only here the rolls, the grants and the generator state live on the server and a client cannot forge them.
import { randomInt } from 'node:crypto'
import { deckErrors } from '../src/engine'
import type { Deck } from '../src/engine'
import { allCardIds, db, deckFaction, FACTION_NAME, starters } from '../src/client/data'
import { craftCard, craftProblem, grantCard, levelInfo, PROGRESSION, rarityOf, REWARDS, rollOffer, starterCollection, xpFor } from '../src/client/progress'
import { deckFromDraft, migrate } from '../src/client/save'
import { LIMITS } from '../src/net/protocol'
import type { DeckEntry, HistoryRow, PendingReward, Profile, RewardResult } from '../src/net/protocol'
import type { Config } from './config'
import { freshRanked, rankInfo, type Ranked } from './rating'

export { db, starters }

export interface ProfileData {
  starter: string | null
  collection: Record<string, number>
  parts: number
  xp: number
  /** state of the seeded reward generator; advanced once per match, never sent to or taken from a client */
  rewardRng: number
  pendingReward: PendingReward | null
  decks: DeckEntry[]
  selectedDeck: string | null
  ranked: Ranked
  history: HistoryRow[]
  imported: boolean
}
export const freshProfile = (cfg: Config): ProfileData => ({
  starter: null, collection: {}, parts: 0, xp: 0, rewardRng: randomInt(0, 2 ** 32), pendingReward: null, decks: [], selectedDeck: null,
  ranked: freshRanked(cfg), history: [], imported: false,
})

export function publicProfile(cfg: Config, a: { id: string; name: string; guest: boolean; p: ProfileData }): Profile {
  const p = a.p
  const lv = levelInfo(p.xp)
  return {
    id: a.id, name: a.name, guest: a.guest, starter: p.starter, collection: p.collection, parts: p.parts, xp: p.xp, level: lv.level, title: lv.title,
    decks: p.decks, selectedDeck: p.selectedDeck, pendingReward: p.pendingReward, ranked: rankInfo(cfg, p.ranked), history: p.history, imported: p.imported,
  }
}

const cloneDeck = (d: Deck): Deck => ({ sorties: d.sorties.map((s) => ({ rig: s.rig, operator: s.operator })), tactics: { ...(d.tactics.main ? { main: d.tactics.main } : {}), ...(d.tactics.sub ? { sub: d.tactics.sub } : {}) } })
const deckCards = (d: Deck): string[] => [...d.sorties.flatMap((s) => [s.rig, s.operator]), ...(d.tactics.main ? [d.tactics.main] : []), ...(d.tactics.sub ? [d.tactics.sub] : [])]

/** Why this account may not field this deck (empty when it may): the engine's deck rules, then ownership. */
export function deckProblems(p: ProfileData, deck: Deck): string[] {
  const errs = deckErrors(db, deck)
  if (errs.length) return errs
  const missing = deckCards(deck).filter((id) => (p.collection[id] ?? 0) < 1)
  return missing.length ? [`not owned: ${[...new Set(missing)].join(', ')}`] : []
}

const starterDeckEntry = (id: string): DeckEntry => {
  const deck = starters[id]!
  const f = deckFaction(deck)
  return { id: `starter-${id}`, name: `First Sortie: ${f ? FACTION_NAME[f] : id}`.slice(0, LIMITS.deckNameMax), deck: cloneDeck(deck) }
}

/** A new Commander's first deck: its cards are the whole collection to begin with. */
export function chooseStarter(p: ProfileData, id: string): string | null {
  if (p.starter !== null) return 'This Commander already has a first deck.'
  if (!Object.hasOwn(starters, id)) return 'No such starter deck.'
  p.starter = id
  p.collection = { ...starterCollection(id), ...p.collection }
  const d = starterDeckEntry(id)
  p.decks = [d, ...p.decks.filter((x) => x.id !== d.id)]
  p.selectedDeck = d.id
  return null
}

/** XP at which a level is reached. */
function xpAtLevel(level: number): number {
  let xp = 0
  for (let l = 1; l < level; l++) xp += PROGRESSION.level.base + PROGRESSION.level.step * (l - 1)
  return xp
}

/** Import of a browser save (`bl-save`) into a NEW account, once. The save is a claim, not a fact, so the server grants:
 * the starter deck's cards; at most `importExtraCards` other claimed cards and only of the `importRarities`; Parts up
 * to `importMaxParts`; XP up to Commander level `importMaxLevel`; saved decks that are legal with the granted cards.
 * Nothing else (no pending reward, no ladder progress, no generator state) is taken from the client. */
export function importSave(cfg: Config, p: ProfileData, raw: unknown): string | null {
  if (p.imported || p.starter !== null || p.ranked.games > 0 || p.history.length > 0) return 'A save can only be imported into a new Commander.'
  let save: ReturnType<typeof migrate>
  try { save = migrate(raw) } catch (e) { return `That save could not be read (${e instanceof Error ? e.message : 'unreadable'}).` }
  if (!save.starter || !Object.hasOwn(starters, save.starter)) return 'That save has no first deck yet; choose a starter instead.'
  const why = chooseStarter(p, save.starter)
  if (why) return why
  const known = new Set(allCardIds())
  const extras = Object.keys(save.collection).filter((id) => known.has(id) && !(id in p.collection) && cfg.importRarities.includes(rarityOf(id) ?? '')).sort().slice(0, cfg.importExtraCards)
  for (const id of extras) p.collection[id] = 1
  p.parts = Math.min(save.parts, cfg.importMaxParts)
  p.xp = Math.min(save.xp, xpAtLevel(cfg.importMaxLevel))
  for (const sd of save.decks) {
    if (p.decks.length >= LIMITS.decksMax) break
    const deck = deckFromDraft(sd.draft)
    if (p.decks.some((d) => d.id === sd.id) || deckProblems(p, deck).length) continue
    p.decks.push({ id: sd.id.slice(0, 48), name: sd.name.slice(0, LIMITS.deckNameMax), deck: cloneDeck(deck) })
  }
  p.imported = true
  return null
}

export function saveDeck(p: ProfileData, entry: DeckEntry, select: boolean): string | null {
  const probs = deckProblems(p, entry.deck)
  if (probs.length) return probs.join('; ')
  const clean: DeckEntry = { id: entry.id, name: entry.name.trim().slice(0, LIMITS.deckNameMax) || 'Deck', deck: cloneDeck(entry.deck) }
  const at = p.decks.findIndex((d) => d.id === entry.id)
  if (at < 0 && p.decks.length >= LIMITS.decksMax) return `A Commander keeps at most ${LIMITS.decksMax} decks.`
  if (at >= 0) p.decks[at] = clean; else p.decks.push(clean)
  if (select || !p.selectedDeck) p.selectedDeck = clean.id
  return null
}
export function deleteDeck(p: ProfileData, id: string): void {
  p.decks = p.decks.filter((d) => d.id !== id)
  if (p.selectedDeck === id) p.selectedDeck = p.decks[0]?.id ?? null
}

export function claimReward(p: ProfileData, id: string): { id: string; converted: number } | string {
  if (!p.pendingReward) return 'There is no card waiting to be picked.'
  if (!p.pendingReward.options.includes(id)) return 'That card is not one of the three on offer.'
  const g = grantCard(p.collection, p.parts, id)
  p.collection = g.collection; p.parts = g.parts; p.pendingReward = null
  return { id, converted: g.converted }
}
export function craft(p: ProfileData, id: string): string | null {
  const why = craftProblem(p.collection, p.parts, id)
  if (why) return why
  const made = craftCard(p.collection, p.parts, id)
  if (!made) return 'That card cannot be built right now.'
  p.collection = made.collection; p.parts = made.parts
  return null
}

/** One match's reward, with the client's rules: XP by outcome, one rolled card (a win rolls `winChoices` to pick from),
 * and no card for a match that was conceded or forfeited before `concedeMinSeconds` (for either player, so that
 * quick concessions cannot be farmed). */
export function grantMatchReward(p: ProfileData, outcome: 'win' | 'loss' | 'draw', o: { cutShort: boolean; seconds: number; enemy: string; now: number }): RewardResult {
  const xp = xpFor(outcome, false)
  const levelBefore = levelInfo(p.xp).level
  p.xp += xp
  const levelAfter = levelInfo(p.xp).level
  const res: RewardResult = { outcome, xp, levelBefore, levelAfter, granted: null, options: null, noCard: null }
  if (o.cutShort && o.seconds < REWARDS.concedeMinSeconds) { res.noCard = `A match that ends by concession in under ${REWARDS.concedeMinSeconds} s gives no card.`; return res }
  if (p.pendingReward) { res.noCard = 'A card from an earlier win is still waiting to be picked.'; return res }
  const roll = rollOffer(p.rewardRng, outcome)
  p.rewardRng = roll.rng
  if (outcome === 'win' && roll.offer.options.length > 1) { p.pendingReward = { options: roll.offer.options, at: o.now, enemy: o.enemy }; res.options = roll.offer.options }
  else if (roll.offer.options[0]) { const g = grantCard(p.collection, p.parts, roll.offer.options[0]); p.collection = g.collection; p.parts = g.parts; res.granted = { id: g.id, converted: g.converted } }
  return res
}
