// REDOUBT, "Lockstep" (Dominion marksman: a rifle in the right hand, a tower shield on the left).
// Direction (docs/signatures/redoubt.md): it raises the shield and advances at a march, each footfall a heavy beat,
// the rifle firing over the shield rim on every beat; the cadence is the power-up and it quickens with each stage.
// The last step plants, the call goes out, and it drives the shield forward in one braced bash; the edge meets the
// target in slow motion, a hard frame of force punches through and the target is thrown back down the lane.
import * as THREE from 'three'
import { R } from '../util'
import { afterMixer, rootPos } from './rig'
import { at, comms, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, orbit, ribbon, win } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), S = new THREE.Vector3(), N = new THREE.Vector3()
const U1 = new THREE.Vector3(), A0 = new THREE.Vector3(), B0 = new THREE.Vector3()
const NAME = 'Shield Bash'

// the beats (seconds): the footfalls come closer together, three stages of the count
const STEPS = [1.0, 1.6, 2.15, 2.65, 3.1, 3.5, 3.86, 4.18] as const
const STAGE2 = 2.4, STAGE3 = 3.7, PLANT = 4.46, DRIVE = 5.05, SLOW = 5.6, SNAP = 6.95, HIT = 7.05
const AFTER = 8.2, HOME = 9.0, END = 9.6
/** the shield side leads a little through the march and the bash */
const TWIST = -0.22
/** how much of the way to the bash the march covers (the drive does the rest) */
const MARCH = 0.7

/** 0..1 of the march done: each step moves in the stretch before its footfall and lands on the beat */
function marchK(t: number): number {
  let k = 0
  for (let i = 0; i < STEPS.length; i++) {
    const b = STEPS[i]!, prev = i ? STEPS[i - 1]! : b - 0.6
    k += eIO(win(t, b - Math.min(0.34, 0.75 * (b - prev)), b))
  }
  return k / STEPS.length
}
/** the drive's share of the rest: most of it at full thrust, the last stretch crawls, then the snap */
function driveK(t: number): number {
  if (t < DRIVE) return 0
  if (t < SLOW) return 0.82 * eOut(win(t, DRIVE, SLOW))
  if (t < SNAP) return 0.82 + 0.16 * win(t, SLOW, SNAP)
  return 0.98 + 0.02 * eIn(win(t, SNAP, HIT))
}

// ---- the step: the rig has no walk clip the film can call, so the legs are posed by hand after the mixer ----
/** the stretch before footfall i in which the leg swings (it lands on the beat) */
const swingLen = (i: number): number => { const b = STEPS[i]!, prv = i ? STEPS[i - 1]! : b - 0.6; return Math.min(0.34, 0.75 * (b - prv)) }
/** the leg that swings on footfall i (the other one carries the weight): left on the even beats */
const swingsL = (i: number): boolean => i % 2 === 0
interface Gait { L: number; R: number; liftL: number; liftR: number; lean: number }
/** each leg's swing about the hip (radians, + forward), its knee lift (0..1) and the weight shift (-1 onto the right
 * foot, +1 onto the left) at time t. Between beats both feet are down, the front one at +a and the back one at -a. */
