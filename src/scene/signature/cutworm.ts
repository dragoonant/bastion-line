// CUTWORM, "Sixteen Tubes" (Vesper League marksman: a sixteen-tube missile rack on the right shoulder, rigid with the chest).
// Direction (docs/signatures/cutworm.md): the swarm. The rack's hatches thump open and the tubes light one by one,
// counted out in three stages to sixteen; a rippling salvo of sixteen missiles twists up on spiralling smoke that braids
// over the field; the camera rides in the swarm as it tips over; the dive crawls in slow motion while it converges on
// the target; a carpet of sixteen blasts walks across the area, and the braided trails hang in the sky afterwards.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, orbit, ribbon, win } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), W = new THREE.Vector3(), V = new THREE.Vector3()
const NAME = 'Cutworm Barrage'
const HAZ: [number, number, number] = [1.0, 0.54, 0.12]
const N = 16

// the beats (seconds)
const HATCH = 0.7, COUNT = 1.3, LOCK = 3.6, FIRE = 4.3, RIDE = 4.95, SLOW = 6.2, SNAP = 7.1, HIT = 7.2
const CARPET_END = 8.1, END = 9.8
/** the salvo ripples out one tube every RIPPLE seconds; each lands that far behind the one before */
const RIPPLE = 0.04
/** when each tube lights (three stages: six, six, four, then the whole rack flares) */
const TUBE_AT: number[] = []
for (let i = 0; i < 6; i++) TUBE_AT.push(1.38 + i * 0.1)
for (let i = 0; i < 6; i++) TUBE_AT.push(2.18 + i * 0.09)
for (let i = 0; i < 4; i++) TUBE_AT.push(2.98 + i * 0.08)
const STAGE_AT = [2.02, 2.76, 3.4]
/** missile time: world time slows to 0.05 between SLOW and SNAP; missile 0 lands at HIT */
const tau = (t: number): number => t < SLOW ? t : t < SNAP ? SLOW + 0.05 * (t - SLOW) : SLOW + 0.05 * (SNAP - SLOW) + (t - SNAP)
const FLIGHT = tau(HIT) - FIRE

function verdict(o: CommContext): string {
  if (o.kill) return "Didn't need three."
  if (o.braced) return 'Hm. Still standing.'
  if (o.timing === 'perfect') return 'Every tube. Lovely.'
  if (o.timing === 'good') return 'Most of them hit.'
  return 'Wasted a rack.'
}

interface Run { M0: THREE.Vector3; ends: THREE.Vector3[]; prev: THREE.Vector3[]; puff: THREE.Vector3[]; landed: boolean[] }
const RUNS = new WeakMap<SigCtx, Run>()

/** where missile i is at its own progress u (0 at the rack, 1 on its mark): a high arch with a braided spiral round it */
function missileAt(c: SigCtx, run: Run, i: number, u: number, out: THREE.Vector3): THREE.Vector3 {
  const M = run.M0, E = run.ends[i]!, F = c.dir, k = c.k
  const D = Math.hypot(E.x - M.x, E.z - M.z)
  // a cubic: straight up off the rack, over the top, and steeply down on the mark
  const b1x = M.x + F.x * D * 0.12, b1y = M.y + 40 * k, b1z = M.z + F.z * D * 0.12
  const b2x = E.x - F.x * D * 0.12, b2y = E.y + 44 * k, b2z = E.z - F.z * D * 0.12
  const bez = (s: number, o: THREE.Vector3): THREE.Vector3 => {
    const a = (1 - s) ** 3, b = 3 * (1 - s) ** 2 * s, cc = 3 * (1 - s) * s * s, d = s ** 3
    return o.set(a * M.x + b * b1x + cc * b2x + d * E.x, a * M.y + b * b1y + cc * b2y + d * E.y, a * M.z + b * b1z + cc * b2z + d * E.z)
  }
  bez(u, out)
  // the braid: three strands twisting round the line, widest at the top, closing to nothing on the mark
  bez(Math.min(1, u + 0.01), _tan).sub(out).normalize()
  _n1.crossVectors(_tan, c.side).normalize(); _n2.crossVectors(_tan, _n1).normalize()
  const rad = 3.4 * k * Math.pow(Math.max(0, Math.sin(Math.PI * Math.min(1, u * 1.04))), 0.7)
  const ph = (i % 3) * (2 * Math.PI / 3) + Math.floor(i / 3) * 0.37 + u * 6 * Math.PI
  return out.addScaledVector(_n1, Math.cos(ph) * rad).addScaledVector(_n2, Math.sin(ph) * rad)
}
const _tan = new THREE.Vector3(), _n1 = new THREE.Vector3(), _n2 = new THREE.Vector3()
/** missile i's progress at real time t (negative before launch, above 1 once landed) */
const progress = (t: number, i: number): number => (tau(t) - (FIRE + i * RIPPLE)) / FLIGHT
/** the rack face (measured on the model): its centre a little to the far side of the muzzle socket, the face plane
 * just ahead of it; the sixteen tube mouths sit on it in a 4 by 4 grid, spaced so each light reads on its own */
