// HARRIER, "Talon Rake" (Concord raider: rifle in the right hand, a left-fist punch, light and very fast low down).
// Direction (docs/signatures/harrier.md): the strafing run. It turns and boosts away low across the field through three
// burns (the camera whip-pans after it, rides alongside, waits outside the turn), brakes round in a hard bank at
// ground height, lines up nose-on and hits the throttle with the rifle firing: a stream of rounds walks a line of
// eruptions up the floor to the target. The last metres crawl in slow motion as the left fist is driven into it;
// it vaults up over the target, wings round in a climbing turn and drops back onto its spot.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, converge, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, ribbon, win, yawOf } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), W = new THREE.Vector3(), V = new THREE.Vector3(), N = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)
const NAME = 'Talon Rake'

// the beats (seconds)
const IGNITE = 0.6, BURN = 1.5, BANK = 2.4, LINEUP = 3.4, FIRE = 4.65, SLOW = 6.25, SNAP = 7.0, HIT = 7.1
const CLIMB = 8.1, LAND = 9.0, END = 9.6
/** the run-in, in machine-relative units */
const RUN = 42
/** one round every ROUND seconds; the stream stops GAP seconds before the crawl */
const ROUND = 0.065, GAP = 0.3

function bez(out: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, c2: THREE.Vector3, d: THREE.Vector3, u: number): THREE.Vector3 {
  const v = 1 - u
  return out.set(0, 0, 0).addScaledVector(a, v * v * v).addScaledVector(b, 3 * v * v * u).addScaledVector(c2, 3 * v * u * u).addScaledVector(d, u * u * u)
}
/** the outbound arc's progress: the ignition, a second burn, the brake round the bank (speed falls to the line-up) */
function arcK(t: number): number {
  if (t < BURN) return 0.22 * eIn(win(t, IGNITE, BURN))
  if (t < BANK) return 0.22 + 0.4 * win(t, BURN, BANK)
  return 0.62 + 0.38 * eOut(win(t, BANK, LINEUP))
}
/** the run-in's progress from the line-up mark to the punch: accelerating, the crawl, the snap */
function runK(t: number): number {
  if (t < SLOW) { const x = win(t, LINEUP, SLOW); return 0.82 * (0.3 * x + 0.7 * x * x) }
  if (t < SNAP) return 0.82 + 0.1 * win(t, SLOW, SNAP)
  return 0.92 + 0.08 * eIn(win(t, SNAP, HIT))
}
function worldAt(t: number): number {
  if (t < SLOW) return 1
  if (t < SNAP) return 0.05
  if (t < HIT) return 1
  if (t < HIT + 0.08) return 0.02
  if (t < HIT + 0.55) return 0.3
  return 1
}

/** where it is at time t (the arc, the run); after the hit, `du` ahead along the climb home */
function path(c: SigCtx, t: number, out: THREE.Vector3, du = 0): THREE.Vector3 {
  if (t < IGNITE) return out.copy(c.home)
  if (t < LINEUP) return bez(out, c.home, c.v('B1'), c.v('B2'), c.v('S0'), arcK(t))
  if (t < HIT) return out.lerpVectors(c.v('S0'), c.v('PP'), runK(t))
  return bez(out, c.v('PP'), c.v('C1'), c.v('C2'), c.home, Math.min(1, c.v('clock').y + du))
}

/** a round landing: a short, tight spike of fire and grit thrown up from the floor, and a burning point left behind
 * (kept compact so a stream of them reads as a line of separate hits, not one white wall) */
