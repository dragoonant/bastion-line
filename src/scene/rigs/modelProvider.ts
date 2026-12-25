import type * as THREE from 'three'
import type { Faction, RigClass } from '../types'
import type { SplitPart } from './splitPart'

/** What the scene needs from a machine model, whether procedural or a GLB. */
export interface RigModel {
  /** model space: +X is forward, +Y up, origin between the feet, about 4 units tall */
  root: THREE.Group
  height: number
  /** weapon muzzle (world position read via getWorldPosition) */
  muzzle: THREE.Object3D
  /** right (weapon) arm pivot, rotated for recoil/raise; may be a dummy for GLBs */
  armR: THREE.Group
  armL: THREE.Group
  head: THREE.Group
  /** optional leg groups (children of the model, origin at the foot) for death sequences */
  legs?: THREE.Group[]
  /** GLBs: cut the part rooted at this bone (`head`, `upperarm_R`, `thigh_L`, `chest`, `root`...) off the skinned mesh as a
   *  plain mesh under `root` and hide it on the model; null when the bone is absent or already cut */
  split?(bone: string): SplitPart | null
  /** world-space anchors for exhaust particles */
  nozzles: THREE.Object3D[]
  /** 0..1 hit flash, 0..1 thrust (flame length) */
  setFlash(v: number): void
  setThrust(v: number, time: number): void
  setGlow(v: number): void
  dispose(): void
  /** animated models (GLB): advance the mixer */
  update?(dt: number): void
  /** after every layer that poses bones this frame (the mixer, signature hooks): keep the joints inside plausible ranges */
  finish?(): void
  /** anime pose layer: 1 = on, 0 = off (a signature film poses its own bones) */
  setAnime?(k: number): void
  /** dash / launch / jump flight: the deeper lean is allowed */
  setDash?(on: boolean): void
  /** a Strike film's wind-up (w) and hero pose (h), each 0..1, shaped by what the Strike is */
  /** after a film's own bone hook: blend the hero shape's arms back on top */
  heroOver?(k: number): void
  setHero?(shape: 'thrust' | 'beam' | 'volley' | 'blades' | 'smash', w: number, h: number): void
  /** 0..1 while the weapon sweeps fast: the unit draws a smear ribbon behind the muzzle */
  readonly smear?: number
  /** locomotion: true while the machine is travelling (fly clip), false when holding (idle clip) */
  /** length in seconds of a one-shot clip (the wind-up is scrubbed through part of it) */
  clipDuration?(clip: 'shoot' | 'melee' | 'guard'): number
  setLocomotion?(moving: boolean): void
  /** one-shot clips that return to the base loop; 'destroyed' stays */
  play?(clip: 'shoot' | 'melee' | 'hit' | 'jump' | 'guard' | 'destroyed' | 'land' | 'launch'): void
}

export interface ModelProvider {
  /** true when this provider has a dedicated model for the chassis (else the fallback is used) */
  has(chassis: string): boolean
  /** `seed` (the unit id) gives two units of one chassis a slightly different paint step */
  /** load these chassis now (a deck's worth) and resolve when done; absent = the provider is eager */
  ensure?(chassis: string[]): Promise<void>
  /** a load for this chassis is in flight (the box stand-in is showing) */
  isLoading?(chassis: string): boolean
  /** called when a chassis finishes loading, so units wearing the stand-in can swap */
  onLoaded?(cb: (chassis: string) => void): void
  create(chassis: string, faction: Faction, cls: RigClass, seed?: string): RigModel
}
