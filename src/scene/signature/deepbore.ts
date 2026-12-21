// DEEPBORE, "The Chasm" (Vesper League brawler, a legend: a bigger drill on the right forearm; there is a bottom to
// everything, it has not found one yet). Direction (docs/signatures/deepbore.md): it raises the drill and drives it
// into the deck in front of it; the drill spins up in three stages while the deck cracks, splits and heaves; on the
// call the ground rips open in one long straight trench out towards and past the target, glowing magenta from deep
// inside; the sides crumble in; in slow motion the edge gives way under the target and it drops into the light; the
// chasm slams shut in a wall of dust and the Deepbore wrenches its drill out.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, orbit, win } from './kit'
import { afterMixer, aimArm, clods, groundCrack, rootPos, spinNode } from './auger'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), W = new THREE.Vector3(), V = new THREE.Vector3()
const NAME = 'Bottomless'

// the beats (seconds)
const DRIVE = 0.8, STAGE1 = 1.25, STAGE2 = 2.15, STAGE3 = 3.1, SPLIT = 4.25, CRUMBLE = 5.2, SLOW = 6.1, SNAP = 7.1
const HIT = 7.2, DROP = 8.4, SLAM = 8.4, HOME = 8.8, END = 9.8

/** magenta light from the deep (League lights), hazard orange for the grinding */
const MR = 2.0, MG = 0.45, MB = 1.35

function verdict(o: CommContext): string {
  if (o.kill) return 'Account closed.'
  if (o.braced) return 'They haggled. Fine.'
  if (o.timing === 'perfect') return 'Paid in full.'
  if (o.timing === 'good') return "That'll cover it."
  return 'Short. Send a bill.'
}

const AX_Y = new THREE.Vector3(0, 1, 0)
const WANT = new THREE.Vector3(), TIPAX = new THREE.Vector3(), RH = new THREE.Vector3()
const UPV = new THREE.Vector3(), DOWNV = new THREE.Vector3()

/** world-time pacing for repeated emitters (so slow motion does not pile up particles) */
function every(c: SigCtx, key: string, period: number): boolean {
  const a = c.v(`ev-${key}`)
  a.x += c.dt * Math.max(0.02, c.look.world)
  if (a.x < period) return false
  a.x = 0
  return true
}

