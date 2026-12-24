// BASALT, "Fault Line" (Dominion brawler: no weapon, big fists; cut from the cliff it was built to defend).
// Direction (docs/signatures/basalt.md): it drives both fists into the ground three times, each blow heavier; the
// last one splits the ground and a fault runs to the target. Stone columns erupt along it one after another, each
// taller, a staircase towards the target; the last bursts up under the target and throws it into the air. Basalt
// bounds up the columns, leaps after it and hammer-fists it back down. The last metre of the blow crawls in slow
// motion; the target is driven into the ground, the crater opens and the columns crumble.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, converge, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, orbit, ribbon, win } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), W = new THREE.Vector3(), V = new THREE.Vector3()
const E = new THREE.Euler()
const NAME = 'Column Drop'

// the beats (seconds)
const BLOW2 = 1.45, BLOW3 = 2.3, FAULT = 3.25, THROW = 4.85, CLIMB = 5.1, APEX = 6.05, DROP = 6.18, SLOW = 6.3, SNAP = 6.9, HIT = 7.0
const CRATER = HIT + 0.16, AFTER = 8.2, HOME = 8.9, END = 9.6
/** the three blows land at these times */
const BLOWS = [1.0, 1.85, 2.75] as const
/** the columns: eruption time, height and radius (machine units), the last one under the target */
const ERUPT = [3.5, 3.72, 3.94, 4.16, 4.38, THROW] as const
const HK = [3.0, 4.4, 5.8, 7.2, 8.4, 9.0] as const
const RK = [1.05, 1.15, 1.25, 1.35, 1.45, 2.1] as const
/** where the columns stand along the fault (0 at the fists, 1 at the target) and their lateral step */
const ALONG = [0.12, 0.3, 0.47, 0.63, 0.8, 1] as const
const ZIG = [0.7, -0.8, 0.7, -0.6, 0.5, 0] as const
/** the target's flight above the last column (machine units) and the time to the top of it */
const RISE = 10, UP_T = 0.95
const STEP = 3 // the column Basalt bounds onto

const hash = (i: number): number => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }

/** the middle of the body this frame (the pose turns about the feet, so a flip swings the body round them) */
function bodyMid(c: SigCtx, out: THREE.Vector3): THREE.Vector3 {
  E.set(c.pose.roll, c.pose.yaw, c.pose.pitch, 'YZX')
  return out.set(0, 4 * c.k, 0).applyEuler(E).add(c.pose.pos)
}

// ---- the stone columns: meshes this film adds to the scene (pooled; hidden whenever the film is not running) ----
interface Stone { m: THREE.Mesh; mat: THREE.MeshStandardMaterial }
const pool = { fx: null as unknown, list: [] as Stone[], at: 0 }
const PIECES = 3
function stones(c: SigCtx): Stone[] {
  if (pool.fx !== c.fx) {
    for (const s of pool.list) { s.m.removeFromParent(); s.mat.dispose() }
    pool.list = []; pool.fx = c.fx
    const g = new THREE.CylinderGeometry(0.92, 1.05, 1, 6, 1).toNonIndexed(); g.translate(0, 0.5, 0); g.computeVertexNormals()
    for (let i = 0; i < ERUPT.length * PIECES; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x3b3936, roughness: 0.95, metalness: 0.04, flatShading: true, emissive: 0xff5410, emissiveIntensity: 0 })
      const m = new THREE.Mesh(g, mat); m.visible = false; m.frustumCulled = false
      // a film cut off part way (a reset) must not leave its stone behind
      m.onBeforeRender = () => { if (performance.now() - pool.at > 400) m.visible = false }
      c.fx.group.add(m); pool.list.push({ m, mat })
    }
  }
  pool.at = performance.now()
  return pool.list
}

