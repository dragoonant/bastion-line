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
  /** the Sortie's current lock (a Sortie id or a structure id) */
  targetId?: string
  /** LOCK-8: untargetable and shimmering until it takes damage */
  stealth?: boolean
  /** LOCK-7: carries a mark reticle */
  marked?: boolean
  /** presentation-only sideways position, -1..1 across the lane (+1 = the +z rail); absent = the scene slots it itself */
  lat?: number
  /** the Operator flying it, shown on the retreat card when it is downed */
  pilot?: string
  /** URL of the Operator portrait for the retreat card; a drawn stand-in is used when absent */
  portrait?: string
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
  /** field x (0..100) along the lane; Bastions only. Absent = the default 17.5 (A) / 82.5 (B) */
  x?: number
  /** fire range in field units (the engine's fieldLayout range: Bastion 14, Carrier 18). Absent = the scene's art default (22 / 32) */
  range?: number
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
  /** OVERDRIVE-1: seconds left of each side's rush (0 or absent = not active); lets the scene recover the state from a frame alone */
  overdrive?: Partial<Record<Side, number>>
  /** the rules' field length in field units (default 100). Every x in frames and events is in these units; the scene scales to its own 100 */
  fieldLength?: number
  /** each side's faction, known from the first frame so Carriers and Bastions start in faction colours (else learnt from the first Sortie) */
  factions?: { A: Faction; B: Faction }
  deployables?: SceneDeployable[]
  /** one shared Strike gauge per side */
  gauges?: Record<Side, SceneGauge>
}

interface Ev { t: number }
export type SceneEvent =
  | (Ev & {
      type: 'launch'; id: string; side: Side; lane: Lane
      /** placed launch: landing point along the lane, 0..1 from the owner's Carrier line (absent = the old catapult shot to the frame position) */
      pos?: number
      /** landing sideways position -1..1 */
      lat?: number
      /** flight time in seconds; > 0 draws a landing marker for both sides and flies the machine along the catapult arc */
      eta?: number
    })
  | (Ev & { type: 'hit'; source: string; target: string; amount: number; crit: boolean; weapon: 'melee' | 'ranged' })
  | (Ev & { type: 'structureHit'; source: string; target: string; amount: number; crit?: boolean; weapon?: 'melee' | 'ranged'; /** GUARD-1 reduced it: shown as a deflected shot */ deflected?: boolean })
  /** `by` is the last attacker (kill-cam angle), `style` forces a death sequence, `line` forces the pilot's retreat line */
  | (Ev & { type: 'downed'; id: string; by?: string; style?: DeathStyle; line?: string })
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
  | (Ev & { type: 'strikeStart'; source: string; target: string; name: string; shape?: StrikeShape; targets?: string[]; /** the hold, seconds */ hold?: number; /** Operator shown on the portrait panel */ operator?: string; /** portrait image URL for the panel (absent: a faction-coloured silhouette) */ portrait?: string; /** which clip the wind-up uses; default: melee for brawlers and melee kits, else shoot */ kind?: 'melee' | 'ranged'; /** JOINT-1: the second machine of a joint Strike (both are staged side by side in the cut-in) */ partner?: string; joint?: boolean })
  | (Ev & { type: 'brace'; /** the defender (Sortie or structure id) */ target: string; timing: Timing })
  | (Ev & { type: 'strike'; source: string; target: string; timing: Timing; brace: BraceTiming; amount: number; /** this hit downs the target: the impact gets a finishing beat */ kill?: boolean; /** JOINT-1: the partner that lands this one hit with `source` */ partner?: string; joint?: boolean })
  /** OVERDRIVE-1: a side's team rush starts: `seconds` of boosted thrusters and a tinted field */
  | (Ev & { type: 'overdrive'; side: Side; seconds: number })
  | (Ev & { type: 'bastionFallen'; id: string })
  | (Ev & { type: 'carrierExposed'; id: string })
  | (Ev & { type: 'surge' })
  | (Ev & { type: 'end'; winner: Side | 'draw' })

