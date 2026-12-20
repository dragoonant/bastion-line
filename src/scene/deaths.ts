import * as THREE from 'three'
import type { Fx } from './fx'
import type { DeathStyle } from './types'
import type { UnitView } from './units'
import { clamp, damp, dirOf, easeOut, lerp, R, smooth, US } from './util'

/**
 * Directed death sequences for downed machines. Each style is a short piece of choreography in
 * world time (so slow motion slows it too):
 *  - spiral:    knocked off its hover, tumbles out of control and burns in.
 *  - breach:    the reactor goes critical (shudder, venting, arcs, implosion) then a huge detonation
 *               throws every plate of the machine across the field.
 *  - dismember: shot apart limb by limb (weapon arm, head, other arm), legs give out, it falls on its
 *               face and cooks off.
 *  - slam:      a massive hit blasts it backward; it slams into the ground, bounces, ploughs a trench
 *               on its back and detonates where it lies.
 * Parts that come off are the model's own meshes, thrown into world space by `Debris`: procedural models hand
 * over their part groups, GLB models cut the part off their skinned mesh (`RigModel.split`). World lengths are
 * written for the original machine size and scaled by `S` (the unit scale step).
 */
export const DEATH_STYLES: readonly DeathStyle[] = ['spiral', 'breach', 'dismember', 'slam']

/** What a sequence asks of the director this frame (hit-stop, a big moment). Read and cleared by the runtime. */
export interface DeathCue { freeze: number; big: boolean }

const _p = new THREE.Vector3(), _q = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3()
/** world lengths below are tuned at the original unit scale; S scales them to the current one */
const S = US
const FRAG_G = 26 * S
type Limb = 'head' | 'armR' | 'armL' | 'legL' | 'legR'
const LIMB_BONE: Record<Limb, string> = { head: 'head', armR: 'upperarm_R', armL: 'upperarm_L', legL: 'thigh_L', legR: 'thigh_R' }
/** GLB bones cut leaf-first when a reactor breach shatters the whole machine */
const SHATTER = ['weapon_R', 'hand_R', 'drill', 'forearm_R', 'upperarm_R', 'weapon_L', 'shield_L', 'hand_L', 'forearm_L', 'upperarm_L', 'head', 'foot_L', 'shin_L', 'thigh_L', 'foot_R', 'shin_R', 'thigh_R', 'chest', 'pelvis', 'root']

interface Frag { o: THREE.Object3D; v: THREE.Vector3; w: THREE.Vector3; t: number; life: number; burn: number; trail: number; r: number; rest: boolean; pop: boolean }
export interface ThrowOpts { burn?: number; life?: number; center?: THREE.Vector3; r?: number; pop?: boolean }

/** Pieces torn off a machine: simple ballistic bodies that bounce, burn, and pop when their time is up. */
export class Debris {
  private frags: Frag[] = []
  constructor(private parent: THREE.Object3D) {}

  /** reparent `o` into world space (around `center`, in o's local space, if given) and throw it */
  throw(o: THREE.Object3D, v: THREE.Vector3, w: THREE.Vector3, opts: ThrowOpts = {}): void {
    if (!o.parent) return
    o.updateWorldMatrix(true, false)
    const pivot = new THREE.Group()
    if (opts.center) o.localToWorld(pivot.position.copy(opts.center)); else o.getWorldPosition(pivot.position)
    this.parent.add(pivot); pivot.updateMatrixWorld(true)
    pivot.attach(o)
    this.frags.push({ o: pivot, v: v.clone(), w: w.clone(), t: 0, life: opts.life ?? 2, burn: opts.burn ?? 0, trail: 0, r: opts.r ?? 0.3, rest: false, pop: opts.pop ?? false })
  }

  update(dt: number, fx: Fx): void {
    for (const f of this.frags) {
      if (!f.o.visible) continue
      f.t += dt
      const p = f.o.position
      if (!f.rest) {
        f.v.y -= FRAG_G * dt
        p.addScaledVector(f.v, dt)
        f.o.rotation.x += f.w.x * dt; f.o.rotation.y += f.w.y * dt; f.o.rotation.z += f.w.z * dt
        if (p.y < f.r && f.v.y < 0) {
          p.y = f.r
          if (f.v.y > -4 * S) { f.rest = true; f.v.set(0, 0, 0) }
          else {
            f.v.y *= -0.32; f.v.x *= 0.55; f.v.z *= 0.55; f.w.multiplyScalar(0.45)
            fx.sparks(p, 5, 1.5, 0.8, 0.35, 5 * S, 0.3, 0.14 * S)
            if (f.r > 0.4 * S) fx.smokeTrail(p, 1.0 * S, 1.2, 0.3)
          }
        }
      }
      if (f.burn > 0) {
        f.burn -= dt; f.trail -= dt
        if (f.trail <= 0) { f.trail = 0.035; fx.fireTrail(p, 0.5 * S + f.r); fx.smokeTrail(p, 0.6 * S + f.r, 1.3, 0.12) }
      }
      if (f.t >= f.life) {
        f.o.visible = false
        if (f.pop) { fx.smallBurst(p, 1.7, 0.85, 0.3, 1.2 * S + f.r); fx.glow(p, 2.5 * S + f.r * 3, 1.2, 0.6, 0.2, 0.14, 0.8); fx.smokeTrail(p, 1.2 * S, 1.6, 0.14) }
      }
    }
  }
  get done(): boolean { return this.frags.every((f) => !f.o.visible) }
  clear(): void {
    for (const f of this.frags) {
      f.o.removeFromParent()
      f.o.traverse((o) => { if (o.userData.split) (o as THREE.Mesh).geometry.dispose() }) // parts cut off a GLB own their geometry
    }
    this.frags.length = 0
  }
}

