// The anime pose layer: exaggerated, readable motion put on top of the baked clips of every rigged chassis (all share one
// bone naming), so a sweep of the blade has a wind-up, a fast cut, a held pose and a settle, a hit throws the body back and
// springs forward, and a machine under thrust leans into the run with its arms swept back.
// Runs after the mixer and before the joint limits (limits.ts), so nothing here can leave a plausible range.
// Model frame: +X forward, +Y up, +Z lateral (the left side is +Z). Angles are degrees; the helpers name their sign.
import * as THREE from 'three'
import { rootQ, rootPos } from './limits'

const D = Math.PI / 180
const SHIELD_TWIST = 80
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

export type HeroShape = 'thrust' | 'beam' | 'volley' | 'blades' | 'smash'
/** Strike hero poses. `w` 0..1 is the wind-up (the coil, held), `h` 0..1 the hero pose at the hit (held through the freeze). The pose
 *  is shaped by what the Strike is: a lance or drill thrusts, a beam plants and aims both arms, a volley arches back and throws the
 *  arms up, blades cross in and then fling wide, a smash raises both fists overhead and drops them. */
function heroPose(P: Pose, shape: HeroShape, w: number, h: number, m: number): void {
  const wk = w * (1 - h)
  switch (shape) {
    case 'thrust':
      P.torsoYaw += m * (46 * wk - 30 * h); P.torsoPitch += -16 * wk + 34 * h; P.torsoRoll += m * -8 * wk
      P.mArmPitch += -90 * wk + 100 * h; P.mArmOut += 40 * wk - 8 * h; P.mFore += 100 * wk - 20 * h
      P.oArmPitch += 30 * wk - 60 * h; P.oArmOut += 30 * wk + 20 * h
      P.hip += (20 * wk + 34 * h) * 0.55; P.knee += (62 * wk + 40 * h) * 0.55; P.headPitch += -6 * h
      break
    case 'beam':
      P.torsoPitch += 8 * wk - 6 * h; P.torsoYaw += m * 10 * wk
      P.mArmPitch += 30 * wk + 82 * h; P.oArmPitch += 30 * wk + 70 * h; P.mFore += 90 * wk + 6 * h; P.oFore += 90 * wk + 10 * h
      P.mArmOut += -6 * h; P.oArmOut += 8 * h
      P.hip += (13 * wk + 14 * h) * 0.55; P.knee += (70 * wk + 36 * h) * 0.55; P.headPitch += 8 * wk + 4 * h
      break
    case 'volley':
      P.torsoPitch += -26 * wk - 18 * h; P.torsoRoll += m * 6 * h
      P.mArmPitch += 60 * wk + 126 * h; P.oArmPitch += 60 * wk + 110 * h; P.mArmOut += 50 * wk + 30 * h; P.oArmOut += 50 * wk + 30 * h
      P.mFore += 30 * wk; P.oFore += 30 * wk
      P.hip += (10 * wk + 22 * h) * 0.55; P.knee += (46 * wk + 50 * h) * 0.55; P.headPitch += -16 * wk - 20 * h
      break
    case 'blades':
      P.torsoYaw += m * 30 * wk - m * 40 * h; P.torsoPitch += 14 * wk - 12 * h; P.torsoRoll += m * 10 * h
      P.mArmPitch += 56 * wk + 28 * h; P.oArmPitch += 56 * wk + 10 * h; P.mFore += 110 * wk - 20 * h; P.oFore += 110 * wk - 10 * h
      P.mArmOut += -20 * wk + 96 * h; P.oArmOut += -20 * wk + 96 * h
      P.hip += (16 * wk + 24 * h) * 0.55; P.knee += (60 * wk + 30 * h) * 0.55; P.headPitch += -6 * h
      break
    case 'smash':
      P.torsoPitch += -30 * wk + 44 * h; P.torsoYaw += m * 8 * wk
      P.mArmPitch += 150 * wk + 70 * h; P.oArmPitch += 150 * wk + 64 * h; P.mArmOut += 14 * wk; P.oArmOut += 14 * wk
      P.mFore += 20 * wk + 12 * h; P.oFore += 20 * wk + 12 * h
      P.hip += (11 * wk + 40 * h) * 0.55; P.knee += (50 * wk + 70 * h) * 0.55; P.headPitch += -12 * wk + 14 * h
      break
  }
}
export type AnimeKind = 'melee' | 'shoot' | 'hit' | 'jump' | 'guard' | 'land' | 'down' | 'launch'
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
  /** dash / launch / jump flight: the body may lean deep */
  dash = false
  private dashK = 0
  /** a Strike film's wind-up / hero pose; refreshed each frame by the film, it lapses when the film stops setting it */
  hero: { shape: HeroShape; w: number; h: number } = { shape: 'smash', w: 0, h: 0 }
  private heroAge = 9
  /** after a film's own bone hook: lay the hero shape's arms back over the arms it posed, at weight k */
  heroOver(k: number): void {
    if (this.heroAge >= 0.2 || (this.hero.w < 0.001 && this.hero.h < 0.001)) return
    const P = blank(); heroPose(P, this.hero.shape, this.hero.w, this.hero.h, this.m === 'R' ? 1 : -1)
    P.torsoYaw = P.torsoPitch = P.torsoRoll = P.headYaw = P.headPitch = P.headRoll = P.hip = P.knee = 0
    this.apply(P, k * this.k)
  }
  setHero(shape: HeroShape, w: number, h: number): void { this.hero.shape = shape; this.hero.w = w; this.hero.h = h; this.heroAge = 0 }
  /** 0..1: the weapon is sweeping fast: the unit draws a smear ribbon behind the muzzle */
  smear = 0
  private t = 0
  private ev: { kind: AnimeKind; t: number }[] = []
  private b: Record<string, THREE.Object3D | undefined> = {}
  private m: 'L' | 'R'
  private upper: THREE.Object3D[] = []
  private guardK = 0
  private chestGun = false
  private shieldArm: 'L' | 'R' | null = null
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
    // a muzzle that rides the chest or pelvis (barbican, cutworm: rigid shoulder launchers) can only be aimed by tilting the body
    this.chestGun = true
    for (let o: THREE.Object3D | null = inst.getObjectByName('muzzle') ?? null; o && o !== inst; o = o.parent) if (/^(upperarm|forearm|hand|weapon)_/.test(o.name)) { this.chestGun = false; break }
    for (const n of ['head', 'chest', 'upperarm_L', 'upperarm_R', 'shield_L', 'weapon_L', 'weapon_R']) { const o = inst.getObjectByName(n); if (o) this.upper.push(o) }
    // a shield arm stays low and square: sweeping it back lays the plate flat across the back
    for (const n of ['shield_L', 'shield_R']) for (let o: THREE.Object3D | null = inst.getObjectByName(n) ?? null; o && o !== inst; o = o.parent) if (/^upperarm_(L|R)$/.test(o.name)) this.shieldArm = o.name.endsWith('_L') ? 'L' : 'R'
  }
  /** drop every running one-shot (a fresh start) */
  clear(): void { this.ev.length = 0; this.smear = 0 }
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
    this.dashK += ((this.dash ? 1 : 0) - this.dashK) * (1 - Math.exp(-12 * dt))
    const mv = this.moveK, dk = this.dashK
    const fl = Math.sin(t * 9.5 + this.seed)
    P.torsoPitch += 4 * mv; P.headPitch -= 3 * mv
    P.mArmPitch -= 22 * mv; P.oArmPitch -= 22 * mv; P.mFore += 20 * mv; P.oFore += 20 * mv
    P.hip += (16 - 4 * fl) * mv; P.knee -= (14 - 4 * fl) * mv
    P.torsoRoll += 3 * fl * mv
    // the dash: a stretched streak, the arms flung back, the legs trailing together, the head tucked down
    P.torsoPitch += 20 * dk; P.mArmPitch -= 30 * dk; P.oArmPitch -= 30 * dk; P.mFore += 25 * dk; P.oFore += 25 * dk; P.hip -= 4 * dk; P.knee += 6 * dk; P.headPitch += 10 * dk
    // ---- the Strike hero pose ----
    this.heroAge += dt
    if (this.heroAge < 0.2 && (this.hero.w > 0.001 || this.hero.h > 0.001)) heroPose(P, this.hero.shape, this.hero.w, this.hero.h, this.m === 'R' ? 1 : -1)
    // ---- the one-shots ----
    let smear = 0
    for (const e of this.ev) {
      const u = e.t
      switch (e.kind) {
        case 'melee': {
          // anime slash: a coil (0..0.14), a HELD breath at the top of the wind-up (0.14..0.26, three frames of stillness with a
          // tremble), a fast cut (0.26..0.31) that overshoots, a held contact frame (0.31..0.42), a follow-through that drifts on
          // (0.42..0.6) and a settle with a spring (0.6..1.0). The smear rides the cut and the first of the hold.
          const wind = win(u, 0, 0.14), cut = win(u, 0.26, 0.31), settleK = win(u, 0.6, 1.0)
          const k = 1 - settleK
          const m = this.m === 'R' ? 1 : -1
          const trem = u > 0.14 && u < 0.26 ? Math.sin(u * 90) * 0.6 : 0
          const over = cut + 0.22 * Math.sin(clamp01((u - 0.31) / 0.3) * Math.PI) * cut
          const drift = win(u, 0.42, 0.6) * 0.15
          const w = wind * (1 - cut)
          P.torsoYaw += m * (42 * w - (88 * over + 28 * drift)) * k + trem
          P.torsoPitch += (-20 * w + 34 * cut - 6 * drift) * k
          P.torsoRoll += m * (-11 * w + 8 * cut) * k
          P.mArmPitch += (-96 * wind + 250 * cut + 40 * drift - 96 * wind * cut * 0) * k
          P.mArmOut += (48 * w - 24 * cut) * k
          P.mFore += (92 * w - 70 * cut) * k
          P.oArmPitch += (30 * w - 70 * cut) * k; P.oArmOut += 26 * cut * k
          P.hip += (28 * w + 22 * cut) * k; P.knee += (52 * w + 22 * cut) * k
          P.headPitch += -12 * cut * k; P.headYaw += -m * 14 * cut * k
          smear = Math.max(smear, (u > 0.24 && u < 0.4 ? 1 : 0) * k)
          break
        }
        case 'shoot': {
          // real recoil: the shoulder and torso slam back on the very first frame, the arm climbs and rings, the head snaps, the
          // legs brace and the body springs forward over the next frames
          const kick = Math.exp(-u * 7.5), ring = Math.cos(u * 26), back = u < 0.04 ? u / 0.04 : 1
          const m = this.m === 'R' ? 1 : -1
          P.torsoPitch += -42 * kick * ring * back - 10 * kick; P.torsoYaw += m * 16 * kick * back; P.torsoRoll += -m * 9 * kick
          P.mArmPitch += 100 * kick * back + 14 * (1 - settle(u, 15, 0.3)); P.mFore += 46 * kick; P.mArmOut += -14 * kick
          P.headPitch += 26 * kick * ring; P.hip += 28 * kick; P.knee += 52 * kick
          if (this.chestGun) { const aim = pulse(u, 0.06, 0.45); P.torsoPitch += -18 * aim; P.headPitch += 6 * aim; P.hip += -6 * aim }
          break
        }
        case 'hit': {
          // snap back (0..0.07), a stagger frame held (0.07..0.24) with the body reeling and the arms flung, then a spring recovery
          const snap = win(u, 0, 0.07), rec = win(u, 0.24, 0.62), stag = snap * (1 - rec)
          const wob = Math.sin(u * 22) * (1 - rec)
          P.torsoPitch += -87 * stag + 8 * rec * (1 - win(u, 0.62, 0.9)) * 0 ; P.torsoRoll += 41 * stag * (0.6 + 0.4 * wob); P.torsoYaw += 30 * stag
          P.headPitch += -45 * stag; P.headRoll += 30 * stag * wob
          P.mArmOut += 114 * stag; P.oArmOut += 114 * stag; P.mArmPitch += -68 * stag; P.oArmPitch += -68 * stag
          P.hip += 38 * stag; P.knee += 57 * stag
          // the recovery overshoots forward a touch
          P.torsoPitch += 10 * Math.sin(clamp01((u - 0.24) / 0.4) * Math.PI) * (u > 0.24 ? 1 : 0)
          break
        }
        case 'jump': {
          // launch: a stretch up and back with the legs trailing, then the landing squash
          const up = pulse(u, 0.22, 0.5), sq = win(u, 0.55, 0.7) * (1 - win(u, 0.7, 1.1))
          P.torsoPitch += 18 * up - 22 * sq; P.mArmPitch += -50 * up + 40 * sq; P.mFore += 20 * up; P.oArmPitch += -50 * up + 40 * sq; P.oFore += 20 * up
          P.hip += -14 * up + 30 * sq; P.knee += 16 * up + 55 * sq; P.headPitch += -8 * up + 10 * sq
          break
        }
        case 'launch': {
          // off the catapult: a crouch with the arms drawn in (0..0.18), an explosive stretch with the body thrown forward, arms swept
          // back and the legs streaming (0.18..0.55), then the pose eases into the cruise
          const cr = win(u, 0, 0.14) * (1 - win(u, 0.14, 0.22)), st = win(u, 0.16, 0.3) * (1 - win(u, 0.55, 1.0))
          P.hip += 48 * cr; P.knee += 90 * cr; P.torsoPitch += 26 * cr + 24 * st; P.mArmPitch += 28 * cr - 70 * st; P.oArmPitch += 28 * cr - 70 * st
          P.mFore += 40 * cr + 20 * st; P.oFore += 40 * cr + 20 * st; P.headPitch += 10 * cr - 12 * st; P.hip -= 10 * st; P.knee += 10 * st
          break
        }
        case 'land': {
          // touchdown: a deep squat that bounces, arms thrown wide for balance, then straighten
          const sq = Math.exp(-u * 5.5) * Math.cos(u * 12 - 0.2) ; const wide = Math.exp(-u * 4)
          const s0 = u < 0.08 ? u / 0.08 : 1
          P.hip += 44 * sq * s0; P.knee += 82 * sq * s0; P.torsoPitch += 20 * sq * s0; P.headPitch += -8 * sq
          P.mArmOut += 40 * wide; P.oArmOut += 40 * wide; P.mArmPitch += 24 * sq; P.oArmPitch += 24 * sq
          break
        }
        case 'down': {
          // buckle (0..0.18: the knees give, the torso folds), then topple back with the arms flung and the head snapping, ringing out
          const bu = win(u, 0, 0.18) * (1 - win(u, 0.18, 0.4)), top = win(u, 0.14, 0.6), f = Math.exp(-u * 2.6), r = Math.sin(u * 14)
          const hold = top * (0.45 + 0.55 * f)
          P.hip += 56 * bu; P.knee += 100 * bu; P.torsoPitch += 40 * bu - 86 * hold
          P.torsoRoll += 38 * top * f * r + 14 * hold; P.headPitch += -44 * hold; P.headRoll += 20 * f * Math.cos(u * 11)
          P.mArmOut += 100 * hold; P.oArmOut += 100 * hold; P.mArmPitch += -80 * hold; P.oArmPitch += -60 * hold * (1 + r * 0.3)
          P.hip += 50 * hold; P.knee += 70 * hold
          break
        }
        case 'guard': {
          const g = pulse(u, 0.1, 0.6)
          P.torsoPitch += 24 * g; P.hip += 34 * g; P.knee += 68 * g; P.oArmPitch += 68 * g; P.oFore += 90 * g; P.mArmPitch += 52 * g; P.mFore += 80 * g; P.headPitch += 14 * g
          break
        }
      }
    }
    this.smear = Math.min(1, smear)
    let gk = 0; for (const e of this.ev) if (e.kind === 'guard' || e.kind === 'melee') gk = Math.max(gk, e.kind === 'guard' ? pulse(e.t, 0.1, 1.0) : pulse(e.t, 0.1, 0.8))
    this.guardK += (gk - this.guardK) * (1 - Math.exp(-18 * dt))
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
    this.capLean()
    // the weapon and the shield swing a little on their own after the arm
    const lagW = this.lag * 55 + 5 * Math.sin(this.t * 7 + this.seed) * this.moveK
    for (const n of ['weapon_L', 'weapon_R', 'shield_L']) turn(this.root, this.b[n], AX.z, lagW * D * this.k)
  }

  /** hold the forward lean of the spine (pelvis to head) under a cap by turning the pelvis back: a lane skate leans at most 35
   *  degrees with the thrusters doing the work, only a dash may go deeper */
  private capLean(): void {
    const pel = this.b.pelvis, hd = this.b.head
    if (!pel || !pel.parent || !hd) return
    // the visible axis: the pelvis to the middle of everything above it (head, chest, shoulders, shield, weapons), so a plate
    // swung across the back or an arm cannon counts toward the lean like the head does
    const pa = rootPos(pel, this.root, _p).clone()
    let cx = 0, cy = 0, n = 0
    for (const o of this.upper) { rootPos(o, this.root, _p); cx += _p.x; cy += _p.y; n++ }
    cx /= n; cy /= n
    const pitch = Math.atan2(cx - pa.x, cy - pa.y) / D
    const cap = 24 + 12 * this.dashK
    if (pitch > cap) turn(this.root, pel, AX.z, (pitch - cap) * 1.3 * D * this.k)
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
    const sa = (s: string): number => (this.shieldArm === s ? 0.1 : 1)
    // a shield is carried low at the side with the plate edge-on while the machine moves (the baked fly clip lays it flat across the
    // back); the guard and the brace bring it to the front: guardK (set by the guard one-shot) takes the carry back out
    if (this.shieldArm) {
      const sh = Math.min(1, this.moveK + this.dashK) * (1 - this.guardK), sd = this.shieldArm === 'L' ? 1 : -1
      turn(r, b[`upperarm_${this.shieldArm}`], AX.z, 40 * sh * D * k)
      turn(r, b[`upperarm_${this.shieldArm}`], AX.y, sd * SHIELD_TWIST * sh * D * k)
      turn(r, b[`forearm_${this.shieldArm}`], AX.z, -10 * sh * D * k)
    }
    turn(r, b[`upperarm_${mS}`], AX.z, P.mArmPitch * sa(mS) * D * k); turn(r, b[`upperarm_${mS}`], AX.x, -side(mS) * P.mArmOut * D * k)
    turn(r, b[`forearm_${mS}`], AX.z, P.mFore * sa(mS) * D * k)
    turn(r, b[`upperarm_${oS}`], AX.z, P.oArmPitch * sa(oS) * D * k); turn(r, b[`upperarm_${oS}`], AX.x, -side(oS) * P.oArmOut * D * k)
    turn(r, b[`forearm_${oS}`], AX.z, P.oFore * sa(oS) * D * k)
    for (const s of ['L', 'R']) {
      turn(r, b[`thigh_${s}`], AX.z, P.hip * D * k); turn(r, b[`shin_${s}`], AX.z, -P.knee * D * k)
      turn(r, b[`foot_${s}`], AX.z, (P.knee - P.hip) * 0.6 * D * k)
    }
  }
}
