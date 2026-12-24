// TERN, "Long Patience" (Concord marksman: long rifle in the right hand, a sensor disc on the head; long patrols,
// longer memories). Direction (docs/signatures/tern.md): the longest shot. The sensor disc spins up in three stages
// and radar sweeps roll out across the whole field until one pings the target; the view racks out in stages down the
// line while ring markers hang along it, showing how far it is; the rifle grows a hair-thin needle of light; the shot
// threads every ring, crawls through the last one, lands as a pinpoint, and a beat later blooms into a column of light.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, converge, eIn, eIO, eOut, eOut3, kick, lerp, motes, win } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), V = new THREE.Vector3(), W = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)
const hA = new THREE.Vector3(), hB = new THREE.Vector3(), hU = new THREE.Vector3(), hV = new THREE.Vector3(), hW = new THREE.Vector3(), hC = new THREE.Vector3()
const NAME = 'Longreach'

// the beats (seconds)
const DISC = [0.8, 1.6, 2.4] as const, RACK = 3.2, STEP = [3.2, 3.62, 4.04] as const, NEEDLE = 4.55, FIRE = 5.5, SLOW = 6.2, SNAP = 7.0
const HIT = 7.1, BLOOM = 7.45, AFTER = 8.45, END = 9.9
/** where the ring markers hang along the line (0 the muzzle, 1 the target), and which rack step shows each */
const RINGS = [0.2, 0.42, 0.64, 0.84, 0.95] as const, RING_STEP = [0, 0, 1, 1, 2] as const

function verdict(o: CommContext): string {
  if (o.kill) return 'Late. But final.'
  if (o.braced) return 'They felt it coming.'
  if (o.timing === 'perfect') return 'Worth the wait.'
  if (o.timing === 'good') return 'Near enough.'
  return 'Patience. Again.'
}

// ---- drawing helpers (drawn fresh every frame) ----
function seg(c: SigCtx, a: THREE.Vector3, b: THREE.Vector3, w: number, r: number, g: number, bl: number, alpha = 1, wb?: number): void {
  if (alpha <= 0.01 || a.distanceToSquared(b) < 1e-6) return
  c.fx.streaks.add({ a0: a, b0: b, width: w, widthB: wb ?? w, life: 1.5 * c.dt * Math.max(0.02, c.look.world), r, g, b: bl, alpha, hold: 1 })
}
function dot(c: SigCtx, p: THREE.Vector3, size: number, r: number, g: number, b: number, a = 1): void {
  if (a <= 0.01) return
  c.fx.add.emit({ x: p.x, y: p.y, z: p.z, life: 3 * c.dt * Math.max(0.02, c.look.world), size0: size, r0: r, g0: g, b0: b, a0: a })
}
const cA = new THREE.Vector3(), cB = new THREE.Vector3(), cC = new THREE.Vector3(), cE = new THREE.Vector3(), cF = new THREE.Vector3()
function circle(c: SigCtx, p: THREE.Vector3, n: THREE.Vector3, rad: number, w: number, r: number, g: number, b: number, a: number, segs = 20, from = 0, to = 1): void {
  if (a <= 0.01) return
  cC.copy(p)
  const e1 = cE.crossVectors(n, Math.abs(n.y) > 0.9 ? c.dir : UP).normalize(), e2 = cF.crossVectors(n, e1).normalize()
  for (let i = 0; i < segs; i++) {
    const a0 = (from + (to - from) * (i / segs)) * 6.2832, a1 = (from + (to - from) * ((i + 1) / segs)) * 6.2832
    cA.copy(cC).addScaledVector(e1, Math.cos(a0) * rad).addScaledVector(e2, Math.sin(a0) * rad)
    cB.copy(cC).addScaledVector(e1, Math.cos(a1) * rad).addScaledVector(e2, Math.sin(a1) * rad)
    seg(c, cA, cB, w, r, g, b, a)
  }
}
function star(c: SigCtx, p: THREE.Vector3, size: number, r: number, g: number, b: number, a: number): void {
  if (a <= 0.01) return
  hW.copy(c.cam.target).sub(c.cam.pos).normalize(); hU.crossVectors(hW, UP).normalize(); hV.crossVectors(hU, hW).normalize()
  hC.copy(p)
  for (const [x, y, s] of [[1, 0, 1], [0, 1, 1], [0.7, 0.7, 0.4], [0.7, -0.7, 0.4]] as const) {
    hA.copy(hU).multiplyScalar(x * size * s).addScaledVector(hV, y * size * s)
    hB.copy(hC).add(hA); hA.negate().add(hC)
    seg(c, hA, hB, size * 0.05, r * 2, g * 2, b * 2, a, size * 0.05)
  }
  dot(c, hC, size * 0.6, r * 1.3, g * 1.3, b * 1.3, a)
}
/** the target's own hit flash (its white-out) also counts down on world time and would hang milky through the
 * hit-stop: take it down in real time as well, so the machine is back within about 0.15 s */
