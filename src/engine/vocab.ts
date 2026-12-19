// Card-data vocabulary (docs/spec/20-card-data.md v0.2). Types and constant lists only; no logic. cards.ts re-exports these.
export type Faction = 'concord' | 'dominion' | 'league'
export type Rarity = 'line' | 'veteran' | 'elite' | 'ace' | 'legend'
export type Class = 'brawler' | 'marksman' | 'raider'
export type Doctrine = 'hunter' | 'breacher' | 'warden'
export type Env = 'orbit' | 'ground' | 'storm' | 'deep'
export type Aptitude = 'C' | 'B' | 'A' | 'S'
export type Stat = 'hp' | 'melee' | 'ranged' | 'speed'
export type WeaponKind = 'melee' | 'ranged' | 'shield'
export type Tier = 'small' | 'medium' | 'large'
export type BuffKind = 'boon' | 'hex' | 'fixed'
export type BuffStat = 'melee' | 'ranged' | 'speed' | 'damageTaken' | 'rate' | 'strikePower' | 'structureDamage'
export type Area = 'self' | 'target' | 'laneAllies' | 'laneEnemies' | 'allAllies' | 'allEnemies' | 'radius' | 'enemyStructure' | 'ownBastion'
export type StrikeShape = 'single' | 'line' | 'areaTarget' | 'areaSelf' | 'cone'
export type AbilityMode = 'manual' | 'onLaunch'
export type AbilityTargeting = 'lock' | 'point' | 'anywhere' | 'self'
export type TacticSlotName = 'main' | 'sub'
export type TacticTarget = 'none' | 'lane' | 'point'
export type EffectType =
  | 'damage' | 'heal' | 'buff' | 'stun' | 'supply' | 'push' | 'repairTime'
  | 'strikeHit' | 'blast' | 'cone' | 'line' | 'shell' | 'barrage' | 'leap'
  | 'taunt' | 'mark' | 'stealth' | 'duel' | 'summon'
  | 'weaponBreak' | 'strip' | 'cleanse' | 'undying' | 'berserk' | 'barrier' | 'slowField' | 'poise'
  | 'ram' | 'revenge' | 'repairExtend' | 'modeSwap' | 'salvo' | 'escalate'
  | 'strikeGauge' | 'discount' | 'structureShield' | 'abilityBoost'
  | 'transform' | 'aptitudePower' | 'killGrowth'
export type Trigger =
  | 'onLaunch' | 'every' | 'onKill' | 'allyDowned' | 'onLockSortie' | 'onLockStructure'
  | 'sharedTarget' | 'oneSidedLock' | 'lockedByMany' | 'hullBelow' | 'hullAbove'
  | 'onAbility' | 'onStrike' | 'onRelocate' | 'surge' | 'bastionLost' | 'guarding'

export const FACTIONS: Faction[] = ['concord', 'dominion', 'league']
export const RARITIES: Rarity[] = ['line', 'veteran', 'elite', 'ace', 'legend']
export const CLASSES: Class[] = ['brawler', 'marksman', 'raider']
export const DOCTRINES: Doctrine[] = ['hunter', 'breacher', 'warden']
export const ENVS: Env[] = ['orbit', 'ground', 'storm', 'deep']
export const APTITUDES: Aptitude[] = ['C', 'B', 'A', 'S']
export const WEAPON_KINDS: WeaponKind[] = ['melee', 'ranged', 'shield']
export const TIERS: Tier[] = ['small', 'medium', 'large']
export const BUFF_KINDS: BuffKind[] = ['boon', 'hex', 'fixed']
export const BUFF_STATS: BuffStat[] = ['melee', 'ranged', 'speed', 'damageTaken', 'rate', 'strikePower', 'structureDamage']
export const AREAS: Area[] = ['self', 'target', 'laneAllies', 'laneEnemies', 'allAllies', 'allEnemies', 'radius', 'enemyStructure', 'ownBastion']
export const STRIKE_SHAPES: StrikeShape[] = ['single', 'line', 'areaTarget', 'areaSelf', 'cone']
export const ABILITY_MODES: AbilityMode[] = ['manual', 'onLaunch']
export const ABILITY_TARGETING: AbilityTargeting[] = ['lock', 'point', 'anywhere', 'self']
export const TACTIC_SLOTS: TacticSlotName[] = ['main', 'sub']
export const TACTIC_TARGETS: TacticTarget[] = ['none', 'lane', 'point']
export const EFFECT_TYPES: EffectType[] = [
  'damage', 'heal', 'buff', 'stun', 'supply', 'push', 'repairTime',
  'strikeHit', 'blast', 'cone', 'line', 'shell', 'barrage', 'leap',
  'taunt', 'mark', 'stealth', 'duel', 'summon',
  'weaponBreak', 'strip', 'cleanse', 'undying', 'berserk', 'barrier', 'slowField', 'poise',
  'ram', 'revenge', 'repairExtend', 'modeSwap', 'salvo', 'escalate',
  'strikeGauge', 'discount', 'structureShield', 'abilityBoost',
  'transform', 'aptitudePower', 'killGrowth',
]
export const TRIGGERS: Trigger[] = [
  'onLaunch', 'every', 'onKill', 'allyDowned', 'onLockSortie', 'onLockStructure', 'sharedTarget', 'oneSidedLock', 'lockedByMany',
  'hullBelow', 'hullAbove', 'onAbility', 'onStrike', 'onRelocate', 'surge', 'bastionLost', 'guarding',
]
/** Triggers that hold while a condition is true (their buff effects are refreshed every tick). */
export const CONTINUOUS_TRIGGERS: Trigger[] = ['sharedTarget', 'oneSidedLock', 'lockedByMany', 'hullAbove', 'guarding']
/** Parameters each effect type must carry (validate-data). */
export const EFFECT_REQUIRED: Record<EffectType, string[]> = {
  damage: ['amount'], heal: ['amount'], buff: ['stat', 'tier', 'kind'], stun: ['seconds'], supply: ['amount'], push: ['distance'], repairTime: ['seconds'],
  strikeHit: ['mult'], blast: ['radius', 'mult'], cone: ['length', 'mult'], line: ['length', 'mult'], shell: ['radius', 'mult', 'delay'], barrage: ['radius', 'amount'],
  leap: ['radius', 'mult'], taunt: ['radius', 'seconds'], mark: ['seconds', 'tier'], stealth: ['seconds'], duel: ['seconds'],
  summon: ['unit', 'count', 'hull', 'attack', 'range', 'seconds'],
  weaponBreak: ['seconds'], strip: [], cleanse: [], undying: ['seconds'], berserk: [], barrier: ['amount', 'seconds'], slowField: ['radius', 'seconds', 'tier'], poise: ['seconds'],
  ram: ['distance', 'stun'], revenge: ['mult'], repairExtend: ['seconds'], modeSwap: ['weapon'], salvo: [], escalate: ['levels'],
  strikeGauge: ['amount'], discount: ['what', 'amount', 'uses'], structureShield: ['mult', 'seconds'], abilityBoost: ['tier'],
  transform: [], aptitudePower: [], killGrowth: [],
}

