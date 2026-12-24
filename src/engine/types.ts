import type { Ability, Aptitude, BuffKind, BuffStat, CardDb, Class, Deck, Doctrine, Effect, Env, Skill, Strike, StrikeShape, TacticSlotName as TacSlotName, TacticTarget, Weapon } from './cards'

export type Side = 'A' | 'B'
export type Lane = 0 | 1
export type Depth = 'carrier' | 'bastion' | 'forward'
export type Timing = 'miss' | 'good' | 'perfect'
export type Tuning = Record<string, number>
export const SIDES: Side[] = ['A', 'B']
export const other = (s: Side): Side => (s === 'A' ? 'B' : 'A')

export type Command =
  /** LAUNCH-7: `pos` is the landing distance from the owner's own Carrier line (0..100, shared lane coordinate); `depth` is a deprecated alias for a fixed `pos`; `lat` (-1..1) is stored for the 3D client and has no rules effect. */
  | { type: 'launch'; slot: number; lane: Lane; pos?: number; depth?: Depth; lat?: number }
  | { type: 'ability'; slot: number; point?: number; lane?: Lane }
  /** STRIKE-10: `timing` omitted = two-phase (declare now, send `strikeTiming` inside the window); `timing` given = the single-call compatibility path. */
  | { type: 'strike'; slot: number; timing?: Timing }
  | { type: 'strikeTiming'; timing: Timing }
  /** JOINT-1: two linked Sorties in one lane fire one combined Strike; `a` leads (its shape and lock), `b` adds its power. Timing as for `strike`. */
  | { type: 'jointStrike'; a: number; b: number; timing?: Timing }
  /** OVERDRIVE-1: once per match per side, after Surge begins. */
  | { type: 'overdrive' }
  | { type: 'concede' }
  | { type: 'brace'; timing: Timing }
  | { type: 'tactic'; slot: TacSlotName; lane?: Lane; point?: number }
  | { type: 'relocate'; slot: number }
export type InputCommand = Command & { side: Side }
export type LoggedCommand = InputCommand & { tick: number }

export interface Handicap { supplyRate?: number; hullMult?: number }

export interface Setup {
  seed: number
  env: Env
  decks: { A: Deck; B: Deck }
  tuning?: Partial<Tuning>
  /** Per-side handicap for ladder rungs (HANDI-1), off by default: `supplyRate` multiplies Supply income, `hullMult` the Bastion and Carrier hull. */
  handicap?: { A?: Handicap; B?: Handicap }
  /** The card database; baked into the state at creation (RULING ARCH-1 cards). */
  cards: CardDb
}

/** `until` is a clock tick, or -1 for a permanent (fixed) buff. `mult` is the factor applied to the stat (see BUFF-1). */
export interface Buff { stat: BuffStat; mult: number; until: number; tag: string; kind: BuffKind }

export interface LinkBuff { stat: BuffStat; mult: number; tag: string }
/** Static, per-Sortie baked data. Never mutated after createMatch; shared between state copies. */
export interface SortieDef {
  rigId: string; opId: string; rigName: string; opName: string; chassis: string; character: string
  class: Class; doctrine: Doctrine; cost: number; apt: Aptitude
  maxHp: number; melee: number; ranged: number; speed: number
  weapons: { main: Weapon; sub?: Weapon }
  ability: Ability | null; strike: Strike; skill: Skill; links: string[]; linkBuffs: LinkBuff[]; signature: boolean
}

export type SortieStatus = 'ready' | 'field' | 'repair'
export type TransitKind = 'launch' | 'reloc' | 'leap'
export interface Sortie {
  slot: number
  status: SortieStatus
  def: SortieDef
  hp: number
  lane: Lane
  x: number
  atkCd: number
  flinchAcc: number
  abCd: number
  skillCd: number
  everyCd: number
  stacks: number
  buffs: Buff[]
  barrier: number
  barrierUntil: number
  stun: number
  stunImm: number
  poise: number
  wbreak: number
  undying: number
  stealth: number
  berserk: boolean
  markUntil: number
  forced: TargetRef | null
  forcedUntil: number
  duel: { side: Side; slot: number } | null
  duelUntil: number
  transit: number
  /** Landing recovery in ticks: after a launch lands the Sortie cannot act (but can be hit) until this reaches 0 (LAUNCH-7). */
  recover: number
  /** Clock tick of the last landing (Hunters hold at the landing point for `hunter.holdSeconds` after it). */
  landed: number
  /** LOCK-3a: ticks a Warden has spent off its post on the current foray; -1 = breaking off and returning to the post. 0 for other doctrines. */
  foray: number
  /** Sideways placement across the lane, -1..1; stored and reported for the client, no rules effect (LAUNCH-7). */
  lat: number
  transitKind: TransitKind
  dest: { lane: Lane; x: number }
  leapFx: { radius: number; mult: number } | null
  repairLeft: number
  skillFired: boolean
  lock: TargetRef | null
  kills: number
  mainOverride: Weapon | null
  spent: boolean
  escalation: number
  revenge: { mult: number; until: number } | null
  abBoost: number
  repairPlus: number
  repairPlusUntil: number
  transformed: boolean
  lastHit: { side: Side; slot: number } | null
}

