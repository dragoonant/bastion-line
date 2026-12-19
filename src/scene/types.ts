/**
 * The ONLY seam between the 3D scene and the rest of the game.
 * The scene is a pure function of frames (state snapshots) and events (things that happened).
 * Nothing under src/scene imports from src/engine; the game maps engine state to these shapes.
 */
export type Side = 'A' | 'B'
export type Lane = 0 | 1
export type Env = 'orbit' | 'ground' | 'storm' | 'deep'
export type RigClass = 'brawler' | 'marksman' | 'raider'
export type Faction = 'concord' | 'dominion' | 'league'
export type Doctrine = 'hunter' | 'breacher' | 'warden'
export type SortieState = 'moving' | 'attacking' | 'stunned' | 'strikeWindup' | 'relocating'
export type AbilityKind =
  | 'beam' | 'blast' | 'buff' | 'heal' | 'shield' | 'dash' | 'stun' | 'drones'
  /** depth pass (spec 11): every enemy in a line, a cone, forced locks, a mark, a flight to a point, a placed helper */
  | 'pierce' | 'cone' | 'taunt' | 'mark' | 'leap' | 'deploy' | 'stealth'
export type StrikeShape = 'single' | 'line' | 'areaTarget' | 'areaSelf' | 'cone'
export type Timing = 'miss' | 'good' | 'perfect'
export type BraceTiming = 'none' | Timing
export type QualityTier = 'high' | 'medium' | 'low'

export interface SceneSortie {
  id: string
  side: Side
  lane: Lane
  /** field position 0..100 along the lane (side B's forward is decreasing x) */
  x: number
  hullPct: number
  shieldPct: number
  gaugePct: number
  class: RigClass
  doctrine: Doctrine
  faction: Faction
  chassis: string
  state: SortieState
  /** the Sortie's current lock (a Sortie id or a structure id) */
  targetId?: string
  /** LOCK-8: untargetable and shimmering until it takes damage */
  stealth?: boolean
  /** LOCK-7: carries a mark reticle */
  marked?: boolean
}

/** EFF-22: a lockable helper. Drones follow their owner, turrets stay put. */
export interface SceneDeployable {
  id: string
  owner: string
  side: Side
  lane: Lane
  x: number
  kind: 'drone' | 'turret'
  hullPct: number
}

export interface SceneStructure {
  /** 'A-bastion-0' | 'A-bastion-1' | 'A-carrier' | 'B-bastion-0' ... */
  id: string
  side: Side
  kind: 'bastion' | 'carrier'
  lane?: Lane
  hullPct: number
  fallen: boolean
  /** GUARD-1: a friendly Warden is at its post, so this structure takes a quarter damage */
  guarded?: boolean
  /** the Warden that provides the guard (draws the guard link) */
  guardedBy?: string
}

/** Shared team Strike gauge in segments (depth pass STRIKE-1). */
export interface SceneGauge { segments: number; max: number; cost?: number }

export interface SceneFrame {
  /** seconds since match start */
  time: number
  env: Env
  sorties: SceneSortie[]
  structures: SceneStructure[]
  surge: boolean
  deployables?: SceneDeployable[]
  /** one shared Strike gauge per side */
  gauges?: Record<Side, SceneGauge>
}

interface Ev { t: number }
export type SceneEvent =
  | (Ev & { type: 'launch'; id: string; side: Side; lane: Lane })
  | (Ev & { type: 'hit'; source: string; target: string; amount: number; crit: boolean; weapon: 'melee' | 'ranged' })
  | (Ev & { type: 'structureHit'; source: string; target: string; amount: number; crit?: boolean; weapon?: 'melee' | 'ranged'; /** GUARD-1 reduced it: shown as a deflected shot */ deflected?: boolean })
  | (Ev & { type: 'downed'; id: string })
  | (Ev & {
      type: 'ability'; source: string; name: string; kind: AbilityKind; point?: number
      /** enemies (or allies) the effect touches: pierce/cone victims, taunted Sorties, the mark target */
      targets?: string[]
      /** leap landing: field x and lane */
      to?: number; toLane?: Lane
      /** taunt / mark / stealth duration in seconds (drawn while it lasts) */
      seconds?: number
      /** deploy: what appears (the deployable itself arrives in `frame.deployables`) */
      deploy?: 'drone' | 'turret'
    })
  | (Ev & { type: 'skill'; source: string; name: string })
  | (Ev & { type: 'tactic'; side: Side; name: string; lane?: Lane; point?: number })
  | (Ev & { type: 'strikeStart'; source: string; target: string; name: string; shape?: StrikeShape; targets?: string[]; /** the hold, seconds */ hold?: number })
  | (Ev & { type: 'brace'; /** the defender (Sortie or structure id) */ target: string; timing: Timing })
  | (Ev & { type: 'strike'; source: string; target: string; timing: Timing; brace: BraceTiming; amount: number })
  | (Ev & { type: 'bastionFallen'; id: string })
  | (Ev & { type: 'carrierExposed'; id: string })
  | (Ev & { type: 'surge' })
  | (Ev & { type: 'end'; winner: Side | 'draw' })

export interface SceneCallbacks {
  /** Surge music hook: called with true when Surge begins. */
  onSurge?: (on: boolean) => void
  /** Audio hook for the cut-in, so the game can duck music. */
  onCutIn?: (on: boolean) => void
}

/** Imperative director: events can also be pushed without React props. */
export interface Director {
  play(events: SceneEvent[]): void
  setCamera(preset: CameraPreset): void
  reset(): void
}

export type CameraPreset = 'overview' | 'lane0' | 'lane1' | 'follow' | 'horizon' | 'unit'