function unflash(c: SigCtx): void { if (c.tgt) c.tgt.flashV = Math.max(0, c.tgt.flashV - c.dt * 7) }
/** the field keeps the target moving through the film (strafing, on world time), which walks it off the hit point
 * the film aims at: hold it where the film began, by taking its drift on the ground back out through the push */
function pin(c: SigCtx): void {
  const tu = c.tgt; if (!tu) return
  const p0 = c.v('pin0'), on = c.v('pinOn')
  if (on.x === 0) { p0.copy(tu.pos); on.x = 1 }
  c.push.x += p0.x - tu.pos.x; c.push.z += p0.z - tu.pos.z
}
/** the camera's own frame this frame: hU right, hV up, hW forward */
function camFrameT(c: SigCtx): void {
  hW.copy(c.cam.target).sub(c.cam.pos).normalize(); hU.crossVectors(hW, UP).normalize(); hV.crossVectors(hU, hW).normalize()
}
/** a ring marker's radius; the last one is sized to the target's upper body (centred on its chest) */
function ringRad(c: SigCtx, i: number): number {
  const base = (2.6 + 0.6 * i / RINGS.length) * c.k
  return i === RINGS.length - 1 ? Math.max(base, 0.6 * c.hit.y) : base
}
/** hold the rifle levelled (the shoot clip run to its aim and kept there, whatever the world speed) */
const AIM = 0.35
function aim(c: SigCtx, hold: boolean): void {
  const s = c.v('aimT')
  if (!hold) { s.y = 0; return }
  if (s.y === 0) { c.play('shoot'); s.set(0, 1, 0) }
  const want = Math.min(AIM - s.x, c.dt)
  s.x += want
  c.src.model.update?.(want - c.dt * c.look.world)
}

/** the needle's progress down the line: most of it at speed, the last ring crawled through, then the snap */
function needleK(t: number): number {
  if (t < SLOW) return 0.9 * eOut(win(t, FIRE, SLOW)) * 0.25 + 0.9 * win(t, FIRE, SLOW) * 0.75
  if (t < SNAP) return 0.9 + 0.085 * win(t, SLOW, SNAP)
  return 0.985 + 0.015 * eIn(win(t, SNAP, HIT))
}

