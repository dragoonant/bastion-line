import * as THREE from 'three'
import type { CameraPreset, Side } from './types'
import { WORLD_PER_UNIT, BASTION_K, BASTION_X, CARRIER_HALF_X, CARRIER_K, clamp, damp, LANE_W, LANE_Z, lerp, US, wx } from './util'

/** The points the default camera must keep on screen: both Carriers, all four Bastions and both launch rails. */
function keyPoints(): THREE.Vector3[] {
  const pts: THREE.Vector3[] = []
  const box = (cx: number, cz: number, hx: number, hz: number, h: number) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, h]) pts.push(new THREE.Vector3(cx + sx * hx, y, cz + sz * hz))
  }
  const half = LANE_Z + LANE_W / 2
  // frame the lanes; the Carriers (up to 43 deep, 36 high) may crop at the screen edge: only their bows (the first 12 units past the field line, catapults and launch sockets) must stay in view
  const bow = 6 * CARRIER_K, bh = 18 * CARRIER_K
  box(wx(0) - bow, 0, bow, half - 6, bh) // Carrier A bow
  box(wx(100) + bow, 0, bow, half - 6, bh) // Carrier B bow
  for (const bx of [BASTION_X, 100 - BASTION_X]) for (const z of [-LANE_Z, LANE_Z]) box(wx(bx), z, 5.8 * BASTION_K, 5.8 * BASTION_K, 11.5 * BASTION_K) // four Bastions
  for (const x of [0, 100]) for (const z of [-LANE_Z, LANE_Z]) pts.push(new THREE.Vector3(wx(x), 7, z)) // machines at the rail heads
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
const CMD_FOV = 40, FIT_PITCH = 66, ZMIN = 0.3, ZFIT = 0.6
const smooth = (t: number): number => t * t * (3 - 2 * t)

