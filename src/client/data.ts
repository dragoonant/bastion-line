// Card data for the client: one CardDb built from src/data, the starter decks and collection helpers.
// Nothing here hard-codes a card id or a number: everything is read from the data files.
import rigsJson from '../data/cards/rigs.json'
import operatorsJson from '../data/cards/operators.json'
import tacticsJson from '../data/cards/tactics.json'
import startersJson from '../data/cards/starters.json'
import linksJson from '../data/links.json'
import { buildCardDb } from '../engine'
import type { CardDb, Deck, Faction, LinksData, OperatorCard, RigCard, TacticCard } from '../engine'

export const db: CardDb = buildCardDb(
  rigsJson as unknown as RigCard[],
  operatorsJson as unknown as OperatorCard[],
  tacticsJson as unknown as TacticCard[],
  linksJson as unknown as LinksData,
)
export const starters = startersJson as unknown as Record<string, Deck>
export const starterIds: string[] = Object.keys(starters)

export type CardKind = 'rig' | 'operator' | 'tactic'
export type AnyCard = RigCard | OperatorCard | TacticCard
export function kindOf(id: string): CardKind | null {
  if (db.rigs[id]) return 'rig'
  if (db.operators[id]) return 'operator'
  if (db.tactics[id]) return 'tactic'
  return null
}
export const cardOf = (id: string): AnyCard | undefined => db.rigs[id] ?? db.operators[id] ?? db.tactics[id]
export const nameOf = (id: string): string => cardOf(id)?.name ?? id

export const deckIds = (d: Deck): string[] => {
  const out: string[] = []
  for (const s of d.sorties) { if (s.rig) out.push(s.rig); if (s.operator) out.push(s.operator) }
  if (d.tactics.main) out.push(d.tactics.main)
  if (d.tactics.sub) out.push(d.tactics.sub)
  return out
}
export const allCardIds = (): string[] => [...Object.keys(db.rigs), ...Object.keys(db.operators), ...Object.keys(db.tactics)]

/** What the Commander owns for now: every card of the three starter decks, or everything with ?unlock=all. */
export function ownedCards(unlockAll: boolean): Set<string> {
  if (unlockAll) return new Set(allCardIds())
  const s = new Set<string>()
  for (const k of starterIds) for (const id of deckIds(starters[k]!)) s.add(id)
  return s
}

/** The faction most of a deck's Rigs belong to (used for labels and for picking the opponent). */
export function deckFaction(d: Deck): Faction | null {
  const n = new Map<Faction, number>()
  for (const s of d.sorties) { const f = db.rigs[s.rig]?.faction; if (f) n.set(f, (n.get(f) ?? 0) + 1) }
  let best: Faction | null = null, bn = 0
  for (const [f, c] of n) if (c > bn) { best = f; bn = c }
  return best
}

export const FACTION_NAME: Record<Faction, string> = { concord: 'Aurel Concord', dominion: 'Karst Dominion', league: 'Vesper League' }
export const cloneDeck = (d: Deck): Deck => ({ sorties: d.sorties.map((s) => ({ ...s })), tactics: { ...d.tactics } })
