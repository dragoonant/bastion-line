// The anime pose layer: exaggerated, readable motion put on top of the baked clips of every rigged chassis (all share one
// bone naming), so a sweep of the blade has a wind-up, a fast cut, a held pose and a settle, a hit throws the body back and
// springs forward, and a machine under thrust leans into the run with its arms swept back.
// Runs after the mixer and before the joint limits (limits.ts), so nothing here can leave a plausible range.
// Model frame: +X forward, +Y up, +Z lateral (the left side is +Z). Angles are degrees; the helpers name their sign.
import * as THREE from 'three'
import { rootQ } from './limits'

const D = Math.PI / 180
const AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) }
const _qp = new THREE.Quaternion(), _qr = new THREE.Quaternion(), _qi = new THREE.Quaternion()
const _p = new THREE.Vector3()

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x)
const smooth = (x: number): number => { x = clamp01(x); return x * x * (3 - 2 * x) }
const eOut = (x: number): number => { x = clamp01(x); return 1 - (1 - x) * (1 - x) * (1 - x) }
const eIn = (x: number): number => { x = clamp01(x); return x * x * x }
/** 0 before a, 1 after b, eased */
const win = (t: number, a: number, b: number): number => smooth((t - a) / (b - a))
/** a damped spring step response from 0 that overshoots: used for snaps that settle */
const settle = (t: number, f = 11, z = 0.32): number => (t <= 0 ? 0 : 1 - Math.exp(-z * f * t) * Math.cos(f * t))
/** a pulse: rises in `up` seconds, falls over `down` */
const pulse = (t: number, up: number, down: number): number => (t < 0 ? 0 : t < up ? eOut(t / up) : Math.max(0, 1 - (t - up) / down))

export type AnimeKind = 'melee' | 'shoot' | 'hit' | 'jump' | 'guard'
/** one pose, as the sums of the envelopes below; every field is a rotation in degrees unless said otherwise */
interface Pose {
  torsoYaw: number; torsoPitch: number; torsoRoll: number
  headYaw: number; headPitch: number; headRoll: number
  mArmPitch: number; mArmOut: number; mFore: number
  oArmPitch: number; oArmOut: number; oFore: number
  hip: number; knee: number
  smear: number
}
const blank = (): Pose => ({ torsoYaw: 0, torsoPitch: 0, torsoRoll: 0, headYaw: 0, headPitch: 0, headRoll: 0, mArmPitch: 0, mArmOut: 0, mFore: 0, oArmPitch: 0, oArmOut: 0, oFore: 0, hip: 0, knee: 0, smear: 0 })

/** turn `bone` about the model-frame axis by `ang` radians at its own joint, on top of whatever pose it has now */
function turn(root: THREE.Object3D, bone: THREE.Object3D | undefined, axis: THREE.Vector3, ang: number): void {
  if (!bone || !bone.parent || Math.abs(ang) < 1e-5) return
  rootQ(bone.parent, root, _qp)
  _qr.setFromAxisAngle(axis, ang)
  _qi.copy(_qp).invert()
  bone.quaternion.premultiply(_qp).premultiply(_qr).premultiply(_qi)
}

export class AnimeLayer {
  /** overall strength 0..1 (a signature film that poses its own bones turns the layer off) */
  k = 1
  moving = false
  /** 0..1: the weapon is sweeping fast: the unit draws a smear ribbon behind the muzzle */
  smear = 0
  private t = 0
  private ev: { kind: AnimeKind; t: number }[] = []
  private b: Record<string, THREE.Object3D | undefined> = {}
  private m: 'L' | 'R'
  private moveK = 0
  // secondary motion: a spring per lagging part, driven by the body's acceleration along the machine's forward axis
  private lag = 0; private lagV = 0; private prevX = 0; private prevV = 0; private havePrev = false
  private lagSide = 0; private lagSideV = 0; private prevZ = 0; private prevVz = 0
  private seed = Math.random() * 6.28

  constructor(private root: THREE.Object3D, inst: THREE.Object3D) {
    for (const n of ['pelvis', 'chest', 'head', 'thigh_L', 'thigh_R', 'shin_L', 'shin_R', 'foot_L', 'foot_R', 'upperarm_L', 'upperarm_R', 'forearm_L', 'forearm_R', 'weapon_L', 'weapon_R', 'shield_L']) this.b[n] = inst.getObjectByName(n) ?? undefined
    // the main hand is the arm that carries the muzzle
    let m: 'L' | 'R' = 'R'
    for (let o: THREE.Object3D | null = inst.getObjectByName('muzzle') ?? null; o && o !== inst; o = o.parent) if (/_(L|R)$/.test(o.name)) { m = o.name.endsWith('_L') ? 'L' : 'R'; break }
    this.m = m
  }
  trigger(kind: AnimeKind): void {
    // a new one of the same kind restarts it; a hit may land in the middle of anything
    this.ev = this.ev.filter((e) => e.kind !== kind)
    this.ev.push({ kind, t: 0 })
  }

