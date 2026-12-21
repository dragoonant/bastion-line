// RAMPART, "Battering Ram" (Dominion brawler: a tower shield on the left forearm, a right-fist punch, no gun).
// Direction (docs/signatures/rampart.md): it plants the shield and the thrusters build behind it in three stages
// while the shield face lights one amber bar per stage; held only by its plant, it leans into the load until the
// feet give, then charges shield-first down the lane, the deck tearing up in a furrow behind it. The camera waits at
// the target's shoulder looking back at the shield coming at the lens; the last metre crawls; the slam flattens a
// ring of force outward and a heavy right fist follows. It backs down its own furrow to its post.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, converge, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, orbit, ribbon, win } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), S = new THREE.Vector3(), N = new THREE.Vector3()
const U1 = new THREE.Vector3(), U2 = new THREE.Vector3(), A0 = new THREE.Vector3(), B0 = new THREE.Vector3(), C = new THREE.Vector3()
const NAME = 'Slab Slam'

// the beats (seconds)
const STAGE1 = 0.9, STAGE2 = 1.8, STAGE3 = 2.7, HOLD = 3.7, CHARGE = 4.85, SLOW = 5.65, SNAP = 6.95, HIT = 7.05
const FOLLOW = 7.6, AFTER = 8.3, HOME = 9.0, END = 9.6
/** the twist that leads with the shield side (the left shoulder turns towards the target) */
const TWIST = -0.55

/** the charge's progress from home to the slam: it gathers speed, crawls through the last metre, then snaps in */
function chargeK(t: number): number {
  if (t < CHARGE) return 0
  if (t < SLOW) { const k = win(t, CHARGE, SLOW); return 0.86 * (0.45 * eIn(k) + 0.55 * k) }
  if (t < SNAP) return 0.86 + 0.125 * win(t, SLOW, SNAP)
  return 0.985 + 0.015 * eIn(win(t, SNAP, HIT))
}

/** an expanding ring of force standing upright (in the plane across `nrm`), drawn as a loop of streaks */
function vring(c: SigCtx, ctr: THREE.Vector3, nrm: THREE.Vector3, r0: number, r1: number, width: number, r: number, g: number, b: number, life: number): void {
  U1.set(0, 1, 0).cross(nrm).normalize(); U2.crossVectors(nrm, U1).normalize()
  const n = 22
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.283, a2 = ((i + 1) / n) * 6.283
    const d0 = Q.copy(U1).multiplyScalar(Math.cos(a)).addScaledVector(U2, Math.sin(a)).clone()
    const d1 = Q.copy(U1).multiplyScalar(Math.cos(a2)).addScaledVector(U2, Math.sin(a2)).clone()
    c.fx.streaks.add({
      a0: ctr.clone().addScaledVector(d0, r0), b0: ctr.clone().addScaledVector(d1, r0),
      a1: ctr.clone().addScaledVector(d0, r1), b1: ctr.clone().addScaledVector(d1, r1),
      width, width1: width * 0.3, life, r, g, b, alpha: 0.9,
    })
  }
}

function verdict(o: CommContext): string {
  if (o.kill) return "Ground's mine now."
  if (o.braced) return 'Stubborn. Good.'
  if (o.timing === 'perfect') return 'Flattened. Next.'
  if (o.timing === 'good') return "That'll do."
  return 'Heavy feet. Again.'
}

