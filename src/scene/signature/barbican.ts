// BARBICAN, "Siege Battery" (Dominion marksman: a howitzer built into the chest, braced legs, slow and heavy).
// Direction (docs/signature-attacks.md): the feet slam down and anchor, the round is chambered with two heavy
// clunks, the chest gun heats in three stages from orange to white, the rangefinder locks, the pilot shouts the
// order, and one shot throws the whole machine back. The camera rides the shell over the field; the last stretch
// drops in slow motion while the target looks up, then it vanishes under a column of fire, and we end behind the
// Barbican venting steam with the column far off.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, converge, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, orbit, ribbon, win } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), V = new THREE.Vector3()
const NAME = 'Mortar Round'

// the beats (seconds)
const BRACE = 1.0, CHAMBER = 1.7, HEAT = 2.55, RANGE = 3.6, BREATH = 4.4, FIRE = 4.8, RIDE = 4.95, SLOW = 6.3, SNAP = 7.28, LAND = 7.4
const COLUMN = 8.4, END = 9.85

/** the shell's arc from the muzzle at the shot to the hit: flat along the ground, a parabola up */
function shell(c: SigCtx, k: number, out: THREE.Vector3): THREE.Vector3 {
  const M = c.v('M0'), T = c.hit
  const hz = Math.hypot(T.x - M.x, T.z - M.z)
  out.lerpVectors(M, T, k)
  out.y += (18 + hz * 0.32) * 4 * k * (1 - k)
  return out
}
/** the shell's progress: full speed to 80%, a crawl through the drop, the snap into the hit */
function shellK(t: number): number {
  if (t < SLOW) return 0.8 * win(t, FIRE + 0.03, SLOW)
  if (t < SNAP) return 0.8 + 0.175 * win(t, SLOW, SNAP)
  return 0.975 + 0.025 * eIn(win(t, SNAP, LAND))
}

function verdict(o: CommContext): string {
  if (o.kill) return 'Target gone.'
  if (o.braced) return 'They braced.'
  if (o.timing === 'perfect') return 'On the mark.'
  if (o.timing === 'good') return 'Close enough.'
  return 'Wide. Reload.'
}