/** ground-hugging dust burst plus a pale shock ring */
function dust(fx: Fx, p: THREE.Vector3, count: number, speed: number, size: number): void {
  fx.ring(_e.set(p.x, 0.05, p.z), 0xc9b79a, size * 0.6, speed * 1.1, 0.8, 0.55)
  if (!fx.q.smoke) return
  const n = fx.n(count)
  for (let i = 0; i < n; i++) {
    const th = R.next() * 6.283, s = speed * R.range(0.45, 1)
    fx.smoke.emit({ x: p.x + Math.cos(th) * 0.8 * S, y: R.range(0.2, 0.9) * S, z: p.z + Math.sin(th) * 0.8 * S, vx: Math.cos(th) * s, vy: R.range(0.4, 2.6) * S, vz: Math.sin(th) * s, life: R.range(1.3, 2.6), size0: size, size1: size * R.range(3, 4.5), r0: 0.34, g0: 0.3, b0: 0.26, r1: 0.2, g1: 0.19, b1: 0.18, a0: 0.55, drag: 2.6, spin: R.sym(0.8) })
  }
}
/** directional jet of fire and sparks */
function jet(fx: Fx, p: THREE.Vector3, dir: THREE.Vector3, count: number, speed: number, hot = 1): void {
  const n = fx.n(count)
  for (let i = 0; i < n; i++) {
    const s = speed * R.range(0.55, 1)
    fx.add.emit({ x: p.x, y: p.y, z: p.z, vx: (dir.x + R.sym(0.35)) * s, vy: (dir.y + R.sym(0.35)) * s, vz: (dir.z + R.sym(0.35)) * s, life: R.range(0.18, 0.42), size0: R.range(0.45, 0.9) * S, size1: 0.12 * S, r0: 1.5 * hot, g0: 0.85 * hot, b0: 0.4 * hot, r1: 0.6, g1: 0.12, b1: 0.03, a0: 0.8, drag: 2, gravity: 4 * S })
  }
}
const randIn = (out: THREE.Vector3, c: THREE.Vector3, r: number): THREE.Vector3 => out.set(c.x + R.sym(r), c.y + R.sym(r), c.z + R.sym(r))

export class DeathSeq {
  t = 0
  /** world time (sequence clock) of the decisive moment, -1 until it happens; the kill-cam holds a beat past it */
  climaxT = -1
  done = false
  hidden = false
  readonly debris: Debris
  readonly cue: DeathCue = { freeze: 0, big: false }
  readonly fwd = new THREE.Vector3()
  private readonly lat = new THREE.Vector3()
  private readonly anchor = new THREE.Vector3()
  private readonly vel = new THREE.Vector3()
  private readonly spin = new THREE.Vector3()
  private readonly gc: THREE.Color
  private readonly lastCore = new THREE.Vector3()
  private readonly lastScorch = new THREE.Vector3()
  private stumps: THREE.Vector3[] = []
  private beat = 0
  private phase = 0; private phaseT = 0
  private acc = 0; private acc2 = 0; private acc3 = 0; private nextPop = 0
  private yaw = 0; private yawV = 0
  private pitch = 0; private pitchV = 0; private roll = 0; private rollV = 0
  private sink = 0
  private flash = 0

  constructor(private readonly u: UnitView, readonly style: DeathStyle, fx: Fx) {
    this.debris = new Debris(u.root.parent ?? u.root)
    const h = u.heading
    this.fwd.set(Math.cos(h), 0, -Math.sin(h)); this.lat.set(Math.sin(h), 0, Math.cos(h))
    this.anchor.copy(u.pos)
    this.pitch = u.lean.rotation.z; this.roll = u.lean.rotation.x
    this.gc = new THREE.Color(u.glowColor())
    u.shield.visible = false
    u.root.updateMatrixWorld(true)
    this.lastCore.copy(this.core(_p))
    if (style === 'spiral') this.startSpiral(fx)
    else if (style === 'breach') this.startBreach(fx)
    else if (style === 'dismember') this.startDismember()
    else this.startSlam(fx)
  }

