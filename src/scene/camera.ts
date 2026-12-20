import * as THREE from 'three'
import type { CameraPreset } from './types'
import { BASTION_SCALE, BASTION_X, CARRIER_HALF_X, CARRIER_YS, clamp, damp, LANE_W, LANE_Z, lerp, wx } from './util'

/** The points the default camera must keep on screen: both Carriers, all four Bastions and both launch rails. */
function keyPoints(): THREE.Vector3[] {
  const pts: THREE.Vector3[] = []
  const box = (cx: number, cz: number, hx: number, hz: number, h: number) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, h]) pts.push(new THREE.Vector3(cx + sx * hx, y, cz + sz * hz))
  }
  const half = LANE_Z + LANE_W / 2
  box(wx(0) - CARRIER_HALF_X * 0.7, 0, CARRIER_HALF_X * 0.7, half, 14 * CARRIER_YS) // Carrier A
  box(wx(100) + CARRIER_HALF_X * 0.7, 0, CARRIER_HALF_X * 0.7, half, 14 * CARRIER_YS) // Carrier B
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

/** limits of the player's free camera: how close and how far, how low and how steep, and how far off the field it can wander */
export const FREE = { minDist: 14, maxDist: 360, minPitch: 0.1, maxPitch: 1.45, maxX: 135, maxZ: 95, maxY: 30, trackDist: 62, fov: 40 }

/** true for the presets the player drives (pan, turn, zoom) */
export const isPlayerCam = (p: CameraPreset): boolean => p === 'free' || p === 'track'

/** Smoothed camera presets. Cut-in cameras are layered on top by the runtime via `cut`. */
export class CameraRig {
  preset: CameraPreset = 'overview'
  readonly pos = new THREE.Vector3(-58, 38, 74)
  readonly target = new THREE.Vector3(-2, 1, 0)
  fov = 40
  /** 'unit' preset: which way the machine faces (the camera sits in front of it, three-quarter) */
  unitDir = 1
  unitSide = 1
  /** 'free' and 'track': the camera orbits `orbit` (track: the runtime moves it onto the machine) at yaw / pitch / dist */
  readonly orbit = new THREE.Vector3(0, 1, 0)
  yaw = -0.26; pitch = 0.87; dist = 150; freeFov = FREE.fov
  /** 0 right after a change of preset, rising to 1: a player camera glides there first, then follows input closely */
  private ease = 1
  /** cut-in layer */
  readonly cutPos = new THREE.Vector3(); readonly cutTarget = new THREE.Vector3(); cutFov = 34; cutW = 0
  private dp = new THREE.Vector3(); private dt = new THREE.Vector3(); private dfov = 40
  private first = true
  private fit: Framing = fitOverview(16 / 9)
  private aspect = 16 / 9

  setAspect(a: number): void {
    if (Math.abs(a - this.aspect) < 1e-3) return
    this.aspect = a; this.fit = fitOverview(a); if (!isPlayerCam(this.preset)) this.first = true
  }
  get overviewFit(): Framing { return this.fit }

  /** change preset; a glide carries the camera from where it is */
  setPreset(p: CameraPreset): void { if (p !== this.preset) { this.preset = p; this.ease = 0 } }

