import type * as THREE from 'three'
import type { Faction, RigClass } from '../types'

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
  /** world-space anchors for exhaust particles */
  nozzles: THREE.Object3D[]
  /** 0..1 hit flash, 0..1 thrust (flame length) */
  setFlash(v: number): void
  setThrust(v: number, time: number): void
  setGlow(v: number): void
  dispose(): void
}

export interface ModelProvider {
  /** true when this provider has a dedicated model for the chassis (else the fallback is used) */
  has(chassis: string): boolean
  create(chassis: string, faction: Faction, cls: RigClass): RigModel
}
