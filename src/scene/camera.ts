import * as THREE from 'three'
import type { CameraPreset } from './types'
import { damp } from './util'

/** Smoothed camera presets. Cut-in cameras are layered on top by the runtime via `cut`. */
export class CameraRig {
  preset: CameraPreset = 'overview'
  readonly pos = new THREE.Vector3(-58, 38, 74)
  readonly target = new THREE.Vector3(-2, 1, 0)
  fov = 40
  /** cut-in layer */
  readonly cutPos = new THREE.Vector3(); readonly cutTarget = new THREE.Vector3(); cutFov = 34; cutW = 0
  private dp = new THREE.Vector3(); private dt = new THREE.Vector3(); private dfov = 40
  private first = true

  desired(time: number, focus: THREE.Vector3, laneFocus: [THREE.Vector3, THREE.Vector3]): void {
    const dr = (a: number, s: number) => Math.sin(time * s) * a
    switch (this.preset) {
      case 'overview':
        this.dp.set(-66 + dr(7, 0.071), 36 + dr(1.8, 0.093), 66 + dr(3, 0.052)); this.dt.set(-4 + dr(4, 0.05), 1, -1); this.dfov = 48; break
      case 'lane0': case 'lane1': {
        const f = laneFocus[this.preset === 'lane0' ? 0 : 1]
        this.dp.set(f.x - 22 + dr(3, 0.11), 15 + dr(1, 0.13), f.z + 31); this.dt.set(f.x + 4, 2, f.z); this.dfov = 36; break
      }
      case 'follow':
        this.dp.set(focus.x - 20 + dr(2, 0.17), 13.5 + dr(0.8, 0.2), focus.z + 29 + dr(1.5, 0.12)); this.dt.set(focus.x + 3, 2.4, focus.z); this.dfov = 34; break
    }
    if (this.first) { this.pos.copy(this.dp); this.target.copy(this.dt); this.fov = this.dfov; this.first = false }
  }
  step(dt: number): void {
    const r = 2.3
    this.pos.set(damp(this.pos.x, this.dp.x, r, dt), damp(this.pos.y, this.dp.y, r, dt), damp(this.pos.z, this.dp.z, r, dt))
    this.target.set(damp(this.target.x, this.dt.x, r * 1.3, dt), damp(this.target.y, this.dt.y, r, dt), damp(this.target.z, this.dt.z, r * 1.3, dt))
    this.fov = damp(this.fov, this.dfov, r, dt)
  }
  snap(): void { this.pos.copy(this.dp); this.target.copy(this.dt); this.fov = this.dfov }
}