const FACE_S = -0.28, FACE_F = 0.06, TUBE_DS = 0.44, TUBE_DY = 0.3
/** the tube lights' sizes (machine-relative): a hot core and a halo that stays inside its own cell */
const CORE = 0.3, HALO = 0.6
function faceAt(c: SigCtx, M: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(M).addScaledVector(c.side, FACE_S * c.k).addScaledVector(c.dir, FACE_F * c.k)
}
/** the sixteen tube mouths on the rack face, counted row by row from the top */
function tubeAt(c: SigCtx, M: THREE.Vector3, i: number, out: THREE.Vector3): THREE.Vector3 {
  const col = i % 4, row = Math.floor(i / 4)
  faceAt(c, M, out).addScaledVector(c.side, (col - 1.5) * TUBE_DS * c.k)
  return out.setY(out.y + (1.5 - row) * TUBE_DY * c.k - 0.02 * c.k)
}
/** a ground pip where a missile will land: a hot dot and a thin standing tick, so all sixteen can be counted */
function pip(c: SigCtx, e: THREE.Vector3, y0: number, a: number): void {
  const k = c.k, life = 0.1 * Math.min(1, c.look.world)
  c.fx.glow(_pp.copy(e).setY(y0 + 0.3), 2.0 * k * a, HAZ[0] * 1.8, HAZ[1] * 1.8, HAZ[2] * 1.8, life, 1)
  c.fx.glow(_pp, 0.7 * k * a, 2.4, 2.0, 1.4, life, 1)
  c.fx.streaks.add({ a0: _pp.clone(), b0: _pp.clone().setY(y0 + 3.2 * k * a), width: 0.22 * k, width1: 0.05 * k, life, r: HAZ[0] * 1.6, g: HAZ[1] * 1.6, b: HAZ[2] * 1.6, alpha: 0.8 })
}
const _pp = new THREE.Vector3()
/** a blast like the field's explosion, but with only a little short-lived smoke: sixteen of them land round the
 * target, and the target has to be clear again for the last shot */
