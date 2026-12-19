import * as THREE from 'three'
import { GLOW_COLORS, PALETTES } from './rigs/createRigModel'
import type { Fx } from './fx'
import type { Faction, Lane, SceneDeployable, Side } from './types'
import { damp, easeOut, hashStr, laneZ, R, US, wx } from './util'

const cyl = (rt: number, rb: number, h: number, s = 8) => new THREE.CylinderGeometry(rt, rb, h, s)
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)

/**
 * A summoned helper (EFF-22): a drone that hovers beside its owner or a turret that stays where it was placed.
 * Procedural stand-in like the machines; lockable, so it has a hull bar and can be downed.
 */
export class DeployView {
  readonly id: string
  readonly owner: string
  readonly side: Side
  readonly kind: 'drone' | 'turret'
  readonly faction: Faction
  /** helpers fire plain bolts */
  readonly cls = 'raider' as const
  lane: Lane
  hullPct = 100
  fieldX = 0
  readonly root = new THREE.Group()
  readonly pos = new THREE.Vector3()
  private head = new THREE.Group()
  private spin: THREE.Object3D[] = []
  private mats: THREE.Material[] = []
  private muzzle = new THREE.Object3D()
  private age = 0
  private phase: number
  private recoil = 0
  private heading: number
  gone = false

