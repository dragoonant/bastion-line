// GIMLET, "The Rail Pin" (Vesper League marksman: a two-pronged lance in the right hand, the muzzle between the prong
// tips). Direction (docs/signatures/gimlet.md): it levels the lance; arcs jump between the prongs in three stages,
// orange, then magenta, then white, while coils of light stack up along the lance; it fires a rail slug that tears
// ionised rings through the air behind it; in slow motion the slug reaches the target; the hit drives a stake of light
// through it and into the deck behind, and pins it there.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, converge, dust, eIO, eOut, eOut3, glint, kick, lerp, motes, win } from './kit'
import { afterMixer, aimArm } from './rig'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), W = new THREE.Vector3()
const NAME = 'Pin Shot'

// the beats (seconds)
const LEVEL = 0.15, STAGE1 = 0.75, STAGE2 = 1.7, STAGE3 = 2.7, AIM = 3.75, FIRE = 4.5, SLOW = 5.6, SNAP = 6.8
const HIT = 6.9, PINNED = 8.3, END = 9.4
/** the coils that lock on along the lance in stage two, one every COIL_GAP s */
const COILS = 7, COIL_GAP = 0.14

/** the three arc colours: hazard orange, League magenta, white heat */
const ARC: readonly (readonly [number, number, number])[] = [[1.9, 0.75, 0.15], [1.9, 0.4, 1.3], [2.0, 1.9, 2.1]]

function verdict(o: CommContext): string {
  if (o.kill) return 'Checkmate.'
  if (o.braced) return 'Guarded. Noted.'
  if (o.timing === 'perfect') return 'Pinned. Your move.'
  if (o.timing === 'good') return 'Check.'
  return 'A tempo lost.'
}

const UP = new THREE.Vector3(0, 1, 0)
const WANT = new THREE.Vector3(), TIPAX = new THREE.Vector3(), LAX = new THREE.Vector3(), LQ = new THREE.Quaternion()
const _h1 = new THREE.Vector3(), _h2 = new THREE.Vector3(), _hu = new THREE.Vector3(), _hv = new THREE.Vector3()

/** a hoop of light round `axis` at `p` (streak segments), optionally growing from r0 to r1 over its life */
function hoop(c: SigCtx, p: THREE.Vector3, axis: THREE.Vector3, r0: number, r1: number, width: number, r: number, g: number, b: number, life: number, alpha = 1, phase = 0, segs = 14): void {
  _hu.crossVectors(axis, Math.abs(axis.y) > 0.9 ? _h1.set(1, 0, 0) : UP).normalize()
  _hv.crossVectors(axis, _hu).normalize()
  for (let i = 0; i < segs; i++) {
    const a0 = phase + (i / segs) * 6.2832, a1 = phase + ((i + 1) / segs) * 6.2832
    const d0 = _h1.copy(_hu).multiplyScalar(Math.cos(a0)).addScaledVector(_hv, Math.sin(a0))
    const d1 = _h2.copy(_hu).multiplyScalar(Math.cos(a1)).addScaledVector(_hv, Math.sin(a1))
    c.fx.streaks.add({
      a0: p.clone().addScaledVector(d0, r0), b0: p.clone().addScaledVector(d1, r0),
      a1: p.clone().addScaledVector(d0, r1), b1: p.clone().addScaledVector(d1, r1),
      width, width1: width * 0.4, life, r, g, b, alpha, hold: 0.25,
    })
  }
}

/** world-time pacing for repeated emitters (so slow motion does not pile them up) */
function every(c: SigCtx, key: string, period: number): boolean {
  const a = c.v(`ev-${key}`)
  a.x += c.dt * Math.max(0.02, c.look.world)
  if (a.x < period) return false
  a.x = 0
  return true
}