export const rampart: SignatureDef = {
  chassis: 'rampart',
  label: 'Battering Ram',
  duration: END,
  hitAt: HIT,
  // a longer run-up than the default melee duel: the charge needs the room
  duel: { gap: 24 },
  lines: o => [
    { at: 0.3, text: 'Plant it. Shield up.', side: 'r', pos: 'bottom' },
    { at: STAGE2 + 0.6, text: 'Burners red. Lean in.', side: 'l', pos: 'top' },
    { at: CHARGE - 0.25, text: `${o.name || NAME}!`, side: 'r', pos: 'bottom', shout: true },
    { at: FOLLOW - 0.1, text: verdict(o), side: 'l', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir
    const Tg = c.v('Tg'); Tg.set(T.x, H.y, T.z)
    // where the charge stops: the shield face against the target's chest
    const stop = c.v('stop'); stop.copy(Tg).addScaledVector(F, -6.6 * c.k)
    const prev = c.v('prev')
    const p = c.pose.pos
    if (t === c.dt || prev.lengthSq() === 0) prev.copy(H)
    else prev.copy(p)
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.dim = 0.2; c.look.desat = 0; c.look.tint = null; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0; c.look.world = 1
    c.push.set(0, 0, 0)

    // last frame's shield face (the muzzle socket sits on it) and the shield's forearm bone
    const M = c.src.muzzleWorld(c.v('M'))
    c.node('shield_L', S)

    c.title.text = c.name || NAME; c.title.sub = 'RAMPART'; c.title.style = 'siege'; c.title.color = '#f2b81c'
    c.title.k = eOut3(win(t, 0.2, 0.36)); c.title.a = 1 - win(t, 1.5, 1.7)
    comms(c, rampart.lines(c))

    // the load: it leans further into its own thrust with each stage, held only by its planted feet
    const stage = t < STAGE1 ? -1 : t < STAGE2 ? 0 : t < STAGE3 ? 1 : 2
    const lean = eIO(win(t, STAGE1, CHARGE))
    const ck = chargeK(t)

    // ---- the body ----
    p.copy(H)
    if (t < CHARGE) {
      // plant: one stomp, then sink onto it; the feet slip forward under the load at the end of the hold
      p.y -= 0.45 * Math.sin(Math.PI * win(t, 0.22, 0.4)) + 0.5 * eIO(win(t, 0.35, 0.8))
      p.y -= 0.35 * lean
      p.addScaledVector(F, 0.9 * c.k * eIn(win(t, HOLD + 0.5, CHARGE)))
      c.pose.pitch = -0.04 - 0.24 * lean
      c.pose.yaw = c.yaw + TWIST * eIO(win(t, 0.1, 0.6))
      p.y -= 0.12 * (kick(t, STAGE1 + 0.1, 0.25) + kick(t, STAGE2 + 0.1, 0.25) + 1.3 * kick(t, STAGE3 + 0.1, 0.25))
      if (t > STAGE3) { p.x += Math.sin(t * 83) * 0.06 * lean; p.z += Math.cos(t * 71) * 0.06 * lean }
    } else if (t < HIT) {
      p.lerpVectors(H, stop, ck); p.y = H.y - 0.5
      c.pose.pitch = -0.32; c.pose.yaw = c.yaw + TWIST
      if (t < SLOW) p.y += Math.sin(t * 40) * 0.15
    } else if (t < HOME) {
      // the slam stops it dead; it rocks back, then plants as the fist follows
      p.copy(stop).addScaledVector(F, -0.9 * c.k * (1 - kick(t, HIT, 0.4)) * win(t, HIT, HIT + 0.05)); p.y = H.y - 0.5
      const fist = win(t, FOLLOW, FOLLOW + 0.4)
      c.pose.pitch = lerp(-0.32, 0.06, eOut(win(t, HIT, HIT + 0.3))) - 0.12 * Math.sin(Math.PI * fist)
      c.pose.yaw = c.yaw + lerp(TWIST, 0.3, eIO(win(t, FOLLOW - 0.15, FOLLOW + 0.15))) * (1 - 0.6 * eIO(win(t, AFTER, HOME)))
      p.addScaledVector(F, 0.6 * c.k * Math.sin(Math.PI * fist))
    } else {
      // home: it backs down its own furrow on retro thrust
      const k = eIO(win(t, HOME, END - 0.08))
      p.lerpVectors(stop, H, k); p.y = lerp(H.y - 0.5, H.y, k) + 0.6 * Math.sin(Math.PI * k)
      c.pose.pitch = 0.1 * Math.sin(Math.PI * k); c.pose.yaw = c.yaw + 0.12 * (1 - k)
    }

    // the shield face's outward normal: the body's own facing, twist included
    N.set(Math.cos(c.pose.yaw), 0, -Math.sin(c.pose.yaw))

    // ---- recurring pieces ----
    const nozzles = (scale: number, jet: number): void => {
      for (const nz of c.src.model.nozzles) {
        nz.getWorldPosition(Q)
        c.fx.glow(Q, scale, 1.9, 1.0 + 0.2 * jet, 0.3 + 0.15 * jet, 0.07 * c.look.world + 0.001, 1)
        // a visible flame: a hot core and a longer amber plume, redrawn every frame
        const life = Math.max(0.002, c.dt * c.look.world * 1.5), len = (1.2 + 1.3 * jet) * c.k
        A0.copy(Q).addScaledVector(F, -len).setY(Q.y - 0.15 * len)
        c.fx.streaks.add({ a0: Q.clone(), b0: A0.clone(), width: (0.7 + 0.35 * jet) * c.k, width1: 0.2, life, r: 1.7, g: 0.8 + 0.15 * jet, b: 0.2, alpha: 0.8, hold: 1, fadeEnds: true })
        c.fx.streaks.add({ a0: Q.clone(), b0: A0.clone().lerp(Q, 0.55), width: 0.32 * c.k, life, r: 2.2, g: 1.9, b: 1.3, alpha: 1, hold: 1, fadeEnds: true })
        // the jet blows back, away from the target
        // (flame particles live in world time: any still alive when the world slows hang as a blob through the
        // crawl, so none in the run into the slow motion, and only at the world's rate after it)
        const n = t > SLOW - 0.35 && t < HIT ? 0 : R.next() < c.look.world ? c.fx.n(Math.round(1 + jet * 2)) : 0
        for (let i = 0; i < n; i++) c.fx.add.emit({ x: Q.x, y: Q.y, z: Q.z, vx: -F.x * (14 + 10 * jet) + R.sym(2), vy: R.sym(2), vz: -F.z * (14 + 10 * jet) + R.sym(2), life: 0.22 + 0.1 * jet, size0: 0.8 + 0.5 * jet, size1: 0.25, r0: 1.6, g0: 0.9 + 0.3 * jet, b0: 0.3 + 0.2 * jet, r1: 0.8, g1: 0.2, b1: 0.05, a0: 0.85, drag: 1.4 })
      }
    }
    /** the stage bars on the shield face: one amber bar per stage across the face, the core going white with the last */
    const face = (lit: number, heat: number): void => {
      // the face points the way the shield sits off the body (out to the side at rest, forward in the guard)
      const nf = U2.copy(M).sub(c.node('chest', C)).setY(0)
      if (nf.lengthSq() < 1e-4) nf.copy(N)
      nf.normalize()
      U1.set(0, 1, 0).cross(nf).normalize()
      const fp = P.copy(M).addScaledVector(nf, 0.3 * c.k)
      c.fx.glow(fp, (0.6 + 0.6 * heat) * c.k, 1.6, 0.9 + 0.5 * heat, 0.25 + 0.7 * heat * heat, 0.07 * c.look.world + 0.001, 0.9)
      const life = Math.max(0.002, c.dt * c.look.world * 1.5)
      for (let i = 0; i < 3; i++) {
        if (i >= lit) continue
        const y = (i - 1) * 0.75 * c.k
        A0.copy(fp).addScaledVector(U1, -0.85 * c.k).setY(fp.y + y); B0.copy(fp).addScaledVector(U1, 0.85 * c.k).setY(fp.y + y)
        c.fx.streaks.add({ a0: A0.clone(), b0: B0.clone(), width: 0.26 * c.k, life, r: 1.7, g: 1.0 + 0.35 * heat, b: 0.25 + 0.45 * heat, alpha: 0.9, hold: 1, fadeEnds: true })
      }
    }
    const footSparks = (count: number): void => {
      for (const f of ['foot_L', 'foot_R']) { c.node(f, Q); Q.y = 0.4; c.fx.sparks(Q, count, 1.8, 1.0, 0.35, 9, 0.4, 0.18) }
    }

    // ---- the shots ----
    if (t < STAGE1) {
      // 1 PLANT: low on the front flank; one stomp and the shield swings across the front and bites into the deck
      at(c.cam.pos, c, H, 14, 15, 1.0); at(c.cam.target, c, H, 1.5, 0, lerp(3.2, 4.6, eIO(win(t, 0.3, 0.9))))
      c.cam.fov = 40; c.cam.roll = -0.07
      c.once('guard0', 0.08, () => c.play('guard'))
      c.once('stomp', 0.32, () => { dust(c, H, 14, 1.0); c.fx.scorch(P.copy(H), 4); c.fx.shake = Math.max(c.fx.shake, 0.55); c.fx.debrisSpray(P.copy(H).setY(0.6), 10, 0.6); c.sound('launch.land') })
      c.once('bite', 0.62, () => {
        P.copy(M).setY(0.5); c.fx.sparks(P, 26, 1.8, 1.0, 0.35, 10, 0.5, 0.2); c.fx.scorch(P, 3)
        c.fx.ring(P.set(H.x, 0.25, H.z), 0xf2b81c, 2, 14, 0.5, 0.9); c.fx.shake = Math.max(c.fx.shake, 0.35); c.sound('weapon.shield')
      })
    } else if (t < STAGE2) {
      // 2 STAGE ONE: head on, low, in front of the shield; the first bar lights, the burners catch behind it
      const k = win(t, STAGE1, STAGE2)
      c.cam.pos.copy(H).addScaledVector(N, 14 * c.k).addScaledVector(c.side, 3 * c.k); c.cam.pos.y = H.y + 2.6 * c.k
      c.cam.target.copy(H).addScaledVector(N, 2 * c.k); c.cam.target.y = H.y + 4.2 * c.k
      c.cam.fov = lerp(40, 34, eIO(k)); c.cam.roll = 0.04
      c.look.tint = [1.06, 0.99, 0.9]
      face(1, 0.15 * k)
      nozzles(2.2, 0)
      converge(c, M, 2, 4 * c.k, 1.6, 0.9, 0.25, 0.3, 0.3)
    } else if (t < STAGE3) {
      // 3 STAGE TWO: behind and low at the burners, looking down the lane at the target; the jets blow back at the lens
      const k = win(t, STAGE2, STAGE3)
      at(c.cam.pos, c, H, -10, 7, 2.2); at(c.cam.target, c, H, 12, -1.5, lerp(3.8, 4.4, k))
      c.cam.fov = 42; c.cam.roll = -0.05 + Math.sin(t * 60) * 0.003
      c.look.tint = [1.08, 0.98, 0.88]; c.look.lines = 0.2 * k
      face(2, 0.3 + 0.2 * k)
      nozzles(3.6 + Math.sin(t * 50) * 0.4, 1)
      // the jets scour the deck behind it
      if (c.fx.q.smoke && R.next() < 0.6) { P.copy(H).addScaledVector(F, -3 * c.k); c.fx.smoke.emit({ x: P.x + R.sym(2), y: 0.6, z: P.z + R.sym(2), vx: -F.x * R.range(8, 16) + R.sym(2), vy: R.range(0.5, 2), vz: -F.z * R.range(8, 16) + R.sym(2), life: 1.2, size0: 1.8, size1: 6, r0: 0.4, g0: 0.36, b0: 0.3, a0: 0.4, drag: 1.6 }) }
    } else if (t < HOLD) {
      // 4 STAGE THREE: tight on the shield face from the low front flank, pushing in; the face goes white, the deck cracks
      const k = win(t, STAGE3, HOLD)
      c.cam.pos.copy(H).addScaledVector(N, 14 * c.k).addScaledVector(c.side, 8 * c.k); c.cam.pos.y = H.y + 2.2 * c.k
      c.cam.target.copy(H).lerp(M, 0.6).addScaledVector(N, 0.5 * c.k); c.cam.target.y = H.y + 4.2 * c.k
      c.cam.fov = lerp(40, 30, eIO(k)); c.cam.roll = 0.06 + Math.sin(t * 70) * 0.005 * k
      c.look.tint = [1.12, 0.97, 0.84]; c.look.lines = 0.3 + 0.3 * k
      face(3, 0.55 + 0.45 * k)
      nozzles(4.6, 2)
      converge(c, M, 1, (4 - 1.5 * k) * c.k, 1.6, 1.0 + 0.4 * k, 0.3 + 0.5 * k, 0.3, 0.26)
      if (R.next() < 0.5) footSparks(1)
      c.once('guard1', STAGE3 + 0.02, () => c.play('guard'))
    } else if (t < CHARGE) {
      // 5 THE HOLD: side on at its own height; it leans on nothing but its thrust, the target far down the lane;
      // the feet give, the frame pushes in for the call
      const k = win(t, HOLD, CHARGE), push = eIn(win(t, CHARGE - 0.55, CHARGE))
      at(c.cam.pos, c, H, lerp(9, 8, push), lerp(17, 11, eIO(k)), 3.0); at(c.cam.target, c, H, lerp(3.5, 2, push), 0, 4.4)
      c.cam.fov = lerp(40, 34, eIO(k)); c.cam.roll = -0.04 + Math.sin(t * 90) * 0.006 * k
      c.look.tint = [1.12, 0.97, 0.84]; c.look.lines = 0.4 + 0.5 * push
      c.look.world = lerp(1, 0.45, win(t, CHARGE - 0.4, CHARGE - 0.3))
      face(3, 1)
      nozzles(5.2 + Math.sin(t * 60) * 0.5, 2.4)
      if (R.next() < 0.7) footSparks(2)
      // the burners light the machine from behind; the face lights it from the front
      for (let i = 0; i < 4; i++) c.once(`hold-light${i}`, HOLD + i * 0.3, () => c.fx.pulse(P.copy(M).addScaledVector(N, 3 * c.k), 0xffb040, 14, 0.4))
      c.once('slip', HOLD + 0.5, () => { footSparks(16); c.fx.scorch(P.copy(H).addScaledVector(F, 0.5 * c.k), 4.5); c.fx.shake = Math.max(c.fx.shake, 0.5); c.sound('weapon.deflect') })
    } else if (t < SLOW) {
      // 6 THE CHARGE: at the target's shoulder looking back; the shield comes straight down the lane at the lens
      const k = win(t, CHARGE, SLOW)
      at(c.cam.pos, c, Tg, -3, 6.5, 2.0); c.cam.target.copy(p).setY(p.y + lerp(4.0, 4.4, k) * c.k)
      c.cam.fov = lerp(40, 46, k); c.cam.roll = 0.07
      c.look.lines = 1; c.look.tint = [1.1, 0.98, 0.86]
      face(3, 1)
      nozzles(6, 3)
    } else if (t < HIT) {
      // 7 THE LAST METRE: bullet time, a slow orbit off the target's shoulder round to the flank; both in frame
      const k = win(t, SLOW, SNAP)
      const mid = Q.copy(p).lerp(Tg, 0.55)
      orbit(c.cam.pos, c, mid, lerp(0.9, 0.3, eIO(k)), 19, 1.6); c.cam.target.copy(mid).setY(H.y + 4.0 * c.k)
      c.cam.fov = t < SNAP ? lerp(42, 35, k) : lerp(35, 28, win(t, SNAP, HIT)); c.cam.roll = lerp(0.06, -0.03, k)
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.45; c.look.tint = [1.14, 0.96, 0.84]
      const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.45, 0.22) + 0.9 * kick(t, SLOW + 0.85, 0.18)
      c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.26 + 0.12 * beat
      face(3, 1)
      nozzles(5, 1)
      c.once('slow', SLOW, () => c.sound('strike.windup'))
      if (c.braced) c.once('guard-t', SLOW + 0.35, () => c.playTarget('guard'))
      // the air ahead of the shield packs into rings
      for (const a of [SLOW + 0.25, SLOW + 0.65]) c.once(`ripple${a}`, a, () => vring(c, P.copy(M).addScaledVector(N, 2.2 * c.k), N, 1.2 * c.k, 4.5 * c.k, 0.35, 1.6, 1.3, 0.8, 0.5))
      c.once('last-glint', SNAP - 0.12, () => { P.copy(M).addScaledVector(N, 0.5 * c.k).setY(M.y + 1.6 * c.k); glint(c, P, 6, 2.0, 1.6, 0.9, 0.3); c.fx.flash = Math.max(c.fx.flash, 0.05) })
      if (t >= SNAP) { c.look.desat = 0.2; c.look.lines = 1 }
    } else if (t < AFTER) {
      // 8 THE SLAM AND THE FIST: wide and low on the flank; the ring of force flattens outward, then the right fist
      const k = win(t, HIT, AFTER)
      const mid = Q.copy(stop).lerp(Tg, 0.5)
      at(c.cam.pos, c, mid, lerp(-3, 1, eOut(k)), lerp(24, 28, eOut(k)), lerp(1.6, 2.6, k)); c.cam.target.copy(mid).setY(H.y + 3.6 * c.k)
      c.cam.fov = 38; c.cam.roll = 0.03
      const stop1 = t < HIT + 0.07 ? 0.02 : t < HIT + 0.5 ? 0.3 : 1
      const stop2 = t >= FOLLOW + 0.2 && t < FOLLOW + 0.27 ? 0.03 : t >= FOLLOW + 0.27 && t < FOLLOW + 0.5 ? 0.4 : 1
      c.look.world = Math.min(stop1, stop2)
      c.look.invert = t < HIT + 0.06 ? 1 : 0
      c.look.tint = [1.1, 0.97, 0.86]
    } else {
      // 9 THE FURROW: low behind it, down the torn line it cut; it backs down the furrow to its post
      const k = win(t, AFTER, END)
      at(c.cam.pos, c, H, -21, 8, 3.6); c.cam.target.copy(H).lerp(p, 0.75).setY(H.y + 3.6 * c.k)
      c.cam.fov = lerp(40, 36, eIO(k)); c.cam.roll = -0.03
      c.look.tint = [1.06, 0.98, 0.9]
      if (t > HOME) { nozzles(2.6, 0.5); const kk = win(t, HOME, END - 0.08); if (kk > 0 && kk < 1) ribbon(c, prev, p, 1.8, 1.4, 0.8, 0.25, 0.3, false) }
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
    }

    // ---- the stages (whatever the shot) ----
    const stages: [number, number][] = [[STAGE1 + 0.1, 0], [STAGE2 + 0.1, 1], [STAGE3 + 0.1, 2]]
    for (const [a, i] of stages) {
      c.once(`stage${i}`, a, () => {
        c.fx.glow(P.copy(M).addScaledVector(N, 0.4 * c.k), (2.6 + i * 1.4) * c.k, 2.0, 1.1 + i * 0.3, 0.3 + i * 0.4, 0.25, 1)
        c.fx.sparks(M, 14 + i * 10, 1.8, 1.0 + i * 0.2, 0.35, 9 + i * 2, 0.45, 0.18)
        c.fx.ring(P.set(H.x, 0.25, H.z), 0xf2b81c, 2, (12 + i * 8) * c.k / 1.3, 0.5, 0.9)
        dust(c, P.copy(H).addScaledVector(F, -2 * c.k), 8 + i * 5, 0.5 + i * 0.3)
        c.fx.pulse(P.copy(M).addScaledVector(N, 2 * c.k), 0xffb040, 8 + i * 8, 0.35)
        c.fx.shake = Math.max(c.fx.shake, 0.22 + i * 0.16); c.fx.flash = Math.max(c.fx.flash, 0.04 + i * 0.03)
        if (i === 2) glint(c, P.copy(M).addScaledVector(N, 0.5 * c.k), 3, 1.8, 1.4, 0.8, 0.35)
        c.sound(i === 1 ? 'ability' : 'strike.segment')
      })
    }

    // ---- the charge: the launch, the furrow, the trail ----
    c.once('launch', CHARGE, () => {
      for (const nz of c.src.model.nozzles) { nz.getWorldPosition(Q); c.fx.explosion(Q.clone().addScaledVector(F, -1.5 * c.k), 1.6) }
      dust(c, H, 30, 1.5); c.fx.ring(P.set(H.x, 0.25, H.z), 0xffc070, 2, 34, 0.6, 1)
      c.fx.debrisSpray(P.copy(H).setY(0.6), 24, 1.0); c.fx.scorch(P.copy(H), 7)
      c.fx.flash = Math.max(c.fx.flash, 0.22); c.fx.shake = Math.max(c.fx.shake, 1.0); c.fx.chroma = 0.8
      c.play('guard'); c.sound('launch.whoosh')
    })
    c.once('guard2', SLOW - 0.22, () => c.play('guard'))
    if (t >= CHARGE && t < HIT + 0.02) {
      const slow = t >= SLOW && t < SNAP
      // the furrow: a molten line torn in the deck, chunks thrown up, a scorch every stretch
      const g0 = A0.copy(prev).setY(0.2), g1 = B0.copy(p).setY(0.2)
      if (g0.distanceToSquared(g1) > 0.04) {
        c.fx.streaks.add({ a0: g0.clone(), b0: g1.clone(), width: 1.6 * c.k, width1: 0.6 * c.k, life: 2.6, r: 1.4, g: 0.55, b: 0.12, alpha: 0.9, hold: 0.3 })
        c.fx.streaks.add({ a0: g0.clone(), b0: g1.clone(), width: 0.5 * c.k, life: 1.4, r: 2.0, g: 1.4, b: 0.6, alpha: 1, hold: 0.2 })
      }
      if (!slow || R.next() < 0.25) {
        P.copy(p).addScaledVector(F, -1 * c.k).setY(0.5)
        c.fx.debrisSpray(P, slow ? 1 : 3, 0.7)
        c.fx.sparks(P, slow ? 1 : 4, 1.8, 0.9, 0.3, 8, 0.4, 0.2)
        if (c.fx.q.smoke) c.fx.smoke.emit({ x: P.x + R.sym(1.5), y: 0.8, z: P.z + R.sym(1.5), vx: R.sym(4), vy: R.range(1, 4), vz: R.sym(4), life: 1.6, size0: 2, size1: 6.5, r0: 0.38, g0: 0.34, b0: 0.3, a0: 0.45, drag: 1.5 })
      }
      const sc = c.v('scorchAt')
      if (sc.lengthSq() === 0 || sc.distanceTo(p) > 4.5 * c.k) { c.fx.scorch(P.copy(p).setY(0), 4); sc.copy(p) }
      // the shield face burns a wake through the air
      if (!slow) ribbon(c, Q.copy(prev).setY(M.y), P.copy(p).setY(M.y), 3.2 * c.k / 1.3, 1.5, 0.8, 0.22, 0.4, true)
      else if (R.next() < 0.5) c.fx.sparks(M, 1, 1.8, 1.0, 0.35, 1.5, 1.2, 0.18)
    }

    // ---- the slam ----
    c.once('hit', HIT, () => {
      c.land(H)
      const s = c.power
      P.copy(M).addScaledVector(N, 0.8 * c.k)
      c.fx.explosion(T, 2.0 * s, 1.1)
      c.fx.glow(P, 14 * s, 2.2, 1.8, 1.2, 0.3, 1)
      vring(c, P.clone(), N, 1.5 * c.k, 15 * c.k * s, 0.9, 2.0, 1.5, 0.7, 0.55)
      // the ring of force flattens outward along the deck, in three waves
      Q.set((M.x + T.x) / 2, 0.3, (M.z + T.z) / 2)
      c.fx.ring(Q, 0xffffff, 2, 44 * s, 0.55, 1)
      const q0 = Q.clone()
      c.fx.after(0.06, () => c.fx.ring(q0, 0xffb040, 2, 34 * s, 0.75, 1))
      c.fx.after(0.15, () => c.fx.ring(q0, 0xffd8a0, 1, 24 * s, 0.85, 0.8))
      dust(c, q0, 20 * s, 1.2)
      c.fx.debrisSpray(P.copy(T).setY(T.y - 2), 40, 1.3); c.fx.scorch(q0, 12)
      c.fx.pulse(T, 0xffc060, 40 * s, 0.5)
      c.fx.flash = Math.max(c.fx.flash, 0.45); c.fx.shake = Math.max(c.fx.shake, 1.55 * s); c.fx.chroma = 1
      c.playTarget(c.braced ? 'guard' : 'hit')
      c.sound('launch.land')
    })
    // the follow-up: a heavy right fist
    c.once('fist', FOLLOW, () => c.play('melee'))
    c.once('fist-hit', FOLLOW + 0.2, () => {
      const s = c.power
      c.fx.explosion(P.copy(T).addScaledVector(F, -0.5 * c.k), 1.5 * s)
      c.fx.sparks(T, 30, 1.8, 1.2, 0.5, 14, 0.6, 0.22)
      c.fx.glow(T, 9 * s, 2.0, 1.5, 0.8, 0.2, 1)
      vring(c, P.copy(T).addScaledVector(F, -1.5 * c.k), F, 1 * c.k, 9 * c.k * s, 0.6, 2.0, 1.4, 0.6, 0.4)
      c.fx.ring(Q.set(T.x, 0.3, T.z), 0xffb040, 1, 22 * s, 0.5, 0.9)
      c.fx.flash = Math.max(c.fx.flash, 0.2); c.fx.shake = Math.max(c.fx.shake, 1.0 * s); c.fx.chroma = 0.6
      if (!c.braced) c.playTarget('hit')
      c.sound('weapon.howitzer.impact')
    })
    if (t >= HIT && t < AFTER + 0.6) {
      // embers and grit hanging over the slam
      motes(c, P.copy(Tg).addScaledVector(F, -3 * c.k).setY(H.y + 3 * c.k), 1, 6 * c.k, 1.6, 0.8, 0.25, { vy: 3, life: 1.4, size: 0.3, drift: 3, gravity: 2 })
    }
    if (t >= AFTER && c.fx.q.smoke && R.next() < 0.35) {
      // the furrow smokes
      P.copy(H).lerp(stop, R.next())
      c.fx.smoke.emit({ x: P.x + R.sym(1), y: 0.5, z: P.z + R.sym(1), vx: R.sym(0.5), vy: R.range(1.5, 3), vz: R.sym(0.5), life: 1.8, size0: 1.2, size1: 4.5, r0: 0.3, g0: 0.28, b0: 0.26, a0: 0.4, drag: 1 })
    }
    c.badge.k = win(t, HIT + 0.08, HIT + 0.2) * (1 - win(t, AFTER - 0.2, AFTER - 0.05))
    // the target is thrown back by the slam, then again by the fist, and eases back to where the field has it
    const shove = (t >= HIT ? 1 - kick(t, HIT, 0.5) : 0) * 3.4 + (t >= FOLLOW + 0.2 ? 1 - kick(t, FOLLOW + 0.2, 0.4) : 0) * 1.6
    c.push.copy(F).multiplyScalar(shove * c.power * (1 - eIO(win(t, AFTER + 0.2, HOME + 0.2))))
  },
}