/** story time: the slow motion slows the target's flight too */
function storyT(t: number): number {
  if (t < SLOW) return t
  if (t < SNAP) return SLOW + (t - SLOW) * 0.06
  return SLOW + (SNAP - SLOW) * 0.06 + (t - SNAP)
}
/** how high the target is off the ground (machine units): it rides the last column up, flies on, hangs, is slammed down */
function liftK(t: number): number {
  if (t < THROW) return 0
  const top = THROW + 0.17
  if (t < top) return HK[5] * eOut3(win(t, THROW, top))
  const g = (2 * RISE) / (UP_T * UP_T)
  const fly = (u: number): number => { const s = u - top; return HK[5] + g * UP_T * s - 0.5 * g * s * s }
  if (t < HIT) return fly(storyT(t))
  return fly(storyT(HIT)) * (1 - eIn(win(t, HIT, CRATER)))
}
/** the hammer-fist's progress from the apex to the target: fast to 80%, a crawl through the last metre, the snap */
function dropK(t: number): number {
  if (t < SLOW) return 0.62 * eIn(win(t, DROP, SLOW))
  if (t < SNAP) return 0.62 + 0.34 * win(t, SLOW, SNAP)
  return 0.96 + 0.04 * eIn(win(t, SNAP, HIT))
}
/** a blow's body motion: wind up (lean back, rise), slam (bow forward, sink), recover */
function blowPose(t: number, b: number, amp: number, hold: boolean): [number, number] {
  if (t < b - 0.42 || (!hold && t > b + 0.6)) return [0, 0]
  const w = eIO(win(t, b - 0.42, b - 0.12)), s = eIn(win(t, b - 0.12, b))
  if (t < b) return [lerp(0.35 * w, -1.6, s) * amp, lerp(0.2 * w, -0.72, s) * amp]
  const r = hold ? 0 : eIO(win(t, b + 0.12, b + 0.6))
  return [-1.6 * amp * (1 - r), -0.72 * amp * (1 - r)]
}
/** an arc from a to b with a peak `h` above the straight line */
function arc(out: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, k: number, h: number): THREE.Vector3 {
  out.lerpVectors(a, b, k); out.y += 4 * h * k * (1 - k); return out
}

/** a glowing crack across the ground: a jagged line of amber streaks from a to b */
function crack(c: SigCtx, a: THREE.Vector3, b: THREE.Vector3, segs: number, jag: number, width: number, life: number, seed: number): void {
  const y = c.home.y + 0.22
  V.set(-(b.z - a.z), 0, b.x - a.x).normalize()
  Q.copy(a).setY(y)
  for (let i = 1; i <= segs; i++) {
    W.lerpVectors(a, b, i / segs).setY(y)
    if (i < segs) W.addScaledVector(V, (hash(seed * 31 + i) * 2 - 1) * jag)
    c.fx.streaks.add({ a0: Q.clone(), b0: W.clone(), width: width * (1 - 0.5 * i / segs), width1: width * 0.3, life, r: 2.2, g: 0.95, b: 0.25, hold: 0.55 })
    Q.copy(W)
  }
}
/** rock chunks thrown up (dark, falling back) */
function grit(c: SigCtx, p: THREE.Vector3, count: number, spread: number, up: number, size = 0.8): void {
  if (!c.fx.q.smoke) return
  const n = c.fx.n(count)
  for (let i = 0; i < n; i++) c.fx.smoke.emit({ x: p.x + R.sym(spread * 0.3), y: p.y + R.next() * 0.5, z: p.z + R.sym(spread * 0.3), vx: R.sym(spread), vy: R.range(up * 0.45, up), vz: R.sym(spread), life: R.range(0.9, 1.6), size0: size * (0.5 + R.next()), size1: size * 0.45, r0: 0.2, g0: 0.18, b0: 0.16, a0: 0.95, gravity: 26, drag: 0.25, spin: R.sym(5) })
}

function verdict(o: CommContext): string {
  if (o.kill) return 'Flattened.'
  if (o.braced) return 'Still standing? Hm.'
  if (o.timing === 'perfect') return 'Down you go.'
  if (o.timing === 'good') return "That'll bruise."
  return 'Missed the seam.'
}