export const deepbore: SignatureDef = {
  chassis: 'deepbore',
  label: 'The Chasm',
  duration: END,
  hitAt: HIT,
  // two short lines before the shout; the queue (./comms) keeps each up long enough to read
  lines: o => [
    { at: 0.25, text: "Contract's signed.", side: 'l', pos: 'bottom' },
    { at: 2.3, text: 'Deeper. No refunds.', side: 'r', pos: 'top' },
    { at: 4.4, text: `${o.name || NAME}!`, side: 'r', pos: 'bottom', shout: true },
    { at: HIT + 0.6, text: verdict(o), side: 'r', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir, S = c.side, G = H.y
    const Tg = c.v('Tg'); if (c.tgt) Tg.copy(c.tgt.pos).setY(G); else Tg.set(T.x, G, T.z)
    const p = c.pose.pos
    const tip = c.src.muzzleWorld(c.v('tip'))
    // the bore: where the drill goes into the deck (measured as it bites); the trench runs from it past the target
    const B0 = c.v('B0'); if (B0.lengthSq() === 0) B0.copy(H).addScaledVector(F, 6 * c.k).setY(G)
    const B1 = c.v('B1'); B1.copy(Tg).addScaledVector(F, 14 * c.k); B1.y = G
    const len = Math.hypot(B1.x - B0.x, B1.z - B0.z)
    const tgtU = Math.hypot(Tg.x - B0.x, Tg.z - B0.z) / Math.max(1, len)
    const halfW = 3.0 * c.k
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.dim = 0.2; c.look.desat = 0; c.look.tint = null; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0; c.look.world = 1
    c.push.set(0, 0, 0)

    c.title.text = c.name || NAME; c.title.sub = 'DEEPBORE'; c.title.style = 'forge'; c.title.color = '#ff5aa8'
    c.title.k = eOut3(win(t, 0.12, 0.42)); c.title.a = 1 - win(t, 1.6, 1.8)
    comms(c, deepbore.lines(c))

    // ---- the drill arm: overhead, then driven down into the deck, held there, wrenched out at the end ----
    const heat = t < STAGE1 ? 0.1 : t < SPLIT ? 0.1 + 0.9 * win(t, STAGE1, SPLIT) : t < SLAM ? 1 : 1 - win(t, SLAM, END)
    const spinRate = 8 + 120 * heat
    const up = eIO(win(t, 0.05, 0.4))
    const down = eIO(win(t, DRIVE, DRIVE + 0.14))
    const out = eIO(win(t, HOME + 0.1, HOME + 0.5))
    const armK = t < HOME + 0.5 ? (t < DRIVE ? up : 1) : 1 - eIO(win(t, HOME + 0.5, END - 0.1))
    const rs = c.v('rs'), spin = c.v('spin')
    afterMixer(c, (dt) => {
      const root = c.src.model.root, drill = c.src.model.muzzle.parent
      if (rs.x === 0) { const sh = root.getObjectByName('upperarm_R'); rs.x = sh && rootPos(sh, root, RH).z < 0 ? -1 : 1 }
      UPV.set(0.15, 1, 0.08 * rs.x).normalize(); DOWNV.set(0.6, -0.8, 0.1 * rs.x).normalize()
      WANT.copy(UPV).lerp(DOWNV, down).lerp(UPV.set(0.3, 0.9, 0.12 * rs.x).normalize(), out).normalize()
      if (armK > 0) aimArm(c, 'upperarm_R', 'forearm_R', drill ? TIPAX.copy(AX_Y).applyQuaternion(drill.quaternion) : TIPAX.copy(AX_Y), WANT, armK)
      spin.x += spinRate * dt
      spinNode(drill, AX_Y, spin.x)
    })

    // the body: rises onto its toes with the drill up, crashes down onto it, braces, wrenches it out
    p.copy(H)
    const brace = t < DRIVE ? 0 : t < HOME ? eOut(win(t, DRIVE, DRIVE + 0.2)) : 1 - eIO(win(t, HOME + 0.1, HOME + 0.6))
    p.y += 0.6 * c.k * Math.sin(Math.PI * win(t, 0.1, DRIVE + 0.05)) - 1.3 * c.k * brace
    c.pose.pitch = 0.08 * up * (1 - down) - 0.32 * brace
    const shudder = t > STAGE1 && t < SLAM ? 0.04 + 0.08 * heat : 0
    p.addScaledVector(S, Math.sin(t * 83) * shudder * c.k).y += Math.sin(t * 71) * shudder * 0.6 * c.k

    // the trench: how far the split has run (0..1 along B0..B1), how open it is, how bright the deep is
    const run = t < SPLIT ? 0.12 * eIO(win(t, STAGE2, STAGE3)) + 0.1 * eIO(win(t, STAGE3, SPLIT)) : 0.22 + 0.78 * eIn(win(t, SPLIT, SPLIT + 0.75)) ** 0.7
    const open = t < SPLIT ? 0.25 * win(t, STAGE2, SPLIT) : t < SLAM ? 0.25 + 0.75 * eOut(win(t, SPLIT, CRUMBLE)) : 1 - eIn(win(t, SLAM, SLAM + 0.12))
    const deep = t < STAGE2 ? 0.15 * win(t, STAGE1, STAGE2) : t < SPLIT ? 0.15 + 0.35 * win(t, STAGE2, SPLIT) : t < SLAM ? (t < HIT ? 0.7 + 0.3 * win(t, CRUMBLE, HIT) : 1.3) : 0
    const along = (u: number, lat: number, out: THREE.Vector3): THREE.Vector3 => out.lerpVectors(B0, B1, u).addScaledVector(S, lat).setY(G)

    if (t < DRIVE) {
      // 1 THE DRILL GOES UP: low behind its shoulder, looking down the line; the drill raised against the sky
      const k = win(t, 0, DRIVE)
      at(c.cam.pos, c, H, -8, 10, 2.0); at(c.cam.target, c, H, 5, 0, lerp(7, 8.5, eIO(k)))
      c.cam.fov = lerp(42, 38, eIO(k)); c.cam.roll = -0.05
      c.look.lines = 0.3
      c.once('open', 0.05, () => { c.fx.ring(P.set(H.x, G + 0.2, H.z), 0xff5aa8, 2, 14, 0.5, 0.8); c.sound('strike.windup') })
      c.once('raise', 0.3, () => { c.fx.glow(tip, 6 * c.k, MR, MG, MB, 0.25, 0.8); c.sound('weapon.drill') })
      if (R.next() < 0.5) c.fx.sparks(tip, 1, 1.8, 0.8, 0.4, 6, 0.3, 0.16)
    } else if (t < STAGE1) {
      // 2 THE DRIVE: wide from the flank; it crashes the drill down into the deck in front of it
      const k = win(t, DRIVE, STAGE1)
      at(c.cam.pos, c, H, 5, 22, 2.6); at(c.cam.target, c, H, 4.5, 0, lerp(5.5, 4.0, eOut(k)))
      c.cam.fov = 42; c.cam.roll = 0.04 * (1 - k)
      c.once('bite', DRIVE + 0.14, () => {
        B0.copy(tip).setY(G)
        dust(c, B0, 26, 1.6); c.fx.ring(P.copy(B0).setY(G + 0.3), 0xffd8a0, 2, 26, 0.5, 1); c.fx.ring(P.copy(B0).setY(G + 0.3), 0xff5aa8, 1, 16, 0.7, 0.9)
        c.fx.scorch(B0, 8); c.fx.debrisSpray(P.copy(B0).setY(G + 0.8), 40, 1.2); clods(c, P.copy(B0).setY(G + 0.5), 40, 9, 16, 1.5)
        c.fx.sparks(P.copy(B0).setY(G + 1), 60, 2.0, 1.1, 0.4, 20, 0.6, 0.24)
        for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283 + R.sym(0.4); groundCrack(c, B0, Q.copy(B0).addScaledVector(S, Math.cos(a) * 6 * c.k).addScaledVector(F, Math.sin(a) * 6 * c.k), 3, 0.6, 0.5, 1.8, 0.7, 0.3, 1.6, G + 0.22) }
        c.fx.flash = Math.max(c.fx.flash, 0.16); c.fx.shake = Math.max(c.fx.shake, 1.0); c.fx.chroma = 0.6
        c.sound('launch.land'); c.sound('weapon.drill')
      })
      c.once('clip-melee', DRIVE - 0.05, () => c.play('melee'))
    } else if (t < STAGE2) {
      // 3 STAGE ONE, THE GRIND: low and close on the bore; the drill chews into the deck and throws grit and sparks
      const k = win(t, STAGE1, STAGE2)
      c.cam.pos.copy(B0).addScaledVector(F, 9 * c.k).addScaledVector(S, 10 * c.k); c.cam.pos.y = G + 3.2 * c.k
      c.cam.target.copy(B0).lerp(H, 0.3).setY(G + lerp(2.4, 2.9, k) * c.k)
      c.cam.fov = lerp(40, 34, eIO(k)); c.cam.roll = 0.05 + Math.sin(t * 60) * 0.004
      c.look.tint = [1.06, 0.96, 0.98]; c.look.lines = 0.15
      c.fx.shake = Math.max(c.fx.shake, 0.12)
      for (const [i, a] of [STAGE1 + 0.05, STAGE1 + 0.5].entries()) {
        c.once(`stage1-${i}`, a, () => {
          clods(c, P.copy(B0).setY(G + 0.5), 30, 8, 13, 1.3); c.fx.sparks(P.copy(B0).setY(G + 0.8), 50, 2.0, 1.1, 0.4, 18, 0.5, 0.24)
          c.fx.ring(P.copy(B0).setY(G + 0.25), 0xd8ccb0, 1, 12 * c.k, 0.45, 0.8)
          c.fx.shake = Math.max(c.fx.shake, 0.3 + 0.1 * i); c.fx.flash = Math.max(c.fx.flash, 0.04)
          c.sound('weapon.drill'); if (i === 0) c.sound('strike.segment')
        })
      }
    } else if (t < STAGE3) {
      // 4 STAGE TWO, THE CRACK: low beside the bore looking down the line; a crack runs out ahead, light leaking up
      const k = win(t, STAGE2, STAGE3)
      at(c.cam.pos, c, B0, -5, 8, 5.5); c.cam.target.copy(B0).addScaledVector(F, 9 * c.k).setY(G)
      c.cam.fov = lerp(44, 40, eIO(k)); c.cam.roll = -0.06 + Math.sin(t * 70) * 0.005
      c.look.tint = [1.08, 0.94, 1.02]; c.look.lines = 0.25 + 0.2 * k
      c.fx.shake = Math.max(c.fx.shake, 0.2 + 0.1 * k)
      c.once('stage2', STAGE2 + 0.03, () => {
        groundCrack(c, B0, along(0.16, 0, P), 7, 0.6 * c.k, 1.0, MR, MG, MB, 2.4, G + 0.22)
        c.fx.ring(P.copy(B0).setY(G + 0.25), 0xff5aa8, 2, 22, 0.5, 0.9); dust(c, B0, 16, 1.0)
        c.fx.flash = Math.max(c.fx.flash, 0.08); c.fx.shake = Math.max(c.fx.shake, 0.5); c.fx.chroma = 0.4
        c.sound('strike.segment'); c.sound('weapon.drill')
      })
    } else if (t < SPLIT) {
      // 5 STAGE THREE, THE HEAVE: high behind it looking down the line; the deck heaves in a wave along the line
      const k = win(t, STAGE3, SPLIT)
      at(c.cam.pos, c, H, -11, 7, lerp(15, 18, eIO(k))); c.cam.target.copy(B0).addScaledVector(F, lerp(8, 12, k) * c.k).setY(G)
      c.cam.fov = lerp(48, 40, eIO(k)); c.cam.roll = 0.03 + Math.sin(t * 80) * 0.006 * k
      c.look.tint = [1.1, 0.94, 1.06]; c.look.lines = 0.4 + 0.4 * k
      c.fx.shake = Math.max(c.fx.shake, 0.3 + 0.2 * k)
      c.once('stage3', STAGE3 + 0.03, () => {
        for (let i = 0; i < 8; i++) {
          const u = 0.05 + i * 0.12
          c.fx.after(i * 0.05, () => { along(u, R.sym(halfW), Q); clods(c, Q.setY(G + 0.5), 12, 5, 12, 1.4); c.fx.ring(W.copy(Q).setY(G + 0.2), 0xd8ccb0, 1, 7 * c.k, 0.45, 0.7) })
        }
        c.fx.ring(P.copy(B0).setY(G + 0.25), 0xffffff, 2, 30, 0.5, 1); c.fx.ring(P.copy(B0).setY(G + 0.3), 0xff5aa8, 1, 22, 0.7, 0.9)
        c.fx.flash = Math.max(c.fx.flash, 0.12); c.fx.shake = Math.max(c.fx.shake, 0.75); c.fx.chroma = 0.8
        c.sound('strike.segment'); c.sound('ability')
      })
      c.once('glint', SPLIT - 0.2, () => { glint(c, P.copy(B0).setY(G + 1.2 * c.k), 7, MR, MG + 0.4, MB, 0.4); c.sound('strike.windup') })
    } else if (t < CRUMBLE) {
      // 6 THE SPLIT: high behind it, rising; the deck rips open in one straight line, out towards and past the target
      const k = win(t, SPLIT, CRUMBLE)
      at(c.cam.pos, c, H, lerp(-11, -13, eOut(k)), 6, lerp(18, 22, eOut(k))); c.cam.target.lerpVectors(B0, B1, lerp(0.3, 0.5, eOut(k))).setY(G)
      c.cam.fov = lerp(40, 46, eOut(k)); c.cam.roll = 0.03
      c.look.tint = [1.1, 0.92, 1.1]; c.look.lines = 0.8 * (1 - k)
      c.fx.shake = Math.max(c.fx.shake, 0.5 * (1 - k) + 0.25)
      // the front of the split tears along, throwing plating and light
      const fr = along(run, 0, W)
      if (k < 0.8) {
        clods(c, P.copy(fr).setY(G + 0.5), 6, 7, 16, 1.6); c.fx.debrisSpray(P, 4, 1.0)
        c.fx.glow(P.copy(fr).setY(G + 1), 8 * c.k, MR, MG, MB, 0.08, 0.9)
        c.fx.sparks(P, 4, 2.0, 0.9, 1.2, 14, 0.5, 0.22)
      }
      const last = c.v('lastSplit')
      if (last.lengthSq() === 0) last.copy(along(0.2, 0, Q))
      if (fr.distanceTo(last) > 2.4 * c.k) {
        // the gash: dark scorch down the middle, the two broken edges lit from below
        c.fx.scorch(P.copy(last).lerp(fr, 0.5), halfW * 1.25)
        for (const sg of [1, -1]) {
          groundCrack(c, Q.copy(last).addScaledVector(S, sg * halfW), V.copy(fr).addScaledVector(S, sg * halfW), 2, 0.5 * c.k, 1.6, MR, MG, MB, 1.1, G + 0.24)
          groundCrack(c, Q.copy(last).addScaledVector(S, sg * halfW * 0.92), V.copy(fr).addScaledVector(S, sg * halfW * 0.92), 2, 0.2 * c.k, 0.5, 2.2, 1.6, 2.0, 1.0, G + 0.26)
        }
        last.copy(fr)
      }
      c.once('split', SPLIT, () => { c.fx.flash = Math.max(c.fx.flash, 0.22); c.fx.shake = Math.max(c.fx.shake, 1.2); c.fx.chroma = 1; c.sound('weapon.howitzer'); c.sound('launch.whoosh') })
      c.once('split-past', SPLIT + 0.5, () => { c.fx.ring(P.copy(Tg).setY(G + 0.3), 0xff5aa8, 2, 20 * c.k, 0.6, 0.9); dust(c, Tg, 20, 1.2); c.sound('launch.land') })
    } else if (t < SLOW) {
      // 7 THE CRUMBLE: on the lip of the chasm, low, looking along it to the target; the sides fall in
      const k = win(t, CRUMBLE, SLOW)
      c.cam.pos.copy(Tg).addScaledVector(F, -13 * c.k).addScaledVector(S, lerp(4.2, 3.6, k) * c.k); c.cam.pos.y = G + 3.4 * c.k
      c.cam.target.copy(Tg).addScaledVector(F, -1 * c.k).setY(G + 3.2 * c.k)
      c.cam.fov = lerp(44, 40, eIO(k)); c.cam.roll = -0.05
      c.look.tint = [1.1, 0.92, 1.12]; c.look.lines = 0.2
      c.fx.shake = Math.max(c.fx.shake, 0.22)
      c.push.set(R.sym(0.08), -0.1 * c.k * k, R.sym(0.08))
      if (c.braced) c.once('guard', CRUMBLE + 0.3, () => c.playTarget('guard'))
      c.once('crumble', CRUMBLE + 0.05, () => c.sound('launch.land'))
    } else if (t < HIT) {
      // 8 THE EDGE GOES: bullet time beside the target, the light coming up past it; the lip gives way under its feet
      const k = win(t, SLOW, SNAP)
      orbit(c.cam.pos, c, Tg, lerp(-0.3, 0.05, eIO(k)), lerp(26, 23, eIO(k)), 6.5); c.cam.target.copy(Tg).addScaledVector(F, -2 * c.k).setY(G + lerp(2.6, 2.0, k) * c.k)
      c.cam.fov = t < SNAP ? lerp(42, 36, k) : lerp(36, 32, win(t, SNAP, HIT)); c.cam.roll = lerp(0.07, -0.03, k)
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.45; c.look.tint = [1.12, 0.9, 1.16]
      const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.42, 0.22) + 0.9 * kick(t, SLOW + 0.82, 0.18)
      c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.3 + 0.12 * beat
      c.push.set(0, -lerp(0.1, 0.5, eIn(k)) * c.k - (t > SNAP ? 0.8 * c.k * win(t, SNAP, HIT) : 0), 0)
      c.once('lip', SLOW + 0.04, () => {
        // slabs of the lip break off round its feet and hang there, falling into the light
        for (let i = 0; i < 2; i++) clods(c, P.copy(Tg).addScaledVector(S, (i ? 1 : -1) * halfW).setY(G + 0.4), 26, 4, 3, 1.8)
        for (const sg of [1, -1]) groundCrack(c, Q.copy(Tg).addScaledVector(F, -4 * c.k).addScaledVector(S, sg * halfW * 1.5), V.copy(Tg).addScaledVector(F, 4 * c.k).addScaledVector(S, sg * halfW * 1.5), 5, 0.5 * c.k, 0.7, 2.0, 1.4, 1.8, 3.0, G + 0.25)
        c.fx.sparks(P.copy(Tg).setY(G + 0.6), 40, MR, MG + 0.5, MB, 8, 1.5, 0.22)
        c.sound('strike.windup')
      })
      if (c.braced) c.once('guard', SLOW + 0.3, () => c.playTarget('guard'))
      c.once('last-glint', SNAP - 0.12, () => { glint(c, P.copy(Tg).setY(G + 0.6 * c.k), 8, MR, MG + 0.6, MB, 0.3); c.fx.flash = Math.max(c.fx.flash, 0.05) })
      if (t >= SNAP) { c.look.lines = 1; c.look.desat = 0.2 }
    } else if (t < SLAM) {
      // 9 INTO THE LIGHT: from the flank, a little above the deck; it drops through the lip into the glow
      const k = win(t, HIT, SLAM)
      c.cam.pos.copy(Tg).addScaledVector(S, lerp(18, 21, k) * c.k).addScaledVector(F, -4 * c.k); c.cam.pos.y = G + lerp(6, 8, eOut(k)) * c.k
      c.cam.target.copy(Tg).setY(G + lerp(2.5, 0.5, eIO(k)) * c.k)
      c.cam.fov = lerp(44, 40, k); c.cam.roll = 0.04
      c.look.world = t < HIT + 0.08 ? 0.02 : t < HIT + 0.6 ? 0.35 : 1
      c.look.invert = t < HIT + 0.06 ? 1 : 0
      c.look.tint = [1.1, 0.9, 1.14]
      c.push.set(0, -(1.3 + lerp(0, (c.braced ? 3 : 9) * c.power, eIn(win(t, HIT, HIT + 0.9)))) * c.k, 0)
    } else if (t < HOME) {
      // 10 THE SLAM: wide and low from the flank; the chasm shuts in a wall of dust and spits the target back up
      const k = win(t, SLAM, HOME)
      const mid = Q.copy(B0).lerp(B1, 0.45)
      at(c.cam.pos, c, mid, -2, 34, 3.2); c.cam.target.copy(mid).setY(G + 4 * c.k)
      c.cam.fov = 46; c.cam.roll = -0.03
      c.look.tint = [1.06, 0.96, 1.0]
      const sink = (c.braced ? 3 : 9) * c.power + 1.3
      c.push.set(0, (-sink * (1 - eOut3(win(t, SLAM + 0.04, SLAM + 0.2))) + 1.2 * Math.sin(Math.PI * win(t, SLAM + 0.2, SLAM + 0.38))) * c.k, 0)
      c.once('slam', SLAM + 0.03, () => {
        for (let i = 0; i <= 8; i++) { const u = i / 8; along(u, 0, P); dust(c, P, 14 * c.k, 1.4); c.fx.ring(W.copy(P).setY(G + 0.25), 0xd8ccb0, 2, 10 * c.k, 0.6, 0.8) }
        if (c.fx.q.smoke) for (let i = 0; i < c.fx.n(40); i++) { along(R.next(), R.sym(halfW), P); c.fx.smoke.emit({ x: P.x, y: G + 0.5, z: P.z, vx: R.sym(3), vy: R.range(6, 14), vz: R.sym(3), life: R.range(1.4, 2.2), size0: 3, size1: 9, r0: 0.46, g0: 0.41, b0: 0.38, a0: 0.6, drag: 1.8, spin: R.sym(1) }) }
        c.fx.debrisSpray(P.copy(Tg).setY(G + 0.6), 30, 1.1)
        c.fx.flash = Math.max(c.fx.flash, 0.18); c.fx.shake = Math.max(c.fx.shake, 1.4); c.fx.chroma = 0.8
        c.sound('weapon.howitzer'); c.sound('launch.land')
      })
    } else {
      // 11 THE PRICE: over its shoulder, the dust settling along the scar; it wrenches the drill out and stands
      const k = win(t, HOME, END)
      at(c.cam.pos, c, H, -10, 9, 5.5); c.cam.target.copy(H).lerp(Tg, 0.45).setY(G + 3.6 * c.k)
      c.cam.fov = lerp(40, 36, eIO(k)); c.cam.roll = -0.03
      c.look.tint = [1.04, 0.98, 1.0]
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
      c.once('wrench', HOME + 0.12, () => { clods(c, P.copy(B0).setY(G + 0.5), 24, 6, 12, 1.3); dust(c, B0, 14, 1.0); c.fx.sparks(P.copy(B0).setY(G + 1), 30, 2.0, 1.0, 0.4, 14, 0.5, 0.2); c.sound('weapon.drill') })
      if (c.fx.q.smoke && R.next() < 0.5 && t > HOME + 0.4) c.fx.smoke.emit({ x: tip.x, y: tip.y, z: tip.z, vx: R.sym(0.5), vy: R.range(1.5, 3), vz: R.sym(0.5), life: 1.3, size0: 0.8, size1: 3, r0: 0.6, g0: 0.6, b0: 0.6, a0: 0.35, drag: 1.2 })
    }

    // ---- the bore and the trench, every frame they exist ----
    if (t > DRIVE + 0.14 && t < HOME + 0.1) {
      // grinding at the bore: grit and sparks, the deep glowing up round the drill
      if (every(c, 'bore', 0.034)) {
        clods(c, P.copy(B0).setY(G + 0.4), 2 + Math.round(3 * heat), 4 + 4 * heat, 9 + 6 * heat, 1.0 + 0.4 * heat)
        c.fx.sparks(P.copy(B0).setY(G + 0.7), 2 + Math.round(6 * heat), 2.0, 0.9 + 0.3 * heat, 0.4 + 0.6 * heat, 12 + 8 * heat, 0.4, 0.2)
        c.fx.glow(P.copy(B0).setY(G + 0.6), (2 + 4 * deep) * c.k, MR, MG, MB, 0.08, 0.5 + 0.4 * deep)
      }
      c.fx.pulse(P.copy(B0).setY(G + 2), 0xff5aa8, 6 + 18 * deep, 0.08)
    }
    if (open > 0.01 && run > 0.01 && t < SLAM + 0.1) {
      // light from the deep along the opened length: a band down the middle, shafts rising, motes floating up
      if (every(c, 'trench', 0.1)) {
        // seen from low down the ribbons stand up into a wall of light, so the low shots get a dimmer, narrower band
        const bandK = t < CRUMBLE ? 1 : t < HIT ? 0.22 : 0.3
        // from the crumble on the band is also dimmer in colour: in the crawl and the hit its overlapping copies washed the frame pink
        const dk = t < CRUMBLE ? 1 : 0.42
        // the glowing gash: overlapping ribbons along the opened length, a wide magenta band and a hot core
        const n = Math.max(1, Math.round((run * len) / (4 * c.k)))
        for (let i = 0; i < n; i++) {
          const u0 = (i / n) * run, u1 = ((i + 1) / n) * run
          for (const lat of [-0.45, 0, 0.45]) {
            const a0 = along(u0, lat * halfW * open, new THREE.Vector3()).setY(G + 0.15), b0 = along(u1, lat * halfW * open, new THREE.Vector3()).setY(G + 0.15)
            c.fx.streaks.add({ a0, b0, width: halfW * 0.75 * open * (0.4 + 0.6 * bandK), life: 0.24, r: 1.7 * deep * dk, g: 0.32 * deep * dk, b: 1.15 * deep * dk, alpha: 0.9 * bandK, hold: 0.6 })
          }
          const a0 = along(u0, 0, new THREE.Vector3()).setY(G + 0.2), b0 = along(u1, 0, new THREE.Vector3()).setY(G + 0.2)
          c.fx.streaks.add({ a0, b0, width: halfW * 0.35 * open * (0.4 + 0.6 * bandK), life: 0.24, r: 2.6 * deep * dk, g: 1.6 * deep * dk, b: 2.4 * deep * dk, alpha: Math.min(1, 1.6 * bandK), hold: 0.6 })
        }
        for (let i = 0; i < (t < CRUMBLE ? 6 : 3); i++) {
          const q0 = along(R.next() * run, R.sym(halfW * 0.8 * open), new THREE.Vector3()).setY(G + 0.2)
          c.fx.streaks.add({ a0: q0, b0: q0.clone().setY(G + (2 + R.next() * 7 * deep) * c.k), width: 0.9 + 1.2 * deep, width1: 0.2, life: 0.35, r: MR * dk, g: (MG + 0.2) * dk, b: MB * dk, fadeEnds: true, alpha: 0.7 * Math.min(1, deep) * (0.4 + 0.6 * bandK) })
        }
        motes(c, along(R.next() * run, R.sym(halfW), P).setY(G + 0.5), 2, 1.5, MR * 0.8, MG, MB * 0.8, { vy: 4 + 4 * deep, life: 1.4, size: 0.5, drift: 0.8 })
        // the sides crumble in: grit sliding off both lips into the light
        if (t > CRUMBLE - 0.3) for (const sg of [1, -1]) {
          if (!c.fx.q.smoke) break
          along(R.next() * run, sg * halfW * 1.1, P)
          c.fx.smoke.emit({ x: P.x, y: G + 0.6, z: P.z, vx: -S.x * sg * R.range(1.5, 4), vy: R.range(0, 2), vz: -S.z * sg * R.range(1.5, 4), life: 0.9, size0: 1.0, size1: 0.5, r0: 0.15, g0: 0.13, b0: 0.12, a0: 0.95, drag: 0.4, gravity: 22, spin: R.sym(4) })
        }
      }
      c.fx.pulse(along(tgtU, 0, P).setY(G + 1.5), 0xff5aa8, (t < CRUMBLE ? 1 : 0.5) * (8 + 20 * deep * open) * (0.4 + 0.6 * Math.min(1, c.look.world * 4)), 0.08)
    }

    // ---- the hit: the target drops into the light ----
    c.once('hit', HIT, () => {
      c.land(P.copy(B0))
      const s = c.power
      c.fx.ring(P.copy(Tg).setY(G + 0.3), 0xffffff, 2, 30 * s, 0.5, 0.8)
      c.fx.after(0.1, () => c.fx.ring(P.copy(Tg).setY(G + 0.3), 0xff5aa8, 2, 30 * s, 0.8, 1))
      // the deep blazes up: a wall of light along the whole chasm, brightest round the target
      for (let i = 0; i < 9; i++) {
        const u = i / 8, q0 = along(u, R.sym(halfW * 0.5), new THREE.Vector3()).setY(G)
        const hgt = (5 + 16 * Math.exp(-((u - tgtU) ** 2) * 60)) * c.k * s
        c.fx.streaks.add({ a0: q0, b0: q0.clone().setY(G + hgt), width: 1.1, width1: 0.3, life: 0.9, r: MR, g: MG + 0.3, b: MB, alpha: 0.75, fadeEnds: true, hold: 0.3 })
      }
      c.fx.glow(P.copy(Tg).setY(G + 1 * c.k), 6 * c.k * s, MR, MG + 0.4, MB, 0.3, 0.5)
      c.fx.sparks(P.copy(Tg).setY(G + 1), 90, MR, MG + 0.6, MB, 24, 1.0, 0.26)
      c.fx.debrisSpray(P.copy(Tg).setY(G + 1), 50, 1.4); clods(c, P.copy(Tg).setY(G + 0.5), 50, 9, 16, 1.6)
      if (c.kill) c.fx.after(0.4, () => { c.fx.explosion(P.copy(Tg).setY(G + 1), 3.0); c.fx.glow(P, 18, MR, MG, MB, 0.4, 1) })
      c.fx.flash = Math.max(c.fx.flash, 0.18); c.fx.shake = Math.max(c.fx.shake, 1.5 * s); c.fx.chroma = 1
      c.playTarget(c.braced ? 'guard' : 'hit')
      c.sound('weapon.howitzer.impact')
    })
    c.badge.k = win(t, HIT + 0.08, HIT + 0.2) * (1 - win(t, SLAM - 0.2, SLAM - 0.05))
  },
}
