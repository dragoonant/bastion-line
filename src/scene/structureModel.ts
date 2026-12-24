import * as THREE from 'three'
import type { Faction } from './types'
import type { StructureAsset } from './rigs/structureProvider'
import type { Fx } from './fx'
import { clamp, R } from './util'

/**
 * One placed instance of a structure GLB (see rigs/structureProvider.ts for the file conventions).
 * Lives under the StructureView's `body` group, which carries the half turn for side B, so everything here is in the model's own
 * frame: +X toward the field, +Y up, origin at the footprint centre. `scale` is the model-to-world factor of the parent chain
 * (Bastions sit inside a group scaled by BASTION_SCALE, so the model is scaled back to 1:1).
 */
interface Chunk {
  o: THREE.Object3D; home: THREE.Vector3; homeQ: THREE.Quaternion; half: number
  v: THREE.Vector3; w: THREE.Vector3; bounces: number; landed: number; turret: boolean; fireK: number
}
interface Flame { cone: THREE.Mesh; core: THREE.Mesh; sizeK: number; ph: number; main: boolean }
interface Gun { o: THREE.Object3D; rest: number; muzzles: THREE.Object3D[]; yaw: number; pitch: number; role: string; pivot: THREE.Vector3; shot: number }

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler()
let flameGeo: THREE.BufferGeometry | null = null
const flameGeometry = (): THREE.BufferGeometry => {
  if (!flameGeo) { flameGeo = new THREE.ConeGeometry(1, 1, 10, 1, true); flameGeo.translate(0, -0.5, 0) } // apex up at the socket, opening downward
  return flameGeo
}

export class StructureModel {
  readonly root = new THREE.Group()
  readonly asset: StructureAsset
  private readonly inst: THREE.Object3D
  private readonly node = new Map<string, THREE.Object3D>()
  private mats: THREE.MeshStandardMaterial[] = []
  private chunks: Chunk[] = []
  readonly guns: Gun[] = []
  private gear: THREE.Object3D | null = null
  private flames: Flame[] = []
  private flameMats: THREE.MeshBasicMaterial[] = []
  private damaged = false
  private orbital = false
  scattered = false
  readonly scale: number
  readonly faction: Faction
  readonly depth: number; readonly halfZ: number; readonly top: number; readonly bottom: number

  /** world units per model unit (the art is drawn this much bigger than 1:1) */
  readonly wk: number

  constructor(asset: StructureAsset, scale: number, glow: number, wk = 1) {
    this.asset = asset; this.scale = scale; this.wk = wk; this.faction = asset.entry.faction
    this.inst = asset.scene.clone(true)
    this.root.add(this.inst)
    this.root.scale.setScalar(wk / scale)
    const b = asset.entry.bounds
    this.depth = b.max[0]! - b.min[0]!; this.halfZ = Math.max(Math.abs(b.min[2]!), Math.abs(b.max[2]!)); this.top = b.max[1]!; this.bottom = b.min[1]!
    // one material clone per instance: flash and the damaged-map swap must not leak to the other structures that share the GLB
    const own = new Map<THREE.Material, THREE.MeshStandardMaterial>()
    this.inst.traverse((o) => {
      this.node.set(o.name, o)
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      const src = m.material as THREE.MeshStandardMaterial
      let c = own.get(src)
      if (!c) { c = src.clone(); c.side = THREE.DoubleSide; c.envMapIntensity = 0.9; own.set(src, c); this.mats.push(c) }
      m.material = c
    })
    const e = asset.entry
    this.gear = e.gear ? this.node.get(e.gear.node) ?? null : null
    for (const p of e.pieces) { const o = this.node.get(p.node); if (o) this.chunks.push({ o, home: o.position.clone(), homeQ: o.quaternion.clone(), half: Math.max(...p.size) * 0.5, v: new THREE.Vector3(), w: new THREE.Vector3(), bounces: 0, landed: -1, turret: false, fireK: R.next() }) }
    for (const t of e.turrets) {
      const o = this.node.get(t.node); if (!o) continue
      this.guns.push({ o, rest: THREE.MathUtils.degToRad(t.restYawDeg), muzzles: t.muzzles.map((n) => this.node.get(n)).filter((x): x is THREE.Object3D => !!x), yaw: THREE.MathUtils.degToRad(t.restYawDeg), pitch: 0, role: t.role, pivot: new THREE.Vector3(...(t.pivot as [number, number, number])), shot: 0 })
      this.chunks.push({ o, home: o.position.clone(), homeQ: o.quaternion.clone(), half: 1.3, v: new THREE.Vector3(), w: new THREE.Vector3(), bounces: 0, landed: -1, turret: true, fireK: R.next() })
    }
    this.buildFlames(glow)
    this.setOrbital(false)
  }