export const gimlet: SignatureDef = {
  chassis: 'gimlet',
  label: 'The Rail Pin',
  duration: END,
  hitAt: HIT,
  lines: o => [
    { at: 0.25, text: 'Board is set.', side: 'l', pos: 'bottom' },
    { at: 2.13, text: 'Every piece in place.', side: 'r', pos: 'top' },
    { at: 4.32, text: `${o.name || NAME}!`, side: 'l', pos: 'bottom', shout: true },
    { at: HIT + 0.6, text: verdict(o), side: 'r', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, F = c.dir, S = c.side, G = H.y
    c.pose.on = true; c.pose.pos.copy(H); c.pose.yaw = c.yaw; c.pose.pitch = 0; c.pose.roll = 0
    c.look.dim = 0.2; c.look.desat = 0; c.look.tint = null; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0; c.look.world = 1
    c.push.set(0, 0, 0)
    c.title.text = c.name || NAME; c.title.sub = 'GIMLET'; c.title.style = 'forge'; c.title.color = '#ff8a1f'
    c.title.k = eOut3(win(t, 0.12, 0.42)); c.title.a = 1 - win(t, 1.6, 1.8)
    comms(c, gimlet.lines(c))

    // the target's chest (the root, not c.hit, which sits off to one side of it) and the pin point in the deck behind
    const Tg = c.v('Tg'); if (c.tgt) Tg.copy(c.tgt.pos).setY(G); else Tg.copy(c.hit).setY(G)
    const Tc = c.v('Tc').copy(Tg).setY(G + Math.max(2.5, (c.hit.y - G) * 0.8))
    const M = c.src.muzzleWorld(c.v('M'))
    const lance = c.src.model.muzzle.parent
    const Lb = c.v('Lb'); if (lance) lance.getWorldPosition(Lb); else Lb.copy(M).addScaledVector(F, -2 * c.k)
    const A = c.v('A').subVectors(M, Lb); if (A.lengthSq() < 1e-4) A.copy(F); A.normalize()
    // the prongs fork across the lance at about 40 degrees in its own frame (measured from the model); sc is model to world
    const Pp = c.v('Pp').set(0.77, 0, 0.64)
    if (lance) Pp.applyQuaternion(lance.getWorldQuaternion(LQ)); else Pp.crossVectors(A, UP)
    Pp.addScaledVector(A, -Pp.dot(A)).normalize()
    const sc = Math.max(1, M.distanceTo(Lb)) / 1.28
    const ls = Math.sign((M.x - H.x) * S.x + (M.z - H.z) * S.z) || 1
    // the front of the lance, from the grip to the muzzle: the part in front of the body, where the coils sit and the
    // close shots look (the bone runs on far behind the body, about 14 units in all)
    const Hd = c.node('hand_R', c.v('Hd'))
    const front = c.v('front').subVectors(M, Hd)

    // ---- the lance is levelled at the target from the start, held through the shot, lowered at the end ----
    const lvl = eIO(win(t, LEVEL, LEVEL + 0.45)) * (1 - eIO(win(t, PINNED + 0.3, END - 0.2)))
    const recoil = t > FIRE ? kick(t, FIRE, 0.35) : 0
    afterMixer(c, () => {
      const lb = c.src.model.muzzle.parent, hand = lb?.parent
      if (!lb || !hand) return
      LAX.copy(c.src.model.muzzle.position).normalize()
      TIPAX.copy(LAX).applyQuaternion(lb.quaternion).applyQuaternion(hand.quaternion)
      WANT.set(1, 0.03 + 0.35 * recoil, 0).normalize()
      aimArm(c, 'upperarm_R', 'forearm_R', TIPAX, WANT, lvl)
    })
    // the stance: it sets its feet as the charge builds; the shot shoves it back a step
    const set = eIO(win(t, STAGE2, STAGE3))
    c.pose.pos.y -= 0.35 * c.k * set * (1 - eIO(win(t, PINNED, END)))
    c.pose.pos.addScaledVector(F, -1.6 * c.k * eOut(win(t, FIRE, FIRE + 0.3)) * (1 - eIO(win(t, PINNED, END - 0.1))))
    c.pose.pitch = 0.05 * set + 0.22 * recoil

    // the slug: muzzle at the shot to the chest, fast, then the crawl in slow motion, then the last of it at the snap
    const S0 = c.v('S0'); if (t < FIRE) S0.copy(M)
    const D = c.v('D').subVectors(Tc, S0); const dist = D.length(); D.normalize()
    const su = t < FIRE ? 0 : t < SLOW ? 0.86 * eOut(win(t, FIRE, SLOW)) : t < SNAP ? lerp(0.86, 0.975, win(t, SLOW, SNAP)) : lerp(0.975, 1, win(t, SNAP, HIT))
    const slug = c.v('slug').copy(S0).addScaledVector(D, dist * su)
    // the stake: from just in front of the target, through it, down into the deck behind
    const Pin = c.v('Pin').copy(Tg).addScaledVector(F, 8 * c.k).setY(G)
    const SD = c.v('SD').subVectors(Pin, Tc).normalize()
    const stage = t < STAGE2 ? 0 : t < STAGE3 ? 1 : 2
    const charging = t >= STAGE1 && t < FIRE
    // coil i: tip first, from just behind the prong fork back to near the grip; its radius in world units
    const coilR = Math.max(0.9 * c.k, 0.11 * sc)
    const coilAt = (out: THREE.Vector3, i: number): THREE.Vector3 => out.copy(M).addScaledVector(front, -(0.1 + 0.78 * (i / (COILS - 1))))

    if (t < STAGE1) {
      // 1 THE LEVEL: low front three-quarter on its lance side; the lance comes up level on the target
      const k = win(t, 0, STAGE1)
      at(c.cam.pos, c, H, 9, ls * 11, 2.2); at(c.cam.target, c, H, 2.5, ls * 1.5, lerp(4.2, 4.8, eIO(k)))
      c.cam.fov = lerp(40, 36, eIO(k)); c.cam.roll = -0.04 * ls
      c.look.lines = 0.25
      c.once('open', 0.05, () => { c.fx.ring(P.copy(H).setY(G + 0.2), 0xff8a1f, 2, 13, 0.5, 0.8); c.sound('strike.windup') })
      c.once('level', LEVEL + 0.4, () => { c.fx.sparks(M, 10, 1.9, 0.8, 0.2, 5, 0.3, 0.12); c.sound('weapon.lance') })
    } else if (t < STAGE2) {
      // 2 STAGE ONE, ORANGE: beside the prong tips, close; the first arcs jump the gap
      const k = win(t, STAGE1, STAGE2)
      c.cam.pos.copy(M).addScaledVector(S, ls * 5.5 * c.k).addScaledVector(A, lerp(1.6, 0.8, k) * c.k).addScaledVector(UP, 0.8 * c.k)
      c.cam.target.copy(M).addScaledVector(A, -1.2 * c.k)
      c.cam.fov = lerp(40, 34, eIO(k)); c.cam.roll = 0.05 * ls
      c.look.tint = [1.08, 0.98, 0.92]
    } else if (t < STAGE3) {
      // 3 STAGE TWO, MAGENTA: sliding down the lance from tip to grip as the coils stack along it
      const k = win(t, STAGE2, STAGE3)
      // side-on to the front of the lance, drifting from the tip towards the grip as the coils lock on one by one
      Q.lerpVectors(M, Hd, lerp(0.3, 0.55, eIO(k)))
      c.cam.pos.copy(Q).addScaledVector(S, ls * lerp(9, 10, k) * c.k).addScaledVector(F, 1.2 * c.k).addScaledVector(UP, lerp(0.2, 1.2, eIO(k)) * c.k)
      c.cam.target.copy(Q)
      c.cam.fov = lerp(40, 38, k); c.cam.roll = lerp(0.05, -0.03, k) * ls
      c.look.tint = [1.06, 0.94, 1.04]; c.look.lines = 0.15
    } else if (t < AIM) {
      // 4 STAGE THREE, WHITE: in front of the muzzle, well off its line, looking back down the lance at the machine
      const k = win(t, STAGE3, AIM)
      // a front three-quarter well off the line: the row of white coils recedes along the lance to the machine
      c.cam.pos.copy(M).addScaledVector(F, lerp(5.5, 4.5, k) * c.k).addScaledVector(S, ls * lerp(8.5, 7.5, k) * c.k).addScaledVector(UP, 1.8 * c.k)
      c.cam.target.lerpVectors(M, Hd, 0.5).lerp(c.node('head', W), 0.2)
      c.cam.fov = lerp(44, 40, eIO(k)); c.cam.roll = -0.05 * ls + Math.sin(t * 70) * 0.004 * k
      c.look.tint = [1.1, 1.0, 1.08]; c.look.lines = 0.3 + 0.5 * k
      c.fx.shake = Math.max(c.fx.shake, 0.1 + 0.15 * k)
    } else if (t < FIRE) {
      // 5 THE AIM: over its shoulder down the lance; the target small and far at the end of the line; the tip glints
      const k = win(t, AIM, FIRE)
      // high behind it on the lance side, clear of the shoulder: down the lance, the target small at the end of the line
      at(c.cam.pos, c, H, -16, ls * 7, 11); c.cam.target.lerpVectors(M, Tc, lerp(0.2, 0.4, eIO(k)))
      c.cam.fov = lerp(40, 33, eIO(k)); c.cam.roll = 0.02 * ls
      c.look.tint = [1.06, 1.0, 1.06]; c.look.lines = 0.5 * (1 - k)
      c.look.desat = 0.15 * k
      c.once('glint', FIRE - 0.22, () => { glint(c, M, 4.5, 2.0, 1.8, 2.1, 0.35); c.sound('strike.windup') })
    } else if (t < SLOW) {
      // 6 THE SHOT: alongside the slug, chasing it down the line; ionised rings tear open behind it
      const k = win(t, FIRE, SLOW)
      c.cam.pos.copy(slug).addScaledVector(S, ls * lerp(5.5, 7, k) * c.k).addScaledVector(D, -lerp(2.5, 4, k) * c.k).addScaledVector(UP, 1.2 * c.k)
      c.cam.target.copy(slug).addScaledVector(D, lerp(1.5, 3, k) * c.k)
      c.cam.fov = lerp(48, 40, eOut(k)); c.cam.roll = lerp(-0.08, 0, k) * ls
      c.look.tint = [1.04, 0.98, 1.06]; c.look.lines = 0.6 * (1 - k)
    } else if (t < HIT) {
      // 7 THE ARRIVAL: bullet time beside the target, the slug crawling in with its rings; the last glint, the snap
      const k = win(t, SLOW, SNAP)
      c.cam.pos.copy(Tc).addScaledVector(D, -lerp(10, 8, k) * c.k).addScaledVector(S, ls * lerp(15, 13, k) * c.k).addScaledVector(UP, 0.8 * c.k)
      c.cam.target.lerpVectors(slug, Tc, 0.55)
      c.cam.fov = t < SNAP ? lerp(42, 34, k) : lerp(34, 30, win(t, SNAP, HIT)); c.cam.roll = lerp(0.06, -0.02, k) * ls
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.5; c.look.tint = [1.06, 0.96, 1.12]
      const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.42, 0.22) + 0.9 * kick(t, SLOW + 0.82, 0.18)
      c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.3 + 0.12 * beat
      if (c.braced) c.once('guard', SLOW + 0.25, () => c.playTarget('guard'))
      c.once('last-glint', SNAP - 0.12, () => { glint(c, slug, 7, 2.0, 1.8, 2.1, 0.3); c.fx.flash = Math.max(c.fx.flash, 0.05) })
      if (t >= SNAP) { c.look.lines = 1; c.look.desat = 0.2 }
    } else if (t < PINNED) {
      // 8 THE PIN: wide and low from the flank; the stake runs through the target into the deck behind it
      const k = win(t, HIT, PINNED)
      W.lerpVectors(Tc, Pin, 0.4).setY(G)
      c.cam.pos.copy(W).addScaledVector(S, ls * lerp(19, 22, eOut(k)) * c.k).addScaledVector(F, -3 * c.k).addScaledVector(UP, 3.2 * c.k)
      c.cam.target.copy(W).setY(G + 3.2 * c.k)
      c.cam.fov = lerp(44, 40, k); c.cam.roll = -0.03 * ls
      c.look.world = t < HIT + 0.08 ? 0.02 : t < HIT + 0.6 ? 0.3 : 1
      c.look.invert = t < HIT + 0.06 ? 1 : 0
      c.look.tint = [1.08, 0.96, 1.08]
    } else {
      // 9 THE RESET: on the marksman, the lance lowering and venting, the stake fading down the field
      const k = win(t, PINNED, END)
      // from the off side, so the lance is lowered beyond the body rather than across the lens
      at(c.cam.pos, c, H, 10, -ls * 12, 4.0); at(c.cam.target, c, H, 2, ls * 2.5, 4.0)
      c.cam.fov = lerp(40, 36, eIO(k)); c.cam.roll = -0.03 * ls
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
      if (c.fx.q.smoke && every(c, 'vent', 0.06) && t < END - 0.3) for (const sg of [1, -1]) {
        Q.copy(M).addScaledVector(Pp, sg * 0.35 * c.k)
        c.fx.smoke.emit({ x: Q.x, y: Q.y, z: Q.z, vx: R.sym(0.6), vy: R.range(1.5, 3), vz: R.sym(0.6), life: 1.0, size0: 0.4, size1: 1.3, r0: 0.75, g0: 0.72, b0: 0.74, a0: 0.4, drag: 1.2 })
      }
    }

    // ---- the charge on the lance: arcs between the prongs, coils stacking along it ----
    if (charging) {
      const col = ARC[stage]!
      const gap = 0.065 * sc
      const pa = P.copy(M).addScaledVector(Pp, gap).addScaledVector(A, -0.1 * c.k), pb = Q.copy(M).addScaledVector(Pp, -gap).addScaledVector(A, -0.1 * c.k)
      if (every(c, 'arc', stage === 0 ? 0.09 : stage === 1 ? 0.06 : 0.035)) {
        for (let i = 0; i <= stage; i++) c.fx.lightning(pa, pb, col[0], col[1], col[2], 4, gap * (0.35 + 0.2 * stage), 0.12 + 0.06 * stage)
        // and along the prongs, back towards the grip
        if (stage > 0) for (const sg of [1, -1]) c.fx.lightning(W.copy(M).addScaledVector(Pp, sg * gap), _h1.copy(M).addScaledVector(Pp, sg * gap * 0.8).addScaledVector(A, -(0.15 + 0.08 * stage) * sc), col[0], col[1], col[2], 5, gap * 0.4, 0.1)
        // stray arcs leap off the prong tips into the air
        if (stage === 2) c.fx.lightning(W.copy(M).addScaledVector(Pp, (R.next() < 0.5 ? 1 : -1) * gap), _h1.copy(M).addScaledVector(Pp, R.sym(3 * gap)).addScaledVector(A, R.range(0.3, 1.2) * gap * 6).addScaledVector(UP, R.sym(2.5 * gap)), col[0], col[1], col[2], 4, gap * 0.5, 0.08)
        c.fx.sparks(M, 2 + 3 * stage, col[0], col[1], col[2], 4 + 3 * stage, 0.25, 0.1)
      }
      if (every(c, 'mglow', 0.05)) c.fx.glow(M, (1.0 + 0.5 * stage) * c.k, col[0], col[1], col[2], 0.1, 0.35 + 0.1 * stage)
      c.fx.pulse(M, stage === 0 ? 0xff8a1f : stage === 1 ? 0xff5aa8 : 0xffffff, 8 + 10 * stage, 0.06)
      // coils: seven rings of light lock on along the front of the lance, tip first, one every 0.14 s, each with a flash
      // (countable); in stage three they turn white and a pulse runs down the row to the muzzle
      if (t >= STAGE2) {
        const coils = Math.min(COILS, 1 + Math.floor((t - STAGE2) / COIL_GAP))
        for (let i = 0; i < coils; i++) {
          c.once(`coil${i}`, STAGE2 + i * COIL_GAP, () => {
            coilAt(W, i)
            c.fx.glow(W, 2.2 * c.k, 2.0, 0.7, 1.6, 0.18, 0.9); c.fx.sparks(W, 10, 1.9, 0.5, 1.4, 7, 0.3, 0.12)
            hoop(c, W, A, 0.4 * coilR, 1.6 * coilR, 0.22, 2.0, 0.9, 1.8, 0.25, 0.9, i, 16)
            c.fx.shake = Math.max(c.fx.shake, 0.12); if (i % 2 === 0) c.sound('weapon.lance')
          })
        }
        if (every(c, 'coil', 0.045)) {
          for (let i = 0; i < coils; i++) {
            coilAt(W, i)
            const cc = stage === 1 ? ARC[1]! : ARC[2]!
            const wave = stage === 2 ? 0.55 + 0.45 * Math.max(0, Math.sin(t * 14 - i * 0.9)) : 1
            hoop(c, W, A, coilR, coilR, 0.26, cc[0] * wave * 0.85, cc[1] * wave * 0.85, cc[2] * wave * 0.85, 0.1, 0.85, t * (6 + 10 * stage) + i, 14)
            hoop(c, W, A, coilR * 0.92, coilR * 0.92, 0.1, 2.2, 2.0, 2.2, 0.1, 0.8 * wave, t * (6 + 10 * stage) + i + 0.2, 14)
          }
        }
      }
      if (stage === 2) {
        if (every(c, 'draw', 0.05)) converge(c, M, 4, 2.2 * c.k, 2.0, 1.6, 2.1, 0.3, 0.2)
        if (every(c, 'grit', 0.1)) motes(c, P.copy(H).setY(G + 0.3), 3, 3.5 * c.k, 1.2, 0.8, 1.2, { vy: 2.5, life: 0.9, size: 0.25, drift: 0.6 })
      }
    }
    // the three stage beats: a flash, a shake, a sound each
    for (const [i, s0] of [STAGE1, STAGE2, STAGE3].entries()) {
      c.once(`stage${i}`, s0 + 0.02, () => {
        const col = ARC[i]!
        c.fx.glow(M, (2.5 + 1.5 * i) * c.k, col[0], col[1], col[2], 0.25, 1)
        c.fx.sparks(M, 20 + 15 * i, col[0], col[1], col[2], 10 + 4 * i, 0.45, 0.14)
        c.fx.ring(P.copy(H).setY(G + 0.2), i === 0 ? 0xff8a1f : i === 1 ? 0xff5aa8 : 0xffffff, 1.5, (10 + 5 * i) * c.k, 0.45, 0.8)
        if (i === 2) { dust(c, H, 10, 0.8); c.fx.chroma = 0.6 }
        c.fx.flash = Math.max(c.fx.flash, 0.05 + 0.04 * i); c.fx.shake = Math.max(c.fx.shake, 0.25 + 0.2 * i)
        c.sound('strike.segment'); c.sound(i === 2 ? 'ability' : 'weapon.lance')
      })
    }

    // ---- the shot ----
    c.once('fire', FIRE, () => {
      c.play('shoot')
      c.fx.glow(M, 7 * c.k, 2.0, 1.9, 2.1, 0.3, 1); c.fx.sparks(M, 40, 2.0, 1.6, 2.0, 18, 0.4, 0.14)
      hoop(c, P.copy(M).addScaledVector(D, 0.6 * c.k), D, 0.4 * c.k, 4.5 * c.k, 0.22, 2.0, 1.4, 2.1, 0.5, 1, 0, 20)
      hoop(c, P.copy(M).addScaledVector(D, 1.4 * c.k), D, 0.3 * c.k, 3.0 * c.k, 0.16, 1.9, 0.5, 1.4, 0.6, 1, 0.3, 18)
      dust(c, H, 12, 1.0); c.fx.ring(P.copy(H).setY(G + 0.2), 0xffffff, 2, 16 * c.k, 0.4, 0.9)
      c.fx.flash = Math.max(c.fx.flash, 0.18); c.fx.shake = Math.max(c.fx.shake, 1.0); c.fx.chroma = 0.8
      c.sound('weapon.beam'); c.sound('weapon.howitzer'); c.sound('launch.whoosh')
    })
    if (t >= FIRE && t < HIT) {
      // the slug: a hot core with a short streak behind it; the track it leaves; rings torn open at intervals
      const tail = c.v('tail')
      if (tail.lengthSq() === 0) tail.copy(S0)
      c.fx.glow(slug, 2.6 * c.k, 2.0, 1.7, 2.1, 0.12, t < SLOW ? 0.9 : 0.25)
      W.copy(slug).addScaledVector(D, -Math.min(8 * c.k, slug.distanceTo(S0)))
      c.fx.streaks.add({ a0: W.clone(), b0: slug.clone(), width: 0.9, width1: 0.15, life: 0.05, r: 1.9, g: 0.5, b: 1.4, alpha: t < SLOW ? 0.9 : 0.4 })
      c.fx.streaks.add({ a0: W.lerp(slug, 0.5).clone(), b0: slug.clone(), width: 0.4, width1: 0.1, life: 0.05, r: 2.4, g: 2.2, b: 2.4, alpha: t < SLOW ? 1 : 0.5 })
      if (every(c, 'track', 0.04)) c.fx.streaks.add({ a0: S0.clone(), b0: slug.clone(), width: 0.12, life: 0.5, r: 1.6, g: 0.5, b: 1.2, alpha: 0.5, hold: 0.4 })
      const gapR = 3.2 * c.k
      while (slug.distanceTo(tail) > gapR) {
        tail.addScaledVector(D, gapR)
        const i = c.v('rings').x++
        hoop(c, tail, D, 0.5 * c.k, (2.4 + 0.4 * (i % 3)) * c.k, 0.14, i % 2 ? 1.9 : 2.0, i % 2 ? 0.45 : 1.7, i % 2 ? 1.3 : 2.0, 0.9, 0.85, i * 0.7, 16)
      }
      if (t > SLOW && every(c, 'wake', 0.08)) motes(c, slug, 2, 0.6 * c.k, 1.6, 0.8, 1.6, { vy: 0.3, life: 0.6, size: 0.18, drift: 0.4 })
    }

    // ---- the hit: the stake of light ----
    c.once('hit', HIT, () => {
      c.land(P.copy(H))
      const s = c.power
      // the glow lives in world time and the world runs at 0.3 here: 0.05 is about 0.2 s on screen, so the picture
      // comes back under the stake instead of staying washed out for most of a second
      c.fx.glow(Tc, 6.5 * c.k * s, 2.0, 1.8, 2.1, 0.05, 1)
      c.fx.sparks(Tc, 50, 2.0, 1.4, 2.0, 22, 0.8, 0.2)
      c.fx.debrisSpray(Tc, 30, 1.1)
      hoop(c, Tc, D, 0.5 * c.k, 6 * c.k * s, 0.3, 2.0, 1.7, 2.1, 0.55, 1, 0, 22)
      hoop(c, P.copy(Tc).addScaledVector(D, -1.5 * c.k), D, 0.5 * c.k, 4 * c.k * s, 0.22, 1.9, 0.45, 1.3, 0.7, 1, 0.4, 20)
      // where the stake bites the deck
      c.fx.after(0.05, () => {
        c.fx.ring(P.copy(Pin).setY(G + 0.2), 0xffffff, 1, 14 * c.k * s, 0.6, 1); c.fx.ring(P, 0xff5aa8, 1, 10 * c.k * s, 0.8, 0.9)
        c.fx.sparks(P.copy(Pin).setY(G + 0.5), 50, 2.0, 1.2, 1.8, 16, 0.7, 0.2); dust(c, Pin, 14, 1.2); c.fx.debrisSpray(P, 24, 1.0)
      })
      if (c.kill) c.fx.after(0.35, () => { c.fx.explosion(Tc, 2.6); c.fx.glow(Tc, 14, 2.0, 1.0, 1.8, 0.4, 1) })
      c.fx.flash = Math.max(c.fx.flash, 0.3); c.fx.shake = Math.max(c.fx.shake, 1.3 * s); c.fx.chroma = 1
      c.playTarget(c.braced ? 'guard' : 'hit')
      c.sound('weapon.lance'); c.sound('weapon.howitzer.impact')
    })
    if (t >= HIT && t < PINNED + 0.4) {
      // the stake holds, flickering, then fades out down its length
      const fade = 1 - win(t, PINNED - 0.4, PINNED + 0.4)
      if (every(c, 'stake', 0.035)) {
        const a0 = P.copy(Tc).addScaledVector(SD, -3 * c.k).clone(), b0 = Pin.clone().addScaledVector(SD, 0.6 * c.k)
        const w = (c.braced ? 0.6 : 1) * (0.8 + 0.3 * c.power)
        // (kept narrow: a wide magenta sheath here bloomed into a pink haze over the target for most of a second)
        c.fx.streaks.add({ a0, b0, width: 1.4 * w, width1: 1.0 * w, life: 0.09, r: 1.9, g: 0.45, b: 1.3, alpha: 0.55 * fade, hold: 0.5 })
        c.fx.streaks.add({ a0: a0.clone(), b0: b0.clone(), width: 0.7 * w, life: 0.09, r: 2.4, g: 2.2, b: 2.4, alpha: fade, hold: 0.5 })
        if (R.next() < 0.5) c.fx.lightning(a0, b0, 1.9, 0.5, 1.4, 6, 0.4 * c.k, 0.06)
        c.fx.glow(P.copy(Pin).setY(G + 0.4), 3 * c.k, 2.0, 0.6, 1.6, 0.1, 0.6 * fade)
      }
      c.fx.pulse(P.copy(Pin).setY(G + 1.5), 0xff5aa8, 7 * fade, 0.06)
    }
    // the target: punched back onto the stake and held there, shuddering, then let go while we look away
    if (t >= HIT) {
      const back = (c.braced ? 0.6 : 1.6) * c.power * c.k * eOut(win(t, HIT, HIT + 0.12)) * (1 - eIO(win(t, PINNED + 0.1, PINNED + 0.6)))
      const shud = t < PINNED ? Math.sin(t * 90) * 0.06 * c.k : 0
      c.push.copy(F).multiplyScalar(back).addScaledVector(S, shud)
      c.push.y = -0.3 * c.k * eOut(win(t, HIT, HIT + 0.12)) * (1 - eIO(win(t, PINNED + 0.1, PINNED + 0.6)))
    } else if (t > SLOW) c.push.set(R.sym(0.03), 0, R.sym(0.03))
    c.badge.k = win(t, HIT + 0.08, HIT + 0.2) * (1 - win(t, PINNED - 0.2, PINNED - 0.05))
  },
}