export interface SceneCallbacks {
  /** Surge music hook: called with true when Surge begins. */
  onSurge?: (on: boolean) => void
  /** Audio hook for the cut-in, so the game can duck music. */
  onCutIn?: (on: boolean) => void
  /** A kill-cam holds the field (true) or hands it back (false): the game stops its match clock meanwhile. */
  onKillCam?: (on: boolean) => void
  /** a signature attack sequence began (true) or handed back (false); a host holding its clock for it lets go on false */
  onSignature?: (on: boolean) => void
  /** a signature attack's sound beat (a client cue name) */
  onSigSound?: (cue: string) => void
  /** where the cut-in's elements are, in CSS pixels of the scene host, whenever they change (null when the cut-in ends); for clients that draw their own timing rings (`hud.strikeRings` off) */
  onCutAnchors?: (a: CutAnchors | null) => void
  /** placement pointer moves and release (see PlacementSpec) */
  onPlace?: (hit: PlacementHit) => void
  /** screen anchor of the ghost for a client-drawn readout: CSS pixels inside the scene host */
  onPlaceAnchor?: (a: { x: number; y: number; visible: boolean }) => void
  /** the camera changed shot: a View button, or player input that took a fixed shot back to the commander view */
  onCamera?: (preset: CameraPreset) => void
}

/** Imperative director: events can also be pushed without React props. */
export interface Director {
  play(events: SceneEvent[]): void
  setCamera(preset: CameraPreset): void
  reset(): void
}

/** Continuous card placement (replaces the launch-depth bands). All fields are additive and optional. */
export interface PlacementSpec {
  /** whose half the pointer places into (pos 0 is that side's Carrier line) */
  side: Side
  /** legal range per lane as pos 0..1 along the lane from the owner's Carrier line; outside is dimmed and clamped */
  ranges: [{ min: number; max: number }, { min: number; max: number }]
  /** the translucent preview machine */
  ghost?: { chassis: string; faction: Faction; class: RigClass }
  /** engagement-range ring around the ghost, in field units (100 = lane length) */
  engageRadius?: number
  /** the flight-time readout, drawn at the ghost (e.g. "Lands in 1.8 s"); omit to hide */
  label?: string
}
/** reported through callbacks.onPlace on every pointer move and on release */
export interface PlacementHit {
  phase: 'move' | 'release'
  lane: Lane
  /** clamped to the lane's legal range, 0..1 from the owner's Carrier line */
  pos: number
  /** -1..1 across the lane (+1 = the +z rail, the one nearest the default camera) */
  lat: number
  /** the pointer itself was inside the legal area (false = the ghost was clamped) */
  valid: boolean
  /** unclamped position under the pointer */
  rawPos: number
}
/** pixels of the window the field must stay out of (a HUD hand, a top bar...); the camera composes inside the rest */
export interface ViewInsets { top: number; right: number; bottom: number; left: number }
/** which of the scene's own DOM overlays are drawn (all true by default); turn off what the client's HUD draws itself */
export interface HudSwitches {
  /** the callout feed (RAIL 1 AWAY ...) */
  callouts?: boolean
  /** the end-of-match banner */
  endBanner?: boolean
  /** the Strike / brace timing rings and their verdict text */
  strikeRings?: boolean
  /** the Strike gauge readout */
  gauges?: boolean
  /** the SURGE text (the red stripe stays) */
  surgeText?: boolean
}
/** a screen point in CSS pixels inside the scene host */
export interface ScreenPoint { x: number; y: number; visible: boolean }
export interface LanePoint { lane: Lane; /** 0..1 from `side`'s Carrier line */ pos: number; /** -1..1 */ lat: number; /** the point is inside a lane's playable area */ inside: boolean }
/**
 * 'commander' is the player's own camera (pan, zoom, turn, follow). Fixed shots: 'overview' (the whole battle), 'lane0' / 'lane1'
 * (fitted to that lane's machines), 'carrierOwn' (from behind the player's Carrier, down the field), 'carrierEnemy' (the enemy
 * Carrier and Bastions), 'follow' (follows the fighting), 'horizon'; 'unit' is a close-up for demos that hides every other machine.
 */
export type CameraPreset = 'commander' | 'overview' | 'lane0' | 'lane1' | 'carrierOwn' | 'carrierEnemy' | 'follow' | 'horizon' | 'unit'

export interface CutRect { x: number; y: number; w: number; h: number }
export interface CutAnchors {
  /** 'attacker' wind-up close-up, 'defender' brace beat, 'impact' wide shot */
  stage: 'attacker' | 'defender' | 'impact'
  /** the cut-in's safe rectangle (the window minus `viewInsets`): every cut-in element stays inside it */
  safe: CutRect
  /** centre and radius of where the STRIKE and BRACE rings are (or would be) drawn: both in clear space, never on a machine */
  strike: { x: number; y: number; r: number }
  brace: { x: number; y: number; r: number }
  plate: CutRect
  /** the machine in frame (the area to keep clear) */
  machine: CutRect
  /** seconds of the hold left */
  holdLeft: number
}