export interface Weapon { kind: WeaponKind; range: number }
export interface Effect {
  type: EffectType
  area?: Area
  team?: 'ally' | 'enemy'
  radius?: number
  amount?: number
  seconds?: number
  stat?: BuffStat
  tier?: Tier
  kind?: BuffKind
  down?: boolean
  mult?: number
  distance?: number
  length?: number
  delay?: number
  stun?: number
  unit?: 'drone' | 'turret'
  count?: number
  hull?: number
  attack?: number
  range?: number
  weapon?: Weapon
  levels?: Effect[][]
  what?: 'ability' | 'launch'
  uses?: number
  alwaysCrit?: boolean
  onlyIfHexed?: boolean
}

export interface Ability {
  name: string; text: string; mode: AbilityMode; targeting: AbilityTargeting
  cost: number; cooldown: number; range?: number
  effects: Effect[]
}
export interface Strike {
  name: string; text?: string; cost: number; shape: StrikeShape; power: number; radius?: number
  signatureName?: string; cutIn?: string
  effects?: Effect[]
}
export interface Skill {
  name: string; text: string; trigger: Trigger; value?: number; min?: number; seconds?: number; maxStacks?: number; once?: boolean
  effects: Effect[]
}

export interface RigCard {
  id: string; set?: number; name: string; chassis: string; faction: Faction; rarity: Rarity
  class: Class; cost: number; hp: number; melee: number; ranged: number; speed: number
  aptitude: Record<Env, Aptitude>
  weapons: { main: Weapon; sub?: Weapon }
  ability?: Ability; strike: Strike
  links: string[]; signature?: string; flavor?: string
}
export interface OperatorCard {
  id: string; set?: number; name: string; character: string; faction: Faction; rarity: Rarity
  doctrine: Doctrine; cost: number; hp: number; melee: number; ranged: number; speed: number
  skill: Skill; links: string[]; signature?: string; flavor?: string
}
export interface TacticCard {
  id: string; set?: number; name: string; rarity: Rarity; slot: TacticSlotName; target: TacticTarget
  requiresLink?: string; text: string; effects: Effect[]; flavor?: string
}

/** One entry of src/data/links.json `tags`. */
export interface LinkTag {
  name: string; kind: 'banner' | 'trait'; faction?: Faction; threshold: 2 | 3 | 4; text: string
  effects: { stat: Stat | 'strikePower'; tier: Tier }[]
}
/** One entry of src/data/links.json `counts`. */
export interface LinkCount {
  id: string; name: string; text: string
  when: { doctrine?: Doctrine; class?: Class; min: number }
  apply: { to: 'bastionGuns' | 'repair' | 'sorties'; filter?: { class?: Class; doctrine?: Doctrine }; stat?: Stat | 'strikePower'; tier?: Tier; amount?: number }
}
export interface LinksData { tags: Record<string, LinkTag>; counts: LinkCount[] }

export interface TacticsPick { main?: string; sub?: string }
export interface Deck { sorties: { rig: string; operator: string }[]; tactics: TacticsPick }