function gait(t: number, a: number, out: Gait): Gait {
  out.L = 0; out.R = 0; out.liftL = 0; out.liftR = 0; out.lean = 0
  for (let i = 0; i < STEPS.length; i++) {
    const b = STEPS[i]!, m = swingLen(i), sw = swingsL(i)
    const from = i === 0 ? 0 : a
    if (t >= b) { if (sw) { out.L = a; out.R = -a } else { out.R = a; out.L = -a } continue }
    if (t <= b - m) break
    const u = (t - (b - m)) / m, e = eIO(u), lift = Math.sin(Math.PI * Math.min(1, u * 1.08))
    // the swing leg comes through from behind with the knee up; the stance leg rolls back under the body as it passes
    if (sw) { out.L = lerp(-from, a, e); out.R = lerp(from, -a, e); out.liftL = lift; out.lean = -lift }
    else { out.R = lerp(-from, a, e); out.L = lerp(from, -a, e); out.liftR = lift; out.lean = lift }
    break
  }
  return out
}
const _gait: Gait = { L: 0, R: 0, liftL: 0, liftR: 0, lean: 0 }
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion()
const ZAX = new THREE.Vector3(0, 0, 1)
/** orientation of `o` in the model root's frame */
function rootQ(o: THREE.Object3D, root: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion {
  out.identity()
  for (let n: THREE.Object3D | null = o; n && n !== root; n = n.parent) out.premultiply(n.quaternion)
  return out
}
/** turn `bone` about the model's lateral axis by `ang` (on top of what the mixer posed), pivoting on its own joint */
function swingBone(root: THREE.Object3D, bone: THREE.Object3D | undefined, ang: number): void {
  if (!bone || !bone.parent || Math.abs(ang) < 1e-4) return
  rootQ(bone, root, _qa)
  _qb.setFromAxisAngle(ZAX, ang)
  rootQ(bone.parent, root, _qc).invert()
  bone.quaternion.copy(_qc.multiply(_qb).multiply(_qa))
}
/** one leg: the thigh swings, the knee folds as it lifts, the foot stays level */
function poseLeg(root: THREE.Object3D, side: 'L' | 'R', swing: number, lift: number): void {
  // (a heavy machine on short legs: a modest knee lift reads as a stride; more reads as a leap)
  const th = swing + 0.36 * lift, kn = -0.75 * lift
  swingBone(root, root.getObjectByName(`thigh_${side}`), th)
  swingBone(root, root.getObjectByName(`shin_${side}`), kn)
  swingBone(root, root.getObjectByName(`foot_${side}`), -(th + kn))
}

/** an upright frame of light the shape of the shield, flying out from `ctr` along `nrm` and opening as it goes */
function frame(c: SigCtx, ctr: THREE.Vector3, nrm: THREE.Vector3, w0: number, h0: number, grow: number, travel: number, width: number, r: number, g: number, b: number, life: number): void {
  U1.set(0, 1, 0).cross(nrm).normalize()
  const corner = (sx: number, sy: number, sc: number, mv: number): THREE.Vector3 =>
    ctr.clone().addScaledVector(U1, sx * w0 * 0.5 * sc).setY(ctr.y + sy * h0 * 0.5 * sc).addScaledVector(nrm, mv)
  const cs: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = cs[i]!, [bx, by] = cs[(i + 1) % 4]!
    c.fx.streaks.add({ a0: corner(ax, ay, 1, 0), b0: corner(bx, by, 1, 0), a1: corner(ax, ay, grow, travel), b1: corner(bx, by, grow, travel), width, width1: width * 0.25, life, r, g, b, alpha: 0.95 })
  }
}

function verdict(o: CommContext): string {
  if (o.kill) return 'Line holds. Next.'
  if (o.braced) return 'They held. Again.'
  if (o.timing === 'perfect') return 'On the count.'
  if (o.timing === 'good') return 'Off a beat. Fine.'
  return 'Lost the count.'
}