/** the default commander framing: the smallest distance at which both Bastion pairs and the bow of the enemy Carrier sit inside the frame (own-side coordinates, side A) */
function commanderFit(aspect: number): { dist: number; x: number } {
  const cam = new THREE.PerspectiveCamera(CMD_FOV, aspect, 1, 6000)
  const pts: THREE.Vector3[] = []
  const box = (cx: number, cz: number, hx: number, hz: number, h: number) => { for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, h]) pts.push(new THREE.Vector3(cx + sx * hx, y, cz + sz * hz)) }
  const half = LANE_Z + LANE_W / 2
  for (const bx of [BASTION_X, 100 - BASTION_X]) for (const z of [-LANE_Z, LANE_Z]) box(wx(bx), z, 5.8 * BASTION_K, 5.8 * BASTION_K, 11.5 * BASTION_K)
  box(wx(100) + 3 * CARRIER_K, 0, 3 * CARRIER_K, half - 8, 10 * CARRIER_K) // the enemy Carrier's bow and catapults
  for (const z of [-half, half]) pts.push(new THREE.Vector3(wx(BASTION_X - 8), 0, z)) // the near lane corners above the hand
  const pitch = (FIT_PITCH * Math.PI) / 180, v = new THREE.Vector3()
  let best = { dist: 400, x: 50 }
  for (let dist = 700; dist > 60; dist *= 0.985) {
    let ok = false, bx = 50
    for (let xt = 30; xt <= 72; xt += 1.5) {
      const fx = wx(xt)
      cam.position.set(fx - Math.cos(pitch) * dist, Math.sin(pitch) * dist, 0); cam.lookAt(fx, 0, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix()
      let ny = 0, nx = 0
      for (const p of pts) { v.copy(p).project(cam); ny = Math.max(ny, Math.abs(v.y)); nx = Math.max(nx, Math.abs(v.x)) }
      if (ny <= 0.93 && nx <= 0.96) { ok = true; bx = xt; break }
    }
    if (!ok) break
    best = { dist, x: bx }
  }
  return best
}
/** the default commander pose: a low, angled camera behind the player's Carrier, own half large, enemy end receding but framed */
interface Pose { dist: number; pitch: number; fov: number; x: number }
const angledCache = new Map<number, Pose>()
function angledFit(aspect: number): Pose {
  const key = Math.round(aspect * 40)
  const hit = angledCache.get(key); if (hit) return hit
  const far: THREE.Vector3[] = [], near: THREE.Vector3[] = []
  const box = (cx: number, cz: number, hx: number, hz: number, h: number) => { for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, h]) far.push(new THREE.Vector3(cx + sx * hx, y, cz + sz * hz)) }
  const half = LANE_Z + LANE_W / 2
  for (const bx of [100 - BASTION_X]) for (const z of [-LANE_Z, LANE_Z]) box(wx(bx), z, 5.8 * BASTION_K, 5.8 * BASTION_K, 11.5 * BASTION_K)
  for (const z of [-LANE_Z, LANE_Z]) box(wx(BASTION_X), z, 5.8 * BASTION_K, 5.8 * BASTION_K, 11.5 * BASTION_K)
  box(wx(100) + 3 * CARRIER_K, 0, 3 * CARRIER_K, half - 8, 10 * CARRIER_K) // the enemy Carrier's bow and catapults
  for (const z of [-half, half]) near.push(new THREE.Vector3(wx(12), 0, z)) // the near lane corners above the hand
  const cam = new THREE.PerspectiveCamera(50, aspect, 1, 6000), v = new THREE.Vector3()
  let best: Pose | null = null, bestScore = -1e9
  for (const fov of [40, 46, 52, 58, 64]) for (let pd = 28; pd <= 46; pd += 3) for (const h of [20, 26, 32, 40, 50, 64, 80, 100, 125, 150]) for (let cx = -200; cx <= -70; cx += 6) {
    const p = (pd * Math.PI) / 180, tx = cx + h / Math.tan(p)
    cam.fov = fov; cam.position.set(cx, h, 0); cam.lookAt(tx, 0, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix()
    let ny = 0, nx = 0, ok = true
    for (const q of far) { v.copy(q).project(cam); if (v.z > 1) { ok = false; break }; ny = Math.max(ny, Math.abs(v.y)); nx = Math.max(nx, Math.abs(v.x)) }
    if (!ok || ny > 0.8 || nx > 0.96) continue
    let cnx = 0, cny = 1
    for (const q of near) { v.copy(q).project(cam); if (v.z > 1) { ok = false; break }; cnx = Math.max(cnx, Math.abs(v.x)); cny = Math.min(cny, v.y) }
    if (!ok || cnx > 0.9 || cny < -0.97) continue
    // wide lanes at the near line, a modest lens, a lower pitch, a camera close to the player's end
    const score = Math.min(cnx, 0.86) * 10 - fov * 0.03 - (pd - 28) * 0.02 - ny * 0.5
    if (score > bestScore) { bestScore = score; best = { dist: h / Math.sin(p), pitch: pd, fov, x: (tx / WORLD_PER_UNIT) + 50 } }
  }
  const r = best ?? { dist: 70, pitch: 32, fov: 58, x: 28 }
  angledCache.set(key, r)
  return r
}
/** world-space box around one lane's machines (x along the field, z across it); the lane shots fit it */
export interface LaneBox { x0: number; x1: number; z0: number; z1: number }
/** an empty lane: Bastion to Bastion */
export const emptyLaneBox = (lane: 0 | 1): LaneBox => {
  const z = lane === 0 ? -LANE_Z : LANE_Z
  return { x0: wx(BASTION_X) - 10, x1: wx(100 - BASTION_X) + 10, z0: z - 13, z1: z + 13 }
}
/** the narrowest a lane shot gets (world units along the field): one machine alone is still seen with its ground around it */
export const LANE_MIN_SPAN = 30 * WORLD_PER_UNIT
/** the fixed shots a player can pick (the commander view is the player's own camera) */
export const FIXED_SHOTS = ['overview', 'lane0', 'lane1', 'carrierOwn', 'carrierEnemy', 'follow'] as const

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

  /** reduced motion: no automatic drift */
  still = false
  /** commander view: the player's Carrier at the bottom of the screen, looking up the field (mirrored for side B). x is the field x under the screen centre, z the world z */
  readonly cmd = { side: 'A' as Side, x: 32, z: 0, zoom: 1, yaw: 0 } // x = distance from the player's own Carrier line in field units; yaw turns the view (0 = straight up the field)
  private cmdGoal = { x: 32, z: 0, zoom: 1, yaw: 0 }
  /** 'lane0' / 'lane1': the box around that lane's machines, kept up to date (and smoothed) by the runtime */
  readonly laneBox: [LaneBox, LaneBox] = [emptyLaneBox(0), emptyLaneBox(1)]
  /** 0 right after a change of preset, rising to 1: the commander view glides in from a fixed shot, then answers input at once */
  private ease = 1
  /** change preset with a glide from where the camera is */
  setPreset(p: CameraPreset): void { if (p !== this.preset) { this.preset = p; this.ease = 0 } }
  private userMoved = false
  private def: Pose = { dist: 70, pitch: 32, fov: 58, x: 28 }
  private whole: Pose = { dist: 300, pitch: FIT_PITCH, fov: CMD_FOV, x: 50 }
  private cmdFov = 58
  /** follow mode: the view centres on one machine and tracks it; `saved` is the player's own view to return to */
  private fol = { on: false, k: 0, saved: null as { x: number; z: number; zoom: number; moved: boolean } | null }
  /** called when the follow ends by itself (the player panned or zoomed) */
  onFollowEnd: (() => void) | null = null
  get following(): boolean { return this.fol.on }
  /** the closest zoom stops here; the farthest a little beyond the default fit */
  private get zmin(): number { return ZMIN }
  private fitZoom(): number { return ZFIT }
  private refit(): void { const w = commanderFit(this.aspect); this.whole = { dist: w.dist, pitch: FIT_PITCH, fov: CMD_FOV, x: w.x }; this.def = angledFit(this.aspect) }
  /** the camera pose at a zoom: the angled default at ZFIT, the whole-field overview at ZMIN, a closer and lower view at 1 */
  private pose(zoom: number): Pose {
    const a = this.def
    if (zoom <= ZFIT) {
      const u = smooth(clamp((ZFIT - zoom) / (ZFIT - ZMIN), 0, 1)), w = this.whole
      return { dist: Math.exp(lerp(Math.log(a.dist), Math.log(w.dist), u)), pitch: lerp(a.pitch, w.pitch, u), fov: lerp(a.fov, w.fov, u), x: lerp(a.x, w.x, u) }
    }
    const u = smooth(clamp((zoom - ZFIT) / (1 - ZFIT), 0, 1))
    return { dist: a.dist * lerp(1, 0.42, u), pitch: lerp(a.pitch, Math.max(20, a.pitch - 9), u), fov: a.fov, x: a.x }
  }
  constructor() { this.refit(); this.resetView(true) }
  /** goal zoom/pan (the camera eases to them); the clamps keep the field in view */
  get zoom(): number { return this.cmdGoal.zoom }
  setView(side: Side): void { if (this.cmd.side !== side) { this.cmd.side = side; this.resetView(true) } }
  resetView(snap = false): void {
    this.fol.on = false; this.fol.saved = null; if (snap) this.fol.k = 0
    const fz = this.fitZoom(); this.userMoved = false
    this.cmdGoal.x = this.def.x; this.cmdGoal.z = 0; this.cmdGoal.zoom = fz; this.cmdGoal.yaw = 0
    if (snap) { this.cmd.x = this.def.x; this.cmd.z = 0; this.cmd.zoom = fz; this.cmd.yaw = 0; this.first = true }
  }
  /** start following (or keep following another machine): the player's current view is remembered once */
  beginFollow(): void {
    if (!this.fol.saved) this.fol.saved = { x: this.cmdGoal.x, z: this.cmdGoal.z, zoom: this.cmdGoal.zoom, moved: this.userMoved }
    this.fol.on = true; this.userMoved = true
  }
  /** the followed machine's place (world x/z); the view centre eases to it */
  followWorld(wxp: number, wzp: number): void {
    if (!this.fol.on) return
    const f = wxp / WORLD_PER_UNIT + 50
    this.cmdGoal.x = this.cmd.side === 'A' ? f : 100 - f; this.cmdGoal.z = wzp
  }
  /** leave follow mode: `restore` returns to exactly the view the player had; otherwise the view stays where it is now */
  endFollow(restore: boolean): void {
    if (!this.fol.on) return
    const sv = this.fol.saved
    this.fol.on = false; this.fol.saved = null
    if (restore && sv) { this.cmdGoal.x = sv.x; this.cmdGoal.z = sv.z; this.cmdGoal.zoom = sv.zoom; this.userMoved = sv.moved }
    else { this.cmdGoal.zoom = sv ? sv.zoom : this.cmdGoal.zoom; this.clampView() }
  }
  private dropFollow(): void { if (this.fol.on) { this.endFollow(false); this.onFollowEnd?.() } }
  /** `atX/atZ`: a world ground point that should stay under the same screen pixel (the view centre slides toward it as the view closes in) */
  zoomBy(f: number, atX?: number, atZ?: number): void {
    this.dropFollow(); this.userMoved = true
    const old = this.cmdGoal.zoom, d0 = this.pose(old).dist
    this.cmdGoal.zoom = clamp(old * f, this.zmin, 1)
    if (atX !== undefined && atZ !== undefined) {
      const k = this.pose(this.cmdGoal.zoom).dist / d0
      const fx = atX / WORLD_PER_UNIT + 50, px = this.cmd.side === 'A' ? fx : 100 - fx
      this.cmdGoal.x = px + (this.cmdGoal.x - px) * k; this.cmdGoal.z = atZ + (this.cmdGoal.z - atZ) * k
    }
    this.clampView()
  }
  setZoom(z: number): void { this.dropFollow(); this.userMoved = true; this.cmdGoal.zoom = clamp(z, this.zmin, 1); this.clampView() }
  /** move the view centre: dRight to the screen's right, dForward into the screen, in world units (the view may be turned) */
  panWorld(dRight: number, dForward: number): void {
    this.dropFollow(); this.userMoved = true
    const d = this.cmd.side === 'A' ? 1 : -1, cy = Math.cos(this.cmd.yaw), sy = Math.sin(this.cmd.yaw)
    // forward on the deck is d*(cos yaw, sin yaw), screen right d*(-sin yaw, cos yaw); cmd.x runs from the player's own Carrier line
    const dx = d * (cy * dForward - sy * dRight), dz = d * (sy * dForward + cy * dRight)
    this.cmdGoal.x += (d * dx) / WORLD_PER_UNIT
    this.cmdGoal.z += dz
    this.clampView()
  }
  /** turn the view around its centre (radians; positive turns the view to the left). Keeps a follow going. */
  turnBy(a: number): void { this.userMoved = true; this.cmdGoal.yaw = Math.atan2(Math.sin(this.cmdGoal.yaw + a), Math.cos(this.cmdGoal.yaw + a)); this.cmd.yaw = this.cmdGoal.yaw - Math.atan2(Math.sin(this.cmdGoal.yaw - this.cmd.yaw), Math.cos(this.cmdGoal.yaw - this.cmd.yaw)) }
  /** jump the view centre to a field x / world z */
  panTo(fieldX: number, z: number): void { this.dropFollow(); this.userMoved = true; this.cmdGoal.x = this.cmd.side === 'A' ? fieldX : 100 - fieldX; this.cmdGoal.z = z; this.clampView() }
  private clampView(): void {
    const g = this.cmdGoal, zk = clamp((g.zoom - ZFIT) / (1 - ZFIT), 0, 1), fx = this.pose(Math.min(g.zoom, ZFIT)).x
    g.x = clamp(g.x, lerp(fx - 8, 4, zk), lerp(fx + 8, 96, zk))
    const zr = lerp(0, LANE_Z + LANE_W / 2 - 18, Math.sqrt(zk)); g.z = clamp(g.z, -zr, zr)
  }
  /** world distance from the camera to the view centre at the current zoom */
  viewDist(zoom = this.cmd.zoom): number {
    return this.pose(zoom).dist
  }
  private commander(pos: THREE.Vector3, target: THREE.Vector3): void {
    const c = this.cmd, g = this.cmdGoal
    // eased view state: pan and zoom glide, the camera itself follows without extra lag
    const fk = this.fol.on || this.fol.k > 0.02
    const k = this.still ? 1 : 1 - Math.exp(-(fk ? 9 : 14) * this.lastDt)
    c.x += (g.x - c.x) * k; c.z += (g.z - c.z) * k; c.zoom += (g.zoom - c.zoom) * k; c.yaw += (g.yaw - c.yaw) * k
    this.fol.k = this.still ? (this.fol.on ? 1 : 0) : this.fol.k + ((this.fol.on ? 1 : 0) - this.fol.k) * (1 - Math.exp(-5 * this.lastDt))
    if (!this.fol.on && this.fol.k < 0.001) this.fol.k = 0
    const d = c.side === 'A' ? 1 : -1
    const ps = this.pose(c.zoom)
    if (this.fol.k > 0) {
      // the machine is the subject: close in at the angled pitch until it fills about a third of the field area's height
      const fk = smooth(this.fol.k), a = this.def, fp = { dist: 7.3 / (0.16 * 2 * Math.tan((a.fov * Math.PI) / 360)), pitch: a.pitch, fov: a.fov }
      ps.dist = Math.exp(lerp(Math.log(ps.dist), Math.log(fp.dist), fk)); ps.pitch = lerp(ps.pitch, fp.pitch, fk); ps.fov = lerp(ps.fov, fp.fov, fk)
    }
    this.cmdFov = ps.fov
    const pitch = (ps.pitch * Math.PI) / 180, dist = ps.dist
    const fx = wx(d > 0 ? c.x : 100 - c.x)
    const ty = 3.5 * smooth(this.fol.k)
    target.set(fx, ty, c.z)
    const hz = Math.cos(pitch) * dist
    pos.set(fx - d * Math.cos(c.yaw) * hz, ty + Math.sin(pitch) * dist, c.z - d * Math.sin(c.yaw) * hz)
  }
  private lastDt = 0.016
  setAspect(a: number): void {
    if (Math.abs(a - this.aspect) < 1e-3) return
    this.aspect = a; this.fit = fitOverview(a); this.first = true
    this.refit(); if (!this.userMoved) this.resetView(true)
  }
  get overviewFit(): Framing { return this.fit }

  desired(time: number, focus: THREE.Vector3, laneFocus: [THREE.Vector3, THREE.Vector3]): void {
    const dr = (a: number, s: number) => (this.still ? 0 : Math.sin(time * s) * a)
    switch (this.preset) {
      case 'overview': {
        const f = this.fit
        this.dp.set(f.pos.x + dr(2.2, 0.071), f.pos.y + dr(1.0, 0.093), f.pos.z + dr(1.6, 0.052))
        this.dt.set(f.target.x + dr(1.4, 0.05), f.target.y, f.target.z + dr(0.6, 0.043)); this.dfov = f.fov; break
      }
      case 'commander': { this.commander(this.dp, this.dt); this.dfov = this.cmdFov; break }
      case 'lane0': case 'lane1': {
        // fit the box around the lane's machines, three-quarter from the near flank of the player's side, steeper for the far lane
        // so the near one does not cover it; a long lens from well up keeps the machines at both ends about the same size
        const lane = this.preset === 'lane0' ? 0 : 1, d = this.cmd.side === 'A' ? 1 : -1
        const far = d > 0 ? lane === 0 : lane === 1
        const b = this.laneBox[lane], fov = 28
        const span = Math.max(LANE_MIN_SPAN, b.x1 - b.x0 + 14 * US), depth = Math.max(26, b.z1 - b.z0 + 8 * US)
        const pitch = far ? 0.95 : 0.82, yaw = -0.2
        const th = Math.tan((fov * Math.PI) / 360), tw = th * this.aspect
        // across: the span (a little foreshortened by the yaw) fills about 0.82 of the width; up: the depth, foreshortened by the pitch, plus a machine's height
        const dist = Math.max((span * Math.cos(yaw) * 0.5) / (tw * 0.76), ((depth * Math.sin(pitch) + 6 * US) * 0.5) / (th * 0.8))
        const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, cp = Math.cos(pitch)
        this.dt.set(cx + dr(1, 0.09), 1.5 * US, cz)
        this.dp.set(cx + d * Math.sin(yaw) * cp * dist + dr(1.6, 0.11), this.dt.y + Math.sin(pitch) * dist + dr(0.6, 0.13), cz + d * Math.cos(yaw) * cp * dist)
        this.dfov = fov; break
      }
      case 'carrierOwn': case 'carrierEnemy': { // the player's Carrier from above and behind, down both lanes; or the enemy Carrier and its Bastions, three-quarter
        const d = this.cmd.side === 'A' ? 1 : -1, k = WORLD_PER_UNIT / 1.2
        if (this.preset === 'carrierOwn') { this.dp.set(wx(0) - CARRIER_HALF_X * 2.2 + dr(2, 0.07), 70 + dr(1, 0.09), 22 + dr(2, 0.05)); this.dt.set(wx(36), 0, 3); this.dfov = 50 }
        else { this.dp.set(wx(54) + dr(2.5, 0.07), 52 * k + dr(1.3, 0.09), 92 * k + dr(2.5, 0.05)); this.dt.set(wx(90), 4 * k, 0); this.dfov = 40 }
        if (d < 0) { this.dp.set(-this.dp.x, this.dp.y, -this.dp.z); this.dt.set(-this.dt.x, this.dt.y, -this.dt.z) } // side B: the whole shot turned round
        break
      }
      case 'horizon': // low and wide, looking across the field at the sky: the showcase for the environments
        this.dp.set(-105 + dr(5, 0.07), 20 + dr(1.3, 0.09), 120 + dr(3, 0.05)); this.dt.set(30 + dr(3, 0.04), 44, -130); this.dfov = 54; break
      case 'unit':
        this.dp.set(focus.x + this.unitDir * 16 + dr(1, 0.2), 15 + dr(0.4, 0.17), focus.z + 35 * this.unitSide + dr(0.8, 0.13)); this.dt.set(focus.x + this.unitDir * 0.4, 4.9, focus.z); this.dfov = 30; break
      case 'follow':
        this.dp.set(focus.x - 72 + dr(3, 0.17), 62 + dr(1.3, 0.2), focus.z + 112 + dr(2.4, 0.12)); this.dt.set(focus.x + 5, 4, focus.z); this.dfov = 36; break
    }
    if (this.first) { this.pos.copy(this.dp); this.target.copy(this.dt); this.fov = this.dfov; this.first = false }
  }
  step(dt: number): void {
    this.lastDt = dt
    this.ease = Math.min(1, this.ease + dt * 1.4)
    // the commander view answers input at once, but glides in (and out) when the player picks another shot
    const r = this.preset === 'commander' ? lerp(2.6, 18, this.ease * this.ease) : 2.3
    this.pos.set(damp(this.pos.x, this.dp.x, r, dt), damp(this.pos.y, this.dp.y, r, dt), damp(this.pos.z, this.dp.z, r, dt))
    this.target.set(damp(this.target.x, this.dt.x, r * 1.3, dt), damp(this.target.y, this.dt.y, r, dt), damp(this.target.z, this.dt.z, r * 1.3, dt))
    this.fov = damp(this.fov, this.dfov, r, dt)
  }
  snap(): void { this.pos.copy(this.dp); this.target.copy(this.dt); this.fov = this.dfov }
}