  update(dt: number): void {
    if (this.k <= 0.001) { this.smear = 0; return }
    this.t += dt
    for (const e of this.ev) e.t += dt
    this.ev = this.ev.filter((e) => e.t < 1.6)
    this.moveK += ((this.moving ? 1 : 0) - this.moveK) * (1 - Math.exp(-7 * dt))
    const P = blank()
    const t = this.t
    // ---- idle: a thruster hover sway, the head a beat behind the body ----
    const sw = Math.sin(t * 1.9 + this.seed), sw2 = Math.sin(t * 1.15 + this.seed * 2)
    const idle = 1 - this.moveK * 0.85
    P.torsoRoll += 2.6 * sw * idle; P.torsoPitch += 1.8 * sw2 * idle
    P.headRoll += -1.8 * sw * idle; P.headYaw += 3.0 * Math.sin(t * 0.8 + this.seed) * idle
    P.mArmOut += 2.5 * sw2 * idle; P.oArmOut += 2.5 * -sw2 * idle
    // ---- under thrust: lean into the run, arms swept back, legs trailing and fluttering ----
    const mv = this.moveK
    const fl = Math.sin(t * 9.5 + this.seed)
    P.torsoPitch += 4 * mv; P.headPitch -= 3 * mv
    P.mArmPitch -= 22 * mv; P.oArmPitch -= 22 * mv; P.mFore += 20 * mv; P.oFore += 20 * mv
    P.hip -= (6 + 4 * fl) * mv; P.knee += (6 - 4 * fl) * mv
    P.torsoRoll += 3 * fl * mv
    // ---- the one-shots ----
    let smear = 0
    for (const e of this.ev) {
      const u = e.t
      switch (e.kind) {
        case 'melee': {
          // wind-up (0..0.22): coil away from the target, the arm cocked back, a held breath; the cut (0.22..0.29) fast
          // through the target with an overshoot; a hold on the finished pose; then the settle
          const wind = win(u, 0, 0.2), cut = win(u, 0.22, 0.29), hold = win(u, 0.29, 0.52), back = win(u, 0.5, 0.95)
          const lean = wind * (1 - cut)
          const m = this.m === 'R' ? 1 : -1
          const k = (1 - back)
          const over = cut * k * (1 + 0.18 * Math.sin(Math.min(1, (u - 0.29) / 0.2) * Math.PI) * (1 - hold))
          P.torsoYaw += m * (30 * wind - 66 * over * 1) * k
          P.torsoPitch += (-14 * lean + 26 * cut * k)
          P.torsoRoll += m * (-7 * lean + 5 * cut * k)
          P.mArmPitch += (-72 * wind + 190 * cut) * k
          P.mArmOut += (35 * wind - 20 * cut) * k
          P.mFore += (70 * wind - 50 * cut) * k
          P.oArmPitch += (20 * wind - 55 * cut) * k; P.oArmOut += 18 * cut * k
          P.hip += (20 * wind + 14 * cut) * k; P.knee += (38 * wind + 14 * cut) * k
          P.headPitch += -8 * cut * k; P.headYaw += -m * 10 * cut * k
          smear = Math.max(smear, (u > 0.2 && u < 0.36 ? 1 : 0) * (1 - back))
          break
        }
        case 'shoot': {
          // the recoil: the torso snaps back, the arm kicks up and rings, the head jerks, the legs brace
          const r = settle(u, 15, 0.3), kick = Math.exp(-u * 9)
          const m = this.m === 'R' ? 1 : -1
          P.torsoPitch += -12 * kick * Math.cos(u * 22); P.torsoYaw += m * 6 * kick
          P.mArmPitch += 26 * kick + 6 * (1 - r); P.mFore += 14 * kick
          P.headPitch += 9 * kick; P.hip += 10 * kick; P.knee += 18 * kick
          smear = Math.max(smear, 0)
          break
        }
        case 'hit': {
          // thrown back and sprung forward: a fast flinch with a body roll and flung arms, ringing out
          const f = Math.exp(-u * 6.5), ring = Math.cos(u * 16)
          P.torsoPitch += -38 * f * ring; P.torsoRoll += 18 * f * Math.sin(u * 13); P.torsoYaw += 14 * f * Math.sin(u * 9)
          P.headPitch += -16 * f * Math.cos(u * 17); P.headRoll += 12 * f * Math.sin(u * 19)
          P.mArmOut += 48 * f; P.oArmOut += 48 * f; P.mArmPitch += -22 * f; P.oArmPitch += -22 * f
          P.hip += 16 * f; P.knee += 22 * f
          break
        }
        case 'jump': {
          // launch: a stretch up and back with the legs trailing, then the landing squash
          const up = pulse(u, 0.22, 0.5), sq = win(u, 0.55, 0.7) * (1 - win(u, 0.7, 1.1))
          P.torsoPitch += 18 * up - 22 * sq; P.mArmPitch += -50 * up + 40 * sq; P.mFore += 20 * up; P.oArmPitch += -50 * up + 40 * sq; P.oFore += 20 * up
          P.hip += -14 * up + 30 * sq; P.knee += 16 * up + 55 * sq; P.headPitch += -8 * up + 10 * sq
          break
        }
        case 'guard': {
          const g = pulse(u, 0.1, 0.6)
          P.torsoPitch += 8 * g; P.hip += 12 * g; P.knee += 24 * g; P.oArmPitch += 22 * g; P.oFore += 40 * g
          break
        }
      }
    }
    this.smear = Math.min(1, smear)
    // ---- secondary motion: the head and the weapon lag the body by a spring on its acceleration ----
    this.root.getWorldPosition(_p)
    if (this.havePrev && dt > 1e-5) {
      const vx = (_p.x - this.prevX) / dt, vz = (_p.z - this.prevZ) / dt
      const ax = Math.max(-80, Math.min(80, (vx - this.prevV) / dt)), az = Math.max(-80, Math.min(80, (vz - this.prevVz) / dt))
      this.prevV = vx; this.prevVz = vz
      const w = 16, z = 0.45, h = Math.min(dt, 0.03)
      this.lagV += (-w * w * this.lag - 2 * z * w * this.lagV - ax * 0.012) * h; this.lag += this.lagV * h
      this.lagSideV += (-w * w * this.lagSide - 2 * z * w * this.lagSideV - az * 0.012) * h; this.lagSide += this.lagSideV * h
    }
    this.prevX = _p.x; this.prevZ = _p.z; this.havePrev = true
    P.headPitch += this.lag * 40; P.torsoRoll += this.lagSide * 25

    this.apply(P, this.k)
    // the weapon and the shield swing a little on their own after the arm
    const lagW = this.lag * 55 + 5 * Math.sin(this.t * 7 + this.seed) * this.moveK
    for (const n of ['weapon_L', 'weapon_R', 'shield_L']) turn(this.root, this.b[n], AX.z, lagW * D * this.k)
  }