export const redoubt: SignatureDef = {
  chassis: 'redoubt',
  label: 'Lockstep',
  duration: END,
  hitAt: HIT,
  lines: o => [
    { at: 0.3, text: 'Shields up. On count.', side: 'r', pos: 'bottom' },
    { at: STAGE2 + 0.03, text: 'Step. Fire. Faster.', side: 'l', pos: 'top' },
    { at: PLANT + 0.24, text: `${o.name || NAME}!`, side: 'r', pos: 'bottom', shout: true },
    { at: HIT + 0.55, text: verdict(o), side: 'l', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir
    const Tg = c.v('Tg'); Tg.set(T.x, H.y, T.z)
    // where the bash lands: the shield face against the target's chest
    const stop = c.v('stop'); stop.copy(Tg).addScaledVector(F, -6.4 * c.k)
    const planted = c.v('planted'); planted.copy(H).lerp(stop, MARCH)
    const prev = c.v('prev')
    const p = c.pose.pos
    if (t === c.dt || prev.lengthSq() === 0) prev.copy(H)
    else prev.copy(p)
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.dim = 0.2; c.look.desat = 0; c.look.tint = null; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0; c.look.world = 1
    c.push.set(0, 0, 0)

    const M = c.src.muzzleWorld(c.v('M'))
    c.node('shield_L', S)

    c.title.text = c.name || NAME; c.title.sub = 'REDOUBT'; c.title.style = 'siege'; c.title.color = '#f2b81c'
    c.title.k = eOut3(win(t, 0.2, 0.36)); c.title.a = 1 - win(t, 1.45, 1.65)
    comms(c, redoubt.lines(c))

    // which step we are on, and the stage of the count (each stage quicker and harder)
    let beat = -1
    for (let i = 0; i < STEPS.length; i++) if (t >= STEPS[i]!) beat = i
    const stage = beat < 0 ? -1 : beat < 3 ? 0 : beat < 6 ? 1 : 2
    const heat = t < PLANT ? Math.max(0, (beat + 1) / STEPS.length) : 1
    /** the beat itself: a kick on every footfall (the frame jolts in on it) */
    const pulse = STEPS.reduce((a, b) => a + (t >= b ? kick(t, b, 0.14) : 0), 0)

    // ---- the body ----
    const mk = marchK(t), dk = driveK(t)
    // the stride: the hip travels one step's share of the march, so each leg swings through +-legA about the hip and
    // the planted foot stays put under it (the leg length is measured off the rig on the first frame)
    const root = c.src.model.root
    const leg = c.v('leg')
    if (leg.x === 0) {
      const th = root.getObjectByName('thigh_L'), ft = root.getObjectByName('foot_L')
      if (th && ft) {
        th.getWorldPosition(P); ft.getWorldPosition(Q); leg.x = Math.max(0.5, P.y - Q.y)
        // which way is the left side in the model's frame (+1 when the left hip is on +Z)
        leg.y = Math.sign(rootPos(th, root, A0).z) || -1
      } else leg.x = -1
    }
    const stride = H.distanceTo(planted) / STEPS.length
    const legA = leg.x > 0 ? Math.min(0.32, Math.asin(Math.min(0.9, stride / (2 * leg.x)))) : 0
    /** a positive roll tips the top towards +Z: onto the left leg when the left hip is on +Z */
    const lean = leg.y
    let g: Gait | null = null
    if (t < HIT) {
      p.lerpVectors(H, planted, mk)
      if (t >= DRIVE) p.lerpVectors(planted, stop, dk)
      // each step rises a little and comes down hard on the beat
      let bob = 0
      for (let i = 0; i < STEPS.length; i++) {
        const b = STEPS[i]!, prv = i ? STEPS[i - 1]! : b - 0.6, m = Math.min(0.34, 0.75 * (b - prv))
        bob += 0.45 * Math.sin(Math.PI * win(t, b - m, b)) - (0.5 + 0.06 * i) * kick(t, b, 0.16) * (t >= b ? 1 : 0)
      }
      p.y = H.y + bob
      // the weight goes over the stance foot as the other one comes through
      g = gait(t, legA, _gait)
      c.pose.roll = lean * 0.075 * g.lean
      // the plant: it sinks behind the shield and coils
      const coil = eIO(win(t, PLANT, PLANT + 0.25)) * (1 - win(t, DRIVE, DRIVE + 0.1))
      p.y -= 0.8 * coil + 1.0 * kick(t, PLANT, 0.25) * (t >= PLANT ? 1 : 0)
      if (t >= DRIVE) p.y = H.y - 0.3
      c.pose.yaw = c.yaw + TWIST * eIO(win(t, 0.1, 0.6))
      c.pose.pitch = -0.05 - 0.04 * heat + 0.1 * coil - (t >= DRIVE ? 0.18 * eOut(win(t, DRIVE, DRIVE + 0.2)) : 0)
    } else if (t < HOME) {
      p.copy(stop); p.y = H.y - 0.3
      p.addScaledVector(F, -0.7 * c.k * kick(t, HIT, 0.35))
      c.pose.yaw = c.yaw + TWIST * (1 - eIO(win(t, AFTER, HOME)))
      c.pose.pitch = lerp(-0.18, 0.0, eOut(win(t, HIT, HIT + 0.5)))
    } else {
      // home: a hop back on its thrusters
      const k = eIO(win(t, HOME, END - 0.08))
      p.lerpVectors(stop, H, k); p.y = lerp(H.y - 0.3, H.y, k) + 2.2 * c.k * Math.sin(Math.PI * k)
      c.pose.pitch = 0.12 * Math.sin(Math.PI * k)
    }
    // the legs: the march gait, the stance held through the plant, the feet trailing on the drive, back under it after
    if (leg.x > 0) {
      const gg = g ?? gait(Math.min(t, PLANT), legA, _gait)
      const drv = eIO(win(t, DRIVE, DRIVE + 0.25)), back = eIO(win(t, HIT + 0.3, AFTER)), hop = win(t, HOME, END)
      const settle = (1 - back) * (1 - hop)
      const gl = lerp(gg.L, -0.18, drv) * settle, gr = lerp(gg.R, -0.12, drv) * settle
      const ll = gg.liftL * (1 - drv), lr = gg.liftR * (1 - drv)
      afterMixer(c, () => { poseLeg(root, 'L', gl, ll); poseLeg(root, 'R', gr, lr) })
    }
    N.set(Math.cos(c.pose.yaw), 0, -Math.sin(c.pose.yaw))
    // the shield face (in front of the forearm bone)
    const face = c.v('face'); face.copy(S).addScaledVector(N, 1.0 * c.k)

    const nozzles = (scale: number, jet: number): void => {
      const life = Math.max(0.002, c.dt * c.look.world * 1.5)
      for (const nz of c.src.model.nozzles) {
        nz.getWorldPosition(Q)
        c.fx.glow(Q, scale, 1.9, 1.0, 0.3, 0.07 * c.look.world + 0.001, 1)
        if (jet > 0) {
          A0.copy(Q).addScaledVector(F, -(1 + 1.5 * jet) * c.k)
          c.fx.streaks.add({ a0: Q.clone(), b0: A0.clone(), width: (0.6 + 0.3 * jet) * c.k, width1: 0.2, life, r: 1.7, g: 0.85, b: 0.22, alpha: 0.8, hold: 1, fadeEnds: true })
          c.fx.streaks.add({ a0: Q.clone(), b0: A0.clone().lerp(Q, 0.5), width: 0.3 * c.k, life, r: 2.2, g: 1.9, b: 1.3, alpha: 1, hold: 1, fadeEnds: true })
        }
      }
    }
    /** the shield rim burns brighter with the count */
    const rim = (k: number): void => {
      U1.set(0, 1, 0).cross(N).normalize()
      const life = Math.max(0.002, c.dt * c.look.world * 1.5)
      const top = A0.copy(face).setY(face.y + 2.0 * c.k)
      c.fx.streaks.add({ a0: top.clone().addScaledVector(U1, -1.1 * c.k), b0: top.clone().addScaledVector(U1, 1.1 * c.k), width: (0.15 + 0.3 * k) * c.k, life, r: 2.0, g: 1.2 + 0.5 * k, b: 0.3 + 0.5 * k, hold: 1, fadeEnds: true })
      c.fx.glow(face, (0.8 + 1.4 * k) * c.k, 1.7, 0.95 + 0.4 * k, 0.25 + 0.5 * k, 0.07 * c.look.world + 0.001, 0.9)
    }

    // ---- the shots ----
    if (t < STEPS[0]! - 0.1) {
      // 1 SHIELD UP: low on the front flank; the shield comes up across the front and locks
      at(c.cam.pos, c, H, 14, 13, 1.1); at(c.cam.target, c, H, 1, 0, lerp(3.6, 4.6, eIO(win(t, 0.2, 0.9))))
      c.cam.fov = 40; c.cam.roll = -0.06
      c.once('guard0', 0.08, () => c.play('guard'))
      c.once('lock', 0.42, () => {
        c.fx.sparks(face, 24, 1.8, 1.0, 0.35, 10, 0.45, 0.18); c.fx.glow(face, 4 * c.k, 1.8, 1.0, 0.3, 0.2, 1)
        c.fx.ring(P.set(H.x, 0.25, H.z), 0xf2b81c, 2, 14, 0.5, 0.9); c.fx.shake = Math.max(c.fx.shake, 0.35); c.sound('weapon.shield')
      })
      rim(0.1 * win(t, 0.42, 0.6))
    } else if (t < STAGE2) {
      // 2 THE COUNT, FIRST STAGE: a fixed camera low on the flank; it marches across and towards us, a jolt on
      // every footfall, the tracers going out over the shield
      const k = win(t, STEPS[0]! - 0.1, STAGE2)
      // (a little higher, and aimed above it: the legs read in profile and the head clears the title band)
      at(c.cam.pos, c, H, 13, 17, 2.6); c.cam.target.copy(p).lerp(planted, 0.25).setY(H.y + 5.6 * c.k)
      c.cam.fov = 48 - 3 * pulse; c.cam.roll = 0.04
      void k
      c.look.lines = 0.15 + 0.2 * k
      rim(heat)
    } else if (t < STAGE3) {
      // 3 SECOND STAGE: low ahead on the flank, it marches at the lens; the tracers go past us to the target
      const k = win(t, STAGE2, STAGE3)
      at(c.cam.pos, c, Tg, -3, 9.5, 1.3); c.cam.target.copy(p).setY(H.y + 4.2 * c.k)
      c.cam.fov = lerp(34, 30, k) - 2.5 * pulse; c.cam.roll = -0.05
      c.look.lines = 0.35 + 0.2 * k; c.look.tint = [1.06, 0.99, 0.9]
      rim(heat)
    } else if (t < PLANT) {
      // 4 THIRD STAGE: over the rifle shoulder, the target peppered down the lane; every beat jolts the frame
      const k = win(t, STAGE3, PLANT)
      const j = STEPS.slice(6).reduce((a, b) => a + kick(t, b, 0.18) * (t >= b ? 1 : 0), 0)
      at(c.cam.pos, c, p, -6, 5.5, 6.8 - 0.2 * j); at(c.cam.target, c, p, 16, -1.2, 4.4)
      c.cam.target.lerp(T, 0.35)
      c.cam.fov = lerp(38, 33, k) - 2 * pulse; c.cam.roll = 0.05 + 0.02 * j
      c.look.lines = 0.6; c.look.tint = [1.1, 0.98, 0.86]
      rim(heat)
    } else if (t < DRIVE) {
      // 5 THE PLANT: low on the front flank, close; the last step plants and it coils behind the shield for the call
      const k = win(t, PLANT, DRIVE)
      at(c.cam.pos, c, p, 13, 11, 1.4); at(c.cam.target, c, p, 2, 0, 4.0)
      c.cam.fov = lerp(38, 32, eIO(k)); c.cam.roll = 0.05 + Math.sin(t * 80) * 0.004
      c.look.world = lerp(1, 0.45, win(t, PLANT + 0.25, PLANT + 0.35)); c.look.tint = [1.12, 0.97, 0.84]; c.look.lines = 0.6 + 0.4 * k
      rim(1)
      nozzles(2 + 2.5 * k, k)
    } else if (t < SLOW) {
      // 6 THE DRIVE: wide on the flank; thrusters blast and the shield goes forward
      const mid = Q.copy(planted).lerp(Tg, 0.5)
      at(c.cam.pos, c, mid, -1, 23, 2.4); c.cam.target.copy(mid).setY(H.y + 3.8 * c.k)
      c.cam.fov = 40; c.cam.roll = 0
      c.look.lines = 1; c.look.tint = [1.1, 0.98, 0.86]
      rim(1); nozzles(5, 2.5)
      ribbon(c, A0.copy(prev).setY(face.y), B0.copy(p).setY(face.y), 2.6, 1.5, 0.85, 0.25, 0.35, true)
    } else if (t < HIT) {
      // 7 THE EDGE: bullet time, low and close round the gap between the shield edge and the target
      const k = win(t, SLOW, SNAP)
      const mid = Q.copy(face).lerp(T, 0.5).setY(H.y)
      orbit(c.cam.pos, c, mid, lerp(0.35, -0.2, eIO(k)), 20, 1.4); c.cam.target.copy(mid).setY(H.y + 3.8 * c.k)
      c.cam.fov = t < SNAP ? lerp(40, 33, k) : lerp(33, 27, win(t, SNAP, HIT)); c.cam.roll = lerp(-0.06, 0.03, k)
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.45; c.look.tint = [1.14, 0.96, 0.84]
      const thump = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.45, 0.22) + 0.9 * kick(t, SLOW + 0.85, 0.18)
      c.look.lines = 0.15 + 0.6 * thump; c.look.dim = 0.26 + 0.12 * thump
      rim(1); nozzles(4, 1.5)
      c.once('slow', SLOW, () => c.sound('strike.windup'))
      if (c.braced) c.once('guard-t', SLOW + 0.35, () => c.playTarget('guard'))
      for (const a of [SLOW + 0.3, SLOW + 0.7]) c.once(`ripple${a}`, a, () => frame(c, P.copy(face).addScaledVector(N, 0.8 * c.k), N, 2.6 * c.k, 4.6 * c.k, 1.25, 2.5 * c.k, 0.25, 1.6, 1.3, 0.8, 0.5))
      c.once('last-glint', SNAP - 0.12, () => { glint(c, P.copy(face).setY(face.y + 2.0 * c.k).addScaledVector(N, 0.3 * c.k), 6, 2.0, 1.6, 0.9, 0.3); c.fx.flash = Math.max(c.fx.flash, 0.05) })
      if (t >= SNAP) { c.look.desat = 0.2; c.look.lines = 1 }
    } else if (t < AFTER) {
      // 8 THROWN BACK: low and wide on the flank, the target sliding away down the lane, sparks off its feet
      const k = win(t, HIT, AFTER)
      const mid = Q.copy(stop).lerp(Tg, 0.75)
      at(c.cam.pos, c, mid, lerp(-2, 3, eOut(k)), lerp(22, 27, eOut(k)), 2.0); c.cam.target.copy(mid).addScaledVector(F, 3 * c.k * eOut(k)).setY(H.y + 3.6 * c.k)
      c.cam.fov = 38; c.cam.roll = -0.03
      c.look.world = t < HIT + 0.07 ? 0.02 : t < HIT + 0.55 ? 0.3 : 1
      c.look.invert = t < HIT + 0.06 ? 1 : 0
      c.look.tint = [1.1, 0.97, 0.86]
      rim(1 - 0.5 * k)
    } else {
      // 9 THE LINE: low behind the Redoubt, the shield still up and the rifle smoking; then it hops back to its post
      const k = win(t, AFTER, END)
      at(c.cam.pos, c, H, -18, -9, 3.6); c.cam.target.copy(H).lerp(p, 0.7).setY(H.y + 4 * c.k)
      c.cam.target.lerp(Tg, t < HOME ? 0.25 : 0.25 * (1 - win(t, HOME, END)))
      c.cam.fov = lerp(40, 36, eIO(k)); c.cam.roll = 0.03
      c.look.tint = [1.06, 0.98, 0.9]
      if (c.fx.q.smoke && R.next() < 0.5) c.fx.smoke.emit({ x: M.x, y: M.y, z: M.z, vx: R.sym(0.4), vy: R.range(1.5, 3), vz: R.sym(0.4), life: 1.4, size0: 0.5, size1: 2.4, r0: 0.7, g0: 0.7, b0: 0.7, a0: 0.35, drag: 1.2 })
      if (t > HOME) nozzles(2.4, 0.8)
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
    }

    if (t >= STEPS[0]! && t < PLANT) { c.look.lines = Math.max(c.look.lines, 0.15 + 0.5 * heat) + 0.4 * pulse; c.look.dim = 0.2 + 0.08 * pulse }

    // ---- the count: a footfall and a shot on every beat ----
    STEPS.forEach((b, i) => {
      c.once(`step${i}`, b, () => {
        const st = i < 3 ? 0 : i < 6 ? 1 : 2
        c.node(i % 2 ? 'foot_R' : 'foot_L', P); P.y = 0.3
        dust(c, P, 9 + 4 * st, 0.7 + 0.3 * st)
        c.fx.ring(Q.set(P.x, 0.25, P.z), 0xf2b81c, 1, (7 + 4 * st) * c.k, 0.4, 0.75)
        c.fx.debrisSpray(P.setY(0.5), 4 + 3 * st, 0.5)
        c.fx.shake = Math.max(c.fx.shake, 0.2 + 0.12 * st)
        c.sound(i === 0 || i === 3 || i === 6 ? (i === 3 ? 'ability' : 'strike.segment') : 'launch.land')
        // the stage changes: a flash on the shield and the ring widens
        if (i === 0 || i === 3 || i === 6) {
          c.fx.glow(face, (3 + 1.5 * st) * c.k, 2.0, 1.2 + 0.2 * st, 0.35 + 0.3 * st, 0.25, 1)
          c.fx.flash = Math.max(c.fx.flash, 0.04 + 0.03 * st)
          c.fx.pulse(face, 0xffb040, 10 + 10 * st, 0.35)
        }
      })
      c.once(`shot${i}`, b + 0.05, () => {
        const st = i < 3 ? 0 : i < 6 ? 1 : 2
        c.play('shoot')
        c.fx.glow(M, (2.2 + 0.7 * st) * c.k, 2.0, 1.5, 0.7, 0.1, 1)
        c.fx.flash = Math.max(c.fx.flash, 0.025 + 0.015 * st)
        c.fx.sparks(M, 6 + 3 * st, 1.8, 1.2, 0.5, 9, 0.25, 0.14)
        const aim = Q.copy(T).set(T.x + R.sym(1.5), T.y + R.sym(1.8), T.z + R.sym(1.5))
        const d = c.fx.tracer(M, aim, 2.0, 1.4, 0.55, 150, 7 + 2 * st, 0.55 + 0.15 * st)
        // the flash over the rim: a short tongue of fire out of the muzzle
        c.fx.streaks.add({ a0: M.clone(), b0: M.clone().addScaledVector(N, (1.6 + 0.4 * st) * c.k), width: (0.7 + 0.2 * st) * c.k, width1: 0.1, life: 0.07, r: 2.2, g: 1.7, b: 0.8, fadeEnds: true })
        const hitP = aim.clone()
        c.fx.after(d, () => {
          c.fx.ricochet(hitP, -F.x, 0.2, -F.z, 1.8, 1.2, 0.5)
          c.fx.sparks(hitP, 10 + 6 * st, 1.9, 1.3, 0.5, 12, 0.4, 0.2); c.fx.glow(hitP, (2 + st) * c.k, 2.0, 1.4, 0.6, 0.12, 1)
          if (st === 2) c.fx.explosion(hitP, 0.8)
        })
        c.sound('weapon.autocannon')
      })
    })

    // ---- the plant and the drive ----
    c.once('plant', PLANT, () => {
      P.copy(p).setY(0.3)
      dust(c, P, 22, 1.4); c.fx.scorch(P, 7); c.fx.debrisSpray(P.setY(0.6), 18, 0.9)
      c.fx.ring(Q.set(p.x, 0.25, p.z), 0xffc070, 2, 26, 0.55, 1)
      c.fx.sparks(face, 30, 1.8, 1.1, 0.4, 12, 0.5, 0.2)
      c.fx.flash = Math.max(c.fx.flash, 0.12); c.fx.shake = Math.max(c.fx.shake, 0.8)
      c.play('guard'); c.sound('launch.land')
    })
    c.once('drive', DRIVE, () => {
      for (const nz of c.src.model.nozzles) { nz.getWorldPosition(Q); c.fx.explosion(Q.clone().addScaledVector(F, -1.2 * c.k), 1.3) }
      // no smoke here: it would hang over the crawl
      c.fx.debrisSpray(P.copy(planted).setY(0.5), 14, 0.8); c.fx.ring(Q.set(planted.x, 0.25, planted.z), 0xffc070, 2, 24, 0.5, 1)
      c.fx.flash = Math.max(c.fx.flash, 0.15); c.fx.shake = Math.max(c.fx.shake, 0.8); c.fx.chroma = 0.6
      c.sound('launch.whoosh')
    })
    c.once('guard2', SLOW - 0.2, () => c.play('guard'))

    // ---- the bash ----
    c.once('hit', HIT, () => {
      c.land(H)
      const s = c.power
      P.copy(face).addScaledVector(N, 0.6 * c.k)
      frame(c, P.clone(), N, 2.8 * c.k, 5.0 * c.k, 2.6 * s, 22 * c.k * s, 1.1, 2.2, 1.7, 0.8, 0.6)
      c.fx.after(0.05, () => frame(c, P.clone(), N, 2.4 * c.k, 4.4 * c.k, 2.0 * s, 15 * c.k * s, 0.7, 2.0, 1.2, 0.35, 0.5))
      c.fx.glow(P, 8 * s, 2.2, 1.8, 1.2, 0.1, 1)
      c.fx.explosion(T, 1.4 * s, 1.0)
      c.fx.sparks(T, 50, 1.9, 1.3, 0.5, 18, 0.7, 0.22)
      c.fx.ring(Q.set(T.x, 0.3, T.z), 0xffffff, 2, 38 * s, 0.4, 1)
      c.fx.after(0.07, () => c.fx.ring(new THREE.Vector3(T.x, 0.3, T.z), 0xffb040, 2, 28 * s, 0.7, 1))
      dust(c, Q.set(T.x, 0.3, T.z), 18 * s, 1.2); c.fx.scorch(Q, 9)
      c.fx.pulse(T, 0xffc060, 36 * s, 0.5)
      c.fx.flash = Math.max(c.fx.flash, 0.24); c.fx.shake = Math.max(c.fx.shake, 1.5 * s); c.fx.chroma = 1
      c.playTarget(c.braced ? 'guard' : 'hit')
      c.sound('weapon.shield')
    })
    // thrown back: the target slides away, its feet tearing sparks off the deck
    const thrown = t >= HIT ? (1 - kick(t, HIT, 0.55)) * (1 - eIO(win(t, AFTER + 0.3, HOME + 0.3))) : 0
    c.push.copy(F).multiplyScalar(7.5 * c.k * c.power * thrown)
    if (t >= HIT && t < AFTER && c.tgt) {
      P.copy(c.tgt.root.position).add(c.push).setY(0.4)
      if (R.next() < 0.7) c.fx.sparks(P, 2, 1.8, 1.0, 0.35, 7, 0.4, 0.18)
      const sc = c.v('scorchAt')
      if (sc.lengthSq() === 0 || sc.distanceTo(P) > 3 * c.k) { c.fx.scorch(P.clone().setY(0), 3); sc.copy(P) }
      motes(c, Q.copy(T).add(c.push), 1, 3 * c.k, 1.6, 0.9, 0.3, { vy: 2, life: 1, size: 0.3, drift: 3, gravity: 3 })
    }
    // the white flash decays in world time and the release runs at world 0.3: held to the impact frames, then brought
    // back within about 0.15 s
    if (t >= HIT + 0.07) c.fx.flash = Math.min(c.fx.flash, lerp(0.12, 0.02, win(t, HIT + 0.07, HIT + 0.2)))
    c.badge.k = win(t, HIT + 0.08, HIT + 0.2) * (1 - win(t, AFTER - 0.2, AFTER - 0.05))
  },
}