function blast(c: SigCtx, p: THREE.Vector3, s: number, hot = 1): void {
  const fx = c.fx, n = fx.n(Math.round(16 + 20 * s))
  for (let i = 0; i < n; i++) {
    const th = R.next() * 6.283, ph = R.next() * 3.1416, sp = s * (3 + R.next() * 9)
    fx.add.emit({ x: p.x + R.sym(0.4 * s), y: p.y + R.sym(0.3 * s), z: p.z + R.sym(0.4 * s), vx: Math.sin(ph) * Math.cos(th) * sp, vy: Math.cos(ph) * sp * 0.7 + s * 2, vz: Math.sin(ph) * Math.sin(th) * sp, life: 0.5 + R.next() * 0.6, size0: s * (0.9 + R.next()), size1: s * (2.2 + R.next() * 1.4), r0: 0.95 * hot, g0: 0.42 * hot, b0: 0.1 * hot, r1: 0.35, g1: 0.05, b1: 0.02, a0: 0.55, drag: 2.2, spin: R.sym(2) })
  }
  if (fx.q.smoke) for (let i = 0; i < Math.max(2, Math.round(n * 0.12)); i++) {
    fx.smoke.emit({ x: p.x + R.sym(s), y: p.y + R.range(0, s), z: p.z + R.sym(s), vx: R.sym(2 * s), vy: R.range(2, 5) * Math.sqrt(s), vz: R.sym(2 * s), life: R.range(0.8, 1.3), size0: s * 1.2, size1: s * 3.6, r0: 0.14, g0: 0.12, b0: 0.11, r1: 0.22, g1: 0.2, b1: 0.2, a0: 0.5, spin: R.sym(0.7), drag: 0.8 })
  }
  fx.sparks(p, 14 + 10 * s, 1.4, 0.7, 0.25, 8 + 8 * s, 0.9, 0.2)
  fx.glow(p, s * 3.1, 1.0, 0.6, 0.25, 0.14, 0.9)
  fx.pulse(p, 0xffa050, 14 * s * s + 6, 0.35)
  fx.ring(p, 0xffb060, s * 0.8, s * 9, 0.55, 0.9)
  fx.shake = Math.max(fx.shake, Math.min(1.2, 0.12 * s))
}