export const basalt: SignatureDef = {
  chassis: 'basalt',
  label: 'Fault Line',
  duration: END,
  hitAt: HIT,
  // a gruff line-soldier's voice: two short lines, the call, the verdict
  lines: o => [
    { at: 0.3, text: "This ground's ours.", side: 'r', pos: 'bottom' },
    { at: 2.4, text: 'Again. HARDER!', side: 'l', pos: 'top' },
    { at: CLIMB, text: `${o.name || NAME}!`, side: 'l', pos: 'bottom', shout: true },
    { at: HIT + 0.6, text: verdict(o), side: 'r', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir, S = c.side, k = c.k
    const Tg = c.v('Tg'); Tg.set(T.x, H.y, T.z)
    const D = Math.hypot(Tg.x - H.x, Tg.z - H.z)
    const p = c.pose.pos
    const prev = c.v('prev')
    if (t === c.dt || prev.lengthSq() === 0) prev.copy(H)
    else prev.copy(p)
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.dim = 0.2; c.look.desat = 0; c.look.tint = null; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0; c.look.world = 1
    c.push.set(0, 0, 0)

    c.title.text = c.name || NAME; c.title.sub = 'BASALT'; c.title.style = 'siege'; c.title.color = '#f2b81c'
    c.title.k = eOut3(win(t, 0.12, 0.3)); c.title.a = 1 - win(t, 1.3, 1.5)
    comms(c, basalt.lines(c))

    // ---- fixed marks for this run ----
    const fists = c.v('fists'); if (t === c.dt || fists.lengthSq() === 0) fists.copy(H).addScaledVector(F, 3.6 * k)
    const colAt = (i: number, out: THREE.Vector3): THREE.Vector3 => {
      if (i === 5) return out.copy(Tg)
      out.lerpVectors(fists, Tg, ALONG[i]!); return out.addScaledVector(S, ZIG[i]! * k)
    }
    const lift = liftK(t) * k
    const stepTop = colAt(STEP, c.v('step')).setY(H.y + HK[STEP] * k)
    const topK = Math.max(5, ((T.y - H.y) / k) * 1.35)
    const apex = c.v('apex'); apex.copy(Tg).addScaledVector(F, -6.6 * k); apex.y = H.y + (liftK(APEX) + topK + 8) * k
    const contact = c.v('contact'); contact.copy(Tg).addScaledVector(F, -6.6 * k); contact.y = H.y + lift + (topK + 2.0) * k
    const ground = c.v('ground'); ground.copy(Tg).addScaledVector(F, -6.5 * k); ground.y = H.y
    const tTop = c.v('tTop'); tTop.copy(Tg); tTop.y = H.y + lift + topK * k

    // ---- the columns ----
    const st = stones(c)
    for (let i = 0; i < ERUPT.length; i++) {
      const e = ERUPT[i]!
      const grow = t < e ? 0 : eOut3(win(t, e, e + (i === 5 ? 0.17 : 0.15))) * (1 + 0.06 * Math.sin(Math.min(1, (t - e) / 0.3) * Math.PI))
      // the column under the target is driven back into the ground by the slam; the others crumble from the crater back
      const fall = i === 5 ? (t < HIT ? 0 : 1) : win(t, CRATER + 0.12 + 0.13 * (4 - i), CRATER + 0.85 + 0.13 * (4 - i))
      colAt(i, P)
      for (let j = 0; j < PIECES; j++) {
        const s = st[i * PIECES + j]!
        if (grow <= 0 || fall >= 1 || t >= END - 0.02) { s.m.visible = false; continue }
        const hs = j === 0 ? 1 : j === 1 ? 0.74 : 0.56, rs = j === 0 ? 1 : j === 1 ? 0.66 : 0.58
        const h = HK[i]! * k * hs, r = RK[i]! * k * rs
        const a = hash(i * 7 + j) * 6.283, d = j === 0 ? 0 : RK[i]! * k * (1.25 + 0.2 * hash(i * 11 + j))
        s.m.visible = true
        s.m.position.copy(P).addScaledVector(S, Math.cos(a) * d).addScaledVector(F, Math.sin(a) * d)
        s.m.position.y = H.y - 0.3 - h * 0.4 * eIn(fall)
        s.m.scale.set(r * (1 - 0.3 * fall), Math.max(0.01, h * grow * (1 - eIn(fall))), r * (1 - 0.3 * fall))
        s.m.rotation.set((hash(i * 13 + j) - 0.5) * 0.14 + fall * 0.3 * (hash(j + i) - 0.5), a, (hash(i * 17 + j) - 0.5) * 0.14 + fall * 0.35 * (hash(j * 3 + i) - 0.5))
        s.mat.emissiveIntensity = 0.5 * kick(t, e, 0.6) * (j === 0 ? 1 : 0.6) + 0.15 * kick(t, CRATER, 0.5)
      }
      // molten seams glow at the foot of each standing column
      if (grow > 0 && fall < 0.5 && R.next() < 0.35) {
        const a = R.next() * 6.283
        W.copy(P).addScaledVector(S, Math.cos(a) * RK[i]! * k * 1.2).addScaledVector(F, Math.sin(a) * RK[i]! * k * 1.2).setY(H.y + 0.4)
        c.fx.glow(W, 2.2 + 0.3 * i, 1.9, 0.7, 0.18, Math.max(0.004, 0.3 * c.look.world), 0.8)
      }
      // eruption: the stone punches up through the ground
      c.once(`erupt${i}`, e, () => {
        const big = i === 5
        dust(c, P, (big ? 26 : 9 + 2 * i) * 1, big ? 1.6 : 0.8 + 0.1 * i)
        grit(c, P, big ? 40 : 14 + 3 * i, big ? 9 : 5, big ? 26 : 14 + 2 * i, big ? 1.2 : 0.8)
        c.fx.sparks(P.clone().setY(H.y + 0.6), big ? 36 : 14, 1.8, 0.8, 0.25, big ? 14 : 9, 0.6, 0.2)
        c.fx.glow(P.clone().setY(H.y + 1), big ? 12 : 5 + i, 1.9, 0.8, 0.25, 0.3, 1)
        c.fx.ring(P.clone().setY(H.y + 0.2), 0xffa040, RK[i]! * k, (big ? 30 : 8 + 2 * i), 0.6, 0.9)
        c.fx.scorch(P, RK[i]! * k * 2.2)
        c.fx.shake = Math.max(c.fx.shake, big ? 1.1 : 0.32 + 0.08 * i)
        if (big) { c.fx.flash = Math.max(c.fx.flash, 0.14); c.fx.chroma = 0.8; c.fx.debrisSpray(P.clone().setY(H.y + 1), 30, 1.2); c.sound('launch.whoosh') }
        c.sound('launch.land')
      })
    }

    // ---- the body ----
    p.copy(H)
    if (t < THROW) {
      let dy = 0, pitch = 0
      for (const [i, b] of BLOWS.entries()) { const [y, pt] = blowPose(t, b, 0.8 + 0.22 * i, i === 2 && t < 4.4); dy += y; pitch += pt }
      // after the third blow it stays down with its fists in the fault, then stands for the climb
      if (t > 4.4) { const r = eIO(win(t, 4.4, 4.85)); dy = -1.3 * 1.24 * (1 - r) - 0.9 * eIO(win(t, 4.7, 4.85)); pitch = -0.55 * 1.24 * (1 - r) + 0.1 * r }
      p.y += dy * k * 0.8; c.pose.pitch = pitch
      for (const [i, b] of BLOWS.entries()) c.once(`clip-blow${i}`, b - 0.34, () => c.play('melee'))
      if (t > ERUPT[0] && t < THROW) p.x += Math.sin(t * 80) * 0.04 * k
    } else if (t < CLIMB + 0.02) {
      // crouched to spring
      p.y -= 0.9 * k * (1 - eIn(win(t, CLIMB - 0.05, CLIMB + 0.02))); c.pose.pitch = 0.1
    } else if (t < 5.42) {
      // bound onto the fourth column
      arc(p, H, stepTop, eIO(win(t, CLIMB + 0.02, 5.42)), 3.5 * k); c.pose.pitch = -0.18
    } else if (t < 5.5) {
      p.copy(stepTop); p.y -= 0.8 * k * Math.sin(Math.PI * win(t, 5.42, 5.5)); c.pose.pitch = -0.12
    } else if (t < APEX) {
      // the leap after the target
      arc(p, stepTop, apex, eOut(win(t, 5.5, APEX)), 2.5 * k); c.pose.pitch = lerp(-0.15, 0.3, eIO(win(t, 5.6, APEX)))
    } else if (t < DROP) {
      p.copy(apex); p.y += 0.6 * k * eOut(win(t, APEX, DROP))
      c.pose.pitch = lerp(0.3, -1.35, eIO(win(t, APEX + 0.02, DROP)))
    } else if (t < HIT) {
      p.lerpVectors(apex, contact, dropK(t)); c.pose.pitch = -1.35
    } else if (t < CRATER) {
      // follows the target down into the ground
      p.lerpVectors(contact, ground, eIn(win(t, HIT, CRATER))); c.pose.pitch = lerp(-1.35, -0.6, eIn(win(t, HIT, CRATER)))
    } else if (t < HOME) {
      const stand = eIO(win(t, CRATER + 0.6, HOME - 0.1))
      p.copy(ground); p.y -= 1.1 * k * (1 - stand); c.pose.pitch = lerp(-0.6, 0, stand)
    } else {
      // one heavy leap home
      const kk = win(t, HOME + 0.05, END - 0.2)
      arc(p, ground, H, eIO(kk), 5 * k); c.pose.pitch = -0.15 * Math.sin(Math.PI * kk)
      if (t > END - 0.2) p.y -= 0.6 * k * Math.sin(Math.PI * win(t, END - 0.2, END))
    }
    c.once('clip-jump', CLIMB - 0.12, () => c.play('jump'))
    c.once('clip-hammer', DROP - 0.06, () => c.play('melee'))
    c.once('clip-home', HOME - 0.05, () => c.play('jump'))

    // ---- shots ----
    if (t < 0.6) {
      // 1 OPENING: low on the front flank, looking up at it; the fists knock together under the title (framed on the
      // air over its head, so the head stays below the title card)
      at(c.cam.pos, c, H, 14, 11, 0.6); at(c.cam.target, c, H, 0.5, 0, 6.3)
      c.cam.fov = lerp(46, 42, eIO(win(t, 0, 0.6))); c.cam.roll = -0.06
      c.once('knuckles', 0.22, () => {
        c.node('hand_L', P); c.node('hand_R', Q); P.lerp(Q, 0.5)
        c.fx.sparks(P, 26, 1.8, 0.9, 0.3, 10, 0.5, 0.2); c.fx.glow(P, 5, 1.8, 0.9, 0.3, 0.2, 1)
        c.fx.shake = Math.max(c.fx.shake, 0.25); c.sound('weapon.shield')
      })
      motes(c, P.copy(H).setY(H.y + 0.6), 1, 7, 0.9, 0.8, 0.6, { vy: 1.4, life: 1.2, size: 0.35 })
    } else if (t < BLOW2) {
      // 2 THE FIRST BLOW: side-on at chest height
      const kk = win(t, 0.6, BLOW2)
      // (back far enough, and aimed high enough, that the wind-up keeps its head under the hazard band of the title)
      at(c.cam.pos, c, H, 6, 22 - 2 * kk, 3.6); at(c.cam.target, c, H, 2.6, 0, 6.4)
      c.cam.fov = 40; c.cam.roll = 0.03
    } else if (t < BLOW3) {
      // 3 THE SECOND BLOW: low in front, looking back at it over the cracked ground
      const kk = win(t, BLOW2, BLOW3)
      at(c.cam.pos, c, H, 14 - kk, 5, 0.9); at(c.cam.target, c, H, 2.2, 0, 3.4)
      c.cam.fov = lerp(40, 36, kk); c.cam.roll = 0.05
      c.look.tint = [1.05, 0.99, 0.92]
    } else if (t < FAULT) {
      // 4 THE THIRD BLOW: high behind it, the whole range below; the fault runs out from the fists to the target
      const kk = win(t, BLOW3, FAULT)
      at(c.cam.pos, c, H, -10, 8, lerp(11, 13, kk)); c.cam.target.lerpVectors(H, Tg, lerp(0.3, 0.55, eIO(kk))); c.cam.target.y = H.y + 1.5 * k
      c.cam.fov = 46; c.cam.roll = -0.04
      c.look.tint = [1.08, 0.98, 0.88]; c.look.lines = 0.3 * kick(t, BLOWS[2], 0.5)
    } else if (t < THROW) {
      // 5 THE FAULT: low behind its shoulder, looking down the line; the columns climb one after another
      const kk = win(t, FAULT, THROW)
      at(c.cam.pos, c, H, lerp(-7, -1, eIO(kk)), lerp(10, 12, kk), lerp(3.2, 4.6, kk))
      c.cam.target.lerpVectors(H, Tg, lerp(0.5, 0.75, eIO(kk))); c.cam.target.y = H.y + lerp(3.5, 5, kk) * k
      c.cam.fov = lerp(44, 40, kk); c.cam.roll = 0.04
      c.look.tint = [1.08, 0.98, 0.88]
      // the ground under the target starts to glow and lift
      c.once('ring-crack', 4.45, () => { for (let j = 0; j < 6; j++) { const a = (j / 6) * 6.283; crack(c, Tg, Q.copy(Tg).addScaledVector(S, Math.cos(a) * 5 * k).addScaledVector(F, Math.sin(a) * 5 * k), 4, 0.6 * k, 0.5, 1.4, 50 + j) } c.sound('strike.segment') })
      if (t > 4.45) { c.fx.glow(P.copy(Tg).setY(H.y + 0.6), 6 + 6 * win(t, 4.45, THROW), 1.9, 0.75, 0.2, 0.08, 0.9); c.fx.shake = Math.max(c.fx.shake, 0.15 + 0.35 * win(t, 4.45, THROW)); if (R.next() < 0.5) grit(c, P.copy(Tg).addScaledVector(S, R.sym(4 * k)), 2, 2, 7, 0.6) }
    } else if (t < CLIMB) {
      // 6 THE THROW: on the ground at the target's flank, looking up as the last column throws it
      at(c.cam.pos, c, Tg, -5, 22, 1.0); c.cam.target.copy(Tg).setY(H.y + lift + 4 * k)
      c.cam.fov = 50; c.cam.roll = -0.06
      c.look.tint = [1.08, 0.98, 0.88]; c.look.lines = 0.5
      c.once('clip-thrown', THROW + 0.02, () => c.playTarget('hit'))
    } else if (t < APEX) {
      // 7 THE CLIMB: a chase from behind its flank, a little above it: Basalt large in the foreground bounding up the
      // stone staircase, the columns and the target thrown above them filling the frame ahead of it
      const kk = win(t, CLIMB, APEX)
      // (framed on the pair: centred between them, side-on enough that they never line up, and pulled back just far
      // enough that both stay whole in frame as Basalt climbs past the target's height)
      const tc = W.copy(Tg).setY(T.y + lift)
      bodyMid(c, Q)
      const sepY = Math.abs(Q.y - tc.y), sepH = Math.abs(V.copy(tc).sub(Q).dot(F)), half = Math.tan((23 * Math.PI) / 180)
      const d = Math.max(15 * k, (sepY / 2 + 7.5 * k) / half, (sepH / 2 + 7.5 * k) / (half * 1.7))
      // (a little nearer Basalt than the middle, so on the ground it sits above the shout box at the lower left)
      Q.lerp(tc, lerp(0.38, 0.46, kk))
      c.cam.pos.copy(Q).addScaledVector(S, d).addScaledVector(F, -0.12 * d); c.cam.pos.y = Q.y + 1.5 * k
      c.cam.target.copy(Q)
      c.cam.fov = 46; c.cam.roll = 0.03
      c.look.lines = 0.3
      c.once('spring', CLIMB + 0.02, () => { dust(c, H, 14, 1.0); c.sound('launch.whoosh'); c.fx.shake = Math.max(c.fx.shake, 0.5) })
      c.once('step', 5.42, () => { dust(c, stepTop, 8, 0.7); grit(c, stepTop, 18, 5, 10, 0.7); c.fx.sparks(stepTop, 16, 1.7, 0.8, 0.3, 8, 0.5, 0.18); c.fx.shake = Math.max(c.fx.shake, 0.5); c.sound('launch.land') })
      c.once('leap', 5.5, () => { c.fx.ring(stepTop.clone(), 0xffc070, 1, 9 * k, 0.4, 0.8); c.sound('launch.whoosh') })
      if (t > 5.5) for (const n of c.src.model.nozzles) { n.getWorldPosition(W); c.fx.glow(W, 3.4, 1.9, 0.8, 0.25, 0.08, 0.9) }
      if (t > CLIMB && R.next() < 0.6) grit(c, P.copy(p).setY(p.y + 0.5), 2, 1.5, 2, 0.6)
    } else if (t < SLOW) {
      // 8 THE APEX: above and behind it, looking down past it at the target and the ground far below; far enough
      // back that the whole body turns over inside the frame
      bodyMid(c, Q)
      at(c.cam.pos, c, apex, -11, 12, 8); c.cam.target.copy(Q).lerp(tTop, 0.42)
      c.cam.fov = 50; c.cam.roll = 0.08
      c.look.world = 0.45; c.look.tint = [1.1, 0.98, 0.86]
      c.node('hand_R', W); c.fx.glow(W, 3.5 + 3 * win(t, APEX, SLOW), 2.0, 0.9, 0.3, 0.06, 1)
      c.once('fist-glint', APEX + 0.1, () => { c.node('hand_R', Q); glint(c, Q, 3, 1.9, 1.3, 0.6, 0.4); c.fx.flash = Math.max(c.fx.flash, 0.06); c.sound('strike.segment') })
      if (t > DROP) ribbon(c, prev.clone().setY(prev.y + 4 * k), P.copy(p).setY(p.y + 4 * k), 1.2, 1.0, 0.6, 0.25, 0.12, false)
    } else if (t < HIT) {
      // 9 THE LAST METRE: side-on at their height, a slow orbit; the fist all but stops above the target
      const kk = win(t, SLOW, SNAP)
      c.node('hand_R', W)
      const mid = Q.copy(W).lerp(tTop, 0.5)
      orbit(c.cam.pos, c, mid, lerp(-0.38, 0.12, eIO(kk)), 25, 1.2); c.cam.target.copy(mid)
      c.cam.fov = t < SNAP ? lerp(42, 35, kk) : lerp(35, 29, win(t, SNAP, HIT)); c.cam.roll = lerp(0.07, -0.04, kk)
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.48; c.look.tint = [1.14, 0.96, 0.84]
      const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.3, 0.2) + 0.9 * kick(t, SLOW + 0.58, 0.18)
      c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.3 + 0.12 * beat
      c.once('slow', SLOW, () => c.sound('strike.windup'))
      if (c.braced) c.once('guard', SLOW + 0.2, () => c.playTarget('guard'))
      c.fx.glow(W, 5, 2.0, 0.95, 0.35, Math.max(0.004, 0.07 * c.look.world), 1)
      for (const a of [SLOW + 0.15, SLOW + 0.42]) c.once(`ripple${a}`, a, () => c.fx.ring(P.copy(W).setY(W.y - 1.2 * k), 0xffd8a0, 7 * k, 0.6, 0.6, 0.6))
      c.once('last-glint', SNAP - 0.1, () => { glint(c, W, 4, 2.0, 1.5, 0.8, 0.3); c.fx.flash = Math.max(c.fx.flash, 0.05) })
      if (t >= SNAP) c.look.lines = 1
    } else if (t < AFTER) {
      // 10 THE SLAM: wide and low; the target is driven into the ground, the crater opens and the columns crumble
      const kk = win(t, HIT, AFTER)
      at(c.cam.pos, c, Tg, lerp(-13, -16, eOut(kk)), lerp(28, 36, eOut(kk)), lerp(5, 6.5, kk)); c.cam.target.copy(Tg).setY(H.y + (lift * 0.45) / 1 + 4 * k)
      c.cam.target.addScaledVector(F, -4 * k)
      c.cam.fov = 42; c.cam.roll = 0.03
      c.look.world = t < HIT + 0.07 ? 0.02 : t < HIT + 0.55 ? 0.35 : 1
      c.look.invert = t < HIT + 0.06 ? 1 : 0
      c.look.tint = [1.1, 0.97, 0.86]
    } else if (t < HOME) {
      // 11 AFTERMATH: low on its flank, Basalt rising in the foreground, the crater and the target beyond
      const kk = win(t, AFTER, HOME)
      at(c.cam.pos, c, ground, -12, 19, 3.2); at(c.cam.target, c, ground, 4, 0, 3.6)
      c.cam.fov = lerp(40, 35, eIO(kk)); c.cam.roll = -0.03
      c.look.tint = [1.05, 0.98, 0.92]
      motes(c, P.copy(Tg).setY(H.y + 2), 1, 10, 1.6, 0.7, 0.2, { vy: 3, life: 1.6, size: 0.3, drift: 2 })
    } else {
      // 12 HOME: one heavy leap back to its spot
      const kk = win(t, HOME, END)
      at(c.cam.pos, c, H, 2, 26, 5.5); c.cam.target.copy(ground).lerp(H, eIO(kk)).setY(H.y + 4 * k)
      c.cam.fov = 44; c.cam.roll = 0
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
      c.once('home-land', END - 0.2, () => { dust(c, H, 12, 0.8); c.fx.shake = Math.max(c.fx.shake, 0.4); c.sound('launch.land') })
    }

    // ---- the three blows ----
    for (const [i, b] of BLOWS.entries()) {
      c.once(`blow${i}`, b, () => {
        c.node('hand_L', P); c.node('hand_R', Q); P.lerp(Q, 0.5).setY(H.y)
        // the fists land a little in front whatever the clip does
        P.lerp(fists, 0.5)
        dust(c, P, 9 + 8 * i, 0.8 + 0.45 * i)
        grit(c, P, 12 + 12 * i, 4 + 2 * i, 10 + 4 * i, 0.7 + 0.15 * i)
        c.fx.ring(P.clone().setY(H.y + 0.2), 0xffa040, 1, 12 + 12 * i, 0.5, 0.9)
        c.fx.sparks(P.clone().setY(H.y + 0.8), 16 + 12 * i, 1.8, 0.85, 0.3, 9 + 3 * i, 0.5, 0.2)
        c.fx.glow(P.clone().setY(H.y + 1), 5 + 3 * i, 1.9, 0.8, 0.25, 0.25, 1)
        c.fx.scorch(P, 3 + 2 * i)
        for (let j = 0; j < 3 + 2 * i; j++) {
          const a = hash(i * 19 + j) * 6.283
          crack(c, P, Q.copy(P).addScaledVector(S, Math.cos(a) * (3 + 2.2 * i) * k).addScaledVector(F, Math.sin(a) * (3 + 2.2 * i) * k), 3 + i, 0.5 * k, 0.32 + 0.1 * i, 1.6 + 0.6 * i, i * 10 + j)
        }
        if (i === 2) c.fx.debrisSpray(P.clone().setY(H.y + 0.8), 24, 1.0)
        c.fx.flash = Math.max(c.fx.flash, 0.04 + 0.05 * i); c.fx.shake = Math.max(c.fx.shake, 0.4 + 0.35 * i)
        if (i === 2) c.fx.chroma = 0.7
        c.sound('strike.segment'); c.sound(i === 2 ? 'weapon.howitzer' : 'launch.land')
      })
    }
    // heat gathers in the fists between blows
    if (t > 0.6 && t < BLOWS[2]) {
      c.node('hand_R', W)
      const heat = win(t, 0.6, BLOWS[2])
      c.fx.glow(W, 1.5 + 3 * heat, 1.9, 0.8 + 0.3 * heat, 0.25, 0.07, 0.9)
      converge(c, W, 1 + Math.round(2 * heat), 4 - 1.5 * heat, 1.7, 0.8, 0.25, 0.3, 0.3)
    }
    // the fault: a crack races from the fists to the target, then glows until the slam
    c.once('fault', BLOWS[2] + 0.04, () => { crack(c, fists, Tg, 16, 0.9 * k, 0.9, HIT + 0.6 - (BLOWS[2] + 0.04), 99); crack(c, fists, Tg, 12, 1.4 * k, 0.4, HIT + 0.3 - (BLOWS[2] + 0.04), 77) })
    if (t > BLOWS[2] && t < FAULT + 0.2) {
      const fk = eIO(win(t, BLOWS[2] + 0.02, FAULT + 0.2))
      P.lerpVectors(fists, Tg, fk).setY(H.y + 0.8)
      c.fx.glow(P, 6, 2.0, 0.9, 0.3, 0.08, 1); c.fx.sparks(P, 3, 1.8, 0.8, 0.25, 6, 0.4, 0.18)
      if (R.next() < 0.6) grit(c, P, 2, 2, 8, 0.6)
    }
    if (t > FAULT && t < HIT && R.next() < 0.5) { P.lerpVectors(fists, Tg, R.next()).setY(H.y + 0.4); c.fx.glow(P, 2.5, 1.8, 0.7, 0.2, Math.max(0.004, 0.25 * c.look.world), 0.7) }

    // ---- the hit, and the slam into the ground ----
    c.once('hit', HIT, () => {
      c.land(apex)
      const s = c.power
      c.node('hand_R', W)
      c.fx.explosion(W, 2.2 * s, 1.1)
      c.fx.ring(W.clone(), 0xffffff, 1, 22 * s, 0.5, 1)
      c.fx.ring(W.clone(), 0xffc070, 1, 14 * s, 0.7, 0.9)
      c.fx.sparks(W, 50, 1.9, 1.0, 0.4, 18, 0.7, 0.24)
      grit(c, W, 30, 10, 12, 1.0)
      c.fx.flash = Math.max(c.fx.flash, 0.35); c.fx.shake = Math.max(c.fx.shake, 1.2 * s); c.fx.chroma = 1
      // the last column shatters as the target is driven through it
      grit(c, P.copy(Tg).setY(H.y + HK[5] * k * 0.5), 50, 10, 16, 1.3)
      c.playTarget(c.braced ? 'guard' : 'hit')
      c.sound('weapon.howitzer')
    })
    c.once('crater', CRATER, () => {
      const s = c.power
      c.fx.explosion(P.copy(Tg).setY(H.y + 1.5), 3.4 * s, 1.1)
      dust(c, Tg, 46 * s, 2.0)
      c.fx.ring(P.copy(Tg).setY(H.y + 0.3), 0xffffff, 2, 44 * s, 0.6, 1)
      c.fx.after(0.1, () => c.fx.ring(P.copy(Tg).setY(H.y + 0.3), 0xffa040, 2, 36 * s, 0.8, 1))
      c.fx.after(0.22, () => c.fx.ring(P.copy(Tg).setY(H.y + 0.3), 0xffd8a0, 1, 26 * s, 0.8, 0.8))
      c.fx.scorch(Tg, 15 * Math.min(1.3, s)); c.fx.debrisSpray(P.copy(Tg).setY(H.y + 1), 50, 1.5)
      grit(c, Tg, 70, 14, 22, 1.4)
      for (let j = 0; j < 9; j++) {
        const a = (j / 9) * 6.283 + hash(j) * 0.5
        crack(c, Tg, Q.copy(Tg).addScaledVector(S, Math.cos(a) * 11 * k * s).addScaledVector(F, Math.sin(a) * 11 * k * s), 6, 0.9 * k, 0.8, 2.4, 200 + j)
      }
      c.fx.flash = Math.max(c.fx.flash, 0.3); c.fx.shake = Math.max(c.fx.shake, 1.6 * s); c.fx.chroma = 1
      c.sound('launch.land')
      if (c.timing === 'perfect' || c.kill) c.fx.after(0.12, () => { c.fx.explosion(P.copy(Tg).setY(H.y + 3), 2.4 * s); c.fx.shake = Math.max(c.fx.shake, 0.9) })
    })
    // the columns crumble, back from the crater towards Basalt
    for (let i = 4; i >= 0; i--) c.once(`crumble${i}`, CRATER + 0.12 + 0.13 * (4 - i), () => { colAt(i, P); grit(c, P.setY(H.y + HK[i]! * k * 0.6), 22, 5, 6, 0.9); dust(c, P.setY(H.y), 10, 0.8) })
    if (t > CRATER && t < AFTER + 0.4) {
      // dust and embers rolling out of the crater
      const kk = win(t, CRATER, AFTER + 0.4)
      if (c.fx.q.smoke && R.next() < 0.7) { const a = R.next() * 6.283; c.fx.smoke.emit({ x: Tg.x + Math.cos(a) * 3, y: H.y + 1, z: Tg.z + Math.sin(a) * 3, vx: Math.cos(a) * R.range(6, 12), vy: R.range(1, 4), vz: Math.sin(a) * R.range(6, 12), life: 2.2, size0: 4, size1: 11, r0: 0.4, g0: 0.36, b0: 0.3, a0: 0.45 * (1 - kk), drag: 1.6, spin: R.sym(1) }) }
      motes(c, P.copy(Tg).setY(H.y + 3), 1, 6, 1.7, 0.7, 0.2, { vy: 7, life: 1.4, size: 0.3, drift: 4, gravity: 3 })
    }
    c.badge.k = win(t, HIT + 0.08, HIT + 0.2) * (1 - win(t, AFTER - 0.15, AFTER))
    // the target: up on the column, through the air, then driven into the ground (and a shove when it lands)
    c.push.set(0, lift, 0)
    if (t >= CRATER) c.push.addScaledVector(F, 1.4 * c.power * (1 - kick(t, CRATER, 0.4)) * (1 - win(t, CRATER + 0.6, CRATER + 1.0)))
  },
}