  private buildFlames(glow: number): void {
    const col = new THREE.Color(glow)
    for (const [name, o] of this.node) {
      const th = name.startsWith('thruster_'), nz = name.startsWith('nozzle_')
      if (!th && !nz) continue
      const size = this.asset.entry.kind === 'carrier' ? 1 : 0.5
      const mk = (mult: number, op: number) => {
        const m = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(mult), transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
        this.flameMats.push(m); return m
      }
      const cone = new THREE.Mesh(flameGeometry(), mk(1.5, 0.5)), core = new THREE.Mesh(flameGeometry(), mk(2.4, 0.8))
      for (const m of [cone, core]) { m.renderOrder = 18; m.frustumCulled = false; m.visible = false; o.add(m) }
      if (nz) { cone.rotation.z = -Math.PI / 2; core.rotation.z = -Math.PI / 2 } // main engines burn toward -X (cone axis turned from -Y to -X)
      this.flames.push({ cone, core, sizeK: size * (nz ? 1.5 : 1), ph: R.next() * 6, main: nz })
    }
  }

  setGlow(hex: number): void {
    for (let i = 0; i < this.flameMats.length; i++) this.flameMats[i]!.color.setHex(hex).multiplyScalar(i % 2 === 0 ? 1.5 : 2.4)
  }

  /** orbital maps: no ground contact, so the gear (tracks, leg cradle) goes and the thrusters light; the hull drops to just above the deck */
  setOrbital(orbital: boolean): void {
    this.orbital = orbital
    const hasGear = !!this.gear
    if (this.gear) this.gear.visible = !orbital
    const under = this.asset.entry.hullUnderside
    // with the gear hidden the League hull would hang 6.9 up: bring its underside to about 3 above the deck plates
    this.inst.position.y = hasGear && orbital && under !== undefined ? -Math.max(0, under - 3) : 0
  }
  /** thrusters burn when the structure hovers (orbital maps, and the Concord hulls always) */
  private get hovering(): boolean { return this.orbital || !this.gear }

  setDamaged(on: boolean): void {
    if (on === this.damaged) return
    this.damaged = on
    const tex = on ? this.asset.damaged : null
    for (const m of this.mats) {
      if (on && tex) { if (!m.userData.cleanMap) m.userData.cleanMap = m.map; m.map = tex } else if (m.userData.cleanMap) m.map = m.userData.cleanMap as THREE.Texture
      m.needsUpdate = true
    }
  }
  setFlash(f: number): void {
    for (const m of this.mats) { m.emissive.setRGB(f * 0.9, f * 0.7, f * 0.5); m.emissiveIntensity = f > 0.01 ? 1.2 : 0 }
  }
  /** local point (model frame) of the hull: fx, fz in -1..1 across the footprint, fy 0..1 from underside to top */
  hullLocal(fx: number, fy: number, fz: number, out: THREE.Vector3): THREE.Vector3 {
    const b = this.asset.entry.bounds
    return out.set(fx * b.max[0]!, b.min[1]! + fy * (b.max[1]! - b.min[1]!) + this.inst.position.y, fz * this.halfZ)
  }
  socketWorld(name: string, out: THREE.Vector3): THREE.Vector3 | null {
    const o = this.node.get(name); if (!o) return null
    o.updateWorldMatrix(true, false); return o.getWorldPosition(out)
  }
  has(name: string): boolean { return this.node.has(name) }