export const tern: SignatureDef = {
  chassis: 'tern',
  label: 'Long Patience',
  duration: END,
  hitAt: HIT,
  // the longest shot in the set, staged further apart than the default, but short of the enemy bastion: at 38 the
  // target stood inside its footprint, so the field slid it aside and every shot down the line looked into the bastion
  duel: { gap: 31 },
  lines: o => [
    { at: 0.3, text: 'Long way out. Fine.', side: 'l', pos: 'bottom' },
    { at: 2.4, text: 'Steady... steady...', side: 'r', pos: 'top' },
    { at: 5.0, text: `${o.name || NAME}!`, side: 'r', pos: 'bottom', shout: true },
    { at: HIT + 0.6, text: verdict(o), side: 'l', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir, S = c.side, k = c.k
    const Tg = c.v('Tg'); Tg.set(T.x, H.y, T.z)
    const p = c.pose.pos
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.dim = 0.22; c.look.desat = 0; c.look.tint = [0.96, 1.0, 1.05]; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0
    // the world speed is set first: everything drawn this frame takes its life from it
    c.look.world = t >= NEEDLE && t < FIRE ? 0.4 : t >= SLOW && t < SNAP ? 0.05 : t >= HIT && t < AFTER ? (t < HIT + 0.07 ? 0.02 : t < BLOOM ? 0.25 : t < BLOOM + 0.07 ? 0.03 : t < BLOOM + 0.6 ? 0.4 : 1) : 1
    c.push.set(0, 0, 0)
    p.copy(H)
    if (t > FIRE) p.addScaledVector(F, -0.7 * k * kick(t, FIRE, 0.3))
    const M = c.src.muzzleWorld(c.v('M'))
    // the line of the shot: from the muzzle (held from the shot on) to the target
    const L0 = c.v('L0')
    if (t < FIRE) L0.copy(M)
    const ln = c.v('ln').copy(T).sub(L0)
    const dist = ln.length(); ln.normalize()
    const onLine = (u: number, out: THREE.Vector3): THREE.Vector3 => out.copy(L0).addScaledVector(ln, dist * u)

    c.title.text = c.name || NAME; c.title.sub = 'TERN'; c.title.style = 'sky'; c.title.color = '#8fe6ff'
    c.title.k = eOut3(win(t, 0.12, 0.34)); c.title.a = 1 - win(t, 1.4, 1.6)
    comms(c, tern.lines(c))

    // ---- the sensor disc: a rim of light and a sweep arm, spinning faster with each stage, winding down at the end ----
    c.node('head', W)
    const disc = c.v('disc').copy(W).addScaledVector(UP, 1.05 * k)
    const spin = (i: number): number => eOut(win(t, DISC[i]!, DISC[i]! + 0.35))
    const rate = (3 * spin(0) + 7 * spin(1) + 14 * spin(2)) * (1 - eIO(win(t, AFTER, END - 0.2)) * 0.85)
    const ang = c.v('ang'); ang.x += rate * c.dt
    const discA = Math.min(1, spin(0) * 1.5) * (1 - win(t, END - 0.5, END))
    if (discA > 0.01) {
      const rr = 2.3 * k
      circle(c, disc, UP, rr, 0.12 * k, 0.5, 0.95, 1.5, 0.55 * discA, 24)
      // the sweep: a bright arc on the rim and an arm out from the hub
      circle(c, disc, UP, rr, 0.24 * k, 1.2, 1.7, 2.1, discA, 6, ang.x / 6.2832, ang.x / 6.2832 + 0.16)
      hA.set(Math.cos(ang.x), 0, Math.sin(ang.x)).multiplyScalar(rr).add(disc)
      seg(c, disc, hA, 0.14 * k, 1.0, 1.5, 2.0, 0.8 * discA, 0.06 * k)
      dot(c, disc, (1.4 + 0.8 * spin(2)) * k, 0.6, 1.1, 1.7, 0.6 * discA)
    }


    if (t < DISC[0]) {
      // 1 OPENING: low under the disc looking up; it turns its head to the far end of the field
      at(c.cam.pos, c, H, 9, 9, 1.4); at(c.cam.target, c, H, 1, 0, 6.2)
      c.cam.fov = lerp(42, 38, eIO(win(t, 0, DISC[0]))); c.cam.roll = 0.05
      c.once('open', 0.05, () => { c.fx.ring(P.set(H.x, 0.2, H.z), 0x9fe8ff, 2, 12, 0.5, 0.8); c.sound('strike.windup') })
    } else if (t < RACK) {
      // 2-4 THE DISC, THREE STAGES: it spins up, and each stage sends a bigger radar sweep rolling over the field
      const si = t < DISC[1] ? 0 : t < DISC[2] ? 1 : 2
      const k2 = win(t, DISC[si]!, si < 2 ? DISC[si + 1]! : RACK)
      if (si === 0) {
        // close on the disc from below and in front
        c.cam.pos.copy(disc).addScaledVector(F, 8 * k).addScaledVector(S, 4 * k).setY(disc.y - 2.8 * k); c.cam.target.copy(disc).setY(disc.y - 0.8 * k)
        c.cam.fov = lerp(40, 34, eIO(k2)); c.cam.roll = 0.04
      } else if (si === 1) {
        // above, looking down on the spinning disc with the sweep rolling out round it
        at(c.cam.pos, c, H, -6, lerp(9, 6, k2), 15); c.cam.target.copy(disc).setY(H.y + 4 * k)
        c.cam.fov = 46; c.cam.roll = lerp(0.05, -0.05, k2)
      } else {
        // a high crane over the whole field: the third sweep rolls all the way to the target
        at(c.cam.pos, c, H, lerp(-16, -13, eIO(k2)), lerp(18, 15, eIO(k2)), lerp(20, 24, eIO(k2))); c.cam.target.copy(H).lerp(Tg, 0.4).setY(H.y)
        c.cam.fov = 48; c.cam.roll = -0.03
      }
      c.look.lines = 0.1 + 0.15 * si
      DISC.forEach((a, i) => c.once(`sweep${i}`, a, () => {
        const reach = [0.45, 0.8, 1.6][i]! * Math.hypot(Tg.x - H.x, Tg.z - H.z)
        const life = [0.7, 0.9, 1.1][i]!
        c.fx.ring(P.set(H.x, 0.3, H.z), 0x9fe8ff, 2, reach, life, 0.95)
        if (i > 0) c.fx.ring(P.set(H.x, 0.3, H.z), 0xdff8ff, 2, reach * 0.7, life * 0.8, 0.7)
        if (i === 2) {
          c.fx.fan(P.set(H.x, 0.3, H.z), c.yaw, reach * 0.8, 0x9fe8ff, 1.0)
          // the moment the sweep crosses the target: a ping (the ring's radius eases out; solve for when it gets there)
          const d = Math.hypot(Tg.x - H.x, Tg.z - H.z), kk = 1 - Math.pow(1 - Math.min(0.98, d / reach), 1 / 2.4)
          c.v('ping').set(a + kk * life, 1, 0)
        }
        c.fx.glow(disc, 4 + 2 * i, 0.7, 1.2, 1.8, 0.25, 1); c.fx.sparks(disc, 10 + 8 * i, 0.8, 1.3, 1.9, 6 + 3 * i, 0.4, 0.16)
        c.fx.shake = Math.max(c.fx.shake, 0.12 + 0.14 * i); c.fx.flash = Math.max(c.fx.flash, 0.03 + 0.04 * i); c.fx.chroma = 0.2 + 0.25 * i
        c.sound(i === 0 ? 'ability' : 'strike.segment')
      }))
      // the leading edge of each sweep, bright on the ground
      for (let i = 0; i < 3; i++) {
        const reach = [0.45, 0.8, 1.6][i]! * Math.hypot(Tg.x - H.x, Tg.z - H.z), life = [0.7, 0.9, 1.1][i]!
        const sk = win(t, DISC[i]!, DISC[i]! + life)
        if (sk <= 0 || sk >= 1) continue
        const rad = 2 + (reach - 2) * (1 - Math.pow(1 - sk, 2.4))
        circle(c, hC.set(H.x, H.y + 0.4, H.z), UP, rad, (0.25 + 0.2 * i) * k, 0.6, 1.1, 1.7, (1 - sk) * 0.9, 40)
      }
      const ping = c.v('ping')
      if (ping.y > 0) {
        c.once('ping', ping.x, () => { c.fx.ring(P.set(Tg.x, 0.3, Tg.z), 0xdff8ff, 1, 14, 0.5, 1); c.fx.glow(T, 8, 1.0, 1.5, 2.0, 0.3, 1); c.sound('status.mark') })
        star(c, P.copy(T).setY(T.y + 3 * k), 9 * k, 0.8, 1.2, 1.8, kick(t, ping.x, 0.4))
      }
    } else if (t < NEEDLE) {
      // 5 THE RACK: over the shoulder down the line; the view racks out in three hard steps, the rings and range
      // ticks appearing as it goes, until the target fills the last ring
      const si = t < STEP[1] ? 0 : t < STEP[2] ? 1 : 2
      const snap = eOut3(win(t, STEP[si]!, STEP[si]! + 0.12))
      at(c.cam.pos, c, H, -9, 4.5, 10.5); c.cam.target.copy(H).lerp(Tg, [0.45, 0.75, 1][si]! * snap + [0.2, 0.45, 0.75][si]! * (1 - snap)).setY(lerp(H.y + 5 * k, T.y, 0.5 + 0.5 * win(t, RACK, NEEDLE)))
      // the last step is framed on the last ring, just wide enough to hold it whole with the target inside
      onLine(RINGS[4]!, Q)
      const fit = (2 * Math.atan((1.3 * ringRad(c, 4)) / c.cam.pos.distanceTo(Q)) * 180) / Math.PI
      if (si === 2) c.cam.target.lerp(Q, snap)
      const from = [40, 24, 13][si]!, to = [24, 13, Math.min(11, Math.max(6, fit))][si]!
      c.cam.fov = lerp(from, to, snap); c.cam.roll = 0
      c.look.lines = 0.25 * kick(t, STEP[si]!, 0.2)
      STEP.forEach((a, i) => c.once(`step${i}`, a, () => { c.sound('ui.arm'); c.fx.shake = Math.max(c.fx.shake, 0.08 + 0.05 * i); c.fx.flash = Math.max(c.fx.flash, 0.03) }))
    } else if (t < FIRE) {
      // 6 THE NEEDLE: close beside the rifle; a hair-thin needle of light grows from the muzzle and holds, trembling
      const k2 = win(t, NEEDLE, FIRE)
      c.cam.pos.copy(M).addScaledVector(S, lerp(7, 6, eIO(k2)) * k).addScaledVector(F, 9 * k).setY(M.y + 1.6 * k); c.cam.target.copy(M).addScaledVector(F, 1.5 * k).setY(M.y + 0.6 * k)
      c.cam.fov = lerp(34, 27, eIO(k2)); c.cam.roll = -0.04 + Math.sin(t * 60) * 0.002 * k2
      c.look.world = 0.4; c.look.tint = [0.93, 1.0, 1.1]; c.look.dim = 0.3
      const nl = eOut(win(t, NEEDLE + 0.1, NEEDLE + 0.6)) * (7 + 0.5 * Math.sin(t * 40)) * k
      onLine(0, P); Q.copy(P).addScaledVector(ln, nl)
      seg(c, P, Q, 0.18 * k, 0.5, 1.0, 1.7, 0.7, 0.02 * k); seg(c, P, Q, 0.05 * k, 2, 2.2, 2.4, 1, 0.012 * k)
      dot(c, M, (1 + 2.5 * eIn(k2)) * k, 0.8, 1.3, 2.0, 1)
      // a tiny ring of light at the muzzle tightening as it charges
      circle(c, M, ln, (2.2 - 1.4 * eIO(k2)) * k, 0.07 * k, 0.8, 1.3, 1.9, 0.9, 20)
      converge(c, M, 2, 4 - 2 * k2, 0.8, 1.3, 2.0, 0.3, 0.25)
      for (const [i, a] of [NEEDLE + 0.3, NEEDLE + 0.55, NEEDLE + 0.78].entries()) c.once(`needle${i}`, a, () => {
        c.fx.glow(M, 3 + i * 1.5, 0.9, 1.4, 2.0, 0.2, 1); c.fx.shake = Math.max(c.fx.shake, 0.1 + 0.08 * i); c.sound('strike.segment')
      })
    } else if (t < SLOW) {
      // 7 THE SHOT: over the shoulder down the line; the needle races off and every ring flares as it is threaded
      const k2 = win(t, FIRE, SLOW)
      at(c.cam.pos, c, H, -10, 5, 10); c.cam.target.copy(L0).lerp(T, lerp(0.4, 0.85, eIO(k2))).setY(lerp(H.y + 4 * k, T.y, 0.5))
      c.cam.fov = lerp(30, 22, eIO(k2)); c.cam.roll = 0.02
      c.look.lines = 0.6
    } else if (t < HIT) {
      // 8 THE LAST RING: side-on beside the last marker, the target in frame; the needle crawls through its centre
      const k2 = win(t, SLOW, SNAP)
      onLine(RINGS[4]!, Q)
      c.cam.pos.copy(Q).lerp(T, 0.3).addScaledVector(S, lerp(16, 13, eIO(k2)) * k).addScaledVector(F, -2 * k).setY(Q.y + lerp(1.5, 0.8, k2) * k)
      c.cam.target.copy(Q).lerp(T, 0.45)
      c.cam.fov = t < SNAP ? lerp(42, 34, k2) : lerp(34, 28, win(t, SNAP, HIT)); c.cam.roll = lerp(0.05, -0.03, k2)
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.5; c.look.tint = [0.88, 0.99, 1.14]
      const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.4, 0.22) + 0.9 * kick(t, SLOW + 0.72, 0.18)
      c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.3 + 0.12 * beat
      c.once('slow', SLOW, () => c.sound('strike.windup'))
      if (c.braced) c.once('guard', SLOW + 0.3, () => c.playTarget('guard'))
    } else if (t < AFTER) {
      // 9 PINPOINT, THEN THE COLUMN: close on the point it landed, then wide and low as the column of light goes up
      if (t < BLOOM) {
        at(c.cam.pos, c, Tg, -9, 15, 3.5); c.cam.target.copy(T)
        c.cam.fov = lerp(34, 30, win(t, HIT, BLOOM)); c.cam.roll = 0.02
      } else {
        const k2 = win(t, BLOOM, AFTER)
        at(c.cam.pos, c, Tg, lerp(-30, -38, eOut(k2)), lerp(26, 32, eOut(k2)), 2.2); c.cam.target.copy(Tg).setY(H.y + lerp(10, 18, eOut(k2)) * k)
        c.cam.fov = 46; c.cam.roll = 0.03
      }
      c.look.world = t < HIT + 0.07 ? 0.02 : t < BLOOM ? 0.25 : t < BLOOM + 0.07 ? 0.03 : t < BLOOM + 0.6 ? 0.4 : 1
      c.look.invert = t < HIT + 0.04 || (t >= BLOOM && t < BLOOM + 0.05) ? 1 : 0
      c.look.desat = t < BLOOM ? 0.4 : 0
    } else {
      // 10 THE DISC WINDS DOWN: three-quarter behind the marksman, the column standing far off down the line
      const k2 = win(t, AFTER, END)
      at(c.cam.pos, c, H, -12, 12, 3.6); c.cam.target.copy(H).lerp(Tg, 0.42).setY(H.y + 7 * k)
      c.cam.fov = lerp(44, 40, eIO(k2)); c.cam.roll = -0.03
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
    }

    // ---- the ring markers and the range ticks along the line (from the rack to the hit) ----
    // Drawn after the camera is placed for this frame, so each ring can be sized against what the shot sees: a ring
    // nearer the lens than the frame is tall only fills the picture with arcs, so it fades out.
    const drawRings = (): void => {
    camFrameT(c)
    const tanH = Math.tan((c.cam.fov * Math.PI) / 360)
    // the last rack step frames the target inside the last ring alone: the nearer rings step aside for it
    const lastStep = t >= STEP[2] && t < NEEDLE ? eOut3(win(t, STEP[2], STEP[2] + 0.12)) : 0
    const ringA = (i: number): number => (t < HIT ? eOut3(win(t, STEP[RING_STEP[i]!]! + 0.06 * (i % 2), STEP[RING_STEP[i]!]! + 0.2 + 0.06 * (i % 2))) : 1 - win(t, HIT, HIT + 0.4))
    for (let i = 0; i < RINGS.length; i++) {
      let a = ringA(i) * (i < RINGS.length - 1 ? 1 - lastStep : 1)
      if (a <= 0.01) continue
      onLine(RINGS[i]!, P)
      // a ring flares as the needle threads it
      if (t >= FIRE && needleK(t) >= RINGS[i]! && c.v(`th${i}`).y === 0) {
        c.v(`th${i}`).set(t, 1, 0)
        c.fx.sparks(P, 10, 0.8, 1.3, 1.9, 6, 0.4, 0.16)
        c.sound('strike.segment')
      }
      const th = c.v(`th${i}`).y > 0 ? kick(t, c.v(`th${i}`).x, 0.35) : 0
      const rad = ringRad(c, i) * (1 + 0.45 * th)
      // how big it looks: its radius over the half-height of the frame at its depth
      const depth = Math.max(0.5, hW.dot(cA.copy(P).sub(c.cam.pos)))
      a *= 1 - win(rad / (depth * tanH), 0.7, 1.05)
      if (a <= 0.01) continue
      // the flare: a second ring thrown out from it as the needle goes through
      if (th > 0.02) circle(c, P, ln, rad * (1 + 1.6 * (1 - th)), 0.1 * k, 0.8, 1.3, 1.9, th * a, 40)
      circle(c, P, ln, rad, (0.13 + 0.16 * th) * k, 0.5 + 0.8 * th, 0.95 + 0.7 * th, 1.5 + 0.6 * th, a * (0.75 + 0.25 * Math.sin(t * 8 + i)), 40)
      // four little ticks on the ring, like a sight
      for (let q = 0; q < 4; q++) {
        const qa = q * 1.5708 + 0.785
        hA.copy(cE).multiplyScalar(Math.cos(qa)).addScaledVector(cF, Math.sin(qa))
        hB.copy(P).addScaledVector(hA, rad * 1.22); hC.copy(P).addScaledVector(hA, rad * 0.96)
        seg(c, hC, hB, 0.1 * k, 0.8, 1.2, 1.8, a)
      }
    }
    // range ticks on the ground, every tenth of the way
    const tickA = t < HIT ? eOut(win(t, RACK, RACK + 0.6)) : 1 - win(t, HIT, HIT + 0.5)
    if (tickA > 0.01) {
      V.crossVectors(F, UP).normalize()
      for (let i = 1; i < 10; i++) {
        const show = win(t, RACK + i * 0.05, RACK + i * 0.05 + 0.15)
        if (show <= 0) continue
        P.copy(H).lerp(Tg, i / 10).setY(H.y + 0.25); Q.copy(P).addScaledVector(V, (i % 5 === 0 ? 3.5 : 2) * k); P.addScaledVector(V, -(i % 5 === 0 ? 3.5 : 2) * k)
        seg(c, P, Q, 0.12 * k, 0.6, 1.0, 1.5, 0.8 * tickA * show)
      }
      P.copy(H).setY(H.y + 0.25); Q.copy(Tg).setY(H.y + 0.25)
      seg(c, P, Q, 0.07 * k, 0.5, 0.9, 1.4, 0.45 * tickA)
    }
    }
    drawRings()

    // ---- the needle in flight ----
    c.once('fire', FIRE, () => {
      c.fx.glow(M, 9, 0.9, 1.4, 2.0, 0.2, 1); c.fx.sparks(M, 24, 0.8, 1.3, 1.9, 12, 0.4, 0.18)
      c.fx.ring(P.copy(M), 0xdff8ff, 1, 10 * k, 0.35, 0.9, M.y)
      c.fx.flash = Math.max(c.fx.flash, 0.14); c.fx.shake = Math.max(c.fx.shake, 0.6); c.fx.chroma = 0.7
      c.sound('weapon.lance')
    })
    if (t >= FIRE && t < HIT + 0.25) {
      const nk = t < HIT ? needleK(t) : 1
      const fade = t < HIT ? 1 : 1 - win(t, HIT, HIT + 0.25)
      onLine(nk, P); onLine(0, Q)
      // the thread of light it leaves, hair-thin and very bright, and the head
      seg(c, Q, P, 0.2 * k, 0.4, 0.85, 1.6, (t >= SLOW && t < HIT ? 0.16 : 0.4) * fade, 0.14 * k)
      seg(c, Q, P, 0.06 * k, 2.0, 2.2, 2.4, fade, 0.05 * k)
      if (t < HIT) {
        const sm = t >= SLOW ? 0.85 : 1
        dot(c, P, 2.4 * k * sm, 0.9, 1.4, 2.0, 1); dot(c, P, 0.8 * k * sm, 1.6, 1.8, 2.1, 1)
        hA.copy(P).addScaledVector(ln, -3 * k)
        seg(c, hA, P, 0.22 * k, 1.2, 1.7, 2.2, 1, 0.08 * k)
        if (t >= SLOW) {
          for (const a of [SLOW + 0.15, SLOW + 0.5]) { const rk = win(t, a, a + 0.45); if (rk > 0 && rk < 1) circle(c, hB.copy(P).addScaledVector(ln, 0.8 * k), ln, (0.5 + 3 * rk) * k, 0.08 * k, 0.8, 1.2, 1.8, 1 - rk, 20) }
          star(c, P, 5 * k, 0.9, 1.2, 1.6, kick(t, SNAP - 0.1, 0.12))
        } else motes(c, P, 1, 0.4, 0.8, 1.3, 1.9, { vy: 0.2, life: 0.8, size: 0.25, drift: 0.6 })
      }
    }

    // ---- the hit: a pinpoint, then the column ----
    c.once('hit', HIT, () => {
      c.land(c.v('L0'))
      c.fx.glow(T, 3, 2, 2.2, 2.4, 0.4, 1)
      c.fx.ring(P.copy(T), 0xffffff, 0.3, 5 * k, 0.4, 1, T.y)
      c.fx.sparks(T, 16, 1.0, 1.5, 2.0, 8, 0.4, 0.14)
      c.fx.flash = Math.max(c.fx.flash, 0.1); c.fx.shake = Math.max(c.fx.shake, 0.35); c.fx.chroma = 0.6
      c.playTarget(c.braced ? 'guard' : 'hit')
    })
    if (t >= HIT && t < BLOOM) {
      // the pinpoint: a hard bright point that tightens, then swells just before the bloom
      const k2 = win(t, HIT, BLOOM)
      dot(c, T, (0.8 + 1.5 * eIn(k2)) * k, 2, 2.2, 2.4, 1)
      star(c, T, (2 + 4 * eIn(k2)) * k, 1, 1.2, 1.5, 0.8)
    }
    c.once('bloom', BLOOM, () => {
      const s = c.power
      // a smaller blast than the column suggests: its smoke would otherwise stand over the target through the ending
      c.fx.explosion(T, c.kill ? 2.6 : 1.2 * s, 0.8)
      c.fx.ring(P.set(T.x, 0.3, T.z), 0xffffff, 2, 50 * s, 0.7, 1)
      c.fx.ring(P.set(T.x, 0.3, T.z), 0x9fe8ff, 1, 34 * s, 0.9, 1)
      c.fx.after(0.12, () => c.fx.ring(P.set(T.x, 0.3, T.z), 0xdff8ff, 1, 24 * s, 0.8, 0.8))
      c.fx.sparks(T, 60, 1.0, 1.5, 2.0, 20, 1.0, 0.26)
      c.fx.debrisSpray(T, 30, 1.2)
      c.fx.flash = Math.max(c.fx.flash, 0.22); c.fx.shake = Math.max(c.fx.shake, 1.3 * s); c.fx.chroma = 1
      c.sound('weapon.beam')
    })
    if (t >= BLOOM && t < END) {
      // the column of light: a pillar off the target into the sky, rings climbing it
      const k2 = win(t, BLOOM, END)
      const grow = eOut3(win(t, BLOOM, BLOOM + 0.25)), fade = 1 - eIO(win(t, AFTER + 0.4, END))
      // a column of light, not a white-out: a soft wide glow, a body and a thin hot core, the glow easing down after
      // the first beat so the target reads inside it
      const wid = (c.kill ? 4.2 : 3.2) * k * (0.7 + 0.3 * c.power) * (1 - 0.35 * k2)
      const hot = 1 - 0.45 * eIO(win(t, BLOOM + 0.15, BLOOM + 0.6))
      P.copy(Tg).setY(H.y); Q.copy(Tg).setY(H.y + 90 * k * grow)
      seg(c, P, Q, wid * 1.8, 0.3, 0.65, 1.3, 0.16 * fade * hot, wid * 2.4)
      seg(c, P, Q, wid, 0.55, 1.0, 1.7, 0.42 * fade * hot, wid * 1.2)
      seg(c, P, Q, wid * 0.22, 1.8, 2.0, 2.3, 0.9 * fade, wid * 0.3)
      for (let i = 0; i < 4; i++) {
        const ph = ((t - BLOOM) * 0.7 + i / 4) % 1
        circle(c, hA.copy(Tg).setY(H.y + ph * 60 * k * grow), UP, wid * (1.6 + 1.5 * ph), 0.12 * k, 0.6, 1.1, 1.8, fade * (1 - ph) * 0.8, 40)
      }
      if (R.next() < 0.7 * c.look.world) motes(c, P.copy(Tg).setY(H.y + R.next() * 40 * k), 2, wid, 0.8, 1.3, 1.9, { vy: 8, life: 1.4, size: 0.5, drift: 2 })
    }
    aim(c, t >= RACK - 0.3 && t < FIRE)
    // the fx clock runs at world speed, so a flash fired into a hit-stop would hang: after the pinpoint and the bloom it
    // dies in real time, and the picture is back within about 0.15 s
    if ((t - HIT >= c.dt && t < BLOOM) || (t - BLOOM >= c.dt && t < AFTER)) { c.fx.flash *= Math.exp(-c.dt * 14); c.fx.chroma *= Math.exp(-c.dt * 6); unflash(c) }
    c.badge.k = win(t, HIT + 0.07, HIT + 0.17) * (1 - win(t, AFTER, AFTER + 0.15))
    c.push.copy(F).multiplyScalar(2.6 * c.power * (t >= BLOOM ? 1 : 0) * (1 - kick(t, BLOOM, 0.5)) * (1 - win(t, BLOOM + 0.8, BLOOM + 1.2)))
    pin(c)
  },
}