  constructor(d: SceneDeployable, faction: Faction) {
    this.id = d.id; this.owner = d.owner; this.side = d.side; this.kind = d.kind; this.lane = d.lane; this.faction = faction
    this.fieldX = d.x; this.hullPct = d.hullPct
    this.phase = (hashStr(d.id) % 628) / 100
    this.heading = this.side === 'A' ? 0 : Math.PI
    const pal = PALETTES[faction]
    const prim = new THREE.MeshStandardMaterial({ color: pal.primary, metalness: 0.4, roughness: 0.5, flatShading: true })
    const dark = new THREE.MeshStandardMaterial({ color: pal.dark, metalness: 0.6, roughness: 0.5, flatShading: true })
    const trim = new THREE.MeshStandardMaterial({ color: pal.trim, metalness: 0.8, roughness: 0.35, flatShading: true })
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(pal.glow).multiplyScalar(3) })
    this.mats.push(prim, dark, trim, glow)
    const add = (p: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
      const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); p.add(o); return o
    }
    const s = US
    if (d.kind === 'turret') {
      // hex pad, post, a swivelling gun head with a twin barrel
      add(this.root, cyl(1.9 * s, 2.3 * s, 0.5 * s, 6), dark, 0, 0.25 * s)
      add(this.root, cyl(1.5 * s, 1.5 * s, 0.14 * s, 6), trim, 0, 0.55 * s)
      add(this.root, cyl(0.7 * s, 0.9 * s, 1.3 * s, 6), prim, 0, 1.2 * s)
      this.head.position.y = 2.2 * s; this.root.add(this.head)
      add(this.head, box(1.5 * s, 0.9 * s, 1.5 * s), prim, 0, 0.1 * s)
      add(this.head, box(1.0 * s, 0.3 * s, 1.1 * s), trim, -0.1 * s, 0.7 * s)
      for (const z of [-0.38, 0.38]) add(this.head, cyl(0.12 * s, 0.14 * s, 2.6 * s, 6), dark, 1.7 * s, 0.1 * s, z * s, 0, 0, Math.PI / 2)
      add(this.head, box(0.18 * s, 0.5 * s, 1.2 * s), glow, 0.78 * s, 0.1 * s)
      this.muzzle.position.set(3.1 * s, 0.1 * s, 0); this.head.add(this.muzzle)
    } else {
      // drone: a faceted core with two spinning rotor discs and a lens
      this.head.position.y = 0; this.root.add(this.head)
      add(this.head, new THREE.OctahedronGeometry(0.95 * s, 0), prim, 0, 0, 0)
      add(this.head, box(0.5 * s, 0.5 * s, 1.5 * s), dark, 0, -0.35 * s)
      add(this.head, new THREE.SphereGeometry(0.28 * s, 10, 8), glow, 0.8 * s, 0, 0)
      for (const z of [-1, 1]) {
        const rot = new THREE.Group(); rot.position.set(0, 0.5 * s, z * 1.2 * s); this.head.add(rot); this.spin.push(rot)
        add(rot, cyl(0.9 * s, 0.9 * s, 0.05 * s, 12), trim, 0, 0, 0)
        add(rot, box(1.8 * s, 0.05 * s, 0.14 * s), glow, 0, 0.04 * s, 0)
      }
      this.muzzle.position.set(1.0 * s, 0, 0); this.head.add(this.muzzle)
    }
    this.root.scale.setScalar(0.001)
    this.snap(d.x)
  }

  attach(parent: THREE.Object3D): void { parent.add(this.root) }
  detach(): void { this.root.removeFromParent() }
  glowColor(): number { return GLOW_COLORS[this.faction] }
  get chest(): THREE.Vector3 { return _c.set(this.pos.x, this.pos.y + (this.kind === 'turret' ? 2.2 : 0) * US, this.pos.z) }
  get top(): THREE.Vector3 { return _t.set(this.pos.x, this.pos.y + (this.kind === 'turret' ? 4.2 : 2.4) * US, this.pos.z) }
  muzzleWorld(out: THREE.Vector3): THREE.Vector3 { this.muzzle.getWorldPosition(out); return out }
  kickAttack(): void { this.recoil = 1 }

  snap(x: number): void {
    this.fieldX = x
    this.pos.set(wx(x), this.kind === 'drone' ? 7.2 * US : 0.05, laneZ(this.lane))
    this.root.position.copy(this.pos)
  }
  applyFrame(d: SceneDeployable): void { this.fieldX = d.x; this.hullPct = d.hullPct; this.lane = d.lane }

  /** aim: world point of the nearest enemy (or null) */
  update(dt: number, time: number, fx: Fx, aim: THREE.Vector3 | null): void {
    this.age += dt
    const k = easeOut(Math.min(1, this.age / 0.55))
    this.root.scale.setScalar(Math.max(0.001, k * (1 + 0.12 * Math.sin(Math.min(1, this.age / 0.55) * Math.PI))))
    this.recoil = Math.max(0, this.recoil - dt * 6)
    const wantX = wx(this.fieldX)
    if (this.kind === 'drone') {
      this.pos.x = damp(this.pos.x, wantX, 6, dt); this.pos.z = damp(this.pos.z, laneZ(this.lane) + Math.sin(time * 0.9 + this.phase) * 1.2, 5, dt)
      this.pos.y = 7.2 * US + Math.sin(time * 2.4 + this.phase) * 0.45
      for (const r of this.spin) r.rotation.y += dt * 38
    } else {
      this.pos.set(wantX, 0.05, laneZ(this.lane))
    }
    this.root.position.copy(this.pos)
    let want = this.side === 'A' ? 0 : Math.PI
    if (aim) want = Math.atan2(-(aim.z - this.pos.z), aim.x - this.pos.x)
    let d = want - this.heading; d = Math.atan2(Math.sin(d), Math.cos(d)); this.heading += d * Math.min(1, dt * 8)
    this.head.rotation.y = this.heading
    if (this.kind === 'drone') {
      this.head.rotation.z = Math.sin(time * 1.7 + this.phase) * 0.08 - this.recoil * 0.2
      if (R.next() < dt * 20 * fx.q.particleScale) { const c = new THREE.Color(this.glowColor()); fx.add.emit({ x: this.pos.x, y: this.pos.y - 0.9 * US, z: this.pos.z, vy: -1.5, life: 0.3, size0: 0.5, size1: 0.1, r0: c.r * 1.5, g0: c.g * 1.5, b0: c.b * 1.5, a0: 0.45 }) }
    }
  }

  dispose(): void {
    this.root.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose() })
    for (const m of this.mats) m.dispose()
  }
}
const _c = new THREE.Vector3(), _t = new THREE.Vector3()