  // ---- turrets ----------------------------------------------------------------
  /** turn the guns toward a world point; `bodyYaw` is the half turn of the parent. Returns nothing. */
  aim(target: THREE.Vector3 | null, bodyYaw: number, dt: number, enabled: boolean): void {
    for (const g of this.guns) {
      let want = g.rest
      if (target && enabled) {
        g.o.getWorldPosition(_w)
        want = Math.atan2(-(target.z - _w.z), target.x - _w.x) - bodyYaw
      }
      let d = want - g.yaw; d = Math.atan2(Math.sin(d), Math.cos(d))
      g.yaw += d * clamp(dt * (target && enabled ? 9 : 2.5), 0, 1)
      // elevation: the whole mount tips up or down toward the target (kept small: the housing tips with the barrels)
      let wantP = 0
      if (target && enabled) {
        const hd = Math.hypot(target.x - _w.x, target.z - _w.z)
        wantP = clamp(Math.atan2(target.y - _w.y, Math.max(1, hd)) * 0.75, -0.3, 0.55)
      }
      g.pitch += (wantP - g.pitch) * clamp(dt * 6, 0, 1)
      // pitch about the horizontal axis across the mount's rest direction, then the yaw turn
      _q.setFromAxisAngle(_v.set(Math.sin(g.rest), 0, Math.cos(g.rest)), g.pitch)
      g.o.quaternion.setFromAxisAngle(_w.set(0, 1, 0), g.yaw - g.rest).multiply(_q)
    }
  }
  /** world position of the next muzzle of gun i (twin barrels alternate) */
  muzzle(i: number, out: THREE.Vector3): THREE.Vector3 {
    const g = this.guns[i % this.guns.length]!
    const m = g.muzzles.length ? g.muzzles[g.shot++ % g.muzzles.length]! : g.o
    m.updateWorldMatrix(true, false); return m.getWorldPosition(out)
  }

  // ---- thruster glow ----------------------------------------------------------
  updateFlames(time: number, speed: number, alive: boolean): void {
    const hov = this.hovering && alive
    for (const f of this.flames) {
      const on = alive && (f.main || hov)
      f.cone.visible = f.core.visible = on
      if (!on) continue
      const fl = 0.85 + 0.15 * Math.sin(time * 31 + f.ph) + 0.08 * Math.sin(time * 57 + f.ph * 2.3)
      const len = (f.main ? 7 : 3.6) * f.sizeK * fl * (1 + speed * 0.3), rad = (f.main ? 1.5 : 1.15) * f.sizeK * (0.92 + 0.08 * fl)
      f.cone.scale.set(rad, len, rad); f.core.scale.set(rad * 0.5, len * 0.55, rad * 0.5)
    }
  }