function erupt(c: SigCtx, p: THREE.Vector3, s: number, big: boolean): void {
  const fx = c.fx, k = c.k
  fx.glow(p, 2.6 * s * k, 2.0, 1.35, 0.7, 0.13, 1)
  fx.glow(p, 1.1 * s * k, 2.2, 2.2, 2.2, 0.08, 1)
  fx.sparks(p, big ? 16 : 9, 1.8, 1.1, 0.5, 11, 0.5, 0.2)
  // a spike of light and grit thrown straight up out of the floor
  const h = (3.2 + R.next() * 2.2) * k * s * (big ? 1.3 : 1)
  fx.streaks.add({ a0: p.clone(), b0: p.clone().setY(p.y + h * 0.5), a1: p.clone().setY(p.y + h * 0.2), b1: p.clone().setY(p.y + h), width: 0.6 * k * s, width1: 0.15 * k, life: 0.3, r: 2.0, g: 1.4, b: 0.75, fadeEnds: true })
  const n = fx.n(big ? 7 : 4)
  for (let i = 0; i < n; i++) fx.add.emit({ x: p.x + R.sym(0.5), y: p.y + 0.3, z: p.z + R.sym(0.5), vx: R.sym(2.5), vy: R.range(7, 13) * s, vz: R.sym(2.5), life: R.range(0.45, 0.7), size0: 1.0 * s * k, size1: 2.0 * s * k, r0: 1.0, g0: 0.48, b0: 0.14, r1: 0.3, g1: 0.08, b1: 0.03, a0: 0.55, drag: 2.4, gravity: 12, spin: R.sym(2) })
  // the burning point it leaves on the floor: the line of them stays lit behind the walk
  fx.add.emit({ x: p.x, y: p.y + 0.35, z: p.z, life: 1.6, size0: 2.3 * k * s, size1: 1.4 * k * s, r0: 2.0, g0: 0.85, b0: 0.25, r1: 0.9, g1: 0.25, b1: 0.06, a0: 0.85 })
  if (fx.q.smoke && big) for (let i = 0; i < fx.n(1); i++) fx.smoke.emit({ x: p.x + R.sym(0.8), y: p.y + 0.6, z: p.z + R.sym(0.8), vx: R.sym(1.5), vy: R.range(2, 4), vz: R.sym(1.5), life: R.range(0.8, 1.2), size0: 1.6 * s * k, size1: 3.6 * s * k, r0: 0.36, g0: 0.33, b0: 0.3, a0: 0.4, drag: 1.8, spin: R.sym(1) })
  if (big) { fx.ring(P.copy(p).setY(p.y + 0.1), 0xffc080, 0.5, 5 * s * k, 0.4, 0.7); fx.debrisSpray(p, 6, 0.6) }
}

function verdict(o: CommContext): string {
  if (o.kill) return 'Scratch one.'
  if (o.braced) return 'Tough one. Again.'
  if (o.timing === 'perfect') return 'Straight line. Done.'
  if (o.timing === 'good') return 'Good pass.'
  return 'Ugly pass.'
}

