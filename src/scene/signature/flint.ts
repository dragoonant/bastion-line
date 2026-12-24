// FLINT, "Spark Chain" (Dominion raider: rifle in the right hand, a left-fist punch; small sparks start the long fires).
// Direction (docs/signatures/flint.md): it strikes its left fist down the rifle like a flint, three times, each
// shower bigger, until the barrel catches. Then it darts in a zigzag, placing six incendiary rounds in a ring around
// the target, each one a small burning point. The points join into a glowing fuse pattern (a wheel: the ring and
// six spokes into the target). The last shot lights the fuse; fire runs round the ring and down every spoke, and the
// six flame fronts close on the target together in slow motion. The hit detonates the whole pattern in a chain.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, converge, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, orbit, ribbon, win, yawOf } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), W = new THREE.Vector3(), V = new THREE.Vector3()
const NAME = 'Flint Edge'

// the beats (seconds)
const STRIKER = 0.7, MARK = 2.55, BACK = 4.45, FUSE = 4.6, FIRE = 5.3, LIT = 5.42, SLOW = 6.25, SNAP = 6.9, HIT = 7.0
const WIDE = 8.2, END = 9.5
/** the three flint strikes */
const STRIKES = [0.98, 1.5, 2.05] as const
/** the six marks: which point of the ring each dart fires at, in order (alternate flanks, the near point last) */
const ORDER = [1, 5, 2, 4, 3, 0] as const
const DART = 0.31
/** where Flint stops for each dart (forward, side; machine units) */
const STOPS: readonly (readonly [number, number])[] = [[4, -6], [7, 6.5], [10, -7.5], [12.5, 7], [9.5, -3], [5.5, 4]]
/** the ring's radius round the target and how long the fire takes to run half way round it */
const RING = 9, HALF = 0.5

/** the life of a mark drawn every frame: about two frames of world time (shorter just before the slow motion, so the
 * bright lines of the race do not hang on through the crawl) */
const fl = (c: SigCtx): number => Math.max(0.003, c.dt * 1.7 * (c.t > SLOW - 0.12 && c.t < SNAP ? 0.05 : c.look.world))
/** fire particles thin out before the slow motion (they would hang in it as a haze) */
const fireK = (c: SigCtx): number => (c.t > SLOW - 0.45 && c.t < SNAP ? 0.15 : 1)

/** ring point i (0 the nearest to Flint, then round), on the ground */
function vertex(c: SigCtx, i: number, out: THREE.Vector3): THREE.Vector3 {
  const a = Math.PI + (i / 6) * Math.PI * 2
  return out.set(c.hit.x, c.home.y, c.hit.z).addScaledVector(c.dir, Math.cos(a) * RING * c.k).addScaledVector(c.side, Math.sin(a) * RING * c.k)
}
/** when ring point i is lit (the fire runs both ways round from point 0) */
const litAt = (i: number): number => LIT + (Math.min(i, 6 - i) / 3) * HALF
/** how far the fire has run down spoke i (0 at the ring, 1 at the target): fast, then a crawl through the slow motion, the snap */
function spokeK(t: number, i: number): number {
  const l = litAt(i)
  if (t < l) return 0
  // the fronts are still well apart when the crawl starts (six fires closing in, not one blaze at its feet)
  if (t < SLOW) return 0.38 * eIO(win(t, l, SLOW)) * 0.6 + 0.38 * win(t, l, SLOW) * 0.4
  if (t < SNAP) return 0.38 + 0.34 * win(t, SLOW, SNAP)
  return 0.72 + 0.28 * eIn(win(t, SNAP, HIT))
}
/** when the dart j's round lands */
const markAt = (j: number): number => MARK + j * DART + 0.28

/** a burst of fire with no smoke (smoke would hang in the slow motion as a haze) */
function burst(c: SigCtx, p: THREE.Vector3, s: number): void {
  const n = c.fx.n(Math.round(10 + 10 * s))
  for (let i = 0; i < n; i++) {
    const th = R.next() * 6.283, sp = s * R.range(2, 7)
    c.fx.add.emit({ x: p.x, y: p.y, z: p.z, vx: Math.cos(th) * sp, vy: R.range(2, 7) * s, vz: Math.sin(th) * sp, life: R.range(0.35, 0.7), size0: s * R.range(0.8, 1.6), size1: s * 2.2, r0: 1.0, g0: 0.48, b0: 0.12, r1: 0.35, g1: 0.05, b1: 0.02, a0: 0.55, drag: 2.4, spin: R.sym(2) })
  }
  c.fx.sparks(p, 10 + 8 * s, 2.0, 0.95, 0.3, 7 + 4 * s, 0.5, 0.18)
  c.fx.glow(p, 3 * s, 2.0, 1.0, 0.35, 0.18, 1)
}