  /** world point of a model-space position (+X forward, +Y up, origin between the feet) */
  private at(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 { return this.u.model.root.localToWorld(out.set(x, y, z)) }
  private core(out: THREE.Vector3): THREE.Vector3 { return this.at(0.1, 2.0, 0, out) }
  /** where the camera should look: the wreck's centre, held after it is gone */
  focus(out: THREE.Vector3): THREE.Vector3 { return out.copy(this.lastCore) }

  private pose(): void {
    const u = this.u
    u.root.position.copy(u.pos); u.root.rotation.set(0, u.heading + this.yaw, 0)
    u.lean.rotation.set(this.roll, 0, this.pitch)
    u.root.updateMatrixWorld(true)
  }
  private hide(): void { this.hidden = true; this.u.root.visible = false; this.u.blob.visible = false }

  update(dt: number, time: number, fx: Fx): void {
    this.t += dt
    if (this.style === 'spiral') this.spiral(dt, fx)
    else if (this.style === 'breach') this.breach(dt, time, fx)
    else if (this.style === 'dismember') this.dismember(dt, time, fx)
    else this.slam(dt, time, fx)
    if (!this.hidden) {
      this.core(this.lastCore)
      const u = this.u
      u.blob.position.set(this.lastCore.x, 0.1, this.lastCore.z)
      const hh = clamp(1 - (this.lastCore.y - 2.8 * S) / (8 * S), 0.3, 1)
      u.blob.scale.set(6 * S * hh, 1, 6 * S * hh)
    }
    this.debris.update(dt, fx)
  }

  // ---- spiral: the original tumble-out -------------------------------------------------
  private startSpiral(fx: Fx): void {
    const u = this.u
    this.vel.set(dirOf(u.side) * R.range(2, 6), R.range(5, 9), R.sym(4))
    this.spin.set(R.sym(5), R.sym(3), R.sym(6))
    u.model.play?.('destroyed')
    fx.explosion(u.chest, 1.0); fx.chroma = Math.max(fx.chroma, 0.4)
  }
  private spiral(dt: number, fx: Fx): void {
    const u = this.u
    this.vel.y -= 16 * dt
    u.pos.addScaledVector(this.vel, dt)
    this.vel.x *= 0.99
    u.root.rotation.x += this.spin.x * dt; u.root.rotation.y += this.spin.y * dt; u.root.rotation.z += this.spin.z * dt
    u.root.position.copy(u.pos); u.root.updateMatrixWorld(true)
    this.acc += dt
    if (this.acc > 0.03) { this.acc = 0; fx.smokeTrail(u.chest, 1.5, 1.6, 0.08); fx.fireTrail(u.chest, 1.1) }
    if (u.pos.y <= 0.8 && !this.hidden) {
      u.pos.y = 0.8
      fx.explosion(u.pos, 2.0); fx.debrisSpray(u.pos, 22, 1.0); fx.scorch(u.pos, 3.2)
      fx.shake = Math.max(fx.shake, 0.35)
      this.lastCore.copy(u.pos)
      this.hide(); this.climaxT = this.t; this.cue.big = true
    }
    if (this.hidden || this.t > 2.5) this.done = true
  }

  // ---- breach: reactor goes critical, then a huge detonation ---------------------------
  private startBreach(fx: Fx): void {
    const c = this.u.chest
    this.u.model.play?.('hit')
    fx.smallBurst(c, 2, 1.3, 0.6, 1.6 * S); fx.sparks(c, 24, 1.6, 1.1, 0.5, 12 * S, 0.5, 0.2 * S)
    fx.flash = Math.max(fx.flash, 0.08); fx.shake = Math.max(fx.shake, 0.3)
  }
  private breach(dt: number, time: number, fx: Fx): void {
    const u = this.u, m = u.model, CH = 0.95
    if (this.t < CH) {
      const k = this.t / CH, kk = k * k
      // thrown back by the killing hit, then lifted as the core destabilises
      u.pos.copy(this.anchor).addScaledVector(this.fwd, -1.6 * S * (1 - Math.exp(-this.t * 8)))
      u.pos.y += 0.9 * S * smooth(k)
      const a = 0.015 + 0.11 * kk
      this.pitch = 0.34 * easeOut(this.t / 0.25) + R.sym(a); this.roll = R.sym(a); this.yaw = R.sym(a * 0.6)
      // arms thrown wide, head back
      m.armR.rotation.x = damp(m.armR.rotation.x, 1.25, 10, dt) + R.sym(a); m.armR.rotation.z = damp(m.armR.rotation.z, 0.8, 10, dt)
      m.armL.rotation.x = damp(m.armL.rotation.x, -1.25, 10, dt) + R.sym(a); m.armL.rotation.z = damp(m.armL.rotation.z, 0.7, 10, dt)
      m.head.rotation.z = damp(m.head.rotation.z, 0.5, 8, dt)
      this.pose()
      m.setGlow(1 + kk * 8)
      m.setFlash(k * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(this.t * this.t * 120))))
      m.setThrust(R.next() < 0.25 ? R.next() * 1.4 : 0, time)
      const c = this.core(_q)
      fx.glow(c, (1.5 + kk * 7) * S, 1.5, 1.2, 0.8, 0.05, 0.35 + 0.5 * k)
      fx.glow(c, (1 + k * 3) * S, this.gc.r * 2, this.gc.g * 2, this.gc.b * 2, 0.05, 0.6)
      // venting jets burst through the plating
      this.acc += dt * (14 + 50 * k)
      while (this.acc >= 1) { this.acc -= 1; _d.set(R.sym(1), R.range(-0.3, 1), R.sym(1)).normalize(); jet(fx, _p.copy(c).addScaledVector(_d, 1.4 * S), _d, 5, (10 + 8 * k) * S) }
      // arcs crawl over the hull
      this.acc2 += dt * (6 + 22 * k)
      while (this.acc2 >= 1) { this.acc2 -= 1; fx.lightning(randIn(_p, c, 1.8 * S), randIn(_d, c, 2.4 * S), this.gc.r, this.gc.g, this.gc.b, 4, 0.6, 0.09) }
      // internal pops, faster and faster
      if (this.t >= this.nextPop) {
        this.nextPop = this.t + lerp(0.2, 0.06, k)
        randIn(_p, c, 1.6 * S); fx.smallBurst(_p, 1.8, 1.0, 0.4, (1.1 + k) * S)
        if (R.next() < 0.5) fx.smokeTrail(_p, S, 1.5, 0.15)
      }
      // last third: matter is drawn into the core
      if (k > 0.6) {
        this.acc3 += dt * 320
        while (this.acc3 >= 1) {
          this.acc3 -= 1
          _d.set(R.sym(1), R.sym(1), R.sym(1)).normalize()
          fx.add.emit({ x: c.x + _d.x * 7 * S, y: c.y + _d.y * 7 * S, z: c.z + _d.z * 7 * S, vx: -_d.x * 23 * S, vy: -_d.y * 23 * S, vz: -_d.z * 23 * S, life: 0.3, size0: 0.22 * S, size1: 0.6 * S, r0: 1.6, g0: 1.4, b0: 1.1, a0: 0.8 })
        }
      }
      fx.shake = Math.max(fx.shake, 0.12 + 0.35 * k); fx.chroma = Math.max(fx.chroma, 0.2 + 0.6 * kk)
      return
    }
    if (!this.hidden) this.detonate(fx)
    if (this.t > CH + 0.5 && this.debris.done) this.done = true
  }
  private detonate(fx: Fx): void {
    const u = this.u
    const c = this.core(new THREE.Vector3())
    this.climaxT = this.t; this.cue.freeze = 0.1; this.cue.big = true
    fx.flash = Math.max(fx.flash, 0.32); fx.chroma = 1; fx.shake = 1.4
    fx.explosion(c, 4.4 * S, 1.25)
    const c2 = randIn(new THREE.Vector3(), c, 2.5 * S); c2.y += 2 * S
    const c3 = randIn(new THREE.Vector3(), c, 3.5 * S)
    fx.after(0.06, () => fx.explosion(c2, 3.0 * S))
    fx.after(0.15, () => fx.explosion(c3, 2.4 * S, 0.8))
    fx.glow(c, 18 * S, 1.5, 1.3, 1.1, 0.18, 0.9)
    fx.glow(c, 12 * S, this.gc.r * 1.4, this.gc.g * 1.4, this.gc.b * 1.4, 0.35, 0.8)
    const g = c.clone().setY(0.1)
    fx.ring(g, 0xfff0d0, 2 * S, 40 * S, 0.9, 1)
    fx.ring(g, 0xff9a40, S, 26 * S, 1.4, 0.8)
    fx.ring(c, u.glowColor(), S, 18 * S, 0.5, 0.9, c.y + 6 * S)
    fx.pulse(c, 0xffc070, 320, 0.8)
    fx.scorch(g, 9 * S)
    fx.debrisSpray(c, 70, 1.9 * S)
    // fire column
    for (let i = 0, n = fx.n(40); i < n; i++) {
      fx.add.emit({ x: c.x + R.sym(S), y: c.y, z: c.z + R.sym(S), vx: R.sym(3 * S), vy: R.range(9, 26) * S, vz: R.sym(3 * S), life: R.range(0.6, 1.2), size0: R.range(1.8, 3.2) * S, size1: R.range(4, 6) * S, r0: 1.0, g0: 0.45, b0: 0.12, r1: 0.3, g1: 0.05, b1: 0.02, a0: 0.5, drag: 1.8, spin: R.sym(1.5) })
    }
    if (fx.q.smoke) for (let i = 0, n = fx.n(24); i < n; i++) {
      fx.smoke.emit({ x: c.x + R.sym(2 * S), y: c.y + R.range(0, 6) * S, z: c.z + R.sym(2 * S), vx: R.sym(2 * S), vy: R.range(3, 9) * S, vz: R.sym(2 * S), life: R.range(2.5, 4), size0: 3 * S, size1: R.range(8, 12) * S, r0: 0.1, g0: 0.09, b0: 0.08, r1: 0.2, g1: 0.19, b1: 0.18, a0: 0.6, drag: 1.2, spin: R.sym(0.5) })
    }
    dust(fx, g, 30, 20 * S, 1.6 * S)
    // the machine comes apart: plates are thrown in every direction, some are vaporised
    const parts: { o: THREE.Object3D; center?: THREE.Vector3 }[] = []
    if (u.model.split) {
      for (const b of SHATTER) { const sp = u.model.split(b); if (sp) parts.push({ o: sp.mesh, center: sp.center }) }
    } else {
      u.model.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && (m.material as THREE.Material).type !== 'ShaderMaterial') parts.push({ o: m }) })
    }
    const vapor = u.model.split ? 0.1 : 0.3 // a GLB breaks into fewer, larger parts: keep most of them
    for (const pt of parts) {
      if (R.next() < vapor) { pt.o.visible = false; continue }
      if (pt.center) pt.o.localToWorld(_p.copy(pt.center)); else pt.o.getWorldPosition(_p)
      _d.copy(_p).sub(c); _d.y = Math.abs(_d.y) * 0.5 + 0.25; _d.normalize()
      _d.multiplyScalar(R.range(10, 26) * S); _d.y += R.range(4, 12) * S
      this.debris.throw(pt.o, _d, _e.set(R.sym(16), R.sym(16), R.sym(16)), { burn: R.next() < 0.45 ? R.range(0.6, 1.8) : 0, life: R.range(1.2, 3.0), center: pt.center, r: 0.25 * S, pop: R.next() < 0.25 })
    }
    this.lastCore.copy(c)
    this.hide()
  }

  // ---- dismember: shot apart limb by limb ----------------------------------------------
  private startDismember(): void {
    this.vel.copy(this.fwd).multiplyScalar(-6.5 * S)
    this.yawV = (R.next() < 0.5 ? -1 : 1) * R.range(2.5, 4)
  }
  /** a limb to throw and its joint (model space): GLBs cut it off the skinned mesh, procedural models hand over their group */
  private limb(l: Limb, center: THREE.Vector3): { o: THREE.Object3D; joint: THREE.Vector3; center: THREE.Vector3 } | null {
    const m = this.u.model
    if (m.split) { const sp = m.split(LIMB_BONE[l]); return sp ? { o: sp.mesh, joint: sp.joint, center: sp.center } : null }
    const g = l === 'head' ? m.head : l === 'armR' ? m.armR : l === 'armL' ? m.armL : m.legs?.[l === 'legL' ? 0 : 1]
    return g && g.parent && g.children.length ? { o: g, joint: g.position.clone(), center } : null
  }
  /** blow a limb off at its joint and throw it; the joint keeps gushing sparks */
  private tear(fx: Fx, l: Limb, center: THREE.Vector3, power: number, up: number, out: number, burn: number, fallback: THREE.Vector3): void {
    const part = this.limb(l, center)
    const joint = part ? part.joint : fallback
    this.stumps.push(joint)
    const p = this.at(joint.x, joint.y, joint.z, new THREE.Vector3())
    const c = this.core(_q)
    fx.explosion(p, 0.9 * power * S); fx.sparks(p, 30, 1.6, 1.0, 0.45, 14 * S, 0.6, 0.2 * S); fx.glow(p, 5 * S, 1.6, 1.1, 0.6, 0.12)
    fx.shake = Math.max(fx.shake, 0.45 * power); fx.chroma = Math.max(fx.chroma, 0.5)
    this.flash = 1
    this.u.model.play?.('hit')
    if (!part) return
    _d.copy(p).sub(c).setY(0); if (_d.lengthSq() < 1e-4) _d.copy(this.lat); _d.normalize().multiplyScalar(out * S)
    _d.addScaledVector(this.fwd, -R.range(2, 5) * S); _d.y = up * S
    this.debris.throw(part.o, _d, _e.set(R.sym(10), R.sym(10), R.sym(14)), { burn, life: R.range(1.9, 2.4), center: part.center, r: 0.55 * S, pop: true })
  }
  private dismember(dt: number, time: number, fx: Fx): void {
    const u = this.u, m = u.model, t = this.t
    if (this.beat === 0) {
      this.beat = 1; this.cue.freeze = 0.06
      this.tear(fx, 'armR', new THREE.Vector3(0.9, -1.2, 0), 1.2, R.range(8, 11), R.range(6, 9), 1.4, new THREE.Vector3(0, 2.28, -1.38))
      this.pitchV += 2.6; this.rollV -= 3
    }
    if (this.beat === 1 && t >= 0.38) {
      this.beat = 2
      this.tear(fx, 'head', new THREE.Vector3(0.2, 0.6, 0), 1.0, R.range(13, 16), R.range(1, 3), 1.6, new THREE.Vector3(0.05, 2.62, 0))
      this.pitchV += 3.2; this.yawV += R.sym(2)
    }
    if (this.beat === 2 && t >= 0.7) {
      this.beat = 3
      this.tear(fx, 'armL', new THREE.Vector3(0.3, -1.1, 0), 0.8, R.range(2, 4), R.range(3, 5), 0.8, new THREE.Vector3(0, 2.28, 1.38))
      this.rollV += 2.5
    }
    // body
    this.yawV = damp(this.yawV, 0, 3, dt); this.yaw += this.yawV * dt
    u.pos.addScaledVector(this.vel, dt); this.vel.multiplyScalar(Math.exp(-3 * dt))
    if (t < 0.85) {
      // stagger: a spring back toward upright, kicked by every hit
      this.pitchV += (-this.pitch * 30 - this.pitchV * 5) * dt; this.pitch += this.pitchV * dt
      this.rollV += (-this.roll * 30 - this.rollV * 5) * dt; this.roll += this.rollV * dt
      u.pos.y = this.anchor.y + Math.sin(t * 30) * 0.05 * S
    } else if (t < 1.2) {
      // the legs give out
      const k = smooth((t - 0.85) / 0.35)
      this.pitch = damp(this.pitch, -0.4, 8, dt); this.roll = damp(this.roll, -0.12, 6, dt)
      u.pos.y = lerp(this.anchor.y, 0.15 * S, k)
      for (const l of m.legs ?? []) l.rotation.x = -Math.sign(l.position.z) * 0.45 * k
    } else {
      // topple onto its face
      const k = clamp((t - 1.2) / 0.3, 0, 1)
      this.pitch = lerp(-0.4, -1.52, k * k)
      u.pos.y = lerp(0.15 * S, 1.2 * S, smooth(k))
      if (this.beat === 3 && k >= 1) {
        this.beat = 4
        const g = this.core(new THREE.Vector3()).setY(0.15 * S)
        dust(fx, g, 20, 10 * S, 1.3 * S); fx.debrisSpray(g, 14, 0.8 * S); fx.sparks(g, 20, 1.5, 0.8, 0.35, 10 * S, 0.5, 0.18 * S); fx.scorch(g, 3 * S)
        fx.shake = Math.max(fx.shake, 0.55); this.cue.freeze = 0.05
      }
      if (this.beat >= 4) this.pitch = -1.52 + 0.1 * Math.sin((t - 1.5) * 22) * Math.exp(-(t - 1.5) * 7)
    }
    if (!this.hidden) this.pose()
    m.armL.rotation.z = damp(m.armL.rotation.z, 1.2, 6, dt)
    m.setThrust(R.next() < 0.2 ? R.next() : 0, time)
    m.setFlash(this.flash); this.flash = Math.max(0, this.flash - dt * 5)
    m.setGlow(R.next() < 0.15 ? 2 : 0.3)
    this.stumpFx(dt, fx)
    if (this.beat >= 4 && !this.hidden) {
      this.acc += dt
      if (this.acc > 0.05) { this.acc = 0; const c = this.core(_q); fx.smokeTrail(c, 1.1 * S, 1.8, 0.1); if (R.next() < 0.4) fx.fireTrail(c, 0.8 * S) }
    }
    if (this.beat === 4 && t >= 2.3) {
      this.beat = 5
      const c = this.core(new THREE.Vector3())
      fx.explosion(c, 2.4 * S); fx.debrisSpray(c, 30, 1.3 * S); fx.scorch(c.clone().setY(0.1), 4.5 * S)
      fx.shake = Math.max(fx.shake, 0.6); fx.flash = Math.max(fx.flash, 0.08)
      this.climaxT = this.t; this.cue.big = true
      for (const l of ['legL', 'legR'] as const) {
        const part = this.limb(l, new THREE.Vector3(0, 0.6, 0)); if (!part) continue
        part.o.localToWorld(_p.copy(part.center)); _d.copy(_p).sub(c).setY(0).normalize().multiplyScalar(R.range(5, 9) * S); _d.y = R.range(7, 11) * S
        this.debris.throw(part.o, _d, _e.set(R.sym(9), R.sym(9), R.sym(9)), { burn: 1, life: R.range(1.2, 1.8), center: part.center, r: 0.5 * S, pop: true })
      }
      this.lastCore.copy(c)
      this.hide()
    }
    if (this.beat === 5 && this.debris.done) this.done = true
  }
  private stumpFx(dt: number, fx: Fx): void {
    if (this.hidden || !this.stumps.length) return
    this.acc2 += dt * 26 * this.stumps.length
    while (this.acc2 >= 1) {
      this.acc2 -= 1
      const s = this.stumps[Math.floor(R.next() * this.stumps.length)]!
      const p = this.at(s.x, s.y, s.z, _q)
      _d.copy(p).sub(this.core(_p)).normalize()
      fx.add.emit({ x: p.x, y: p.y, z: p.z, vx: (_d.x * R.range(4, 9) + R.sym(2)) * S, vy: (_d.y * R.range(4, 9) + R.range(1, 4)) * S, vz: (_d.z * R.range(4, 9) + R.sym(2)) * S, life: R.range(0.3, 0.6), size0: 0.22 * S, size1: 0.05 * S, r0: 1.8, g0: 1.2, b0: 0.5, r1: 1, g1: 0.3, b1: 0.05, gravity: 16 * S, drag: 1 })
      if (R.next() < 0.2) fx.lightning(p, randIn(_e, p, 1.2 * S), this.gc.r, this.gc.g, this.gc.b, 3, 0.5, 0.07)
      if (R.next() < 0.25) fx.smokeTrail(p, 0.6 * S, 1.2, 0.12)
    }
  }

  // ---- slam: blasted back and driven into the ground ------------------------------------
  private startSlam(fx: Fx): void {
    this.cue.freeze = 0.07
    this.u.model.play?.('destroyed')
    const hitP = this.core(new THREE.Vector3()).addScaledVector(this.fwd, 1.3 * S)
    fx.explosion(hitP, 1.7 * S, 1.2); fx.flash = Math.max(fx.flash, 0.14); fx.shake = Math.max(fx.shake, 0.9); fx.chroma = Math.max(fx.chroma, 0.8)
    jet(fx, hitP, _d.copy(this.fwd).negate().setY(0.2), 30, 22 * S)
    this.vel.copy(this.fwd).multiplyScalar(-R.range(17, 22) * S).addScaledVector(this.lat, R.sym(2.5 * S)); this.vel.y = R.range(8, 10) * S
    this.pitchV = R.range(3.0, 3.6); this.rollV = R.sym(1.5)
    this.flash = 1
  }
  private slam(dt: number, time: number, fx: Fx): void {
    const u = this.u, m = u.model
    const REST = 1.95 * S // foot height when lying on its back with the backpack on the ground
    if (this.phase <= 1) {
      // airborne: 0 after the blast, 1 after the first bounce; it comes down hard
      this.vel.y -= (this.vel.y > 0 ? 30 : 64) * S * dt
      u.pos.addScaledVector(this.vel, dt)
      if (this.phase === 0) { this.pitch += this.pitchV * dt; this.roll += this.rollV * dt }
      else { this.pitch = damp(this.pitch, 1.6, 8, dt); this.roll = damp(this.roll, this.roll * 0.5, 4, dt) }
      this.acc += dt
      if (this.acc > 0.025) { this.acc = 0; const c = this.core(_q); fx.smokeTrail(c, 1.3 * S, 1.4, 0.1); fx.fireTrail(c, 0.9 * S) }
      if (this.vel.y < 0 && u.pos.y <= REST && this.t > 0.1) {
        u.pos.y = REST
        if (this.phase === 0) this.slamImpact(fx); else this.startPlough(fx)
      }
    } else if (this.phase === 2) {
      // ploughing a trench on its back, sinking into it
      const sp = Math.hypot(this.vel.x, this.vel.z) / S // in original-scale units
      const f = Math.exp(-2.6 * dt); this.vel.x *= f; this.vel.z *= f
      u.pos.x += this.vel.x * dt; u.pos.z += this.vel.z * dt
      this.sink = Math.min(0.75 * S, this.sink + dt * 1.2 * S); u.pos.y = REST - this.sink
      this.pitch = damp(this.pitch, 1.62, 6, dt) + Math.sin(this.t * 31) * 0.02 * clamp(sp / 8, 0, 1)
      this.roll = damp(this.roll, 0.1, 3, dt)
      const c = this.core(_q); const g = _p.set(c.x, 0.2 * S, c.z)
      this.acc += dt * 50 * clamp(sp / 8, 0.2, 1)
      while (this.acc >= 1) {
        this.acc -= 1
        if (fx.q.smoke) fx.smoke.emit({ x: g.x + R.sym(1.2 * S), y: 0.3 * S, z: g.z + R.sym(1.2 * S), vx: this.vel.x * 0.35 + R.sym(4 * S), vy: R.range(1.5, 4.5) * S, vz: this.vel.z * 0.35 + R.sym(4 * S), life: R.range(1, 2), size0: S, size1: R.range(3, 4.5) * S, r0: 0.36, g0: 0.31, b0: 0.26, r1: 0.2, g1: 0.19, b1: 0.18, a0: 0.6, drag: 2.2, spin: R.sym(1) })
        fx.add.emit({ x: g.x + R.sym(S), y: 0.4 * S, z: g.z + R.sym(S), vx: R.sym(5 * S), vy: R.range(4, 9) * S, vz: R.sym(5 * S), life: R.range(0.3, 0.5), size0: 0.25 * S, size1: 0.06 * S, r0: 1.7, g0: 0.85, b0: 0.3, r1: 0.6, g1: 0.15, b1: 0.03, gravity: 20 * S, drag: 0.6 })
      }
      if (g.distanceTo(this.lastScorch) > 1.5 * S) { fx.scorch(g, 2.2 * S); this.lastScorch.copy(g) }
      fx.shake = Math.max(fx.shake, 0.25 * clamp(sp / 10, 0, 1))
      if (sp < 0.5) { this.phase = 3; this.phaseT = this.t }
    } else if (!this.hidden) {
      // embedded, sparking, cooking off
      this.pitch = damp(this.pitch, 1.6, 4, dt)
      const c = this.core(_q)
      this.acc += dt * 14
      while (this.acc >= 1) {
        this.acc -= 1
        randIn(_p, c, 1.4 * S)
        fx.sparks(_p, 4, 1.7, 1.1, 0.5, 6 * S, 0.4, 0.15 * S)
        if (R.next() < 0.3) fx.lightning(_p, randIn(_d, c, 1.8 * S), this.gc.r, this.gc.g, this.gc.b, 3, 0.5, 0.08)
        fx.smokeTrail(c, 1.2 * S, 1.8, 0.09)
      }
      m.setGlow(R.next() < 0.12 ? 3 : 0.3)
      if (this.t - this.phaseT > 0.55 || this.t > 3.0) this.slamFinal(fx)
    }
    // limbs trail the blast while airborne, then go limp
    const air = this.phase <= 1
    m.armR.rotation.z = damp(m.armR.rotation.z, air ? 2.1 : 0.5, air ? 9 : 4, dt)
    m.armL.rotation.z = damp(m.armL.rotation.z, air ? 1.8 : 0.4, air ? 9 : 4, dt)
    m.head.rotation.z = damp(m.head.rotation.z, air ? 0.6 : 0.2, 6, dt)
    m.setThrust(0, time)
    m.setFlash(this.flash); this.flash = Math.max(0, this.flash - dt * 4)
    if (!this.hidden) this.pose()
    if (this.hidden && this.debris.done) this.done = true
  }
  private slamImpact(fx: Fx): void {
    this.phase = 1
    const g = this.core(new THREE.Vector3()).setY(0.15 * S)
    this.cue.freeze = 0.08
    fx.explosion(g, 1.4 * S, 0.9); fx.debrisSpray(g, 36, 1.3 * S); fx.scorch(g, 5.5 * S); fx.sparks(g, 30, 1.6, 0.9, 0.4, 14 * S, 0.6, 0.2 * S)
    dust(fx, g, 26, 15 * S, 1.5 * S)
    fx.shake = Math.max(fx.shake, 1.1); fx.chroma = Math.max(fx.chroma, 0.6)
    this.vel.y = 5.5 * S; this.vel.x *= 0.78; this.vel.z *= 0.78
    this.rollV *= 0.4
    this.flash = 0.8
  }
  private startPlough(fx: Fx): void {
    this.phase = 2; this.vel.y = 0
    const g = this.core(new THREE.Vector3()).setY(0.15 * S)
    dust(fx, g, 14, 9 * S, 1.2 * S); fx.shake = Math.max(fx.shake, 0.6); fx.scorch(g, 3.5 * S); this.lastScorch.copy(g)
  }
  private slamFinal(fx: Fx): void {
    const c = this.core(new THREE.Vector3()); const g = c.clone().setY(0.1)
    fx.explosion(c, 2.7 * S); fx.debrisSpray(c, 40, 1.5 * S); fx.scorch(g, 6 * S); fx.ring(g, 0xffb060, S, 16 * S, 0.8, 0.8)
    fx.shake = Math.max(fx.shake, 0.8); fx.flash = Math.max(fx.flash, 0.1)
    this.climaxT = this.t; this.cue.big = true
    for (const l of ['head', 'armR', 'armL', 'legL', 'legR'] as const) {
      const part = this.limb(l, new THREE.Vector3()); if (!part) continue
      part.o.localToWorld(_p.copy(part.center)); _d.copy(_p).sub(c); _d.y = 0; _d.normalize().multiplyScalar(R.range(6, 12) * S); _d.y = R.range(8, 14) * S
      this.debris.throw(part.o, _d, _e.set(R.sym(10), R.sym(10), R.sym(10)), { burn: R.range(0.5, 1.4), life: R.range(1.2, 2.2), center: part.center, r: 0.5 * S, pop: R.next() < 0.5 })
    }
    this.lastCore.copy(c)
    this.hide()
  }
}
