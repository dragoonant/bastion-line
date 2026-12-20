/**
 * The ONLY seam between the 3D scene and the rest of the game.
 * The scene is a pure function of frames (state snapshots) and events (things that happened).
 * Nothing under src/scene imports from src/engine; the game maps engine state to these shapes.
 */
export type Side = 'A' | 'B'
export type Lane = 0 | 1
export type Env = 'orbit' | 'ground' | 'storm'
export type RigClass = 'brawler' | 'marksman' | 'raider'
export type Faction = 'concord' | 'dominion' | 'league'
export type Doctrine = 'hunter' | 'breacher' | 'warden'
export type SortieState = 'moving' | 'attacking' | 'stunned' | 'strikeWindup' | 'relocating'
export type AbilityKind = 'beam' | 'blast' | 'buff' | 'heal' | 'shield' | 'dash' | 'stun' | 'drones'
export type Timing = 'miss' | 'good' | 'perfect'
export type BraceTiming = 'none' | Timing
export type QualityTier = 'high' | 'medium' | 'low'
/** How a downed machine dies on screen (see src/scene/deaths.ts). */
export type DeathStyle = 'spiral' | 'breach' | 'dismember' | 'slam'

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
  targetId?: string
  /** the Operator flying it, shown on the retreat card when it is downed */
  pilot?: string
  /** URL of the Operator portrait for the retreat card; a drawn stand-in is used when absent */
  portrait?: string
}

export interface SceneStructure {
  /** 'A-bastion-0' | 'A-bastion-1' | 'A-carrier' | 'B-bastion-0' ... */
  id: string
  side: Side
  kind: 'bastion' | 'carrier'
  lane?: Lane
  hullPct: number
  fallen: boolean
}

export interface SceneFrame {
  /** seconds since match start */
  time: number
  env: Env
  sorties: SceneSortie[]
  structures: SceneStructure[]
  surge: boolean
}

interface Ev { t: number }
export type SceneEvent =
  | (Ev & { type: 'launch'; id: string; side: Side; lane: Lane })
  | (Ev & { type: 'hit'; source: string; target: string; amount: number; crit: boolean; weapon: 'melee' | 'ranged' })
  | (Ev & { type: 'structureHit'; source: string; target: string; amount: number; crit?: boolean; weapon?: 'melee' | 'ranged' })
  /** `by` is the last attacker (kill-cam angle), `style` forces a death sequence, `line` forces the pilot's retreat line */
  | (Ev & { type: 'downed'; id: string; by?: string; style?: DeathStyle; line?: string })
  | (Ev & { type: 'ability'; source: string; name: string; kind: AbilityKind; point?: number })
  | (Ev & { type: 'skill'; source: string; name: string })
  | (Ev & { type: 'tactic'; side: Side; name: string; lane?: Lane; point?: number })
  | (Ev & { type: 'strikeStart'; source: string; target: string; name: string })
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

export type CameraPreset = 'overview' | 'lane0' | 'lane1' | 'follow'
