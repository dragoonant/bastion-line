// AUGER, "The Burrow" (Vesper League brawler: the right forearm is a drill; built to open mountains, not fussy).
// Direction (docs/signatures/auger.md): the drill spins up in three stages (sparks, red heat, white heat), the
// Auger leaps and dives into the deck drill-first and is gone; a racing crack and a bulge of earth run underground
// to the target with the camera chasing the ripple; the deck heaves under the target; in slow motion the drill tip
// breaks the surface under it; it erupts upward, drilling through the target and lifting it on the drill, then drops
// back into its hole and tunnels home.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, converge, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, orbit, ribbon, win } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'
import { afterMixer, rootPos, aimBone, aimArm, spinNode, groundCrack, clods, gashFrame, gashEnd, gash } from './rig'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), W = new THREE.Vector3(), V = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)
const NAME = 'Drill Bite'

// the beats (seconds)
const STAGE1 = 0.75, STAGE2 = 1.7, STAGE3 = 2.65, CROUCH = 3.55, LEAP = 3.95, PLUNGE = 4.15, RUN = 4.5, BULGE = 5.9
const SLOW = 6.3, SNAP = 7.0, HIT = 7.1, DROP = 8.2, BACK = 8.62, POP = 9.0, END = 9.75

function verdict(o: CommContext): string {
  if (o.kill) return "Leave it. It's done."
  if (o.braced) return 'Hard shell. Noted.'
  if (o.timing === 'perfect') return 'Right through it.'
  if (o.timing === 'good') return 'Burned it good.'
  return 'Glanced off. Again.'
}

/** the ripple's path underground: out of the dive hole, a long arc away from the camera, up under the target */
function path(c: SigCtx, u: number, out: THREE.Vector3): THREE.Vector3 {
  const D = c.v('D'), E = c.v('E')
  out.lerpVectors(D, E, u).addScaledVector(c.side, -7 * c.k * Math.sin(Math.PI * u))
  out.y = c.home.y
  return out
}
/** the ripple's progress: it gathers speed out of the hole and races the last stretch */
const runK = (t: number): number => { const k = win(t, RUN, BULGE); return 0.35 * k + 0.65 * eIn(k) }

/** a fireball burst like fx.explosion without its smoke (fire, sparks, a glow, a light, a ring, a shake) */
function fireBurst(c: SigCtx, p: THREE.Vector3, s: number, hot = 1): void {
  const fx = c.fx, n = fx.n(Math.round(16 + 20 * s))
  for (let i = 0; i < n; i++) {
    const th = R.next() * 6.283, ph = R.next() * 3.1416, sp = s * (3 + R.next() * 9)
    fx.add.emit({ x: p.x + R.sym(0.4 * s), y: p.y + R.sym(0.3 * s), z: p.z + R.sym(0.4 * s), vx: Math.sin(ph) * Math.cos(th) * sp, vy: Math.cos(ph) * sp * 0.7 + s * 2, vz: Math.sin(ph) * Math.sin(th) * sp, life: 0.5 + R.next() * 0.6, size0: s * (0.9 + R.next()), size1: s * (2 + R.next() * 1.2), r0: 0.95 * hot, g0: 0.42 * hot, b0: 0.1 * hot, r1: 0.35, g1: 0.05, b1: 0.02, a0: 0.55, drag: 2.2, spin: R.sym(2) })
  }
  fx.sparks(p, 14 + 10 * s, 1.4, 0.7, 0.25, 8 + 8 * s, 0.9, 0.2)
  fx.glow(p, s * 3.1, 1.0, 0.6, 0.25, 0.14, 0.9)
  fx.pulse(p, 0xffa050, 14 * s * s + 6, 0.35)
  fx.ring(p, 0xffb060, s * 0.8, s * 9, 0.55, 0.9)
  fx.shake = Math.max(fx.shake, Math.min(1.2, 0.12 * s))
}

/** world-time pacing for repeated emitters (so slow motion does not pile them up) */
function every(c: SigCtx, key: string, period: number): boolean {
  const a = c.v(`ev-${key}`)
  a.x += c.dt * Math.max(0.02, c.look.world)
  if (a.x < period) return false
  a.x = 0
  return true
}
/** the crack the drill tears under the deck: molten orange from below, a white-hot lip */
const CRACK_GLOW = [1.5, 0.42, 0.08] as const, CRACK_RIM = [2.1, 0.95, 0.35] as const

/** how high the eruption heaves the machine and the target on its drill */
const hoist = (c: SigCtx, t: number): number => (c.braced ? 2.2 : 4.5 + 1.2 * (c.power - 1)) * c.k * eOut3(win(t, HIT, HIT + 0.7))
const AX_Y = new THREE.Vector3(0, 1, 0)
const WANT = new THREE.Vector3(), TIPAX = new THREE.Vector3(), FWD = new THREE.Vector3(), OVR = new THREE.Vector3(), RH = new THREE.Vector3()