export const barbican: SignatureDef = {
  chassis: 'barbican',
  label: 'Siege Battery',
  duration: END,
  hitAt: LAND,
  // short lines, at most two before the order; the queue (./comms) keeps each up long enough to read
  lines: o => [
    { at: 0.35, text: 'Anchors down.', side: 'r', pos: 'bottom' },
    { at: CHAMBER + 0.4, text: 'Round in. Coils hot.', side: 'l', pos: 'top' },
    { at: BREATH - 0.02, text: `${o.name || NAME}. FIRE!`, side: 'l', pos: 'bottom', shout: true },
    { at: COLUMN - 0.3, text: verdict(o), side: 'r', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir
    const Tg = c.v('Tg'); Tg.set(T.x, H.y, T.z)
    const p = c.pose.pos
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.dim = 0.2; c.look.desat = 0; c.look.tint = null; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0; c.look.world = 1
    c.push.set(0, 0, 0)
    // where the muzzle is right now (last frame's pose: one frame late is invisible)
    const M = c.src.muzzleWorld(c.v('M'))

    c.title.text = c.name || NAME; c.title.sub = 'BARBICAN'; c.title.style = 'siege'; c.title.color = '#f2b81c'
    c.title.k = eOut3(win(t, 0.22, 0.38)); c.title.a = 1 - win(t, 1.45, 1.65)
    comms(c, barbican.lines(c))

    // body: two stomps, the anchor, the chambering jolts, the recoil, the settle
    const stomp = (a: number): number => Math.sin(Math.PI * win(t, a, a + 0.16))
    p.copy(H)
    p.y -= 0.5 * (stomp(0.12) + stomp(0.52))
    const sink = eIO(win(t, BRACE, BRACE + 0.5))
    if (t < FIRE) {
      p.y -= 0.4 * sink
      c.pose.pitch = 0.06 * sink + 0.04 * eIO(win(t, HEAT, FIRE))
      p.y -= 0.25 * (kick(t, 1.85, 0.25) + kick(t, 2.2, 0.25))
      if (t > HEAT) p.x += Math.sin(t * 90) * 0.05 * win(t, HEAT, FIRE)
    } else {
      const r = kick(t, FIRE, 0.5), settle = 1 - win(t, COLUMN + 0.4, COLUMN + 0.9)
      p.addScaledVector(F, -2.8 * r * settle - 0.6 * settle * (1 - r))
      c.pose.pitch = (0.22 * r + 0.04 * (1 - r)) * settle
      p.y -= 0.4 * settle
    }
    c.once('stomp1', 0.2, () => { dust(c, P.copy(H).addScaledVector(c.side, 1.6), 12, 0.9); c.fx.shake = Math.max(c.fx.shake, 0.5); c.fx.scorch(P.copy(H).addScaledVector(c.side, 1.6), 3); c.sound('launch.land') })
    c.once('stomp2', 0.6, () => { dust(c, P.copy(H).addScaledVector(c.side, -1.6), 14, 1.0); c.fx.shake = Math.max(c.fx.shake, 0.6); c.fx.scorch(P.copy(H).addScaledVector(c.side, -1.6), 3.5); c.fx.debrisSpray(P.copy(H).setY(0.6), 10, 0.6); c.sound('launch.land') })

    const steam = (rate: number, up: number): void => {
      if (!c.fx.q.smoke) return
      for (const nz of c.src.model.nozzles) { nz.getWorldPosition(Q); if (R.next() < rate) c.fx.smoke.emit({ x: Q.x, y: Q.y, z: Q.z, vx: R.sym(1), vy: R.range(up, up * 2), vz: R.sym(1), life: 0.9, size0: 0.8, size1: 3.4, r0: 0.75, g0: 0.75, b0: 0.75, a0: 0.4, drag: 1.5 }) }
    }

    if (t < BRACE) {
      // 1 ANCHOR: at ankle height beside the feet; the camera climbs the body as the second foot lands
      at(c.cam.pos, c, H, 9, 15, 0.5)
      at(c.cam.target, c, H, 0, 0, lerp(1.0, 5.0, eIO(win(t, 0.45, 0.95))))
      c.cam.fov = 42; c.cam.roll = -0.08
    } else if (t < CHAMBER) {
      // 2 BRACE: low behind the feet, looking down the range; the anchors bite and the ground cracks round them
      const k = win(t, BRACE, CHAMBER)
      at(c.cam.pos, c, H, -7, 9, 0.7); at(c.cam.target, c, H, 14, -1, lerp(2.4, 3.4, k))
      c.cam.fov = 40; c.cam.roll = 0.05
      for (const [i, a] of [BRACE + 0.12, BRACE + 0.38].entries()) {
        c.once(`anchor${i}`, a, () => {
          const s = i === 0 ? 1.7 : -1.7
          P.copy(H).addScaledVector(c.side, s).addScaledVector(F, -1)
          dust(c, P, 9, 0.8); c.fx.scorch(P, 4.5); c.fx.debrisSpray(P.setY(0.5), 12, 0.7)
          c.fx.sparks(P, 18, 1.6, 0.9, 0.4, 9, 0.5, 0.18)
          c.fx.shake = Math.max(c.fx.shake, 0.45); c.sound('launch.land')
        })
      }
      steam(0.6, 4)
    } else if (t < HEAT) {
      // 3 CHAMBER: beside the gun; two heavy clunks as the round goes in, the camera jolting with each
      const k = win(t, CHAMBER, HEAT)
      const j = kick(t, 1.85, 0.2) + kick(t, 2.2, 0.2)
      at(c.cam.pos, c, M, -2.5, 8, 1.6 - 0.25 * j); at(c.cam.target, c, M, -1.2, 0, -0.6)
      c.cam.fov = lerp(34, 30, k); c.cam.roll = -0.05 + 0.02 * j
      c.look.tint = [1.06, 0.99, 0.9]
      for (const [i, a] of [1.85, 2.2].entries()) {
        c.once(`chamber${i}`, a, () => {
          P.copy(M).addScaledVector(F, -2.2 * c.k)
          c.fx.sparks(P, 22, 1.7, 1.0, 0.4, 10, 0.45, 0.18); c.fx.glow(P, 4, 1.8, 0.9, 0.3, 0.16, 1)
          c.fx.glow(M, 3 + i * 1.5, 1.8, 0.7, 0.2, 0.25, 1)
          c.fx.shake = Math.max(c.fx.shake, 0.35 + i * 0.15)
          c.sound(i === 0 ? 'ability' : 'strike.segment')
        })
      }
      steam(0.35, 3)
    } else if (t < RANGE) {
      // 4 HEAT, THREE STAGES: tight on the howitzer mouth; orange to white, heat pulled into it, steam at the vents
      const k = win(t, HEAT, RANGE)
      at(c.cam.pos, c, M, 7, 5, 1.4); at(c.cam.target, c, M, -1.8, 0, -0.4)
      c.cam.fov = lerp(30, 20, eIO(k)); c.cam.roll = 0.05 + Math.sin(t * 70) * 0.004 * k
      c.look.tint = [1.08 + 0.06 * k, 0.98, 0.86 - 0.06 * k]; c.look.lines = 0.35 * k
      c.fx.glow(M, 1.6 + 6 * eIO(k), 1.6, 0.6 + 0.9 * k, 0.2 + 1.2 * k * k, 0.07, 1)
      converge(c, M, 3, 6 - 3 * k, 1.6, 0.7 + k, 0.2 + k * 0.6, 0.3, 0.35)
      for (const [i, a] of [HEAT + 0.2, HEAT + 0.45, HEAT + 0.7].entries()) {
        c.once(`stage${i}`, a, () => {
          c.fx.glow(M, 6 + i * 2.5, 2.0, 1.1 + i * 0.4, 0.4 + i * 0.5, 0.25, 1)
          c.fx.sparks(M, 14 + i * 8, 1.8, 1.0 + i * 0.3, 0.4, 9, 0.4, 0.16)
          c.fx.shake = Math.max(c.fx.shake, 0.15 + i * 0.1); c.fx.flash = Math.max(c.fx.flash, 0.03 + i * 0.03)
          c.sound('strike.segment')
        })
      }
      steam(0.5, 3)
      c.once('clip-shoot', HEAT + 0.02, () => c.play('shoot'))
    } else if (t < BREATH) {
      // 5 RANGE: over the shoulder down the range; a designator line out to the target, a lock ring closing on it
      const k = win(t, RANGE, BREATH)
      at(c.cam.pos, c, H, -10, 5.5, 8.2); c.cam.target.copy(H).lerp(Tg, 0.75).setY(H.y + 3 * c.k)
      c.cam.fov = lerp(36, 31, eIO(k)); c.cam.roll = -0.03
      c.look.tint = [1.05, 0.98, 0.9]
      c.fx.glow(M, 4.5, 2.0, 1.6, 1.0, 0.07, 1)
      if (Math.floor(t * 20) % 2 === 0) c.fx.beam(M, T, 1.8, 1.4, 0.5, 0.22, 0.06)
      for (const [i, a] of [RANGE + 0.1, RANGE + 0.35].entries()) c.once(`lock${i}`, a, () => { c.fx.ring(P.set(T.x, 0.3, T.z), 0xf2b81c, 16 - i * 7, 3, 0.35, 1); c.sound('strike.segment') })
      c.once('locked', RANGE + 0.5, () => { glint(c, P.copy(T).setY(T.y + 1), 4, 1.8, 1.4, 0.5, 0.4) })
    } else if (t < FIRE) {
      // 6 THE BREATH: down the barrel, head on; the world holds still while the order is shouted
      const k = win(t, BREATH, FIRE)
      c.cam.pos.copy(M).addScaledVector(F, 9 * c.k).addScaledVector(c.side, 1.2 * c.k); c.cam.pos.y = M.y + 0.6 * c.k
      c.cam.target.copy(M).addScaledVector(F, -2 * c.k); c.cam.target.y = M.y + 0.3 * c.k
      c.cam.fov = lerp(30, 24, eIO(k)); c.cam.roll = 0
      c.look.world = 0.25; c.look.desat = 0.2; c.look.tint = [1.14, 0.97, 0.84]; c.look.lines = 0.5 + 0.5 * k
      c.fx.glow(M, 5 + 3 * k + Math.sin(t * 40) * 0.6, 2.2, 1.9, 1.4, 0.06, 1)
    } else if (t < RIDE) {
      // 7 FIRE: wide from the flank, the blast and the shove back
      at(c.cam.pos, c, H, 8, 30, 4); at(c.cam.target, c, H, 7, 0, 5)
      c.cam.fov = 38; c.cam.roll = 0
      c.look.tint = [1.12, 0.98, 0.84]
    } else if (t < SLOW) {
      // 8 THE RIDE: just behind and above the shell, looking down its path; the target grows ahead
      const k = shellK(t)
      shell(c, k, P); shell(c, Math.min(1, k + 0.03), Q)
      V.copy(Q).sub(P).normalize()
      c.cam.pos.copy(P).addScaledVector(V, -7).addScaledVector(c.side, 1.0); c.cam.pos.y += 1.8
      c.cam.target.copy(P).addScaledVector(V, 30); c.cam.target.y += 1.2
      c.cam.fov = 52; c.cam.roll = 0.08 * Math.sin(k * 4)
      c.look.lines = 1; c.look.tint = [1.1, 0.98, 0.86]
    } else if (t < LAND) {
      // 9 THE DROP: bullet time on the ground beside the target, looking up as the shell comes down at it
      const k = win(t, SLOW, SNAP)
      shell(c, shellK(t), P)
      // the target whole in the bottom of frame, the shell coming down at it from the top
      const mid = Q.copy(P).lerp(T, 0.6)
      orbit(c.cam.pos, c, Tg, lerp(-0.15, 0.45, eIO(k)), 28, 1.2); c.cam.target.copy(mid)
      c.cam.fov = t < SNAP ? lerp(46, 39, k) : lerp(39, 30, win(t, SNAP, LAND)); c.cam.roll = lerp(-0.08, 0.04, k)
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.5; c.look.dim = 0.3; c.look.tint = [1.14, 0.96, 0.84]
      const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.45, 0.22) + 0.9 * kick(t, SLOW + 0.85, 0.18)
      c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.3 + 0.12 * beat
      c.once('slow', SLOW, () => c.sound('strike.windup'))
      if (c.braced) c.once('guard', SLOW + 0.35, () => c.playTarget('guard'))
      c.once('last-glint', SNAP - 0.12, () => { glint(c, P, 6, 2.0, 1.6, 0.9, 0.3); c.fx.flash = Math.max(c.fx.flash, 0.05) })
    } else if (t < COLUMN) {
      // 10 THE COLUMN: wide and low, pulling back while the fire climbs
      const k = win(t, LAND, COLUMN)
      at(c.cam.pos, c, Tg, -12, lerp(40, 52, eOut(k)), lerp(6, 10, eOut(k))); c.cam.target.copy(Tg).setY(H.y + lerp(9, 16, eOut(k)))
      c.cam.fov = 40; c.cam.roll = 0.03
      c.look.world = t < LAND + 0.07 ? 0.02 : t < LAND + 0.5 ? 0.4 : 1
      c.look.invert = t < LAND + 0.06 ? 1 : 0
      c.look.tint = [1.14, 0.96, 0.82]
    } else {
      // 11 STEAM: behind the Barbican, the column far off over its shoulder
      const k = win(t, COLUMN, END)
      at(c.cam.pos, c, H, -16, 13, 4.6); c.cam.target.copy(H).lerp(Tg, 0.7).setY(H.y + 9)
      c.cam.fov = lerp(36, 32, eIO(k)); c.cam.roll = -0.03
      c.look.tint = [1.06, 0.98, 0.9]
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
      if (c.fx.q.smoke) { if (R.next() < 0.6) c.fx.smoke.emit({ x: M.x, y: M.y, z: M.z, vx: R.sym(0.6) + F.x * 0.8, vy: R.range(2, 4), vz: R.sym(0.6) + F.z * 0.8, life: 1.4, size0: 0.7, size1: 3.5, r0: 0.7, g0: 0.7, b0: 0.7, a0: 0.35, drag: 1.2 }) }
      steam(0.3, 3)
    }

    // ---- the shot ----
    c.once('fire', FIRE, () => {
      c.v('M0').copy(M)
      c.fx.explosion(P.copy(M).addScaledVector(F, 1.5), 3.0)
      c.fx.beam(M, P.copy(M).addScaledVector(F, 16).setY(M.y + 1.5), 1.8, 0.9, 0.3, 4.5, 0.35)
      dust(c, H, 40, 1.6); c.fx.ring(P.set(H.x, 0.25, H.z), 0xffc070, 3, 44, 0.8, 1)
      c.fx.debrisSpray(P.copy(H).setY(0.8), 24, 1.0)
      c.fx.flash = Math.max(c.fx.flash, 0.42); c.fx.shake = Math.max(c.fx.shake, 1.35); c.fx.chroma = 1
      if (c.fx.q.smoke) for (let i = 0; i < c.fx.n(18); i++) c.fx.smoke.emit({ x: M.x + F.x * 3, y: M.y, z: M.z + F.z * 3, vx: F.x * R.range(4, 14) + R.sym(3), vy: R.range(0, 4), vz: F.z * R.range(4, 14) + R.sym(3), life: R.range(1.4, 2.4), size0: 2.5, size1: 9, r0: 0.3, g0: 0.28, b0: 0.26, a0: 0.55, drag: 2.2, spin: R.sym(1) })
      c.sound('weapon.howitzer')
    })
    if (t >= FIRE + 0.03 && t < LAND) {
      const k = shellK(t), slow = t >= SLOW && t < SNAP
      shell(c, k, P); shell(c, Math.max(0, k - (slow ? 0.006 : 0.025)), Q)
      c.fx.glow(P, 9, 1.9, 0.95, 0.35, 0.08, 1); c.fx.glow(P, 3.6, 2.4, 2.2, 1.8, 0.06, 1)
      if (!slow || R.next() < 0.3) c.fx.sparks(P, slow ? 1 : 2, 1.6, 0.8, 0.3, slow ? 1.5 : 5, slow ? 1.2 : 0.4, 0.2)
      c.fx.fireTrail(P, 1.4); c.fx.smokeTrail(P, 1.7, 2.2, 0.24)
      ribbon(c, Q, P, 2.4, 1.6, 0.7, 0.25, slow ? 0.2 : 0.5, true)
      // in the drop the air round the shell ripples as it closes
      if (slow) for (const a of [SLOW + 0.25, SLOW + 0.6]) c.once(`ripple${a}`, a, () => c.fx.ring(P.clone(), 0xffd8a0, 0.5, 7, 0.6, 0.5))
    }

    // ---- the hit and the column ----
    c.once('hit', LAND, () => {
      c.land(c.v('M0'))
      const s = c.power
      c.fx.explosion(T, 4.0 * s, 1.2)
      c.fx.ring(P.set(T.x, 0.3, T.z), 0xffffff, 2, 46 * s, 0.6, 1)
      c.fx.after(0.1, () => c.fx.ring(P.set(T.x, 0.3, T.z), 0xffb060, 2, 38 * s, 0.8, 1))
      c.fx.after(0.22, () => c.fx.ring(P.set(T.x, 0.3, T.z), 0xffd8a0, 1, 28 * s, 0.8, 0.8))
      c.fx.scorch(Tg, 14); c.fx.debrisSpray(T, 60, 1.6)
      c.fx.flash = Math.max(c.fx.flash, 0.5); c.fx.shake = Math.max(c.fx.shake, 1.6 * s); c.fx.chroma = 1
      // secondary blasts walking out around the point (the barrage spreads)
      for (let i = 0; i < 5; i++) {
        const th = (i / 5) * 6.283 + R.sym(0.4), rr = 6 + R.next() * 5
        const q = new THREE.Vector3(T.x + Math.cos(th) * rr, H.y + 1.5, T.z + Math.sin(th) * rr)
        c.fx.after(0.08 + i * 0.07, () => { c.fx.explosion(q, 1.7 * s); c.fx.scorch(q, 5) })
      }
      c.playTarget(c.braced ? 'guard' : 'hit')
    })
    if (t >= LAND && t < COLUMN + 0.6) {
      const k = win(t, LAND, COLUMN + 0.6)
      // fire climbing in a column, smoke spreading into a cap at its top
      const n = c.fx.n(4)
      for (let i = 0; i < n; i++) c.fx.add.emit({ x: Tg.x + R.sym(3), y: H.y + 1 + R.next() * 4, z: Tg.z + R.sym(3), vx: R.sym(2), vy: R.range(14, 24) * (1 - k * 0.6), vz: R.sym(2), life: R.range(0.8, 1.3), size0: 3.0, size1: 6.5, r0: 1.0, g0: 0.45, b0: 0.12, r1: 0.35, g1: 0.06, b1: 0.02, a0: 0.55, drag: 1.4, spin: R.sym(2) })
      if (c.fx.q.smoke) {
        c.fx.smoke.emit({ x: Tg.x + R.sym(3), y: H.y + 6 + k * 18, z: Tg.z + R.sym(3), vx: R.sym(3), vy: R.range(6, 10), vz: R.sym(3), life: R.range(2, 3), size0: 5, size1: 15, r0: 0.18, g0: 0.15, b0: 0.14, a0: 0.6, drag: 0.9, spin: R.sym(0.6) })
        if (k > 0.3) { const th = R.next() * 6.283; c.fx.smoke.emit({ x: Tg.x, y: H.y + 26 + R.sym(3), z: Tg.z, vx: Math.cos(th) * R.range(6, 12), vy: R.range(0, 2), vz: Math.sin(th) * R.range(6, 12), life: 2.6, size0: 6, size1: 16, r0: 0.22, g0: 0.19, b0: 0.18, a0: 0.5, drag: 1.4, spin: R.sym(0.5) }) }
      }
      motes(c, P.copy(Tg).setY(H.y + 8), 1, 8, 1.6, 0.7, 0.2, { vy: 6, life: 1.6, size: 0.3, drift: 4, gravity: 2 })
    }
    c.badge.k = win(t, LAND + 0.08, LAND + 0.2) * (1 - win(t, COLUMN - 0.3, COLUMN - 0.15))
    c.push.copy(F).multiplyScalar(2.4 * c.power * (1 - kick(t, LAND, 0.5)) * (t >= LAND ? 1 : 0) * (1 - win(t, LAND + 0.7, LAND + 1.1)))
  },
}