export const harrier: SignatureDef = {
  chassis: 'harrier',
  label: 'Strafing Run',
  duration: END,
  hitAt: HIT,
  lines: o => [
    { at: 0.3, text: 'Low and loud. Go.', side: 'l', pos: 'bottom' },
    { at: 2.45, text: 'Guns hot. Hold still.', side: 'r', pos: 'bottom' },
    { at: FIRE - 0.02, text: `${o.name || NAME}!`, side: 'l', pos: 'bottom', shout: true },
    { at: HIT + 0.5, text: verdict(o), side: 'r', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir, S = c.side, k = c.k
    const cr = c.col.r, cg = c.col.g, cb = c.col.b
    const world = worldAt(t)
    const fl = (x: number): number => x * Math.max(0.02, world)
    // fixed marks for this run: the run-in comes at the target nose-on, diagonally across the lane from the camera flank
    // (the open middle of the field), so the arc out and round never comes near its own Bastion behind it
    const Tg = c.v('Tg').set(T.x, H.y, T.z)
    const Rd = c.v('Rd').copy(F).multiplyScalar(0.72).addScaledVector(S, -0.69).normalize()
    const right = c.v('right').crossVectors(Rd, UP).normalize()
    const skim = H.y + 1.2 * k
    // the punch mark: in front of the target, its left fist on the target's centre line
    const PP = c.v('PP').copy(Tg).addScaledVector(Rd, -5.2 * k).addScaledVector(right, 0.5 * k).setY(skim)
    const S0 = c.v('S0').copy(PP).addScaledVector(Rd, -RUN * k)
    c.v('B1').copy(H).addScaledVector(F, -5 * k).addScaledVector(S, 12 * k).setY(H.y + 1.5 * k)
    c.v('B2').copy(S0).addScaledVector(Rd, -16 * k)
    // the climb home: up over the target, round in a wide turn on the camera flank, down onto its spot
    c.v('C1').copy(PP).addScaledVector(Rd, 7 * k).setY(H.y + 15 * k)
    c.v('C2').copy(H).addScaledVector(S, 20 * k).addScaledVector(F, 6 * k).setY(H.y + 18 * k)
    const Es = c.v('Es'), Tb = c.v('Tb').copy(Tg).addScaledVector(Rd, -1.5 * k)
    // a clock that runs at world speed after the hit (the hit-stop holds it too)
    const clock = c.v('clock')
    if (t >= HIT) { clock.x += c.dt * Math.max(world, 0.02); clock.y = eIO(Math.min(1, clock.x / (LAND - HIT - 0.15))) }

    const p = c.pose.pos, prev = c.v('prev'), pt = c.v('pt')
    prev.copy(pt)
    path(c, t, p); pt.copy(p)
    if (t <= c.dt * 1.5) prev.copy(p)
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.dim = 0.2; c.look.desat = 0; c.look.tint = null; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0; c.look.world = world
    c.push.set(0, 0, 0)

    c.title.text = c.name || NAME; c.title.sub = 'HARRIER'; c.title.style = 'sky'; c.title.color = '#8fe6ff'
    c.title.k = eOut3(win(t, 0.1, 0.3)); c.title.a = 1 - win(t, 1.15, 1.35)
    comms(c, harrier.lines(c))

    // heading, bank and lean from the path itself
    const dirAt = (out: THREE.Vector3, ahead = 1): THREE.Vector3 => { path(c, Math.min(END, t + 0.03 * ahead), Q, 0.012 * ahead); return out.copy(Q).sub(p) }
    const nozzles = (scale: number, sparks: number): void => {
      for (const n of c.src.model.nozzles) { n.getWorldPosition(Q); c.fx.glow(Q, scale, cr * 1.3, cg * 1.3, cb * 1.7, 0.08, 0.95); if (sparks) c.fx.sparks(Q, sparks, cr, cg, cb * 1.4, 7, 0.3, 0.16) }
    }
    /** the floor under it torn up as it skims: grit thrown back and out */
    const wake = (rate: number, strength: number): void => {
      if (R.next() > rate) return
      P.copy(p).setY(0.3)
      c.fx.add.emit({ x: P.x + R.sym(1), y: P.y, z: P.z + R.sym(1), vx: R.sym(6), vy: R.range(2, 6) * strength, vz: R.sym(6), life: 0.5, size0: 1.2, size1: 2.4, r0: 0.5, g0: 0.55, b0: 0.65, a0: 0.4, drag: 2.5 })
      if (c.fx.q.smoke) c.fx.smoke.emit({ x: P.x + R.sym(1.5), y: P.y + 0.4, z: P.z + R.sym(1.5), vx: R.sym(4), vy: R.range(1, 3), vz: R.sym(4), life: R.range(0.8, 1.3), size0: 1.8 * strength, size1: 5 * strength, r0: 0.42, g0: 0.4, b0: 0.38, a0: 0.4, drag: 2.0, spin: R.sym(1) })
    }

    if (t < IGNITE) {
      // 1 OPENING: on the floor in front of it, looking up; it crouches, then pivots away on its heel
      const kk = win(t, 0, IGNITE)
      p.y -= 0.6 * k * eIO(win(t, 0.15, 0.45))
      c.pose.pitch = 0.08 * eIO(win(t, 0.15, 0.45))
      V.copy(c.v('B1')).sub(H); V.y = 0
      let dy = yawOf(V) - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy))
      c.pose.yaw = c.yaw + dy * eIO(win(t, 0.4, IGNITE))
      // far enough back, and aimed over its head, that it stands in the lower two thirds under the title card
      at(c.cam.pos, c, H, 14, 17, 0.6); at(c.cam.target, c, H, 0, 0, 6.1 + 0.3 * kk)
      c.cam.fov = lerp(44, 40, eIO(kk)); c.cam.roll = 0.08
      c.look.lines = 0.3
      nozzles(1.5 + 2 * kk, 0)
      c.once('open', 0.04, () => { c.fx.ring(P.set(H.x, 0.2, H.z), 0x9fe8ff, 2, 12, 0.5, 0.8); c.sound('strike.windup') })
    } else if (t < LINEUP) {
      // 2 THREE BURNS: the ignition (whip-pan), the second burn (alongside), the brake round the bank (outside the turn)
      dirAt(V)
      const hz = Math.hypot(V.x, V.z)
      const yaw = hz > 1e-4 ? yawOf(V) : c.yaw
      c.pose.yaw = yaw
      // bank from the turn rate
      path(c, Math.min(LINEUP, t + 0.06), W); W.sub(Q)
      const turn = V.x * W.z - V.z * W.x
      const bank = Math.min(1.25, Math.abs(turn) / Math.max(1e-4, V.lengthSq()) * 9)
      c.pose.roll = Math.sign(turn) * bank * (t < BANK ? 0.6 : 1)
      c.pose.pitch = -0.55 + 0.25 * win(t, LINEUP - 0.4, LINEUP)
      const stage = t < BURN ? 0 : t < BANK ? 1 : 2
      nozzles(2.6 + stage * 1.4, 1 + stage)
      ribbon(c, P.copy(prev).setY(prev.y + 4 * k).clone(), p.clone().setY(p.y + 4 * k), 0.5 * k, cr, cg, cb * 1.2, 0.35, false)
      wake(0.7, 1 + 0.4 * stage)
      for (const [i, a] of [IGNITE, BURN, BANK].entries()) {
        c.once(`burn${i}`, a, () => {
          const q = P.copy(p).setY(0.3)
          dust(c, q, 12 + i * 6, 0.7 + i * 0.3); c.fx.ring(q, 0x9fe8ff, 2, (14 + i * 8) * k, 0.45, 0.85)
          for (const n of c.src.model.nozzles) { n.getWorldPosition(Q); c.fx.glow(Q, 6 + i * 2.5, cr * 2, cg * 2, cb * 2.4, 0.25, 1); c.fx.sparks(Q, 12 + i * 8, cr * 1.4, cg * 1.4, cb * 1.8, 12, 0.4, 0.18) }
          c.fx.flash = Math.max(c.fx.flash, 0.05 + i * 0.04); c.fx.shake = Math.max(c.fx.shake, 0.3 + i * 0.2); c.fx.chroma = 0.3 + i * 0.2
          c.sound(i === 0 ? 'launch.whoosh' : 'strike.segment')
        })
      }
      if (t < BURN) {
        // 2a the ignition: the camera stays by home and whips round after it
        at(c.cam.pos, c, H, 14, 17, 1.2)
        c.cam.target.copy(H).setY(H.y + 6 * k).lerp(P.copy(p).setY(p.y + 4.5 * k), eOut(win(t, IGNITE, IGNITE + 0.25)))
        c.cam.fov = lerp(40, 50, win(t, IGNITE, BURN)); c.cam.roll = 0.08 - 0.2 * win(t, IGNITE, BURN)
        c.look.lines = 0.6
      } else if (t < BANK) {
        // 2b the second burn: riding alongside at its speed, low, on the outside of the arc
        V.normalize(); N.crossVectors(V, UP).normalize()
        if (N.dot(P.copy(p).sub(c.v('B2'))) < 0) N.negate()
        c.cam.pos.copy(p).addScaledVector(N, 11 * k).addScaledVector(V, -3 * k); c.cam.pos.y = H.y + 1.8 * k
        c.cam.target.copy(p).addScaledVector(V, 4 * k); c.cam.target.y = p.y + 3 * k
        c.cam.fov = 48; c.cam.roll = -0.1
        c.look.lines = 0.85
      } else {
        // 2c the bank: low outside the turn; it brakes round in front of the lens, the wingtip near the floor
        const Bc = c.v('Bcam')
        c.once('bcam', BANK, () => { bez(Bc, H, c.v('B1'), c.v('B2'), S0, 0.86); P.copy(Bc).sub(Tg).setY(0).normalize(); Bc.addScaledVector(P, 20 * k).setY(H.y + 1.2 * k) })
        c.cam.pos.copy(Bc); c.cam.target.copy(p).setY(p.y + 3 * k)
        c.cam.fov = lerp(46, 38, win(t, BANK, LINEUP)); c.cam.roll = 0.06
        c.look.lines = 0.5
        c.once('scrape', BANK + 0.35, () => { c.fx.sparks(P.copy(p).setY(0.4), 40, 1.6, 1.3, 1.0, 14, 0.5, 0.18); c.fx.ring(P, 0xdff8ff, 1, 12 * k, 0.4, 0.8); c.sound('launch.land') })
        if (t > BANK + 0.3 && t < BANK + 0.8) c.fx.sparks(P.copy(p).setY(0.4), 2, 1.6, 1.3, 1.0, 10, 0.4, 0.16)
      }
    } else if (t < HIT) {
      // 3 THE LINE-UP, 4 THE RUN, 5 THE CRAWL
      c.pose.yaw = yawOf(Rd)
      const slow = t >= SLOW && t < SNAP
      c.pose.pitch = t < SLOW ? lerp(-0.3, -0.62, win(t, LINEUP, FIRE)) : -0.45
      c.pose.roll = 0.06 * Math.sin(t * 7)
      nozzles(t < FIRE ? 3 + 2 * win(t, LINEUP, FIRE) : 5.5, slow ? 0 : 2)
      if (!slow) { ribbon(c, P.copy(prev).setY(prev.y + 4 * k).clone(), p.clone().setY(p.y + 4 * k), 0.6 * k, cr, cg, cb * 1.2, 0.35, false); wake(0.9, 1.4) }
      c.src.muzzleWorld(W)
      if (t < FIRE) {
        // nose-on: ahead of it and low, looking back; the rifle comes up and the muzzle charges
        const kk = win(t, LINEUP, FIRE)
        c.cam.pos.copy(p).addScaledVector(Rd, 26 * k).addScaledVector(right, 5 * k); c.cam.pos.y = H.y + 1.4 * k
        c.cam.target.copy(p).setY(p.y + 3.5 * k)
        c.cam.fov = lerp(40, 30, eIO(kk)); c.cam.roll = -0.05
        c.look.lines = 0.3 + 0.5 * kk; c.look.tint = [0.96, 1.0, 1.08]
        c.fx.glow(W, 1.5 + 3 * eIO(kk), cr * 1.6, cg * 1.7, cb * 2, 0.07, 1)
        converge(c, W, 2, 5 - 2 * kk, cr * 1.4, cg * 1.4, cb * 1.8, 0.25, 0.3)
        c.once('clip-shoot', LINEUP + 0.35, () => c.play('shoot'))
        c.once('charge', LINEUP + 0.4, () => c.sound('ability'))
        c.once('eyes', FIRE - 0.45, () => { glint(c, P.copy(p).addScaledVector(Rd, 1 * k).setY(p.y + 6 * k), 2.4, cr * 1.3, cg * 1.3, cb * 1.6, 0.45) })
        c.fx.flash = Math.max(c.fx.flash, 0.12 * eIn(win(t, FIRE - 0.1, FIRE)))
      } else if (t < SLOW) {
        // the run: broadside to the line and a little above it, tracking slowly along it: the Harrier comes in from
        // the left, the rounds walk their line of eruptions across the floor ahead of it to the target on the right
        const kk = win(t, FIRE, SLOW)
        const L0 = Q.copy(S0).addScaledVector(Rd, 8 * k)
        const M = W.lerpVectors(L0, Tg, lerp(0.5, 0.72, eIO(kk)))
        c.cam.pos.copy(M).addScaledVector(right, 32 * k); c.cam.pos.y = H.y + 8.5 * k
        c.cam.target.copy(M).lerp(p, 0.06); c.cam.target.y = H.y + 2.6 * k
        c.cam.fov = 48; c.cam.roll = 0.03 + Math.sin(t * 40) * 0.003
        c.src.muzzleWorld(W)
        c.look.lines = 1
        c.fx.shake = Math.max(c.fx.shake, 0.18)
        for (const a of [FIRE + 0.55, FIRE + 1.1]) c.once(`reshoot${a}`, a, () => c.play('shoot'))
        c.once('clip-punch', SLOW - 0.3, () => c.play('melee'))
      } else {
        // bullet time from the flank: the fist closing on the target, the last eruptions hanging in the air behind it
        const k2 = win(t, SLOW, HIT)
        const mid = P.copy(p).lerp(Tg, 0.5).setY(H.y + 4.5 * k)
        c.cam.pos.copy(mid).addScaledVector(right, lerp(27, 24, k2) * k).addScaledVector(Rd, lerp(-3, 2, eIO(k2)) * k); c.cam.pos.y = H.y + 2.4 * k
        c.cam.target.copy(mid)
        c.cam.fov = t < SNAP ? lerp(42, 36, win(t, SLOW, SNAP)) : lerp(36, 30, win(t, SNAP, HIT)); c.cam.roll = lerp(-0.06, 0.04, k2)
        c.look.desat = 0.45; c.look.tint = [0.9, 0.99, 1.12]
        const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.4, 0.22) + 0.9 * kick(t, SLOW + 0.75, 0.18)
        c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.24 + 0.12 * beat
        c.once('slow', SLOW, () => c.sound('strike.windup'))
        c.node('hand_L', Q)
        c.fx.glow(Q, (2.6 + 1.6 * k2) * k, cr * 1.9, cg * 1.9, cb * 2.3, fl(0.08), 1)
        for (let i = 0; i < 3; i++) {
          const a0 = Q.clone().addScaledVector(right, R.sym(0.8 * k)).setY(Q.y + R.sym(0.8 * k))
          c.fx.streaks.add({ a0, b0: a0.clone().addScaledVector(Rd, -(4 + R.next() * 4) * k), width: 0.25 * k, life: fl(0.06), r: 1.6, g: 1.9, b: 2.3, fadeEnds: true })
        }
        if (R.next() < 0.4) c.fx.sparks(Q, 1, cr * 1.3, cg * 1.3, cb * 1.7, 1.5, 1.2, 0.16)
        for (const a of [SLOW + 0.25, SLOW + 0.55]) c.once(`ripple${a}`, a, () => { c.node('hand_L', P); c.fx.ring(P.addScaledVector(Rd, 1.5 * k), 0xbff4ff, 0.5, 6 * k, 0.6, 0.5) })
        c.once('last-glint', SNAP - 0.12, () => { c.node('hand_L', P); glint(c, P, 7, 1.0, 1.0, 1.0, 0.3); c.fx.flash = Math.max(c.fx.flash, 0.05) })
        if (c.braced) c.once('guard', SLOW + 0.3, () => c.playTarget('guard'))
        if (t >= SNAP) c.look.lines = 1
      }
      // ---- the stream of rounds: tracers from the muzzle, eruptions walking up the floor to the target ----
      c.once('fire', FIRE, () => {
        Es.copy(p).addScaledVector(Rd, 9 * k).setY(0.2)
        c.v('nextRound').x = FIRE
        c.fx.glow(W, 7, 2, 2.1, 2.3, 0.15, 1); c.fx.flash = Math.max(c.fx.flash, 0.1); c.fx.shake = Math.max(c.fx.shake, 0.5)
      })
      // the stream stops as the fist draws back, so the last bursts have died down before the crawl freezes them
      if (t >= FIRE && t < SLOW - GAP) {
        const nr = c.v('nextRound')
        let n = 0
        while (nr.x <= t && n++ < 3) {
          const w = Math.min(1, (nr.x - FIRE) / (SLOW - GAP - FIRE))
          // the walk: each round lands a step further up the line (an even march, barely any scatter across it), ahead
          // of the run, so the impacts read one by one as a line walking up to the target
          P.lerpVectors(Es, Tb, 0.6 * w + 0.4 * eIn(w)).addScaledVector(right, R.sym(0.35 * k)).addScaledVector(Rd, R.sym(0.3 * k))
          const hitP = P.clone()
          const dur = c.fx.tracer(W.clone(), hitP, cr * 1.3, cg * 1.35, cb * 1.5, 200, 7, 0.45)
          c.fx.tracer(W.clone(), hitP, 1.8, 1.8, 1.9, 200, 3, 0.16)
          const big = Math.round((nr.x - FIRE) / ROUND) % 3 === 0
          c.fx.after(dur, () => { erupt(c, hitP, 1.0 + 0.3 * w, big); if (big) c.fx.scorch(hitP, 2.2 * k) })
          nr.x += ROUND
        }
        c.fx.glow(W, 2.6 + R.next() * 1.5, 1.9, 2.0, 2.3, 0.05, 1)
        if (Math.floor(t / 0.15) !== Math.floor((t - c.dt) / 0.15)) c.sound('weapon.autocannon')
      }
    } else {
      // 6 THE PUNCH LANDS, 7 OVER AND ROUND, 8 HOME
      const u = clock.y
      dirAt(V)
      const hz = Math.hypot(V.x, V.z)
      let yaw = hz > 1e-3 ? yawOf(V) : c.yaw
      const face = eIO(win(t, LAND - 0.45, LAND + 0.1))
      let dy = c.yaw - yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); yaw += dy * face
      c.pose.yaw = yaw
      c.pose.pitch = (Math.atan2(V.y, Math.max(1e-4, hz)) * 0.7 - 0.25) * (1 - face)
      path(c, t, W, 0.024); W.sub(Q)
      const turn = V.x * W.z - V.z * W.x
      c.pose.roll = Math.sign(turn) * Math.min(0.9, Math.abs(turn) / Math.max(1e-4, V.lengthSq()) * 9) * (1 - face)
      if (t > LAND) {
        p.copy(H); p.y -= 0.8 * k * kick(t, LAND, 0.45) * (1 - win(t, END - 0.2, END))
        c.pose.pitch = 0.1 * kick(t, LAND, 0.45); c.pose.roll = 0; c.pose.yaw = c.yaw
      }
      if (u < 0.98) { nozzles(3.5, 1); ribbon(c, P.copy(prev).setY(prev.y + 4 * k).clone(), p.clone().setY(p.y + 4 * k), 0.5 * k, cr, cg, cb * 1.2, 0.4, false) }
      c.once('climb', HIT + 0.6, () => c.sound('launch.whoosh'))
      c.once('land', LAND, () => { dust(c, H, 16, 1.0); c.fx.ring(P.set(H.x, 0.25, H.z), 0x9fe8ff, 2, 16, 0.45, 0.8); c.fx.shake = Math.max(c.fx.shake, 0.4); c.sound('launch.land') })
      if (t < CLIMB) {
        // the target thrown back, the Harrier vaulting up and over it
        const kk = win(t, HIT, CLIMB)
        const mid = P.copy(Tg).lerp(PP, 0.3)
        c.cam.pos.copy(mid).addScaledVector(right, lerp(24, 28, eOut(kk)) * k).addScaledVector(Rd, lerp(2, -4, eOut(kk)) * k); c.cam.pos.y = H.y + 2.5 * k
        c.cam.target.copy(mid).setY(H.y + lerp(4.5, 8, eIO(kk)) * k)
        c.cam.fov = 40; c.cam.roll = 0.03
      } else {
        // home: on the camera flank of its spot, watching it come round and drop in
        at(c.cam.pos, c, H, 12, 26, 3.5)
        c.cam.target.copy(p).setY(p.y + 4 * k).lerp(Q.copy(H).setY(H.y + 4 * k), 0.3 + 0.7 * win(t, LAND - 0.4, LAND + 0.2))
        c.cam.fov = lerp(46, 38, eIO(win(t, CLIMB, END))); c.cam.roll = -0.03
        c.look.desat = 0.1
        c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
      }
      c.look.invert = t < HIT + 0.05 ? 1 : 0
      c.badge.k = win(t, HIT + 0.07, HIT + 0.17) * (1 - win(t, CLIMB + 0.1, CLIMB + 0.25))
      c.once('hit', HIT, () => {
        c.land(PP)
        const s = c.power
        // the fist: a shock thrown through the target along the run, a spray of light out of its back
        c.fx.explosion(T, 1.7 * s)
        c.fx.ring(P.set(T.x, 0.3, T.z), 0xdff8ff, 2, 30 * s, 0.6, 1)
        c.fx.ring(P.set(T.x, 0.3, T.z), 0xffc080, 1, 18 * s, 0.5, 0.9)
        // (a dozen thin, short-lived rays: in the slow open after the hit-stop they would otherwise white out the frame)
        for (let i = 0; i < 12; i++) {
          N.copy(Rd).addScaledVector(right, R.sym(0.9)).setY(R.sym(0.6)).normalize()
          const a0 = T.clone().addScaledVector(N, 1.5 * k), b0 = T.clone().addScaledVector(N, (6 + R.next() * 8) * k * s)
          c.fx.streaks.add({ a0, b0, a1: b0.clone(), b1: b0.clone().addScaledVector(N, 6 * k), width: 0.3 * k, width1: 0.06 * k, life: 0.2, r: cr * 1.5, g: cg * 1.5, b: cb * 1.7, fadeEnds: true })
        }
        c.fx.sparks(T, 26, 1.6, 1.5, 1.6, 18, 0.5, 0.2)
        erupt(c, P.copy(Tb).setY(0.2), 1.25 * s, true)
        c.fx.flash = Math.max(c.fx.flash, 0.2); c.fx.shake = Math.max(c.fx.shake, 1.4 * s); c.fx.chroma = 1
        c.playTarget(c.braced ? 'guard' : 'hit')
        c.sound('weapon.blade.hit')
      })
      if (c.kill) c.once('kill-burst', HIT + 0.5, () => { c.fx.explosion(T, 3.6); c.fx.shake = Math.max(c.fx.shake, 1.0); c.fx.flash = Math.max(c.fx.flash, 0.15) })
      if (c.timing === 'perfect') c.once('perfect-rake', HIT + 0.2, () => {
        // a perfect pass: the last of the stream rakes back down the line, a second string of eruptions
        for (let i = 0; i < 7; i++) { const q = new THREE.Vector3().lerpVectors(Tb, Es, i / 7).setY(0.2); c.fx.after(0.04 + i * 0.045, () => erupt(c, q, 1.3, i % 2 === 0)) }
      })
      c.push.copy(Rd).multiplyScalar(3.4 * c.power * (1 - kick(t, HIT, 0.6)) * (1 - win(t, HIT + 0.8, HIT + 1.2)))
    }
  },
}
