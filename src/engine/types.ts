import type { Ability, Aptitude, BuffStat, CardDb, Class, Deck, Doctrine, Effect, Env, Skill, Strike } from './cards'

export type Side = 'A' | 'B'
export type Lane = 0 | 1
export type Timing = 'miss' | 'good' | 'perfect'
export type Tuning = Record<string, number>
export const SIDES: Side[] = ['A', 'B']
export const other = (s: Side): Side => (s === 'A' ? 'B' : 'A')

export type Command =
  | { type: 'launch'; slot: number; lane: Lane }
  | { type: 'ability'; slot: number; point?: number }
  | { type: 'strike'; slot: number; timing: Timing }
  | { type: 'brace'; timing: Timing }
  | { type: 'tactic'; index: number; lane?: Lane; point?: number }
  | { type: 'relocate'; slot: number }
export type InputCommand = Command & { side: Side }
export type LoggedCommand = InputCommand & { tick: number }

export interface Setup {
  seed: number
  env: Env
  decks: { A: Deck; B: Deck }
  tuning?: Partial<Tuning>
  /** The card database; baked into the state at creation (see RULING ARCH-1 cards). */
  cards: CardDb
}

export interface Buff { stat: BuffStat; mult: number; until: number; tag: string }

/** Static, per-Sortie baked data. Never mutated after createMatch; shared between state copies. */
export interface SortieDef {
  rigId: string; opId: string; rigName: string; opName: string; chassis: string; character: string
  class: Class; doctrine: Doctrine; cost: number; apt: Aptitude
  maxHp: number; melee: number; ranged: number; speed: number
  ability: Ability; strike: Strike; skill: Skill; links: string[]
}

export type SortieStatus = 'ready' | 'field' | 'repair'
export interface Sortie {
  slot: number
  status: SortieStatus
  def: SortieDef
  hp: number
  lane: Lane
  x: number
  atkCd: number
  gauge: number
  abCd: number
  shield: number
  shieldUntil: number
  buffs: Buff[]
  stun: number
  stunImm: number
  reloc: number
  relocTo: Lane
  repairLeft: number
  skillFired: boolean
  lock: boolean
  lastHit: { side: Side; slot: number } | null
}

export interface Bastion { hp: number; max: number; cd: number; fallen: boolean; taken: number; lock: boolean }
export interface Carrier { hp: number; max: number; cd: [number, number]; taken: number; lock: boolean }
export interface TacticSlot { id: string; used: boolean; target: 'none' | 'lane' | 'point'; effects: Effect[] }

export interface SideState {
  supply: number
  supplyAcc: number
  launched: boolean
  bastions: [Bastion, Bastion]
  carrier: Carrier
  sorties: Sortie[]
  tactics: TacticSlot[]
}

export type TargetRef =
  | { kind: 'sortie'; side: Side; slot: number }
  | { kind: 'bastion'; side: Side; lane: Lane }
  | { kind: 'carrier'; side: Side }

export interface PendingStrike {
  id: number
  side: Side
  slot: number
  target: TargetRef
  timing: Timing
  brace: Timing | null
  ticksLeft: number
}

export interface Ended { winner: Side | 'draw'; reason: 'carrier' | 'gauge' | 'draw'; gauges: { A: number; B: number } }

export interface State {
  v: 1
  tick: number
  rng: number[]
  env: Env
  tuning: Tuning
  surge: boolean
  ended: Ended | null
  sides: { A: SideState; B: SideState }
  strikes: PendingStrike[]
  nextStrikeId: number
  log: LoggedCommand[]
  texts: Record<string, string>
}

export interface GameEvent { type: string; tick: number; [k: string]: unknown }
export interface AdvanceResult { state: State; events: GameEvent[] }
export type { Env }
