// Card data types (docs/spec/20-card-data.md) and the CardDb the engine receives through setup.cards.
export type Faction = 'concord' | 'dominion' | 'league'
export type Rarity = 'line' | 'veteran' | 'elite' | 'ace' | 'legend'
export type Class = 'brawler' | 'marksman' | 'raider'
export type Doctrine = 'hunter' | 'breacher' | 'warden'
export type Env = 'orbit' | 'ground' | 'storm'
export type Aptitude = 'C' | 'B' | 'A' | 'S'
export type Stat = 'hp' | 'melee' | 'ranged' | 'speed'
export type BuffStat = 'melee' | 'ranged' | 'speed' | 'damageTaken' | 'interval'
export type Area = 'self' | 'target' | 'laneAllies' | 'laneEnemies' | 'allAllies' | 'allEnemies' | 'radius' | 'enemyStructure' | 'ownBastion'
export type EffectType = 'damage' | 'heal' | 'shield' | 'buff' | 'stun' | 'supply' | 'gauge' | 'push' | 'repairTime'
export type Trigger = 'onLaunch' | 'onKill' | 'hullBelow' | 'allyDowned' | 'guarding' | 'surge' | 'bastionLost'

export const FACTIONS: Faction[] = ['concord', 'dominion', 'league']
export const RARITIES: Rarity[] = ['line', 'veteran', 'elite', 'ace', 'legend']
export const CLASSES: Class[] = ['brawler', 'marksman', 'raider']
export const DOCTRINES: Doctrine[] = ['hunter', 'breacher', 'warden']
export const ENVS: Env[] = ['orbit', 'ground', 'storm']
export const EFFECT_TYPES: EffectType[] = ['damage', 'heal', 'shield', 'buff', 'stun', 'supply', 'gauge', 'push', 'repairTime']
export const AREAS: Area[] = ['self', 'target', 'laneAllies', 'laneEnemies', 'allAllies', 'allEnemies', 'radius', 'enemyStructure', 'ownBastion']
export const TRIGGERS: Trigger[] = ['onLaunch', 'onKill', 'hullBelow', 'allyDowned', 'guarding', 'surge', 'bastionLost']
export const BUFF_STATS: BuffStat[] = ['melee', 'ranged', 'speed', 'damageTaken', 'interval']

export interface Effect {
  type: EffectType
  area?: Area
  team?: 'ally' | 'enemy'
  radius?: number
  amount?: number
  seconds?: number
  stat?: BuffStat
  mult?: number
  distance?: number
}

export interface LinkWhen {
  factionCount?: { faction: Faction; min: number }
  partner?: string
  sameSortie?: string
}
export interface Link { name: string; when: LinkWhen; stats: Partial<Record<Stat, number>> }

export interface Ability {
  name: string; text: string; cost: number; cooldown: number
  target: 'self' | 'lane' | 'point'
  effects: Effect[]
}
export interface Strike { name: string; power: number; effects: Effect[] }
export interface Skill {
  name: string; text: string; trigger: Trigger; value?: number; once?: boolean
  effects: Effect[]
}

export interface RigCard {
  id: string; set?: number; name: string; chassis: string; faction: Faction; rarity: Rarity
  class: Class; cost: number; hp: number; melee: number; ranged: number; speed: number
  aptitude: Record<Env, Aptitude>
  ability: Ability; strike: Strike; link?: Link; flavor?: string
}
export interface OperatorCard {
  id: string; set?: number; name: string; character: string; faction: Faction; rarity: Rarity
  doctrine: Doctrine; cost: number; hp: number; melee: number; ranged: number; speed: number
  skill: Skill; link?: Link; flavor?: string
}
export interface TacticCard {
  id: string; set?: number; name: string; rarity: Rarity; target: 'none' | 'lane' | 'point'
  text?: string; effects: Effect[]
}

export interface CardDb {
  rigs: Record<string, RigCard>
  operators: Record<string, OperatorCard>
  tactics: Record<string, TacticCard>
}

export interface Deck { sorties: { rig: string; operator: string }[]; tactics: string[] }

export function buildCardDb(rigs: RigCard[], operators: OperatorCard[], tactics: TacticCard[]): CardDb {
  const db: CardDb = { rigs: {}, operators: {}, tactics: {} }
  for (const r of rigs) { if (db.rigs[r.id]) throw new Error(`duplicate rig id ${r.id}`); db.rigs[r.id] = r }
  for (const o of operators) { if (db.operators[o.id]) throw new Error(`duplicate operator id ${o.id}`); db.operators[o.id] = o }
  for (const t of tactics) { if (db.tactics[t.id]) throw new Error(`duplicate tactic id ${t.id}`); db.tactics[t.id] = t }
  return db
}

/** DECK-1..3. Returns a list of problems; empty means legal. */
export function deckErrors(db: CardDb, deck: Deck, sortieCount = 5, tacMin = 1, tacMax = 2): string[] {
  const e: string[] = []
  if (!deck || !Array.isArray(deck.sorties) || !Array.isArray(deck.tactics)) return ['deck shape']
  if (deck.sorties.length !== sortieCount) e.push(`DECK-1: ${deck.sorties.length} sorties, need ${sortieCount}`)
  if (deck.tactics.length < tacMin || deck.tactics.length > tacMax) e.push(`DECK-1: ${deck.tactics.length} tactics, need ${tacMin}-${tacMax}`)
  const rigIds = new Set<string>(), chars = new Set<string>(), opIds = new Set<string>()
  for (const so of deck.sorties) {
    const r = db.rigs[so.rig], o = db.operators[so.operator]
    if (!r) { e.push(`unknown rig ${so.rig}`); continue }
    if (!o) { e.push(`unknown operator ${so.operator}`); continue }
    if (rigIds.has(r.id)) e.push(`DECK-2: rig ${r.id} twice`)
    rigIds.add(r.id)
    if (opIds.has(o.id)) e.push(`DECK-2: operator ${o.id} twice`)
    opIds.add(o.id)
    if (chars.has(o.character)) e.push(`DECK-2: character ${o.character} twice`)
    chars.add(o.character)
  }
  const tset = new Set<string>()
  for (const t of deck.tactics) {
    if (!db.tactics[t]) e.push(`unknown tactic ${t}`)
    if (tset.has(t)) e.push(`DECK-2: tactic ${t} twice`)
    tset.add(t)
  }
  return e
}

const effectLine = (e: Effect): string => e.type
export function cardText(db: CardDb, id: string): string {
  const r = db.rigs[id]
  if (r) {
    return [`${r.name} (${r.class}, cost ${r.cost})`, `${r.ability.name} [${r.ability.cost} Supply, ${r.ability.cooldown} s]: ${r.ability.text}`,
      `Strike ${r.strike.name}: power ${r.strike.power}${r.strike.effects.length ? ' + ' + r.strike.effects.map(effectLine).join(', ') : ''}`,
      r.link ? `Link ${r.link.name}` : ''].filter(Boolean).join('\n')
  }
  const o = db.operators[id]
  if (o) return [`${o.name} (${o.doctrine}, cost ${o.cost})`, `${o.skill.name}: ${o.skill.text}`, o.link ? `Link ${o.link.name}` : ''].filter(Boolean).join('\n')
  const t = db.tactics[id]
  if (t) return `${t.name}: ${t.text ?? t.effects.map(effectLine).join(', ')}`
  return ''
}