  private apply(P: Pose, k: number): void {
    const r = this.root, b = this.b
    const mS = this.m, oS = this.m === 'R' ? 'L' : 'R'
    // + about Z swings a hanging limb forward (an upright torso back); torsoPitch is forward-positive, so it turns by minus
    turn(r, b.pelvis, AX.y, -P.torsoYaw * 0.3 * D * k); turn(r, b.pelvis, AX.z, -P.torsoPitch * 0.3 * D * k)
    turn(r, b.chest, AX.y, -P.torsoYaw * 0.7 * D * k); turn(r, b.chest, AX.z, -P.torsoPitch * 0.7 * D * k); turn(r, b.chest, AX.x, P.torsoRoll * D * k)
    // the head keeps looking where the target is: it takes back part of the torso's turn
    turn(r, b.head, AX.y, (P.torsoYaw * 0.5 - P.headYaw) * D * k); turn(r, b.head, AX.z, (P.torsoPitch * 0.55 - P.headPitch) * D * k); turn(r, b.head, AX.x, P.headRoll * D * k)
    const side = (s: string): number => (s === 'L' ? 1 : -1)
    turn(r, b[`upperarm_${mS}`], AX.z, P.mArmPitch * D * k); turn(r, b[`upperarm_${mS}`], AX.x, -side(mS) * P.mArmOut * D * k)
    turn(r, b[`forearm_${mS}`], AX.z, P.mFore * D * k)
    turn(r, b[`upperarm_${oS}`], AX.z, P.oArmPitch * D * k); turn(r, b[`upperarm_${oS}`], AX.x, -side(oS) * P.oArmOut * D * k)
    turn(r, b[`forearm_${oS}`], AX.z, P.oFore * D * k)
    for (const s of ['L', 'R']) {
      turn(r, b[`thigh_${s}`], AX.z, P.hip * D * k); turn(r, b[`shin_${s}`], AX.z, -P.knee * D * k)
      turn(r, b[`foot_${s}`], AX.z, (P.knee - P.hip) * 0.6 * D * k)
    }
  }
}