export const auger: SignatureDef = {
  chassis: 'auger',
  label: 'The Burrow',
  duration: END,
  hitAt: HIT,
  // two short lines before the shout; the queue (./comms) keeps each up long enough to read
  lines: o => [
    { at: 0.25, text: 'Found your soft spot.', side: 'l', pos: 'bottom' },
    { at: 2.4, text: 'Hotter. Hotter.', side: 'r', pos: 'top' },
    { at: 4.42, text: `${o.name || NAME}!`, side: 'l', pos: 'bottom', shout: true },
    { at: HIT + 0.55, text: verdict(o), side: 'r', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir, S = c.side, G = H.y
    // the target where it really stands (the hit point can sit off its feet)
    const Tg = c.v('Tg'); if (c.tgt) Tg.copy(c.tgt.pos).setY(G); else Tg.set(T.x, G, T.z)
    const D = c.v('D'); D.copy(H).addScaledVector(F, 6 * c.k); D.y = G
    // where the tip breaks the surface (in front of its toes) and the line it drives up along, into its chest
    const A = c.v('A'); A.copy(Tg).addScaledVector(F, -3.8 * c.k); A.y = G
    // the ripple runs underground from the dive hole to the break point
    c.v('E').copy(A)
    const C = c.v('C'); C.copy(Tg).addScaledVector(F, -0.9 * c.k); C.y = T.y
    const U = c.v('U'); U.copy(C).sub(A); const reach = U.length(); U.divideScalar(reach || 1)
    const lift = (U.x * F.x + U.z * F.z) / Math.max(0.2, U.y)
    const p = c.pose.pos
    const prevTip = c.v('prevTip')
    // where the drill tip is (last frame's pose: one frame late is invisible)
    const tip = c.src.muzzleWorld(c.v('tip'))
    // the tip's offset from the feet with the drill held overhead (measured under the deck before it is needed)
    const rel = c.v('rel')
    if (rel.lengthSq() === 0) rel.copy(F).multiplyScalar(3.9 * c.k).setY(10 * c.k)
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.dim = 0.2; c.look.desat = 0; c.look.tint = null; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0; c.look.world = 1
    c.push.set(0, 0, 0)
    gashFrame(c)

    c.title.text = c.name || NAME; c.title.sub = 'AUGER'; c.title.style = 'forge'; c.title.color = '#ff8a1f'
    c.title.k = eOut3(win(t, 0.12, 0.42)); c.title.a = 1 - win(t, 1.45, 1.65)
    comms(c, auger.lines(c))

    // ---- the drill arm: presented forward for the spin-up, overhead for the dive and the eruption; extra spin ----
    const heat = t < STAGE1 ? 0 : t < STAGE2 ? 0.33 * win(t, STAGE1, STAGE2) : t < STAGE3 ? 0.33 + 0.33 * win(t, STAGE2, STAGE3) : t < CROUCH ? 0.66 + 0.34 * win(t, STAGE3, CROUCH) : t < DROP + 0.4 ? 1 : 1 - win(t, DROP + 0.4, END - 0.2)
    const spinRate = 6 + 110 * heat
    const raise = t < CROUCH ? 0 : t < POP + 0.2 ? eIO(win(t, CROUCH, CROUCH + 0.3)) : 1
    const armK = t < CROUCH ? eIO(win(t, STAGE1 - 0.15, STAGE1 + 0.2)) : t < POP + 0.2 ? 1 : 1 - eIO(win(t, POP + 0.2, POP + 0.6))
    const lean = t < SLOW - 0.35 ? 0.12 : lift
    const rs = c.v('rs')
    const spin = c.v('spin')
    afterMixer(c, (dt) => {
      const root = c.src.model.root, drill = c.src.model.muzzle.parent
      if (rs.x === 0) { const sh = root.getObjectByName('upperarm_R'); rs.x = sh && rootPos(sh, root, RH).z < 0 ? -1 : 1 }
      FWD.set(1, 0.1, 0.12 * rs.x).normalize(); OVR.set(lean, 1, 0.06 * rs.x).normalize()
      WANT.copy(FWD).lerp(OVR, raise).normalize()
      if (armK > 0) aimArm(c, 'upperarm_R', 'forearm_R', drill ? TIPAX.copy(AX_Y).applyQuaternion(drill.quaternion) : TIPAX.copy(AX_Y), WANT, armK)
      spin.x += spinRate * dt
      spinNode(drill, AX_Y, spin.x)
    })

    // the drill's heat, by stage: sparks, then red heat, then white heat; it lights the machine round it
    const hr = 1.0 + 0.9 * heat, hg = 0.22 + 1.7 * Math.max(0, heat - 0.42), hb = 0.06 + 1.6 * Math.max(0, heat - 0.7)
    const base = c.src.model.muzzle.parent ? c.src.model.muzzle.parent.getWorldPosition(c.v('base')) : c.node('forearm_R', c.v('base'))
    const drillGlow = (size: number, a = 1, w = 1): void => {
      for (let i = 0; i < 6; i++) { P.lerpVectors(base, tip, 0.1 + i * 0.18); c.fx.glow(P, size * c.k * (0.6 + i * 0.14), hr * 1.3, hg * 1.3, hb * 1.3, 0.07, a * w) }
      c.fx.pulse(P.lerpVectors(base, tip, 0.6), heat > 0.7 ? 0xffd0a0 : 0xff5a20, (18 + 70 * heat) * Math.max(0.3, w), 0.08)
    }

    if (t < STAGE1) {
      // 1 OPENING: low on the front flank; it squares up under the title, the drill turning lazily
      p.copy(H)
      at(c.cam.pos, c, H, 13, 15, 1.2); at(c.cam.target, c, H, 1.5, 0, 5.0)
      c.cam.fov = lerp(40, 36, eIO(win(t, 0, STAGE1))); c.cam.roll = -0.06
      c.look.lines = 0.3
      c.once('open', 0.05, () => { c.fx.ring(P.set(H.x, G + 0.2, H.z), 0xff8a1f, 2, 13, 0.5, 0.8); c.sound('strike.windup') })
      if (R.next() < 0.5) c.fx.sparks(tip, 1, 1.6, 0.8, 0.3, 5, 0.3, 0.14)
    } else if (t < STAGE2) {
      // 2 STAGE ONE, SPARKS: beside the drill on its own flank, a little ahead; it bites the air and sprays sparks
      const k = win(t, STAGE1, STAGE2)
      p.copy(H); p.y -= 0.25 * k
      const ls = Math.sign(Q.copy(tip).sub(H).dot(S)) || 1
      c.cam.pos.copy(tip).addScaledVector(S, ls * 9 * c.k).addScaledVector(F, 2.5 * c.k); c.cam.pos.y = tip.y + 1.8 * c.k
      c.cam.target.lerpVectors(base, tip, 0.45); c.cam.target.y -= 0.4 * c.k
      c.cam.fov = lerp(36, 28, eIO(k)); c.cam.roll = -0.07 * ls + Math.sin(t * 60) * 0.003
      c.look.tint = [1.06, 0.98, 0.92]; c.look.lines = 0.15 * k
      c.fx.sparks(tip, 9, 1.9, 1.0, 0.4, 18, 0.45, 0.24)
      if (R.next() < 0.5) c.fx.sparks(P.lerpVectors(base, tip, 0.6), 3, 1.8, 0.9, 0.35, 12, 0.35, 0.18)
      drillGlow(1.0 + 0.8 * k, 0.6)
      for (const [i, a] of [STAGE1 + 0.08, STAGE1 + 0.5].entries()) {
        c.once(`stage1-${i}`, a, () => {
          c.fx.sparks(tip, 50 + i * 20, 1.9, 1.1, 0.4, 20, 0.55, 0.24); c.fx.glow(tip, 6 * c.k, 1.9, 1.0, 0.4, 0.2, 1)
          c.fx.shake = Math.max(c.fx.shake, 0.2 + 0.08 * i); c.fx.flash = Math.max(c.fx.flash, 0.04)
          c.sound('weapon.drill'); if (i === 0) c.sound('strike.segment')
        })
      }
    } else if (t < STAGE3) {
      // 3 STAGE TWO, RED HEAT: low on the front flank under the drill, looking up past it at the head
      const k = win(t, STAGE2, STAGE3)
      p.copy(H); p.y -= 0.25 + 0.35 * k
      c.pose.pitch = 0.05 * k
      orbit(c.cam.pos, c, H, lerp(0.6, 0.85, eIO(k)), 15, 1.4); c.cam.target.lerpVectors(tip, c.node('head', W), 0.45)
      c.cam.fov = lerp(40, 34, eIO(k)); c.cam.roll = 0.08 + Math.sin(t * 70) * 0.004
      c.look.tint = [1.14, 0.94, 0.86]; c.look.lines = 0.2 + 0.2 * k
      drillGlow(2.0 + 1.4 * k)
      c.fx.sparks(tip, 9, 1.9, 0.7, 0.25, 20, 0.5, 0.26)
      motes(c, tip, 2, 3, 1.7, 0.5, 0.15, { vy: 4, life: 0.9, size: 0.35, drift: 2 })
      converge(c, tip, 3, 9 - 4 * k, 1.8, 0.55, 0.2, 0.3, 0.35)
      c.once('stage2', STAGE2 + 0.03, () => {
        c.fx.ring(P.set(H.x, G + 0.25, H.z), 0xff5a2a, 2, 20, 0.5, 0.9); dust(c, H, 16, 1.0)
        c.fx.glow(tip, 10 * c.k, 2.0, 0.6, 0.2, 0.25, 1); c.fx.sparks(tip, 70, 1.9, 0.7, 0.25, 22, 0.6, 0.24)
        c.fx.shake = Math.max(c.fx.shake, 0.4); c.fx.flash = Math.max(c.fx.flash, 0.08); c.fx.chroma = 0.4
        c.sound('strike.segment'); c.sound('weapon.drill')
      })
    } else if (t < CROUCH) {
      // 4 STAGE THREE, WHITE HEAT: in front of the drill, just off its line, pushing in; the machine shakes behind it
      const k = win(t, STAGE3, CROUCH)
      p.copy(H); p.y -= 0.6 + 0.2 * k; p.addScaledVector(S, Math.sin(t * 90) * 0.06)
      c.pose.pitch = 0.05
      c.cam.pos.copy(tip).addScaledVector(F, 10 * c.k).addScaledVector(S, 3.2 * c.k); c.cam.pos.y = tip.y + 1.0 * c.k
      c.cam.target.lerpVectors(tip, c.node('head', W), 0.3)
      c.cam.fov = lerp(34, 23, eIO(k)); c.cam.roll = -0.04 + Math.sin(t * 80) * 0.006 * k
      c.look.tint = [1.14, 1.0, 0.94]; c.look.lines = 0.45 + 0.4 * k; c.look.desat = 0.05
      drillGlow(3.0 + 1.8 * k)
      c.fx.glow(tip, (4.5 + 3 * k) * c.k, 2.4, 2.2, 1.9, 0.07, 1)
      c.fx.sparks(tip, 12, 2.0, 1.7, 1.2, 24, 0.5, 0.26)
      if (R.next() < 0.35 + 0.4 * k) c.fx.lightning(P.lerpVectors(base, tip, R.next()), Q.copy(tip).add(V.set(R.sym(4), R.sym(4), R.sym(4)).multiplyScalar(c.k)), 1.8, 0.4, 1.2, 5, 0.9, 0.16)
      if (R.next() < 0.6) c.fx.sparks(tip, 2, 1.7, 0.4, 1.2, 12, 0.4, 0.18)
      converge(c, tip, 4, 10 - 5 * k, 2.0, 1.4, 1.0, 0.25, 0.38)
      c.fx.shake = Math.max(c.fx.shake, 0.1 + 0.15 * k)
      c.once('stage3', STAGE3 + 0.03, () => {
        c.fx.ring(P.set(H.x, G + 0.25, H.z), 0xffe0b0, 2, 28, 0.5, 1); c.fx.ring(P.set(H.x, G + 0.3, H.z), 0xff5aa8, 1, 18, 0.6, 0.8)
        dust(c, H, 24, 1.4); c.fx.debrisSpray(P.copy(H).setY(G + 0.6), 18, 0.8)
        c.fx.glow(tip, 14 * c.k, 2.4, 2.2, 1.9, 0.3, 1); c.fx.sparks(tip, 90, 2.0, 1.6, 1.0, 26, 0.7, 0.26)
        c.fx.shake = Math.max(c.fx.shake, 0.65); c.fx.flash = Math.max(c.fx.flash, 0.12); c.fx.chroma = 0.8
        c.sound('strike.segment'); c.sound('ability')
      })
    } else if (t < LEAP) {
      // 5 THE CROUCH: low on the front flank looking up; the white-hot drill goes up over its head, a glint at the tip
      const k = win(t, CROUCH, LEAP)
      p.copy(H); p.y -= lerp(0.8, 1.4, eIO(k))
      c.pose.pitch = -0.08 * eIO(k)
      at(c.cam.pos, c, H, 9, 14, 1.0); at(c.cam.target, c, H, 0.5, 0, lerp(6, 8, eIO(k)))
      c.cam.fov = lerp(44, 48, k); c.cam.roll = 0.06
      c.look.tint = [1.12, 0.98, 0.92]; c.look.lines = 0.5
      drillGlow(2.6, 0.8); c.fx.glow(tip, 4 * c.k, 2.4, 2.1, 1.8, 0.07, 1); c.fx.sparks(tip, 4, 2.0, 1.6, 1.1, 14, 0.4, 0.2)
      c.once('jump', CROUCH + 0.05, () => c.play('jump'))
      c.once('tip-glint', LEAP - 0.14, () => { glint(c, tip, 8, 2.0, 1.8, 1.4, 0.45); c.fx.flash = Math.max(c.fx.flash, 0.06); c.sound('strike.windup') })
    } else if (t < RUN) {
      // 6 THE DIVE: from the flank, following it; it leaps, turns over drill-first and drives down into the deck
      const apex = Q.copy(H).lerp(D, 0.5); apex.y = G + 13 * c.k
      if (t < PLUNGE) {
        const k = win(t, LEAP, PLUNGE)
        p.lerpVectors(H, apex, eOut(k)); p.y = lerp(G - 1.4, apex.y, eOut(k))
        c.pose.pitch = lerp(-0.08, -2.95, eIO(k))
      } else {
        const k = win(t, PLUNGE, RUN)
        // head down, nearly vertical, straight down through the hole; the whole body corkscrews with the drill
        p.lerpVectors(apex, D, eIn(Math.min(1, k * 1.4))); p.y = lerp(apex.y, G - 5 * c.k, eIn(k))
        c.pose.pitch = -2.95
        c.pose.yaw = c.yaw + 14 * eIn(k)
      }
      const fol = W.copy(H).lerp(D, 0.6); fol.y = Math.max(G + 4 * c.k, Math.min(p.y, G + 9 * c.k))
      at(c.cam.pos, c, fol, -3, 22, 2.0); c.cam.target.copy(fol)
      c.cam.fov = 46; c.cam.roll = -0.04
      c.look.lines = 0.7
      if (prevTip.lengthSq()) ribbon(c, prevTip, tip, 2.6, 2.0, 1.4, 0.8, 0.45)
      c.fx.glow(tip, 4 * c.k, 2.4, 2.0, 1.6, 0.06, 1)
      c.once('leap', LEAP, () => { dust(c, H, 26, 1.5); c.fx.ring(P.set(H.x, G + 0.25, H.z), 0xff8a1f, 2, 26, 0.45, 0.9); c.fx.shake = Math.max(c.fx.shake, 0.6); c.sound('launch.whoosh') })
      // the drill meets the deck: it blows open
      c.once('bite', PLUNGE + 0.1, () => {
        dust(c, D, 32, 1.8); c.fx.ring(P.set(D.x, G + 0.3, D.z), 0xffd8a0, 2, 32, 0.6, 1); c.fx.ring(P.set(D.x, G + 0.3, D.z), 0xff5a2a, 1, 20, 0.8, 0.9)
        c.fx.scorch(D, 10); c.fx.scorch(D, 6)
        c.fx.debrisSpray(P.copy(D).setY(G + 0.8), 50, 1.4); clods(c, P.copy(D).setY(G + 0.5), 50, 10, 18, 1.6)
        c.fx.sparks(P.copy(D).setY(G + 1), 80, 2.0, 1.2, 0.5, 24, 0.7, 0.26)
        c.fx.explosion(P.copy(D).setY(G + 1.2), 2.2)
        c.fx.flash = Math.max(c.fx.flash, 0.2); c.fx.shake = Math.max(c.fx.shake, 1.05); c.fx.chroma = 0.8
        c.sound('weapon.drill'); c.sound('launch.land')
      })
      if (t > PLUNGE + 0.1) { clods(c, P.copy(D).setY(G + 0.4), 4, 5, 13, 1.2); c.fx.sparks(P.copy(D).setY(G + 0.8), 4, 2.0, 1.2, 0.5, 14, 0.5, 0.22); c.fx.glow(P, 6 * c.k, 1.8, 0.7, 0.2, 0.07, 0.9) }
    } else if (t < BULGE) {
      // 7 THE RUN: something big moves under the deck; a glowing crack and a heaving bow wave race out to the target
      // and the camera chases it, low beside the ripple with the target ahead
      const u = runK(t)
      const head = path(c, u, W), lead = path(c, Math.min(1, u + 0.15), V)
      p.copy(head); p.y = G - 24 * c.k
      // wide and high on the flank (the path bows away from the lens): the crack draws itself across the frame to the target
      const mid = Q.copy(D).lerp(A, 0.5)
      c.cam.pos.copy(mid).addScaledVector(S, 18 * c.k).addScaledVector(F, lerp(-3, 0, u) * c.k); c.cam.pos.y = G + 10 * c.k
      c.cam.target.copy(mid).lerp(head, 0.35).lerp(Tg, 0.12); c.cam.target.y = G + 1.5 * c.k
      c.cam.fov = lerp(48, 44, win(t, RUN, BULGE)); c.cam.roll = -0.05 + Math.sin(t * 40) * 0.005
      c.look.lines = 0.6 + 0.4 * u; c.look.tint = [1.08, 0.96, 0.88]
      c.fx.shake = Math.max(c.fx.shake, 0.2 + 0.15 * u)
      // the crack opens behind the head, glowing from the heat below (the gash, drawn below for every beat it shows)
      const last = c.v('lastCrack')
      if (last.lengthSq() === 0) last.copy(D)
      if (head.distanceTo(last) > 2.0 * c.k) { c.fx.scorch(P.copy(last).lerp(head, 0.5), 2.4 * c.k + R.next() * 1.5); last.copy(head) }
      // the bow wave over the head: plating heaves, earth thrown out to both sides, heat leaking through
      P.copy(head).setY(G + 0.6)
      clods(c, P, 5, 6, 13, 1.4)
      for (const sg of [1, -1]) {
        if (!c.fx.q.smoke) break
        V.copy(S).multiplyScalar(sg)
        for (let i = 0; i < c.fx.n(1); i++) c.fx.smoke.emit({ x: P.x, y: G + 0.6, z: P.z, vx: V.x * R.range(6, 12) + F.x * 3, vy: R.range(6, 11), vz: V.z * R.range(6, 12) + F.z * 3, life: 1.0, size0: 1.2, size1: 0.6, r0: 0.14, g0: 0.12, b0: 0.11, a0: 0.95, drag: 0.3, gravity: 24, spin: R.sym(5) })
      }
      c.fx.debrisSpray(P, 3, 0.7)
      if (every(c, 'bow', 0.03)) c.fx.glow(P, 6 * c.k, 1.8, 0.55, 0.15, 0.08, 0.8)
      // heat jets up through the plating at the head: one thin shaft at a time, so the crack stays the subject
      if (every(c, 'shaft', 0.06)) { const q0 = Q.copy(head).addScaledVector(S, R.sym(1.6 * c.k)).addScaledVector(F, R.sym(1.6 * c.k)).setY(G + 0.2); c.fx.streaks.add({ a0: q0.clone(), b0: q0.clone().setY(G + (1.5 + R.next() * 3) * c.k), width: 0.55, width1: 0.12, life: 0.2, r: 2.0, g: 0.9, b: 0.3, fadeEnds: true }) }
      c.fx.pulse(P.setY(G + 1.5), 0xff6a20, 40, 0.08)
      // a low wake of grit (dark and short-lived: pale dust here hung over the break as a haze)
      if (c.fx.q.smoke && t < BULGE - 0.45 && every(c, 'wake', 0.05)) c.fx.smoke.emit({ x: P.x + R.sym(2), y: G + 0.5, z: P.z + R.sym(2), vx: R.sym(2), vy: R.range(1.5, 3.5), vz: R.sym(2), life: 0.7, size0: 2.2, size1: 5, r0: 0.24, g0: 0.21, b0: 0.19, a0: 0.45, drag: 2.4, spin: R.sym(1) })
      for (let i = 0; i < 6; i++) c.once(`heave${i}`, RUN + 0.1 + i * 0.22, () => { c.fx.ring(P.copy(head).setY(G + 0.2), 0xd8ccb0, 1, 6 * c.k, 0.45, 0.45); c.sound(i % 2 ? 'weapon.drill' : 'launch.land') })
      c.once('run', RUN + 0.02, () => c.sound('launch.whoosh'))
    } else if (t < SLOW) {
      // 8 THE BULGE: under the target the deck lifts; cracks run out from under its feet, heat leaks through
      const k = win(t, BULGE, SLOW)
      p.copy(A).sub(RH.copy(rel).setY(0)).addScaledVector(U, -24 * c.k)
      orbit(c.cam.pos, c, A, lerp(-0.75, -0.62, k), 16, 2.4); c.cam.target.copy(Tg).lerp(A, 0.4).setY(G + 3.0 * c.k)
      c.cam.fov = lerp(40, 36, k); c.cam.roll = 0.05 + Math.sin(t * 60) * 0.006
      c.look.tint = [1.08, 0.95, 0.88]; c.look.lines = 0.4
      c.fx.shake = Math.max(c.fx.shake, 0.35)
      c.push.set(R.sym(0.12), 0.25 * c.k * eIO(k), R.sym(0.12))
      // paced: the last of these would otherwise hang through the crawl as an orange haze
      if (every(c, 'bulge', 0.04)) c.fx.glow(P.copy(A).setY(G + 0.4), (3 + 2 * k) * c.k, 1.8, 0.55, 0.15, 0.06, 0.5)
      c.fx.pulse(P.copy(A).setY(G + 1.2), 0xff6a20, 20 + 25 * k, 0.08)
      clods(c, P.copy(A).setY(G + 0.4), 3, 5, 8, 1.1)
      c.once('bulge', BULGE + 0.02, () => {
        for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283 + R.sym(0.3); groundCrack(c, A, P.copy(A).addScaledVector(S, Math.cos(a) * 11 * c.k).addScaledVector(F, Math.sin(a) * 11 * c.k), 4, 0.8, 0.28, 1.6, 0.5, 0.12, 0.8, G + 0.22) }
        c.fx.ring(P.copy(Tg).setY(G + 0.2), 0xd8ccb0, 2, 18 * c.k, 0.6, 0.8); c.fx.debrisSpray(P.copy(Tg).setY(G + 0.5), 12, 0.6)
        c.sound('launch.land')
      })
      c.once('bulge2', BULGE + 0.22, () => { c.fx.ring(P.copy(Tg).setY(G + 0.25), 0xff8a1f, 2, 12 * c.k, 0.5, 0.9); c.fx.debrisSpray(P.copy(A).setY(G + 0.5), 16, 0.7); c.sound('weapon.drill') })
      if (c.braced) c.once('guard', BULGE + 0.1, () => c.playTarget('guard'))
    } else if (t < HIT) {
      // 9 THE BREAK: bullet time, low on the flank of the target; the drill tip comes up through the deck in front of
      // its feet, white hot, shards of plating hanging in the air round it
      const k = win(t, SLOW, SNAP)
      // the tip's distance along its line from where it breaks the surface
      const sl = t < SNAP ? lerp(-0.6 * c.k, 0.55 * reach, eOut(k)) : lerp(0.55 * reach, reach, eIn(win(t, SNAP, HIT)))
      const yaw = 0.35 * k
      p.copy(A).addScaledVector(U, sl).sub(RH.copy(rel).applyAxisAngle(UP, yaw))
      c.pose.yaw = c.yaw + yaw
      // from the front three-quarter, low: the tip comes up in the foreground with the target looming over it
      orbit(c.cam.pos, c, A, lerp(-0.62, -0.38, eIO(k)), 15, 2.0); c.cam.target.copy(A).lerp(C, 0.55).setY(G + lerp(3.0, 3.8, k) * c.k)
      c.cam.fov = t < SNAP ? lerp(40, 35, k) : lerp(35, 30, win(t, SNAP, HIT)); c.cam.roll = lerp(0.06, -0.03, k)
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.5; c.look.tint = [1.14, 0.95, 0.86]
      const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.4, 0.22) + 0.9 * kick(t, SLOW + 0.78, 0.18)
      c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.3 + 0.12 * beat
      c.push.set(0, 0.25 * c.k, 0)
      // the tip, white hot, breaking the plating
      const wa = t < SNAP ? 0.5 : 1
      // effects live in world time: at world 0.05 a glow drawn every frame lives 20 frames and they stack into an orange
      // wash, so in the crawl they are drawn on about one frame in twenty (world-rate pacing)
      const pace = R.next() < Math.min(1, c.look.world * 1.2)
      if (pace) c.fx.glow(P.copy(A).setY(G + 0.4), 5 * c.k, 1.8, 0.7, 0.2, 0.06, 0.5 * wa)
      if (pace) c.fx.pulse(P.setY(G + 1.5), 0xffb070, 30, 0.08)
      if (tip.y > G - 1.5 && pace) {
        c.fx.glow(tip, 2.6 * c.k, 2.4, 2.1, 1.7, 0.06, wa)
        drillGlow(1.4, 0.8, wa)
        if (R.next() < 0.5) c.fx.sparks(tip, 1, 2.0, 1.4, 0.8, 2, 1.2, 0.18)
      }
      c.once('break', SLOW + 0.05, () => {
        P.copy(A).setY(G + 0.5)
        clods(c, P, 34, 6, 9, 1.6); c.fx.debrisSpray(P, 36, 0.8); c.fx.sparks(P, 50, 2.0, 1.4, 0.7, 10, 1.4, 0.22)
        c.fx.ring(P.setY(G + 0.25), 0xffb070, 1, 8 * c.k, 1.2, 0.5); c.fx.scorch(A, 6)
        // the plating splits round the tip (orange, thin: in the crawl these hang for the whole shot)
        for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283 + R.sym(0.4); groundCrack(c, A, Q.copy(A).addScaledVector(S, Math.cos(a) * 5 * c.k).addScaledVector(F, Math.sin(a) * 5 * c.k), 3, 0.5, 0.25, 1.6, 0.55, 0.15, 1.5, G + 0.25) }
        c.sound('strike.windup')
      })
      for (const a of [SLOW + 0.3, SLOW + 0.62]) c.once(`ripple${a}`, a, () => c.fx.ring(P.copy(A).setY(G + 0.3), 0xffd8a0, 0.5, 8 * c.k, 0.6, 0.6))
      c.once('last-glint', SNAP - 0.12, () => { glint(c, tip, 8, 2.0, 1.8, 1.4, 0.3); c.fx.flash = Math.max(c.fx.flash, 0.05) })
      if (t >= SNAP) { c.look.lines = 1; c.look.desat = 0.2; if (prevTip.lengthSq()) ribbon(c, prevTip, tip, 2.6, 2.0, 1.5, 1.0, 0.4) }
    } else if (t < DROP) {
      // 10 THE ERUPTION: it bursts out of the deck drill-first up through the target and heaves it into the air on the
      // spinning drill; slow motion while it opens up
      const k = win(t, HIT, DROP)
      // the drill buried in the target, the machine heaves up out of the deck and hoists it off its feet
      const sl = lerp(reach, reach + 1.5 * c.k, eOut3(win(t, HIT, HIT + 0.5)))
      const yaw = 0.35 + 0.05 * Math.sin(t * 40) * (1 - k)
      p.copy(A).addScaledVector(U, sl).sub(RH.copy(rel).applyAxisAngle(UP, yaw)); p.y += hoist(c, t)
      c.pose.yaw = c.yaw + yaw
      c.pose.pitch = -0.1 * eOut(win(t, HIT, HIT + 0.4))
      orbit(c.cam.pos, c, A, lerp(-0.62, -0.8, eOut(k)), lerp(15, 19, eOut(k)), lerp(0.8, 1.4, eOut(k))); c.cam.target.copy(A).lerp(C, 0.4).setY(G + lerp(6.5, 8, eOut(k)) * c.k)
      c.cam.fov = lerp(46, 42, k); c.cam.roll = 0.04
      c.look.world = t < HIT + 0.08 ? 0.02 : t < HIT + 0.6 ? 0.35 : 1
      c.look.invert = t < HIT + 0.06 ? 1 : 0
      c.look.tint = [1.1, 0.96, 0.9]; c.look.lines = 0.4 * (1 - k)
      // a corkscrew of heat wound round the drill's line, earth raining off the hole
      for (let i = 0; i < 3; i++) {
        const ang = t * 16 + i * 2.094, rr = 1.8 * c.k
        P.copy(A).addScaledVector(S, Math.cos(ang) * rr).addScaledVector(F, Math.sin(ang) * rr).setY(G + R.next() * Math.max(2, tip.y - G))
        c.fx.add.emit({ x: P.x, y: P.y, z: P.z, vx: R.sym(1), vy: 6 + R.next() * 6, vz: R.sym(1), life: 0.7, size0: 0.8, size1: 0.2, r0: 2.0, g0: 1.2, b0: 0.5, a0: 0.9, drag: 0.8 })
      }
      if (k < 0.6) clods(c, P.copy(A).setY(G + 0.5), 3, 6, 14, 1.3)
      c.fx.glow(tip, 3 * c.k, 2.2, 1.6, 1.0, 0.06, 0.9)
      if (prevTip.lengthSq()) ribbon(c, prevTip, tip, 2.0, 2.0, 1.2, 0.6, 0.5, false)
    } else if (t < POP) {
      // 11 BACK DOWN AND HOME: behind its home spot looking up the field; it turns over, drops into its hole, and a
      // crack races back to the camera
      const top = c.v('top')
      if (top.lengthSq() === 0) top.copy(p)
      if (t < BACK) {
        const k = win(t, DROP, BACK)
        // a breath at the top while it turns over, then it falls back into the deck drill-first
        p.copy(top).addScaledVector(F, -2 * c.k * eOut(Math.min(1, k * 2))); p.y = k < 0.4 ? top.y + 4 * c.k * Math.sin(Math.PI * k / 0.8) : lerp(top.y + 4 * c.k, G - 6 * c.k, eIn((k - 0.4) / 0.6))
        c.pose.pitch = lerp(-0.1, -2.95, eIO(win(t, DROP, DROP + 0.3)))
        c.pose.yaw = c.yaw + 0.35 + 6 * eIn(k)
        const re = c.v('re')
        if (tip.y < G + 1.5 && re.lengthSq() === 0) {
          re.copy(tip).setY(G)
          // dark clods, sparks and a ring where the drill goes back in (pale dust here hid the machine going under)
          dust(c, re, 14, 0.45); clods(c, P.copy(re).setY(G + 0.5), 30, 8, 14, 1.4); c.fx.ring(P.copy(re).setY(G + 0.3), 0xffb070, 2, 18, 0.5, 0.8)
          c.fx.sparks(P.copy(re).setY(G + 0.8), 40, 2.0, 1.2, 0.5, 18, 0.5, 0.22); c.fx.glow(P, 6 * c.k, 1.8, 0.6, 0.2, 0.18, 0.8)
          c.fx.shake = Math.max(c.fx.shake, 0.5); c.sound('launch.land')
        }
        // close on the turn-over and the plunge, from the near side (the eruption's smoke is behind it, not in front)
        const fol = c.v('fol')
        if (fol.lengthSq() === 0) fol.copy(top)
        fol.lerp(P.copy(p).setY(Math.max(G + 2.5 * c.k, p.y + 0.5 * c.k)), 0.35)
        at(c.cam.pos, c, top, -18, 11, 0); c.cam.pos.y = G + 5.5 * c.k
        // (aimed a little above it while it hangs at the top, where its upturned legs would leave the frame)
        c.cam.target.copy(fol); c.cam.target.y += 1.5 * c.k * (1 - eIO(k))
        c.cam.fov = 48; c.cam.roll = 0.05
      } else {
        const k = win(t, BACK, POP)
        const re = c.v('re'); if (re.lengthSq() === 0) re.copy(A)
        p.lerpVectors(re, H, eIO(k)); p.y = G - 24 * c.k
        const head = W.lerpVectors(re, H, eIO(k)).setY(G)
        clods(c, P.copy(head).setY(G + 0.5), 4, 5, 11, 1.2); if (every(c, 'back', 0.03)) c.fx.glow(P, 5 * c.k, 1.7, 0.5, 0.15, 0.08, 0.9)
        c.fx.shake = Math.max(c.fx.shake, 0.22)
        // behind and above its home spot looking down the field: the return crack races back at the lens (a low lens
        // here saw the deck edge-on, so the crack in it did not show)
        at(c.cam.pos, c, H, -12, 9, 9.5); c.cam.target.copy(head).lerp(H, 0.45).setY(G + 0.8 * c.k)
        c.cam.fov = 40; c.cam.roll = -0.03
      }
      c.look.tint = [1.06, 0.97, 0.92]
    } else {
      // 12 HOME: it bursts up out of the deck on its own spot and settles, the drill winding down
      const k = win(t, POP, POP + 0.35)
      p.copy(H); p.y = lerp(G - 13 * c.k, G, eOut3(k))
      c.pose.yaw = c.yaw + 3 * (1 - eOut(k))
      at(c.cam.pos, c, H, 14, 9, 2.0); at(c.cam.target, c, H, 0.5, 0, lerp(5.5, 4.6, eIO(win(t, POP, END))))
      c.cam.fov = lerp(42, 38, eIO(win(t, POP, END))); c.cam.roll = 0.03
      c.look.tint = [1.04, 0.98, 0.94]
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
      c.once('pop', POP, () => {
        dust(c, H, 24, 1.5); clods(c, P.copy(H).setY(G + 0.5), 36, 8, 15, 1.4); c.fx.debrisSpray(P, 24, 0.9)
        c.fx.ring(P.copy(H).setY(G + 0.25), 0xff8a1f, 2, 22, 0.5, 0.9); c.fx.scorch(H, 7)
        c.fx.shake = Math.max(c.fx.shake, 0.6); c.fx.flash = Math.max(c.fx.flash, 0.06); c.sound('launch.land')
      })
      if (k >= 1 && c.fx.q.smoke && R.next() < 0.4) c.fx.smoke.emit({ x: tip.x, y: tip.y, z: tip.z, vx: R.sym(0.5), vy: R.range(1.5, 3), vz: R.sym(0.5), life: 1.2, size0: 0.6, size1: 2.6, r0: 0.6, g0: 0.6, b0: 0.6, a0: 0.35, drag: 1.2 })
    }

    // ---- the cracks it tears under the deck: out to the target, then back home; they cool once the drill has gone ----
    if (t >= RUN) {
      const cool = t < HIT ? 1 : 1 - 0.75 * win(t, HIT, END)
      gash(c, 'run', 40, (u, o) => path(c, u, o).setY(G), {
        run: t < BULGE ? runK(t) : 1, open: 1, halfW: 0.65 * c.k, depth: 2.6 * c.k, glow: 1.1 * cool, rim: cool, trail: 5 * c.k,
        fall: 1.2, halo: 1.0, jag: 2.4, glowCol: CRACK_GLOW, rimCol: CRACK_RIM,
      })
    }
    if (t >= BACK) {
      const re = c.v('re'); if (re.lengthSq() === 0) re.copy(A)
      const cool = 1 - 0.5 * win(t, POP, END)
      gash(c, 'back', 24, (u, o) => o.lerpVectors(re, H, u).setY(G), {
        run: eIO(win(t, BACK, POP)), open: 0.85, halfW: 0.6 * c.k, depth: 2.4 * c.k, glow: 1.1 * cool, rim: cool, trail: 4 * c.k,
        fall: 1.2, halo: 1.0, jag: 2.4, glowCol: CRACK_GLOW, rimCol: CRACK_RIM,
      })
    }

    // the drill tip's offset from the feet, overhead and leaning in, measured under the deck before the break
    if (t > SLOW - 0.22 && t < SLOW) rel.lerp(Q.copy(tip).sub(c.v('lastPose')), 0.6)
    c.v('lastPose').copy(p)

    // ---- the hit ----
    c.once('hit', HIT, () => {
      c.land(P.copy(A).setY(G))
      const s = c.power
      // fire without the smoke of fx.explosion: its smoke hid the machine diving back in
      fireBurst(c, T, 1.5 * s, 1.1)
      fireBurst(c, P.copy(A).setY(G + 1), 1.1 * s, 1)
      c.fx.ring(P.copy(Tg).setY(G + 0.3), 0xffffff, 2, 40 * s, 0.6, 1)
      c.fx.after(0.08, () => c.fx.ring(P.copy(Tg).setY(G + 0.3), 0xff8a1f, 2, 32 * s, 0.8, 1))
      c.fx.after(0.2, () => c.fx.ring(P.copy(Tg).setY(G + 0.3), 0xff5aa8, 1, 22 * s, 0.8, 0.8))
      c.fx.scorch(Tg, 12); c.fx.debrisSpray(P.copy(A).setY(G + 1), 60, 1.6); clods(c, P.copy(A).setY(G + 0.5), 60, 11, 20, 1.7)
      c.fx.sparks(T, 90, 2.0, 1.4, 0.6, 26, 0.9, 0.26)
      for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283; groundCrack(c, Tg, P.copy(Tg).addScaledVector(S, Math.cos(a) * 15 * c.k * s).addScaledVector(F, Math.sin(a) * 15 * c.k * s), 5, 1.0, 1.1, 1.8, 0.6, 0.2, 2.2, G + 0.22) }
      // the drill punches out through the top of the target in a spray of white-hot sparks
      c.fx.after(0.05, () => { c.fx.sparks(P.copy(T).setY(T.y + 3 * c.k), 60, 2.0, 1.8, 1.4, 22, 0.8, 0.24); c.fx.glow(P, 14, 2.2, 1.8, 1.4, 0.25, 1) })
      if (c.kill) c.fx.after(0.3, () => { c.fx.explosion(T, 3.6); c.fx.shake = Math.max(c.fx.shake, 1.0) })
      c.fx.flash = Math.max(c.fx.flash, 0.3); c.fx.shake = Math.max(c.fx.shake, 1.5 * s); c.fx.chroma = 1
      c.playTarget(c.braced ? 'guard' : 'hit')
      c.sound('weapon.drill')
    })
    // the target is lifted off its feet by the eruption and drops back down
    if (t >= HIT) {
      // hoisted on the drill, dropped when it pulls out (a bounce as it lands), then the field has it again
      const drop = win(t, DROP, DROP + 0.3), bounce = t > DROP + 0.3 ? 0.6 * c.k * Math.sin(Math.PI * win(t, DROP + 0.3, DROP + 0.55)) : 0
      c.push.copy(F).multiplyScalar(1.6 * c.power * eOut(win(t, HIT, HIT + 0.5)) * (1 - win(t, POP, POP + 0.4)))
      c.push.y = (t < DROP ? hoist(c, t) : hoist(c, DROP) * (1 - eIn(drop))) + bounce
      c.once('target-lands', DROP + 0.3, () => { dust(c, Tg, 18, 1.2); c.fx.shake = Math.max(c.fx.shake, 0.5); c.sound('launch.land') })
    }
    c.badge.k = win(t, HIT + 0.08, HIT + 0.2) * (1 - win(t, DROP - 0.2, DROP - 0.05))
    prevTip.copy(tip)
  },
  end(c) { gashEnd(c) },
}