  /** skip the glide (the camera is already where the new preset puts it) */
  snapEase(): void { this.ease = 1 }
  /** Hand the current shot to the player: the orbit is read off where the camera is now, so nothing jumps. */
  beginFree(): void {
    if (isPlayerCam(this.preset)) return
    const d = _d.subVectors(this.pos, this.target)
    this.dist = clamp(d.length(), FREE.minDist, FREE.maxDist)
    this.yaw = Math.atan2(d.x, d.z)
    this.pitch = clamp(Math.asin(clamp(d.y / Math.max(1e-6, d.length()), -1, 1)), FREE.minPitch, FREE.maxPitch)
    this.orbit.copy(this.target); this.clampOrbit()
    this.freeFov = this.fov
    this.preset = 'free'; this.ease = 1
  }
  /** Drag the field: `dx`, `dy` in pixels of a view `h` pixels tall. The point under the pointer stays (about) under it. */
  pan(dx: number, dy: number, h: number): void {
    const k = (2 * this.dist * Math.tan((this.fov * Math.PI) / 360)) / Math.max(1, h)
    const fy = k / Math.max(0.35, Math.sin(this.pitch))
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw)
    // screen right is (cos yaw, 0, -sin yaw) on the deck; screen up (into the picture) is (-sin yaw, 0, -cos yaw)
    this.orbit.x += -cy * dx * k - sy * dy * fy
    this.orbit.z += sy * dx * k - cy * dy * fy
    this.clampOrbit()
  }
  /** Turn around the orbit point: `dx`, `dy` in pixels. */
  rotate(dx: number, dy: number): void {
    this.yaw -= dx * 0.0065
    this.pitch = clamp(this.pitch + dy * 0.0045, FREE.minPitch, FREE.maxPitch)
  }
  /** Zoom: `f` < 1 moves in, > 1 out. */
  zoom(f: number): void { this.dist = clamp(this.dist * f, FREE.minDist, FREE.maxDist) }
  private clampOrbit(): void {
    const o = this.orbit
    o.set(clamp(o.x, -FREE.maxX, FREE.maxX), clamp(o.y, 0, FREE.maxY), clamp(o.z, -FREE.maxZ, FREE.maxZ))
  }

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
      case 'carrierA': // from above and behind side A's Carrier, down both lanes toward the enemy
        this.dp.set(wx(0) - CARRIER_HALF_X * 2.6 + dr(1.2, 0.07), 46 + dr(0.6, 0.09), 14 + dr(1.2, 0.05)); this.dt.set(wx(38), 0, 2); this.dfov = 50; break
      case 'carrierB': // side B's Carrier and both its Bastions, three-quarter from side A's half
        this.dp.set(wx(56) + dr(1.5, 0.07), 52 + dr(0.8, 0.09), 92 + dr(1.5, 0.05)); this.dt.set(wx(90), 4, 0); this.dfov = 40; break
      case 'horizon': // low and wide, looking across the field at the sky: the showcase for the environments
        this.dp.set(-62 + dr(3, 0.07), 12 + dr(0.8, 0.09), 72 + dr(2, 0.05)); this.dt.set(18 + dr(2, 0.04), 26, -80); this.dfov = 54; break
      case 'unit':
        this.dp.set(focus.x + this.unitDir * 20 + dr(1.2, 0.2), 19 + dr(0.5, 0.17), focus.z + 44 * this.unitSide + dr(1, 0.13)); this.dt.set(focus.x + this.unitDir * 0.5, 6.2, focus.z); this.dfov = 30; break
      case 'follow':
        this.dp.set(focus.x - 44 + dr(2, 0.17), 38 + dr(0.8, 0.2), focus.z + 70 + dr(1.5, 0.12)); this.dt.set(focus.x + 3, 3.2, focus.z); this.dfov = 36; break
      case 'free': case 'track': {
        const cp = Math.cos(this.pitch)
        this.dt.copy(this.orbit)
        this.dp.set(this.orbit.x + Math.sin(this.yaw) * cp * this.dist, this.orbit.y + Math.sin(this.pitch) * this.dist, this.orbit.z + Math.cos(this.yaw) * cp * this.dist)
        this.dfov = this.freeFov; break
      }
    }
    if (this.first) { this.pos.copy(this.dp); this.target.copy(this.dt); this.fov = this.dfov; this.first = false }
  }
  step(dt: number): void {
    this.ease = Math.min(1, this.ease + dt * 1.4)
    // the player's camera answers input at once; a new preset (and the glide into a player camera) eases in
    const r = isPlayerCam(this.preset) ? lerp(2.6, 16, this.ease * this.ease) : 2.3
    const rt = isPlayerCam(this.preset) ? r : r * 1.3
    this.pos.set(damp(this.pos.x, this.dp.x, r, dt), damp(this.pos.y, this.dp.y, r, dt), damp(this.pos.z, this.dp.z, r, dt))
    this.target.set(damp(this.target.x, this.dt.x, rt, dt), damp(this.target.y, this.dt.y, r, dt), damp(this.target.z, this.dt.z, rt, dt))
    this.fov = damp(this.fov, this.dfov, r, dt)
  }
  snap(): void { this.pos.copy(this.dp); this.target.copy(this.dt); this.fov = this.dfov }
}
const _d = new THREE.Vector3()