/** a blast of fire with no smoke: fireballs, sparks, a soft glow, a light and a ground ring (fx.explosion leaves a
 * smoke cloud that hangs over the target into the ending) */
function blast(c: SigCtx, p: THREE.Vector3, s: number): void {
  const n = c.fx.n(Math.round(12 + 14 * s))
  for (let i = 0; i < n; i++) {
    const th = R.next() * 6.283, ph = R.next() * 3.1416, sp = s * R.range(3, 10)
    c.fx.add.emit({ x: p.x + R.sym(0.4 * s), y: p.y + R.sym(0.3 * s), z: p.z + R.sym(0.4 * s), vx: Math.sin(ph) * Math.cos(th) * sp, vy: Math.cos(ph) * sp * 0.7 + s * 2, vz: Math.sin(ph) * Math.sin(th) * sp, life: R.range(0.4, 0.85), size0: s * R.range(0.8, 1.6), size1: s * R.range(1.8, 2.8), r0: 0.9, g0: 0.4, b0: 0.1, r1: 0.3, g1: 0.04, b1: 0.02, a0: 0.5, drag: 2.4, spin: R.sym(2) })
  }
  c.fx.sparks(p, 14 + 8 * s, 1.6, 0.8, 0.25, 8 + 7 * s, 0.8, 0.2)
  c.fx.glow(p, s * 2.6, 1.0, 0.55, 0.22, 0.12, 0.8)
  c.fx.pulse(p, 0xffa050, 10 * s * s + 6, 0.3)
  c.fx.ring(p, 0xffb060, s * 0.8, s * 8, 0.5, 0.85)
}

const UP = new THREE.Vector3(0, 1, 0), _x = new THREE.Vector3(), _b = new THREE.Vector3(), _e = new THREE.Vector3()
/** a flame front, redrawn every frame: a short wall of fire standing across the spoke, three tongues of stacked soft
 * puffs (wide and yellow-white at the root, narrow and deep orange at the tip) leaning in to the target, a soft orange
 * bloom round it and a white-hot core where it eats the fuse. `s` sizes it, `ph` is its flicker clock. */
function front(c: SigCtx, w: THREE.Vector3, tg: THREE.Vector3, s: number, ph: number): void {
  const k = c.k * s
  // (billboards fade in and out over their life, so a two-frame puff barely shows: each lives six frames of world
  // time at half strength, the copies overlapping into a steady flame that trails a little as the front moves)
  const life = Math.max(0.004, c.dt * 6 * c.look.world)
  _e.copy(tg).sub(w).setY(0); const d = _e.length(); _e.divideScalar(Math.max(1e-4, d))
  _x.crossVectors(_e, UP)
  for (let m = -1; m <= 1; m++) {
    const fl = Math.sin(ph * 1.7 + m * 2.1) * 0.5 + Math.sin(ph * 3.1 + m) * 0.25
    const h = (m === 0 ? 4.8 : 3.4) * k * (1 + 0.2 * fl)
    for (let j = 0; j < 5; j++) {
      const u = j / 4
      _b.copy(w).addScaledVector(_x, m * 1.4 * k * (1 - 0.4 * u)).addScaledVector(_e, 0.35 * h * u * u).addScaledVector(_x, 0.35 * k * fl * u)
      _b.y = w.y + h * u
      c.fx.glow(_b, (3.6 - 2.5 * u) * k, lerp(1.9, 1.0, u), lerp(1.25, 0.3, u), lerp(0.5, 0.05, u), life, lerp(0.75, 0.5, u))
    }
    // the hot core of the tongue: a short tapered streak up its lower half (redrawn every frame)
    _b.copy(w).addScaledVector(_x, m * 1.4 * k).setY(w.y)
    const tip = _b.clone().addScaledVector(UP, h * 0.6).addScaledVector(_e, 0.12 * h).addScaledVector(_x, 0.2 * k * fl)
    c.fx.streaks.add({ a0: _b.clone(), b0: tip, width: 0.8 * k, width1: 0.12 * k, life: Math.max(0.003, c.dt * 1.7 * c.look.world), r: 1.9, g: 1.2, b: 0.45, alpha: 0.8, hold: 0.9 })
  }
  c.fx.glow(_b.copy(w).setY(w.y + 1.8 * k), 9 * k, 0.7, 0.26, 0.06, life, 0.3)
  c.fx.glow(_b.copy(w).setY(w.y + 0.35 * k), 1.8 * k, 2.4, 2.0, 1.5, life, 0.45)
}