  // ---- destruction -----------------------------------------------------------
  /** throw the hull chunks and turrets apart; `spread` is the outward speed in world units per second */
  scatter(spread: number, up: number, spin: number): void {
    this.scattered = true
    this.charInsides()
    const k = 1 / this.wk
    for (const c of this.chunks) {
      const hp = _v.copy(c.home)
      const out = Math.hypot(hp.x, hp.z) || 1
      const sp = (c.turret ? 1.5 : 1) * spread * (0.55 + R.next() * 0.7)
      c.v.set((hp.x / out) * sp + R.sym(spread * 0.25), (up + R.next() * up * 0.7) * (c.turret ? 1.4 : 1), (hp.z / out) * sp + R.sym(spread * 0.25)).multiplyScalar(k)
      c.w.set(R.sym(spin), R.sym(spin * 0.5), R.sym(spin)); c.bounces = 0; c.landed = -1
    }
  }
  /** the hull chunks are open shells: draw their outside faces only and line the inside with charred metal, so a landed chunk never shows its textured back */
  private charred: { m: THREE.Mesh; orig: THREE.Material | THREE.Material[]; cap: THREE.Mesh }[] = []
  private charMat: THREE.MeshStandardMaterial | null = null
  private frontOf = new Map<THREE.Material, THREE.Material>()
  private charInsides(): void {
    if (this.charred.length) return
    if (!this.charMat) this.charMat = new THREE.MeshStandardMaterial({ color: 0x15100c, roughness: 1, metalness: 0.2, emissive: 0x3a1204, emissiveIntensity: 0.55, side: THREE.BackSide })
    for (const c of this.chunks) {
      if (c.turret) continue
      c.o.traverse((o) => {
        const m = o as THREE.Mesh
        if (!m.isMesh || m.userData.charCap) return
        const front = (mt: THREE.Material): THREE.Material => { let f = this.frontOf.get(mt); if (!f) { f = mt.clone(); f.side = THREE.FrontSide; this.frontOf.set(mt, f) } return f }
        const orig = m.material
        m.material = Array.isArray(orig) ? orig.map(front) : front(orig)
        const cap = new THREE.Mesh(m.geometry, this.charMat!)
        cap.userData.charCap = true; cap.renderOrder = m.renderOrder
        m.add(cap)
        this.charred.push({ m, orig, cap })
      })
    }
  }
  private unchar(): void {
    for (const r of this.charred) { r.m.material = r.orig; r.m.remove(r.cap) }
    this.charred.length = 0
  }
  /** integrate the flying chunks; calls land(worldPos, size) on first ground contact. Chunks and rubble burn and smoke. */
  stepChunks(dt: number, time: number, fx: Fx, land: (p: THREE.Vector3, size: number) => void, g: number, ground = true): void {
    const k = 1 / this.wk
    const floor0 = -this.root.position.y * k
    for (const c of this.chunks) {
      if (c.landed < 0) {
        c.v.y -= g * k * dt
        c.o.position.addScaledVector(c.v, dt)
        _e.set(c.w.x * dt, c.w.y * dt, c.w.z * dt); _q.setFromEuler(_e); c.o.quaternion.premultiply(_q)
        const fl = floor0 + c.half * (c.turret ? 0.6 : 0.45)
        if (!ground) { if ((c.o.position.y - floor0) * this.wk < -45) { c.o.visible = false; c.landed = time; continue } }
        else if (c.o.position.y <= fl && c.v.y < 0) {
          c.o.position.y = fl
          if (c.bounces++ === 0) { c.v.y *= -0.22; c.v.x *= 0.45; c.v.z *= 0.45; c.w.multiplyScalar(0.4); c.o.getWorldPosition(_w); land(_w, c.half * this.wk) }
          else { c.v.set(0, 0, 0); c.w.set(0, 0, 0); c.landed = time }
        }
        if (R.next() < dt * 44) { c.o.getWorldPosition(_w); fx.smokeTrail(_w, c.half * 0.8 * this.wk, 2.6, 0.1); if (R.next() < 0.7) fx.fireTrail(_w, c.half * 0.5 * this.wk) }
      } else if (c.o.visible) {
        const age = time - c.landed
        // the broken edge of the landed chunk and the hole it left behind burn for a while, hiding the open inside faces
        if (age < 14 && R.next() < dt * (20 * (1 - age / 14) + 2)) {
          c.o.getWorldPosition(_w); _w.x += R.sym(c.half * 0.5); _w.z += R.sym(c.half * 0.5); _w.y += c.half * 0.2
          fx.smokeTrail(_w, c.half * 0.7 * this.wk, 3.2, 0.1); if (R.next() < 0.7) fx.fireTrail(_w, c.half * 0.5 * this.wk)
        }
      }
    }
  }
  /** fire and smoke in the roof holes the turrets left, and at the pivots of the hull breaks */
  burnHoles(dt: number, fx: Fx): void {
    for (const g of this.guns) {
      if (R.next() < dt * 9) {
        _v.copy(g.pivot); _v.y += 0.6; this.root.localToWorld(_v)
        fx.fireTrail(_v, 1.7); if (R.next() < 0.7) fx.smokeTrail(_v, 2.6, 3, 0.1)
      }
    }
  }
  get anyLanded(): boolean { return this.chunks.some((c) => c.landed >= 0) }
  /** pieces still above -ground for carriers' crash explosions are handled by the landing callback */
  reset(): void {
    this.scattered = false
    this.unchar()
    for (const c of this.chunks) { c.o.visible = true; c.o.position.copy(c.home); c.o.quaternion.copy(c.homeQ); c.v.set(0, 0, 0); c.w.set(0, 0, 0); c.landed = -1; c.bounces = 0 }
    for (const g of this.guns) { g.yaw = g.rest; g.pitch = 0; g.o.rotation.set(0, 0, 0) }
    this.setDamaged(false); this.setFlash(0)
  }
  dispose(): void { this.root.removeFromParent() }
}
