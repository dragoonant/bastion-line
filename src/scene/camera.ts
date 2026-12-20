import * as THREE from 'three'
import type { CameraPreset } from './types'
import { BASTION_SCALE, BASTION_X, damp, LANE_W, LANE_Z, wx } from './util'

/** The points the default camera must keep on screen: both Carriers, all four Bastions and both launch rails. */
function keyPoints(): THREE.Vector3[] {
  const pts: THREE.Vector3[] = []
  const box = (cx: number, cz: number, hx: number, hz: number, h: number) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, h]) pts.push(new THREE.Vector3(cx + sx * hx, y, cz + sz * hz))
  }
  const half = LANE_Z + LANE_W / 2
  // the Carrier models are up to 43 deep and 36 high, placed with their front edge on the field line: keep the front 3/4 of the hull and the lower hull in view
  const cx = 21.6, ch = 30
  box(wx(0) - cx, 0, cx * 0.75, half - 4, ch) // Carrier A
  box(wx(100) + cx, 0, cx * 0.75, half - 4, ch) // Carrier B
  for (const bx of [BASTION_X, 100 - BASTION_X]) for (const z of [-LANE_Z, LANE_Z]) box(wx(bx), z, 5.8 * BASTION_SCALE, 5.8 * BASTION_SCALE, 11.5 * BASTION_SCALE) // four Bastions
  for (const x of [0, 100]) for (const z of [-LANE_Z, LANE_Z]) pts.push(new THREE.Vector3(wx(x), 9, z)) // machines at the rail heads
  return pts
}
const KEY = keyPoints()

/** NDC extent of the key points (carriers, bastions, rail heads) for a camera: used by tests and the screenshot tool. */
export function keyExtent(camera: THREE.Camera): { minX: number; maxX: number; minY: number; maxY: number } {
  const v = new THREE.Vector3()
  let minX = 9, maxX = -9, minY = 9, maxY = -9
  for (const p of KEY) { v.copy(p).project(camera); minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x); minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y) }
  return { minX, maxX, minY, maxY }
}

export interface Framing { pos: THREE.Vector3; target: THREE.Vector3; fov: number }

/**
 * Fits the broadcast overview to an aspect ratio: a fixed viewing direction (raised, behind side A's half, so
 * Carrier A sits bottom-left in the foreground) and a pull-back distance chosen so every key point stays inside the frame.
 */
export function fitOverview(aspect: number): Framing {
  const fov = 44
  const dir = new THREE.Vector3(-0.2, 0.62, 0.76).normalize()
  const cam = new THREE.PerspectiveCamera(fov, aspect, 1, 2000)
  const target = new THREE.Vector3(0, 1, 0)
  const limX = 0.98, limYTop = aspect > 2.1 ? 0.93 : 0.8, limYBot = aspect > 2.1 ? 0.93 : 0.8
  const v = new THREE.Vector3()
  let dist = 160
  const extent = (): { x: number; ytop: number; ybot: number; cx: number; cy: number } => {
    cam.position.copy(target).addScaledVector(dir, dist); cam.lookAt(target); cam.updateMatrixWorld(); cam.updateProjectionMatrix()
    let minX = 9, maxX = -9, minY = 9, maxY = -9
    for (const p of KEY) { v.copy(p).project(cam); minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x); minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y) }
    return { x: Math.max(Math.abs(minX), Math.abs(maxX)), ytop: maxY, ybot: -minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 }
  }
  const fitDist = (): void => {
    let lo = 40, hi = 520
    for (let i = 0; i < 28; i++) {
      dist = (lo + hi) / 2
      const e = extent()
      if (e.x <= limX && e.ytop <= limYTop && e.ybot <= limYBot) hi = dist; else lo = dist
    }
    dist = hi
  }
  fitDist()
  for (let iter = 0; iter < 5; iter++) {
    // recentre: slide the target so the key points straddle the usable frame (the top bar and the sky eat the top margin)
    const e = extent()
    const halfH = dist * Math.tan((fov * Math.PI) / 360), halfW = halfH * aspect
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1)
    target.addScaledVector(right, e.cx * halfW * 0.9).addScaledVector(up, (e.cy - (limYTop - limYBot) / 2) * halfH * 0.9)
    fitDist()
  }
  dist *= 1.13 // a little air around the field
  cam.position.copy(target).addScaledVector(dir, dist)
  return { pos: cam.position.clone(), target: target.clone(), fov }
}

/** Smoothed camera presets. Cut-in cameras are layered on top by the runtime via `cut`. */
export class CameraRig {
  preset: CameraPreset = 'overview'
  readonly pos = new THREE.Vector3(-58, 38, 74)
  readonly target = new THREE.Vector3(-2, 1, 0)
  fov = 40
  /** 'unit' preset: which way the machine faces (the camera sits in front of it, three-quarter) */
  unitDir = 1
  unitSide = 1
  /** cut-in layer */
  readonly cutPos = new THREE.Vector3(); readonly cutTarget = new THREE.Vector3(); cutFov = 34; cutW = 0
  private dp = new THREE.Vector3(); private dt = new THREE.Vector3(); private dfov = 40
  private first = true
  private fit: Framing = fitOverview(16 / 9)
  private aspect = 16 / 9

  setAspect(a: number): void {
    if (Math.abs(a - this.aspect) < 1e-3) return
    this.aspect = a; this.fit = fitOverview(a); this.first = true
  }
  get overviewFit(): Framing { return this.fit }

  desired(time: number, focus: THREE.Vector3, laneFocus: [THREE.Vector3, THREE.Vector3]): void {
    const dr = (a: number, s: number) => Math.sin(time * s) * a
    switch (this.preset) {
      case 'overview': {
        const f = this.fit
        this.dp.set(f.pos.x + dr(2.2, 0.071), f.pos.y + dr(1.0, 0.093), f.pos.z + dr(1.6, 0.052))
        this.dt.set(f.target.x + dr(1.4, 0.05), f.target.y, f.target.z + dr(0.6, 0.043)); this.dfov = f.fov; break
      }
      case 'lane0': case 'lane1': {
        const f = laneFocus[this.preset === 'lane0' ? 0 : 1]
        this.dp.set(f.x - 40 + dr(3, 0.11), 50 + dr(1, 0.13), f.z + 74); this.dt.set(f.x + 4, 2, f.z + 2); this.dfov = 40; break
      }
      case 'horizon': // low and wide, looking across the field at the sky: the showcase for the environments
        this.dp.set(-62 + dr(3, 0.07), 12 + dr(0.8, 0.09), 72 + dr(2, 0.05)); this.dt.set(18 + dr(2, 0.04), 26, -80); this.dfov = 54; break
      case 'unit':
        this.dp.set(focus.x + this.unitDir * 20 + dr(1.2, 0.2), 19 + dr(0.5, 0.17), focus.z + 44 * this.unitSide + dr(1, 0.13)); this.dt.set(focus.x + this.unitDir * 0.5, 6.2, focus.z); this.dfov = 30; break
      case 'follow':
        this.dp.set(focus.x - 44 + dr(2, 0.17), 38 + dr(0.8, 0.2), focus.z + 70 + dr(1.5, 0.12)); this.dt.set(focus.x + 3, 3.2, focus.z); this.dfov = 36; break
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
