// Card data types (docs/spec/20-card-data.md v0.2) and the CardDb the engine receives through setup.cards.
import { evaluateLinks } from './links'
import type { Deck, LinksData, OperatorCard, RigCard, TacticCard } from './vocab'
export * from './vocab'

export interface CardDb {
  rigs: Record<string, RigCard>
  operators: Record<string, OperatorCard>
  tactics: Record<string, TacticCard>
  links: LinksData
}

export function buildCardDb(rigs: RigCard[], operators: OperatorCard[], tactics: TacticCard[], links?: LinksData): CardDb {
  const db: CardDb = { rigs: {}, operators: {}, tactics: {}, links: links ?? { tags: {}, counts: [] } }
  for (const r of rigs) { if (db.rigs[r.id]) throw new Error(`duplicate rig id ${r.id}`); db.rigs[r.id] = r }
  for (const o of operators) { if (db.operators[o.id]) throw new Error(`duplicate operator id ${o.id}`); db.operators[o.id] = o }
  for (const t of tactics) { if (db.tactics[t.id]) throw new Error(`duplicate tactic id ${t.id}`); db.tactics[t.id] = t }
  return db
}

/** DECK-1..3 and LINK-6. Returns a list of problems; empty means legal. */
export function deckErrors(db: CardDb, deck: Deck, sortieCount = 5): string[] {
  const e: string[] = []
  if (!deck || !Array.isArray(deck.sorties) || !deck.tactics || typeof deck.tactics !== 'object' || Array.isArray(deck.tactics)) return ['deck shape']
  if (deck.sorties.length !== sortieCount) e.push(`DECK-1: ${deck.sorties.length} sorties, need ${sortieCount}`)
  const rigIds = new Set<string>(), chars = new Set<string>(), opIds = new Set<string>()
  let known = true
  for (const so of deck.sorties) {
    const r = db.rigs[so.rig], o = db.operators[so.operator]
    if (!r) { e.push(`unknown rig ${so.rig}`); known = false; continue }
    if (!o) { e.push(`unknown operator ${so.operator}`); known = false; continue }
    if (rigIds.has(r.id)) e.push(`DECK-2: rig ${r.id} twice`)
    rigIds.add(r.id)
    if (opIds.has(o.id)) e.push(`DECK-2: operator ${o.id} twice`)
    opIds.add(o.id)
    if (chars.has(o.character)) e.push(`DECK-2: character ${o.character} twice`)
    chars.add(o.character)
  }
  const picks: ['main' | 'sub', string | undefined][] = [['main', deck.tactics.main], ['sub', deck.tactics.sub]]
  const act = known && deck.sorties.length === sortieCount ? evaluateLinks(db, deck) : null
  for (const [slot, id] of picks) {
    if (id === undefined) continue
    const t = db.tactics[id]
    if (!t) { e.push(`unknown tactic ${id}`); continue }
    if (t.slot !== slot) e.push(`TAC-3: tactic ${id} is a ${t.slot} Tactic, not ${slot}`)
    if (t.requiresLink && act && !act.activeIds.has(t.requiresLink)) e.push(`LINK-6: tactic ${id} needs link ${t.requiresLink}`)
  }
  if (deck.tactics.main !== undefined && deck.tactics.main === deck.tactics.sub) e.push('DECK-2: tactic twice')
  return e
}

export function cardText(db: CardDb, id: string): string {
  const r = db.rigs[id]
  if (r) {
    const w = r.weapons
    return [`${r.name} (${r.class}, cost ${r.cost}) main ${w.main.kind} ${w.main.range}${w.sub ? `, sub ${w.sub.kind} ${w.sub.range}` : ''}`,
      r.ability ? `${r.ability.name} [${r.ability.mode === 'onLaunch' ? 'on launch' : `${r.ability.cost} Supply, ${r.ability.cooldown} s`}]: ${r.ability.text}` : '',
      `Strike ${r.strike.name} [${r.strike.cost} segments, ${r.strike.shape}]: ${r.strike.text ?? 'power ' + r.strike.power}`,
      r.links.length ? `Links ${r.links.join(', ')}` : ''].filter(Boolean).join('\n')
  }
  const o = db.operators[id]
  if (o) return [`${o.name} (${o.doctrine}, cost ${o.cost})`, `${o.skill.name}: ${o.skill.text}`, o.links.length ? `Links ${o.links.join(', ')}` : ''].filter(Boolean).join('\n')
  const t = db.tactics[id]
  if (t) return `${t.name} (${t.slot}): ${t.text}`
  return ''
}