function verdict(o: CommContext): string {
  if (o.kill) return 'Burned to the frame.'
  if (o.braced) return 'Shielded. Noted.'
  if (o.timing === 'perfect') return 'Every seam lit.'
  if (o.timing === 'good') return 'Lit. Mostly.'
  return 'Damp fuse. Again.'
}

export const flint: SignatureDef = {
  chassis: 'flint',
  label: 'Spark Chain',
  duration: END,
  hitAt: HIT,
  // a sapper's calm: two short lines, the call, the verdict
  lines: o => [
    { at: 0.3, text: 'Find the seams.', side: 'r', pos: 'bottom' },
    { at: 2.35, text: 'Lay the fuse.', side: 'l', pos: 'top' },
    { at: FIRE - 0.35, text: `${o.name || NAME}!`, side: 'l', pos: 'bottom', shout: true },
    { at: HIT + 0.45, text: verdict(o), side: 'r', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir, S = c.side, k = c.k
    const Tg = c.v('Tg'); Tg.set(T.x, H.y, T.z)
    const p = c.pose.pos
    const prev = c.v('prev')
    if (t === c.dt || prev.lengthSq() === 0) prev.copy(H)
    else prev.copy(p)
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.dim = 0.22; c.look.desat = 0; c.look.tint = null; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0; c.look.world = 1
    c.push.set(0, 0, 0)
    const M = c.src.muzzleWorld(c.v('M'))

    c.title.text = c.name || NAME; c.title.sub = 'FLINT'; c.title.style = 'siege'; c.title.color = '#f2b81c'
    c.title.k = eOut3(win(t, 0.12, 0.3)); c.title.a = 1 - win(t, 1.5, 1.7)
    comms(c, flint.lines(c))

    // ---- the body: still for the strikes, the zigzag, back home for the shot ----
    const stop = (j: number, out: THREE.Vector3): THREE.Vector3 => j < 0 ? out.copy(H) : at(out, c, H, STOPS[j]![0], STOPS[j]![1], 0)
    p.copy(H)
    if (t >= MARK && t < BACK + 0.3) {
      const j = Math.min(ORDER.length, Math.floor((t - MARK) / DART))
      if (j < ORDER.length) {
        const m = MARK + j * DART, mk = win(t, m, m + 0.17)
        stop(j - 1, P); stop(j, Q)
        p.lerpVectors(P, Q, eOut3(mk)); p.y += 0.8 * k * Math.sin(Math.PI * mk)
        V.copy(Q).sub(P); c.pose.roll = -0.3 * Math.sign(V.dot(S)) * Math.sin(Math.PI * mk)
      } else {
        stop(ORDER.length - 1, P)
        p.lerpVectors(P, H, eIO(win(t, BACK, BACK + 0.25)))
      }
      V.copy(Tg).sub(p); c.pose.yaw = yawOf(V)
    }
    // the recoil of the last shot
    if (t > FIRE) { const r = kick(t, FIRE, 0.4); p.addScaledVector(F, -1.4 * k * r); c.pose.pitch = 0.12 * r }

    // ---- shots ----
    if (t < STRIKER) {
      // 1 OPENING: low on the front flank, looking up at it; embers drift up past it
      at(c.cam.pos, c, H, 10, 11, 1.1); at(c.cam.target, c, H, 0.5, 0, 5.0)
      c.cam.fov = lerp(44, 40, eIO(win(t, 0, STRIKER))); c.cam.roll = -0.05
      c.once('open', 0.05, () => { c.fx.ring(P.set(H.x, H.y + 0.2, H.z), 0xffb040, 2, 12, 0.5, 0.8); c.sound('strike.windup') })
      motes(c, P.copy(H).setY(H.y + 1), 1, 6, 1.7, 0.8, 0.25, { vy: 2.4, life: 1.2, size: 0.3 })
    } else if (t < MARK) {
      // 2 THE STRIKER: tight on the rifle; the left fist strikes down it three times, each shower bigger, until the barrel catches
      const kk = win(t, STRIKER, MARK)
      c.node('weapon_R', W); c.node('hand_L', Q); W.lerp(Q, 0.4)
      const ls = Math.sign(P.copy(W).sub(H).dot(S)) || 1
      c.cam.pos.copy(W).addScaledVector(S, ls * lerp(9, 7.5, kk) * k).addScaledVector(F, lerp(11, 9.5, kk) * k); c.cam.pos.y = W.y + 1.6 * k
      c.cam.target.copy(W).addScaledVector(F, 0.4 * k); c.cam.target.y = W.y + 1.4 * k
      c.cam.fov = lerp(38, 30, eIO(kk)); c.cam.roll = -0.05 * ls
      c.look.tint = [1.06, 0.98, 0.9]; c.look.lines = 0.25 * kk
    } else if (t < BACK) {
      // 3 THE MARKS: high and wide behind its flank; it darts in a zigzag, every stop a round into the ring round the target
      const kk = win(t, MARK, BACK)
      c.cam.pos.copy(H).addScaledVector(F, lerp(-12, -9, kk) * k).addScaledVector(S, lerp(17, 15, kk) * k); c.cam.pos.y = H.y + lerp(13, 15, kk) * k
      c.cam.target.lerpVectors(H, Tg, 0.6); c.cam.target.y = H.y + 1.5 * k
      c.cam.fov = 48; c.cam.roll = 0.03
      c.look.tint = [1.05, 0.98, 0.9]
    } else if (t < LIT) {
      // 4 THE FUSE: over its shoulder from home, looking down the range; the points join up, then the shot
      const kk = win(t, BACK, LIT)
      at(c.cam.pos, c, H, lerp(-9, -8, kk), 6.5, lerp(6.5, 6.0, kk)); c.cam.target.lerpVectors(H, Tg, 0.78); c.cam.target.y = H.y + 1.6 * k
      c.cam.fov = lerp(40, 34, eIO(kk)); c.cam.roll = -0.04
      c.look.tint = [1.08, 0.97, 0.88]
      if (t > FIRE - 0.3 && t < FIRE) { c.look.world = 0.4; c.look.lines = 0.6 }
    } else if (t < SLOW) {
      // 5 THE RACE: high over the target looking down; fire runs round the ring and down every spoke
      const kk = win(t, LIT, SLOW)
      c.cam.pos.copy(Tg).addScaledVector(F, lerp(-15, -12, kk) * k).addScaledVector(S, lerp(11, 9, kk) * k); c.cam.pos.y = H.y + lerp(24, 19, eIO(kk)) * k
      c.cam.target.copy(Tg).setY(H.y + 1.5 * k)
      c.cam.fov = 48; c.cam.roll = lerp(0.05, -0.02, kk)
      c.look.tint = [1.1, 0.97, 0.86]; c.look.lines = 0.4
    } else if (t < HIT) {
      // 6 THE CLOSE: low at the target's flank, a slow orbit; six flame fronts creep in on it from all sides
      const kk = win(t, SLOW, SNAP)
      orbit(c.cam.pos, c, Tg, lerp(-0.5, 0.05, eIO(kk)), 22, 10); c.cam.target.copy(Tg).setY(H.y + 2.6 * k)
      c.cam.fov = t < SNAP ? lerp(46, 41, kk) : lerp(41, 37, win(t, SNAP, HIT)); c.cam.roll = lerp(0.06, -0.03, kk)
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.32; c.look.tint = [1.16, 0.94, 0.8]
      const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.3, 0.2) + 0.9 * kick(t, SLOW + 0.58, 0.18)
      c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.32 + 0.12 * beat
      c.once('slow', SLOW, () => c.sound('strike.windup'))
      if (c.braced) c.once('guard', SLOW + 0.25, () => c.playTarget('guard'))
      for (const a of [SLOW + 0.12, SLOW + 0.4]) c.once(`ripple${a}`, a, () => c.fx.ring(P.copy(Tg).setY(H.y + 0.3), 0xffc070, RING * k * 0.45, RING * k * 0.05, 0.5, 0.7))
      c.once('last-glint', SNAP - 0.1, () => { glint(c, P.copy(Tg).setY(H.y + 0.8), 6, 2.0, 1.5, 0.7, 0.3); c.fx.flash = Math.max(c.fx.flash, 0.05) })
      if (t >= SNAP) c.look.lines = 1
    } else if (t < WIDE) {
      // 7 THE CHAIN: wide and high, pulling back; the pattern goes up point by point
      const kk = win(t, HIT, WIDE)
      at(c.cam.pos, c, Tg, lerp(-17, -21, eOut(kk)), lerp(27, 34, eOut(kk)), lerp(10, 14, eOut(kk))); c.cam.target.copy(Tg).setY(H.y + 2.5 * k)
      c.cam.fov = 44; c.cam.roll = 0.03
      c.look.world = t < HIT + 0.07 ? 0.02 : t < HIT + 0.55 ? 0.35 : 1
      c.look.invert = t < HIT + 0.06 ? 1 : 0
      c.look.tint = [1.12, 0.96, 0.84]
    } else {
      // 8 EMBERS: behind Flint at home, the burning ring far off over its shoulder
      const kk = win(t, WIDE, END)
      at(c.cam.pos, c, H, -12, 9, 8); c.cam.target.lerpVectors(H, Tg, 0.7); c.cam.target.y = H.y + 2.5 * k
      c.cam.fov = lerp(38, 34, eIO(kk)); c.cam.roll = -0.03
      c.look.tint = [1.06, 0.98, 0.9]
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
      if (c.fx.q.smoke && R.next() < 0.5) c.fx.smoke.emit({ x: M.x, y: M.y, z: M.z, vx: R.sym(0.5), vy: R.range(1.5, 3), vz: R.sym(0.5), life: 1.4, size0: 0.5, size1: 2.4, r0: 0.6, g0: 0.6, b0: 0.6, a0: 0.35, drag: 1.2 })
    }

    // ---- the flint strikes ----
    for (const [i, s] of STRIKES.entries()) {
      c.once(`clip-strike${i}`, s - 0.3, () => c.play('melee'))
      c.once(`strike${i}`, s, () => {
        c.node('hand_L', P); c.node('weapon_R', Q); P.lerp(Q, 0.3)
        c.fx.sparks(P, 18 + 22 * i, 2.0, 1.0, 0.35, 10 + 5 * i, 0.5 + 0.15 * i, 0.16 + 0.04 * i)
        for (let j = 0; j < 6 + 4 * i; j++) {
          V.set(R.sym(1), R.range(0.2, 1), R.sym(1)).normalize().addScaledVector(F, 0.6).normalize()
          c.fx.streaks.add({ a0: P.clone(), b0: P.clone().addScaledVector(V, (1.5 + i) * k * R.range(0.5, 1)), a1: P.clone().addScaledVector(V, (2.5 + 2 * i) * k), b1: P.clone().addScaledVector(V, (4 + 3 * i) * k), width: 0.18, life: 0.25 + 0.1 * i, r: 2.4, g: 1.4, b: 0.5, fadeEnds: true })
        }
        c.fx.glow(P, 3 + 2.5 * i, 2.0, 1.1, 0.4, 0.22, 1)
        c.fx.flash = Math.max(c.fx.flash, 0.03 + 0.04 * i); c.fx.shake = Math.max(c.fx.shake, 0.15 + 0.17 * i)
        if (i === 2) { c.fx.chroma = 0.6; glint(c, M, 4, 2.0, 1.3, 0.5, 0.4); c.fx.explosion(M, 0.8) }
        c.sound('weapon.blade.swing'); c.sound(i === 0 ? 'ability' : 'strike.segment')
      })
    }
    // the barrel burns from the third strike to the last shot
    if (t > STRIKES[2] && t < FIRE + 0.1) {
      const heat = win(t, STRIKES[2], FIRE)
      c.fx.glow(M, 1.8 + 2.4 * heat + Math.sin(t * 40) * 0.3, 2.0, 0.9, 0.25, 0.07, 1)
      c.fx.fireTrail(M, 0.6 + 0.5 * heat)
      if (t > FIRE - 0.6) converge(c, M, 3, 5 - 2 * heat, 2.0, 1.0, 0.3, 0.3, 0.3)
    } else if (t > STRIKES[0] && t < STRIKES[2]) {
      c.fx.glow(M, 1.2, 1.8, 0.8, 0.2, 0.06, 0.7)
    }

    // ---- the marks: one round per dart, each a small fire on the ground ----
    for (let j = 0; j < ORDER.length; j++) {
      const m = MARK + j * DART
      c.once(`dart${j}`, m, () => { dust(c, P.copy(p), 5, 0.4); c.sound('launch.whoosh') })
      c.once(`clip-shot${j}`, m + 0.12, () => c.play('shoot'))
      c.once(`shot${j}`, m + 0.2, () => {
        vertex(c, ORDER[j]!, P)
        c.fx.tracer(M, P, 2.0, 0.9, 0.3, 260, 3.2, 0.3)
        c.fx.glow(M, 3.5, 2.0, 1.0, 0.35, 0.12, 1); c.fx.sparks(M, 8, 2.0, 1.0, 0.35, 8, 0.3, 0.16)
        c.sound('weapon.autocannon')
      })
      c.once(`mark${j}`, markAt(j), () => {
        vertex(c, ORDER[j]!, P)
        burst(c, P.setY(H.y + 0.6), 1.0); c.fx.scorch(P, 2.2); c.fx.sparks(P, 14, 2.0, 0.9, 0.3, 9, 0.5, 0.18)
        c.fx.ring(P.clone().setY(H.y + 0.2), 0xffa040, 0.5, 5 * k, 0.4, 0.8)
        c.fx.shake = Math.max(c.fx.shake, 0.18 + 0.03 * j); c.sound('strike.segment')
      })
      if (t > MARK + j * DART && t < MARK + j * DART + 0.2) ribbon(c, prev, p.clone().setY(p.y + 3 * k), 1.0, 1.4, 0.7, 0.25, 0.18, false)
    }
    // the burning points (until the chain takes them)
    for (let j = 0; j < ORDER.length; j++) {
      const v = ORDER[j]!
      if (t < markAt(j) || t > HIT + 0.16 + 0.04 * v) continue
      vertex(c, v, P); P.y = H.y + 0.5
      const hot = t > litAt(v) ? 1.6 : 1
      c.fx.glow(P, (2.0 + Math.sin(t * 23 + v) * 0.3) * hot * k * (t > SLOW && t < HIT ? 0.45 : 1), 2.0, 0.85, 0.25, fl(c) * 1.3, 0.9)
      c.fx.glow(P, 1.0 * hot * k, 2.4, 1.8, 1.1, fl(c), 1)
      // a small flame standing on each point
      if (R.next() < 0.7 * c.look.world * fireK(c) + 0.02) c.fx.add.emit({ x: P.x + R.sym(0.5), y: P.y, z: P.z + R.sym(0.5), vx: R.sym(0.6), vy: R.range(3, 6), vz: R.sym(0.6), life: R.range(0.35, 0.6), size0: 1.3 * hot, size1: 0.4, r0: 1.0, g0: 0.5, b0: 0.12, r1: 0.4, g1: 0.08, b1: 0.02, a0: 0.6 })
    }

    // ---- the fuse pattern: the ring and six spokes, drawn out from the points, then burning ----
    const L = fl(c)
    if (t > FUSE && t < HIT + 0.3) {
      const grow = eIO(win(t, FUSE, FUSE + 0.4))
      c.once('fuse', FUSE, () => c.sound('weapon.beam'))
      for (let i = 0; i < 6; i++) {
        vertex(c, i, P); vertex(c, (i + 1) % 6, Q); P.y = Q.y = H.y + 0.35
        // the ring edge from i to i+1: lit from both ends of the run (it burns from point 0 round both ways)
        const mid = W.lerpVectors(P, Q, grow * 0.5)
        c.fx.streaks.add({ a0: P.clone(), b0: mid.clone(), width: 0.28, life: L, r: 0.95, g: 0.32, b: 0.06, alpha: 0.55, hold: 0.9 })
        W.lerpVectors(Q, P, grow * 0.5)
        c.fx.streaks.add({ a0: Q.clone(), b0: W.clone(), width: 0.28, life: L, r: 0.95, g: 0.32, b: 0.06, alpha: 0.55, hold: 0.9 })
        // the spoke from point i into the target
        W.lerpVectors(P, Q.copy(Tg).setY(H.y + 0.35), grow)
        c.fx.streaks.add({ a0: P.clone(), b0: W.clone(), width: 0.24, life: L, r: 0.9, g: 0.3, b: 0.05, alpha: 0.5, hold: 0.9 })
      }
    }
    // the fire: round the ring from point 0, both ways; down each spoke from its point
    if (t > LIT && t < HIT) {
      // in the slow motion the burned lines dim so the six fronts stand out
      const bl = t > SLOW && t < SNAP ? 0.42 : 1
      const rk = win(t, LIT, LIT + HALF) * 3 // edges burned on each side
      for (const dir of [1, -1]) {
        for (let e = 0; e < 3; e++) {
          const f = Math.min(1, Math.max(0, rk - e)); if (f <= 0) continue
          const a = ((e * dir) % 6 + 6) % 6, b = (((e + 1) * dir) % 6 + 6) % 6
          vertex(c, a, P); vertex(c, b, Q); P.y = Q.y = H.y + 0.4
          W.lerpVectors(P, Q, f)
          c.fx.streaks.add({ a0: P.clone(), b0: W.clone(), width: 0.55, width1: 0.35, life: L, r: 2.0 * bl, g: 0.8 * bl, b: 0.2 * bl, hold: 0.9 })
          if (f < 1) { c.fx.glow(W, 3.6, 2.2, 1.0, 0.3, L, 1); c.fx.glow(W, 1.4, 2.4, 2.1, 1.6, L, 1); c.fx.sparks(W, 1, 2.0, 1.0, 0.3, 5, 0.3, 0.16) }
          if (R.next() < 0.2 * c.look.world * fireK(c)) c.fx.fireTrail(Q.lerpVectors(P, W, R.next()), 0.7)
        }
      }
      for (let i = 0; i < 6; i++) {
        const s = spokeK(t, i); if (s <= 0) continue
        vertex(c, i, P); P.y = H.y + 0.4
        W.lerpVectors(P, Q.copy(Tg).setY(H.y + 0.4), s)
        c.fx.streaks.add({ a0: P.clone(), b0: W.clone(), width: 0.6, width1: 0.4, life: L, r: 2.0 * bl, g: 0.8 * bl, b: 0.2 * bl, hold: 0.9 })
        // the flame front: a wall of fire eating along the spoke, big enough to read from the orbit in the slow
        // motion (the flicker runs on world time there, so the flames crawl with everything else)
        const slow = t > SLOW && t < SNAP
        front(c, W, Tg, slow ? 1.1 : 0.8, (slow ? SLOW * 22 + (t - SLOW) * 22 * 0.12 : t * 22) + i * 1.9)
        // sparks and embers off the front, paced to world speed so the crawl does not fill with them
        const pace = R.next() < Math.min(1, c.look.world * 1.2)
        if (pace) c.fx.sparks(W, 1, 2.0, 1.0, 0.3, 6, 0.3, 0.18)
        if (pace && R.next() < 0.3 * fireK(c)) c.fx.fireTrail(W.clone().add(V.set(R.sym(0.4), 0.3, R.sym(0.4))), 0.9)
        if (R.next() < 0.2 * c.look.world * fireK(c)) c.fx.fireTrail(Q.lerpVectors(P, W, R.next()), 0.7)
      }
    }

    // ---- the last shot lights the fuse ----
    c.once('clip-fire', FIRE - 0.16, () => c.play('shoot'))
    c.once('fire', FIRE, () => {
      vertex(c, 0, P)
      blast(c, Q.copy(M).addScaledVector(F, 1.2 * k), 1.4)
      c.fx.beam(M, P.clone().setY(H.y + 0.6), 2.0, 0.9, 0.3, 1.8, 0.3)
      c.fx.tracer(M, P.clone().setY(H.y + 0.6), 2.2, 1.0, 0.3, 200, 5, 0.5)
      c.fx.ring(Q.set(H.x, H.y + 0.25, H.z), 0xffc070, 2, 18, 0.5, 0.8); dust(c, H, 16, 0.9)
      c.fx.flash = Math.max(c.fx.flash, 0.22); c.fx.shake = Math.max(c.fx.shake, 0.7); c.fx.chroma = 0.8
      c.sound('weapon.autocannon'); c.sound('weapon.howitzer')
    })
    c.once('lit', LIT, () => {
      vertex(c, 0, P)
      burst(c, P.setY(H.y + 0.8), 1.7); c.fx.ring(P.clone().setY(H.y + 0.2), 0xffd080, 1, 9 * k, 0.5, 1)
      glint(c, P, 5, 2.0, 1.4, 0.6, 0.35)
      c.fx.flash = Math.max(c.fx.flash, 0.08); c.fx.shake = Math.max(c.fx.shake, 0.4)
      c.sound('ability')
    })
    for (let i = 1; i < 6; i++) c.once(`lit${i}`, litAt(i), () => { vertex(c, i, P); c.fx.glow(P.setY(H.y + 1), 6, 2.2, 1.1, 0.35, 0.25, 1); c.fx.sparks(P, 14, 2.0, 1.0, 0.3, 9, 0.4, 0.18); if (i === 3) c.sound('strike.segment') })

    // ---- the hit, and the chain ----
    c.once('hit', HIT, () => {
      c.land(vertex(c, 0, Q).clone())
      const s = c.power
      blast(c, P.copy(Tg).setY(H.y + 1.5), 2.4 * s)
      c.fx.ring(P.copy(Tg).setY(H.y + 0.3), 0xffffff, 1, 34 * s, 0.6, 1)
      c.fx.ring(P.copy(Tg).setY(H.y + 0.3), 0xffa040, 1, 26 * s, 0.8, 0.9)
      c.fx.sparks(P.copy(Tg).setY(H.y + 2), 50, 2.0, 1.0, 0.35, 18, 0.8, 0.24)
      c.fx.scorch(Tg, 9)
      c.fx.flash = Math.max(c.fx.flash, 0.35); c.fx.shake = Math.max(c.fx.shake, 1.3 * s); c.fx.chroma = 1
      c.playTarget(c.braced ? 'guard' : 'hit')
      c.sound('weapon.howitzer')
      // the chain: half way down each spoke, then each ring point in turn, then the ring between them
      for (let i = 0; i < 6; i++) {
        const sm = vertex(c, i, new THREE.Vector3()).lerp(Tg, 0.5).setY(H.y + 1)
        const vp = vertex(c, i, new THREE.Vector3()).setY(H.y + 1)
        const em = vertex(c, i, new THREE.Vector3()).lerp(vertex(c, (i + 1) % 6, P), 0.5).setY(H.y + 1)
        c.fx.after(0.08 + 0.015 * i, () => { burst(c, sm, 1.6 * s); c.fx.scorch(sm, 3) })
        c.fx.after(0.16 + 0.04 * i, () => { burst(c, vp, 2.0 * s); blast(c, vp, 0.8 * s); c.fx.scorch(vp, 4.5); c.fx.debrisSpray(vp, 12, 0.8); c.fx.ring(vp.clone().setY(H.y + 0.2), 0xffb060, 1, 9 * k, 0.5, 0.8); c.fx.shake = Math.max(c.fx.shake, 0.7) })
        c.fx.after(0.3 + 0.03 * i, () => { burst(c, em, 1.5 * s); c.fx.scorch(em, 3) })
      }
      if (c.timing === 'perfect' || c.kill) c.fx.after(0.5, () => { blast(c, P.copy(Tg).setY(H.y + 3), 2.4 * s); c.fx.ring(P.copy(Tg).setY(H.y + 0.3), 0xffd8a0, 2, 40 * s, 0.7, 1); c.fx.shake = Math.max(c.fx.shake, 1.0); c.fx.flash = Math.max(c.fx.flash, 0.12) })
    })
    if (t > HIT && t < END - 0.2) {
      // fire climbing the target, then the ring burning down
      const kk = win(t, HIT, HIT + 1.2)
      if (kk < 1) for (let i = 0; i < c.fx.n(3); i++) c.fx.add.emit({ x: Tg.x + R.sym(2.5), y: H.y + 1 + R.next() * 3, z: Tg.z + R.sym(2.5), vx: R.sym(2), vy: R.range(10, 18) * (1 - 0.6 * kk), vz: R.sym(2), life: R.range(0.6, 1.1), size0: 2.6, size1: 5.5, r0: 1.0, g0: 0.45, b0: 0.12, r1: 0.35, g1: 0.06, b1: 0.02, a0: 0.55, drag: 1.4, spin: R.sym(2) })
      const burn = 1 - win(t, HIT + 0.8, END - 0.3)
      for (let i = 0; i < 2; i++) if (R.next() < 0.9 * burn) { const a = Math.floor(R.next() * 6); vertex(c, a, P).lerp(vertex(c, (a + 1) % 6, Q), R.next()); c.fx.add.emit({ x: P.x, y: H.y + 0.5, z: P.z, vx: R.sym(0.8), vy: R.range(4, 8), vz: R.sym(0.8), life: R.range(0.4, 0.8), size0: 2.2, size1: 0.6, r0: 1.0, g0: 0.48, b0: 0.12, r1: 0.4, g1: 0.07, b1: 0.02, a0: 0.6 }) }
      // thin dark smoke off the ring only while the chain burns, short-lived so it has cleared before the embers shot
      if (c.fx.q.smoke && t < HIT + 0.6 && R.next() < 0.18) c.fx.smoke.emit({ x: Tg.x + R.sym(RING * k), y: H.y + 2, z: Tg.z + R.sym(RING * k), vx: R.sym(1), vy: R.range(2, 4), vz: R.sym(1), life: 0.9, size0: 2.5, size1: 7, r0: 0.12, g0: 0.1, b0: 0.1, a0: 0.3, drag: 0.8, spin: R.sym(0.6) })
      motes(c, P.copy(Tg).setY(H.y + 4), 1, RING * k, 1.8, 0.8, 0.25, { vy: 4, life: 1.6, size: 0.3, drift: 2 })
    }
    c.badge.k = win(t, HIT + 0.08, HIT + 0.2) * (1 - win(t, WIDE - 0.25, WIDE - 0.1))
    c.push.copy(F).multiplyScalar(1.6 * c.power * (1 - kick(t, HIT, 0.5)) * (t >= HIT ? 1 : 0) * (1 - win(t, HIT + 0.7, HIT + 1.1)))
  },
}