export const cutworm: SignatureDef = {
  chassis: 'cutworm',
  label: 'Sixteen Tubes',
  duration: END,
  hitAt: HIT,
  lines: o => [
    { at: 0.3, text: 'Hatches up.', side: 'r', pos: 'bottom' },
    { at: 2.1, text: 'Count of sixteen.', side: 'l', pos: 'bottom' },
    { at: FIRE - 0.18, text: `${o.name || NAME}!`, side: 'r', pos: 'bottom', shout: true },
    { at: HIT + 0.5, text: verdict(o), side: 'l', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir, S = c.side
    const Tg = c.v('Tg'); Tg.set(T.x, H.y, T.z)
    const p = c.pose.pos
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.world = 1; c.look.invert = 0; c.look.letterbox = 1; c.look.lines = 0; c.look.dim = 0.2; c.look.desat = 0; c.look.tint = null
    c.push.set(0, 0, 0)
    const M = c.src.muzzleWorld(c.v('M'))

    let run = RUNS.get(c)
    if (!run) {
      run = { M0: new THREE.Vector3(), ends: [], prev: [], puff: [], landed: [] }
      RUNS.set(c, run)
      // the marks: the first dead on the target, then a carpet walking across the area from the near edge to the far one
      const area = 9.5
      for (let i = 0; i < N; i++) {
        const e = new THREE.Vector3()
        if (i === 0) e.copy(T)
        else {
          const f = lerp(-area, area, (i - 1) / (N - 2)), s = (i % 2 ? 1 : -1) * (2 + ((i * 7) % 5) * 0.9)
          e.copy(Tg).addScaledVector(F, f * c.k).addScaledVector(S, s * c.k); e.y = H.y + 0.6
        }
        run.ends.push(e); run.prev.push(new THREE.Vector3()); run.puff.push(new THREE.Vector3()); run.landed.push(false)
      }
    }
    const ru = run

    // ---- body: braced, a jolt with each hatch, a kick back with each launch, settling at the end ----
    p.copy(H)
    let pitch = 0.05 * eIO(win(t, HATCH, COUNT))
    p.y -= 0.3 * (kick(t, 0.85, 0.2) + kick(t, 1.08, 0.2))
    let recoil = 0
    for (let i = 0; i < N; i++) recoil += kick(t, FIRE + i * RIPPLE, 0.12)
    pitch += 0.05 * Math.min(2.5, recoil) * (1 - win(t, RIDE + 0.4, RIDE + 1))
    p.addScaledVector(F, -0.5 * Math.min(2.5, recoil))
    pitch *= 1 - eIO(win(t, CARPET_END + 0.6, END - 0.3))
    c.pose.pitch = pitch

    // ---- title and comms ----
    c.title.text = c.name || NAME; c.title.sub = 'CUTWORM'; c.title.style = 'forge'; c.title.color = '#ff8a1f'
    c.title.k = eOut3(win(t, 0.1, 0.34)); c.title.a = 1 - win(t, 1.65, 1.85)
    comms(c, cutworm.lines(c))

    // ---- the rack: the tubes lit so far ----
    // every tube shows from the moment the hatches are open: a dull ember while it waits, a hot light once counted,
    // so the count can be followed light by light (the cores are small and spaced; the halos stay in their own cells)
    const lit = TUBE_AT.filter(a => t >= a).length
    if (t >= COUNT - 0.15 && t < FIRE + 0.7) {
      const flare = kick(t, STAGE_AT[2]!, 0.4)
      // each stage's end runs a quick ripple across the lights already lit, in counting order
      const stageI = STAGE_AT.findIndex(a => t >= a && t < a + 0.5)
      for (let i = 0; i < N; i++) {
        if (t > FIRE + i * RIPPLE) continue
        tubeAt(c, M, i, P)
        if (t < TUBE_AT[i]!) { c.fx.glow(P, HALO * 0.8 * c.k, 0.5, 0.16, 0.04, 0.16, 0.9); continue }
        const fresh = kick(t, TUBE_AT[i]!, 0.16)
        const wave = stageI >= 0 ? kick(t, STAGE_AT[stageI]! + i * 0.012, 0.14) : 0
        const hum = 0.06 * Math.sin(t * 30 + i * 1.7)
        c.fx.glow(P, (HALO + 0.3 * fresh + 0.18 * wave + 0.12 * flare + hum) * c.k, HAZ[0] * 2.2, HAZ[1] * 2.2, HAZ[2] * 2.2, 0.16, 1)
        c.fx.glow(P, (CORE + 0.12 * fresh + 0.08 * wave) * c.k, 2.6, 2.3, 1.7, 0.16, 1)
      }
    }
    TUBE_AT.forEach((a, i) => c.once(`tube${i}`, a, () => {
      tubeAt(c, M, i, P)
      // a small star on the tube as it lights: one click, one light
      glint(c, P, 0.55 * c.k, HAZ[0] * 1.4, HAZ[1] * 1.4, HAZ[2] * 1.4, 0.2)
      c.fx.sparks(P, 3, HAZ[0] * 1.6, HAZ[1] * 1.6, HAZ[2] * 1.6, 3, 0.22, 0.1)
      c.sound('ui.click')
    }))
    STAGE_AT.forEach((a, i) => c.once(`stage${i}`, a, () => {
      c.fx.ring(P.set(H.x, 0.25, H.z), 0xff8a1f, 2, 12 + i * 7, 0.45, 0.7 + 0.15 * i)
      dust(c, H, 8 + i * 5, 0.4 + 0.3 * i)
      c.fx.shake = Math.max(c.fx.shake, 0.2 + 0.15 * i); c.fx.flash = Math.max(c.fx.flash, 0.02 + 0.02 * i); c.fx.chroma = 0.4 + 0.3 * i
      c.sound(i === 2 ? 'ability' : 'strike.segment')
    }))

    // ---- cameras and beats ----
    if (t < HATCH) {
      // 1 OPENING: low on the front flank; it plants itself under the title
      at(c.cam.pos, c, H, 15, 15, 1.2); at(c.cam.target, c, H, 1, 0, 5.6)
      c.cam.fov = lerp(40, 36, eIO(win(t, 0, HATCH))); c.cam.roll = 0.06
      c.once('open', 0.04, () => { c.fx.ring(P.set(H.x, 0.2, H.z), 0xff8a1f, 2, 12, 0.5, 0.8); c.sound('strike.windup') })
    } else if (t < COUNT) {
      // 2 HATCHES: beside the rack, jolting with two heavy thumps as the covers fold back
      const j = kick(t, 0.85, 0.2) + kick(t, 1.08, 0.2)
      at(c.cam.pos, c, M, 6, 7, 1.6 - 0.2 * j); at(c.cam.target, c, M, 0, 0, -0.3)
      c.cam.fov = 36; c.cam.roll = -0.06 + 0.02 * j
      for (const [i, a] of [0.85, 1.08].entries()) c.once(`hatch${i}`, a, () => {
        c.fx.sparks(P.copy(M).setY(M.y + 0.6 * c.k), 16 + 8 * i, 1.6, 1.0, 0.4, 8, 0.45, 0.16)
        if (c.fx.q.smoke) for (let n = 0; n < c.fx.n(8); n++) c.fx.smoke.emit({ x: M.x + R.sym(1), y: M.y + 0.5 * c.k, z: M.z + R.sym(1), vx: R.sym(2), vy: R.range(3, 6), vz: R.sym(2), life: 0.9, size0: 0.8, size1: 3, r0: 0.7, g0: 0.7, b0: 0.7, a0: 0.4, drag: 1.5 })
        c.fx.shake = Math.max(c.fx.shake, 0.3 + 0.12 * i)
        c.sound('launch.land')
      })
    } else if (t < LOCK) {
      // 3 THE COUNT, three stages: in front of the rack, pushing in as the grid fills, sixteen lights
      const k = win(t, COUNT, LOCK)
      // nearly square to the rack face, so the grid reads flat and every light has its own place
      faceAt(c, M, W)
      at(c.cam.pos, c, W, lerp(10, 6.6, eIO(k)), lerp(3.4, 1.8, eIO(k)), lerp(0.5, 0.35, k)); at(c.cam.target, c, W, 0, 0, -0.04)
      c.cam.fov = lerp(32, 22, eIO(k)); c.cam.roll = 0.04 + Math.sin(t * 60) * 0.004 * win(t, STAGE_AT[1]!, LOCK)
      c.look.tint = [1.06, 0.99, 0.92]; c.look.lines = 0.15 * lit / N + 0.5 * kick(t, STAGE_AT[2]!, 0.5)
      c.once('flare', STAGE_AT[2]!, () => { glint(c, faceAt(c, M, P).addScaledVector(F, 0.2 * c.k), 0.6 * c.k, HAZ[0] * 1.1, HAZ[1] * 1.1, HAZ[2] * 1.1, 0.3) })
      c.once('clip-shoot', LOCK - 0.25, () => c.play('shoot'))
    } else if (t < FIRE) {
      // 4 THE MARK: over the shoulder down the range; the area is painted, sixteen pips on the ground
      const k = win(t, LOCK, FIRE)
      at(c.cam.pos, c, H, -11, 6, 9); c.cam.target.copy(H).lerp(Tg, 0.78).setY(H.y + 2 * c.k)
      c.cam.fov = lerp(36, 31, eIO(k)); c.cam.roll = -0.03
      c.once('mark', LOCK + 0.05, () => { c.fx.ring(P.set(T.x, 0.3, T.z), 0xff8a1f, 22 * c.k, 11 * c.k, 0.5, 1); c.sound('status.mark') })
      // the pips go down one by one, in the order the tubes were counted
      ru.ends.forEach((e, i) => {
        const on = LOCK + 0.1 + i * 0.035
        if (t > on) pip(c, e, H.y, 1 + 0.6 * kick(t, on, 0.15))
      })
      if (Math.floor(t * 20) % 2 === 0) c.fx.beam(M, T, 1.8, 0.9, 0.25, 0.18, 0.06)
    } else if (t < RIDE) {
      // 5 THE SALVO: wide from the flank, low; sixteen launches ripple off the rack
      const k = win(t, FIRE, RIDE)
      at(c.cam.pos, c, H, lerp(8, 5, k), 26, 3); c.cam.target.copy(H).addScaledVector(F, 4 * c.k).setY(H.y + lerp(6, 16, eIn(k)) * c.k)
      c.cam.fov = 44; c.cam.roll = 0.02
      c.look.lines = 0.3
    } else if (t < SLOW) {
      // 6 THE RIDE: in among the swarm behind a missile in the middle of it, looking down its line as it braids and tips over
      const m = 7, u = Math.max(0, progress(t, m))
      missileAt(c, ru, m, u, P); missileAt(c, ru, m, Math.min(1, u + 0.05), Q)
      // the camera never pitches past a steep look down, so the swarm stays in frame as it tips over
      V.copy(Q).sub(P).normalize(); V.y = Math.max(V.y, -0.42); V.normalize()
      c.cam.pos.copy(P).addScaledVector(V, -14 * c.k).addScaledVector(S, 4 * c.k); c.cam.pos.y += 3.5 * c.k
      c.cam.target.copy(P).addScaledVector(V, 7 * c.k)
      c.cam.fov = lerp(56, 50, win(t, RIDE, SLOW)); c.cam.roll = 0.12 * Math.sin(t * 3.5)
      c.look.lines = 0.55; c.look.tint = [1.0, 0.95, 0.9]
    } else if (t < HIT) {
      // 7 THE DIVE: high above the mark behind the swarm; the lead missiles crawl down at the target in slow motion
      const k = win(t, SLOW, SNAP)
      W.copy(Tg).addScaledVector(F, -26 * c.k).addScaledVector(S, lerp(20, 13, eIO(k)) * c.k); W.y = H.y + lerp(24, 21, k) * c.k
      c.cam.pos.copy(W); c.cam.target.copy(Tg).addScaledVector(F, -3 * c.k).setY(H.y + 11 * c.k)
      c.cam.fov = t < SNAP ? lerp(50, 45, k) : lerp(45, 40, win(t, SNAP, HIT)); c.cam.roll = lerp(-0.06, 0.03, k)
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.5; c.look.tint = [1.1, 0.97, 0.86]
      const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.4, 0.22) + 0.9 * kick(t, SLOW + 0.76, 0.18)
      c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.3 + 0.12 * beat
      c.once('slow', SLOW, () => c.sound('strike.windup'))
      if (c.braced) c.once('guard', SLOW + 0.3, () => c.playTarget('guard'))
      // the mark ring and the pips, waiting
      if (Math.floor(t * 12) % 2 === 0) c.fx.ring(P.set(T.x, 0.3, T.z), 0xff8a1f, 10 * c.k, 10.6 * c.k, 0.08 * c.look.world, 0.6)
      // the pips wait (their lives in world time: the dive is in slow motion)
      ru.ends.forEach((e) => pip(c, e, H.y, 0.85))
      for (const a of [SLOW + 0.28, SLOW + 0.6]) c.once(`ripple${a}`, a, () => { missileAt(c, ru, 0, progress(t, 0), P); c.fx.ring(P.clone(), 0xffd8a0, 0.5, 6 * c.k, 0.6, 0.5) })
      c.once('last-glint', SNAP - 0.12, () => { missileAt(c, ru, 0, progress(t, 0), P); glint(c, P, 6, 2.0, 1.5, 0.8, 0.3); c.fx.flash = Math.max(c.fx.flash, 0.05) })
    } else if (t < CARPET_END) {
      // 8 THE CARPET: wide and low beside the area as the blasts walk across it
      const k = win(t, HIT, CARPET_END)
      orbit(c.cam.pos, c, Tg, lerp(-0.25, 0.1, eOut(k)), 40, lerp(4, 6, k)); c.cam.target.copy(Tg).setY(H.y + lerp(4, 7, k) * c.k)
      c.cam.fov = 42; c.cam.roll = 0.03
      c.look.world = t < HIT + 0.07 ? 0.02 : t < HIT + 0.45 ? 0.35 : 1
      c.look.invert = t < HIT + 0.05 ? 1 : 0
      c.look.tint = [1.08, 0.98, 0.88]
    } else {
      // 9 THE TRAILS: far out on the flank, low; the braided arch of smoke hangs over the field between the two
      const k = win(t, CARPET_END, END)
      W.copy(H).lerp(Tg, 0.45).addScaledVector(S, lerp(52, 58, k) * c.k); W.y = H.y + 6 * c.k; c.cam.pos.copy(W)
      c.cam.target.copy(H).lerp(Tg, 0.45).setY(H.y + lerp(16, 18, eIO(k)) * c.k)
      c.cam.fov = lerp(52, 50, eIO(k)); c.cam.roll = -0.03
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
      // the empty rack vents
      if (c.fx.q.smoke && R.next() < 0.5) c.fx.smoke.emit({ x: M.x, y: M.y + 0.4 * c.k, z: M.z, vx: R.sym(0.6), vy: R.range(2, 4), vz: R.sym(0.6), life: 1.4, size0: 0.7, size1: 3.2, r0: 0.7, g0: 0.7, b0: 0.7, a0: 0.35, drag: 1.2 })
    }

    // ---- the salvo: sixteen missiles, each on its own braided arc, smoke left hanging behind ----
    c.once('fire', FIRE, () => { ru.M0.copy(M); c.play('shoot') })
    for (let i = 0; i < N; i++) {
      const L = FIRE + i * RIPPLE
      c.once(`launch${i}`, L, () => {
        tubeAt(c, M, i, P)
        c.fx.glow(P, 3.5, 2, 1.3, 0.5, 0.12, 1); c.fx.sparks(P, 8, 1.6, 0.9, 0.3, 8, 0.35, 0.16)
        if (c.fx.q.smoke) for (let n = 0; n < c.fx.n(3); n++) c.fx.smoke.emit({ x: P.x, y: P.y, z: P.z, vx: R.sym(3) - F.x * 3, vy: R.range(0, 3), vz: R.sym(3) - F.z * 3, life: 1.6, size0: 1.5, size1: 5, r0: 0.45, g0: 0.42, b0: 0.4, a0: 0.5, drag: 1.6, spin: R.sym(1) })
        c.fx.shake = Math.max(c.fx.shake, 0.25)
        if (i % 4 === 0) c.sound('weapon.missile')
        if (i === 0) { dust(c, H, 16, 0.8); c.fx.flash = Math.max(c.fx.flash, 0.08) }
      })
      if (t < L || ru.landed[i]) continue
      const u = progress(t, i)
      if (u >= 1) continue
      const slow = t >= SLOW && t < SNAP
      missileAt(c, ru, i, Math.max(0, u), P)
      const pv = ru.prev[i]!
      if (pv.lengthSq() === 0) { pv.copy(P); ru.puff[i]!.copy(P) }
      // the missile: a hot head and a short flame
      // per-frame glows live in world time: scaled to it so they do not pile up in the slow motion
      const wl = Math.min(1, c.look.world)
      c.fx.glow(P, 2.2, 2.0, 1.25, 0.55, 0.06 * wl, 1); c.fx.glow(P, 0.9, 2.4, 2.3, 2.0, 0.05 * wl, 1)
      // after the snap the drop is fast: a shorter, warmer streak without the white core (sixteen of them land at once)
      const after = t >= SNAP
      ribbon(c, pv, P, 0.7 * c.k, 1.8, 0.85, 0.25, slow ? 0.12 : after ? 0.14 : 0.3, !after)
      // the smoke: close-spaced thin puffs that merge into a trail and hang (only up in the arch, so the target is clear at
      // the end); widely spaced big puffs read as a chain of grey blobs, not a braid
      if (c.fx.q.smoke && P.distanceTo(ru.puff[i]!) > 1.6 && P.y > H.y + 9 * c.k) {
        ru.puff[i]!.copy(P)
        c.fx.smoke.emit({ x: P.x, y: P.y, z: P.z, vx: R.sym(0.25), vy: R.range(0.05, 0.3), vz: R.sym(0.25), life: R.range(4.2, 5.0), size0: 1.5, size1: 4.2, r0: 0.66, g0: 0.64, b0: 0.62, r1: 0.4, g1: 0.39, b1: 0.38, a0: 0.24, drag: 1.2, spin: R.sym(0.4) })
      }
      if (!slow || R.next() < 0.3) c.fx.fireTrail(P, 0.7)
      pv.copy(P)
    }

    // ---- the landings: the first on the target is the hit; then the carpet walks across ----
    for (let i = 0; i < N; i++) {
      const LAND = HIT + i * RIPPLE * (i === 0 ? 0 : 1) + (i === 0 ? 0 : 0.03)
      c.once(`land${i}`, LAND, () => {
        ru.landed[i] = true
        const e = ru.ends[i]!, s = c.power
        if (i === 0) {
          c.land(ru.M0)
          blast(c, T, 2.4 * s, 1.05)
          c.fx.ring(P.set(T.x, 0.3, T.z), 0xffffff, 2, 40 * s, 0.6, 1)
          c.fx.flash = Math.max(c.fx.flash, 0.22); c.fx.shake = Math.max(c.fx.shake, 1.5 * s); c.fx.chroma = 1
          c.playTarget(c.braced ? 'guard' : 'hit')
          c.sound('weapon.howitzer.impact')
        } else {
          // the carpet: each blast kept small (sixteen of them stack fast under the bloom)
          blast(c, P.copy(e).setY(H.y + 1.5), (0.85 + 0.35 * R.next()) * Math.min(1.4, s), 0.85)
          c.fx.ring(P.set(e.x, 0.3, e.z), 0xffb060, 1, 12 * s, 0.5, 0.8)
          c.fx.scorch(e, 5)
          if (i % 2) c.fx.debrisSpray(P.copy(e).setY(H.y + 1), 10, 0.8)
          c.fx.shake = Math.max(c.fx.shake, 0.6)
          if (i % 5 === 0) c.sound('weapon.howitzer.impact')
        }
      })
    }
    c.once('carpet-snd', HIT + 0.25, () => c.sound('strike.impact.large'))
    if (c.kill) c.once('kill', HIT + 0.7, () => { blast(c, T, 4.2, 1.1); c.fx.debrisSpray(T, 50, 1.6); c.fx.shake = Math.max(c.fx.shake, 1.2); c.fx.flash = Math.max(c.fx.flash, 0.15) })
    if (c.timing === 'perfect') c.once('perfect', HIT + 0.66, () => { c.fx.ring(P.set(T.x, 0.3, T.z), 0xff8a1f, 3, 52, 0.8, 1); blast(c, T, 1.8, 0.9) })
    // the fires across the area afterwards
    if (t >= HIT + 0.2 && t < END) {
      const i = 1 + Math.floor(R.next() * (N - 1))
      const e = ru.ends[i]!
      if (R.next() < 0.5) c.fx.add.emit({ x: e.x + R.sym(2), y: H.y + 0.8, z: e.z + R.sym(2), vx: R.sym(1), vy: R.range(3, 7), vz: R.sym(1), life: R.range(0.5, 0.9), size0: 2.0, size1: 3.6, r0: 1.0, g0: 0.45, b0: 0.12, r1: 0.35, g1: 0.06, b1: 0.02, a0: 0.5, drag: 1.4 })
      // thin smoke off the fires, and only while the carpet is still landing: the target is clear for the last shot
      if (c.fx.q.smoke && t < CARPET_END && R.next() < 0.12) c.fx.smoke.emit({ x: e.x, y: H.y + 3, z: e.z, vx: R.sym(1.5), vy: R.range(3, 6), vz: R.sym(1.5), life: 1.6, size0: 2.4, size1: 6, r0: 0.2, g0: 0.18, b0: 0.17, a0: 0.4, drag: 0.9 })
      motes(c, P.copy(e).setY(H.y + 3), 1, 3, 1.6, 0.7, 0.2, { vy: 4, life: 1.2, size: 0.25, drift: 2, gravity: 2 })
    }
    c.badge.k = win(t, HIT + 0.08, HIT + 0.2) * (1 - win(t, CARPET_END - 0.1, CARPET_END + 0.05))
    if (t >= HIT) c.push.copy(F).multiplyScalar(2.6 * c.power * (1 - kick(t, HIT, 0.5)) * (1 - win(t, HIT + 0.8, HIT + 1.2)))
  },
}