export interface Summon {
  id: number; owner: number; unit: 'drone' | 'turret'; lane: Lane; x: number
  hp: number; maxHp: number; attack: number; range: number; until: number; cd: number
}
export interface Bastion { hp: number; max: number; cd: number; fallen: boolean; taken: number }
export interface Carrier { hp: number; max: number; cd: [number, number]; taken: number }
export interface TacticSlot { slot: TacSlotName; id: string; used: boolean; target: TacticTarget; effects: Effect[] }
export interface SlowField { id: number; lane: Lane; x: number; radius: number; until: number; mult: number; owner: number }
export interface Discount { what: 'ability' | 'launch'; amount: number; uses: number }

export interface SideState {
  supply: number
  supplyAcc: number
  /** Strike gauge in thousandths of a segment (STRIKE-1). */
  strike: number
  launched: boolean
  /** OVERDRIVE-1: true once used; `odUntil` is the clock tick the boost ends (0 = never active). Absent in states from before rules v0.5. */
  odUsed?: boolean
  odUntil?: number
  bastions: [Bastion, Bastion]
  carrier: Carrier
  sorties: Sortie[]
  summons: Summon[]
  fields: SlowField[]
  tactics: TacticSlot[]
  discounts: Discount[]
  structMult: number
  structUntil: number
  gunMult: number
  repairBonus: number
}

export type TargetRef =
  | { kind: 'sortie'; side: Side; slot: number }
  | { kind: 'summon'; side: Side; id: number }
  | { kind: 'bastion'; side: Side; lane: Lane }
  | { kind: 'carrier'; side: Side }

/** A Strike that is holding the match (STRIKE-5) or waiting in the queue. */
export interface HoldStrike {
  id: number
  side: Side
  slot: number
  /** The attacker's timing; null while a two-phase Strike still waits for it (a miss at the end of the window). */
  timing: Timing | null
  /** True for a Strike declared without a timing (STRIKE-10): it resolves as soon as both inputs are in, or when the window ends. */
  twoPhase: boolean
  brace: Timing | null
  ticksLeft: number
  /** The window in ticks when the Strike was declared. */
  window: number
  lock: TargetRef | null
  targets: TargetRef[]
  shape: StrikeShape
  name: string
  /** JOINT-1: the second Sortie of a joint Strike (absent for a normal Strike). */
  partner?: number
}
export interface QueuedStrike { id: number; side: Side; slot: number; timing: Timing | null; partner?: number }
export interface Shell { id: number; side: Side; slot: number; lane: Lane; x: number; radius: number; amount: number; due: number }

export interface Ended { winner: Side | 'draw'; reason: 'carrier' | 'gauge' | 'draw' | 'concede'; gauges: { A: number; B: number } }

export interface State {
  v: 2
  /** Advance calls so far (log stamps, replay). */
  tick: number
  /** Match time in ticks: stops during a Strike hold. */
  clock: number
  rng: number[]
  env: Env
  tuning: Tuning
  surge: boolean
  ended: Ended | null
  sides: { A: SideState; B: SideState }
  hold: HoldStrike | null
  queue: QueuedStrike[]
  shells: Shell[]
  nextId: number
  fieldEvent: { lane: Lane; pct: number } | null
  fieldAnnounced: boolean
  log: LoggedCommand[]
  texts: Record<string, string>
  /** Present only when the setup carries a handicap (HANDI-1). */
  handicap?: { A: { supplyRate: number; hullMult: number }; B: { supplyRate: number; hullMult: number } }
}

export interface GameEvent { type: string; tick: number; [k: string]: unknown }
export interface AdvanceResult { state: State; events: GameEvent[] }
export type { Env, Skill }
