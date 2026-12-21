// ZEPHYR, "Halo Cage" (Concord marksman: rifle in the right hand, a ring of drone pods behind the shoulders; it
// shields the line the way a coat shields a shoulder). Direction (docs/signatures/zephyr.md): the drone halo. The pods
// come off two at a time in three stages and orbit it as a halo; they fly out in formation, surround the target and
// link into a cage of light; each fires inward in turn, a star of beams closing on the target, and Zephyr's own shot
// is the last, down the axis through the cage. Slow motion as it reaches the cage; the cage implodes on the hit, the
// target is blown back, and the drones fly home to their ring.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, eIn, eIO, eOut, eOut3, kick, lerp, motes, orbit, win } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), V = new THREE.Vector3(), W = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)
const hA = new THREE.Vector3(), hB = new THREE.Vector3(), hU = new THREE.Vector3(), hV = new THREE.Vector3(), hW = new THREE.Vector3(), hC = new THREE.Vector3()
const NAME = 'Soft Gale'

// the beats (seconds)
const STAGE = [0.9, 1.7, 2.5] as const, FORM = 3.3, CAGE = 4.3, STAR = 5.45, FIRE = 6.15, SLOW = 6.3, SNAP = 7.0, HIT = 7.1
const HOMEWARD = 7.9, DOCK = 8.85, END = 9.7
const N = 6
/** which stage frees each drone (two at a time) */
const FREE = [0, 1, 2, 0, 1, 2] as const

function verdict(o: CommContext): string {
  if (o.kill) return 'Line holds. Clear.'
  if (o.braced) return 'They held. Fine.'
  if (o.timing === 'perfect') return 'Not a gap in it.'
  if (o.timing === 'good') return 'Ring held. Good.'
  return 'Ring was loose.'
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
function circle(c: SigCtx, p: THREE.Vector3, n: THREE.Vector3, rad: number, w: number, r: number, g: number, b: number, a: number, segs = 20): void {
  if (a <= 0.01) return
  cC.copy(p)
  const e1 = cE.crossVectors(n, Math.abs(n.y) > 0.9 ? c.dir : UP).normalize(), e2 = cF.crossVectors(n, e1).normalize()
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * 6.2832, a1 = ((i + 1) / segs) * 6.2832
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
const AIM = 0.35
function aim(c: SigCtx, hold: boolean): void {
  const s = c.v('aimT')
  if (!hold) { s.y = 0; return }
  if (s.y === 0) { c.play('shoot'); s.set(0, 1, 0) }
  const want = Math.min(AIM - s.x, c.dt)
  s.x += want
  c.src.model.update?.(want - c.dt * c.look.world)
}

// ---- the drones: where each one is at time t (pure, so trails can look a moment back) ----
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _l = new THREE.Vector3()
/** the pods on the back: a ring behind the shoulders, across the machine's facing */
function podAt(c: SigCtx, i: number, out: THREE.Vector3): THREE.Vector3 {
  const th = (i / N) * 6.2832 + 0.52
  _l.crossVectors(c.dir, UP).normalize()
  return out.copy(c.v('chest0')).addScaledVector(c.dir, -1.4 * c.k).addScaledVector(UP, 1.1 * c.k).addScaledVector(_l, Math.cos(th) * 2.6 * c.k).addScaledVector(UP, Math.sin(th) * 2.6 * c.k)
}
/** the halo: a ring over the machine, turning faster as more drones join it */
function haloAt(c: SigCtx, i: number, t: number, out: THREE.Vector3): THREE.Vector3 {
  const spin = 1.4 * t + 1.6 * eIO(win(t, STAGE[2], FORM)) * (t - STAGE[2])
  const th = (i / N) * 6.2832 + spin
  return out.copy(c.home).addScaledVector(c.side, Math.cos(th) * 6 * c.k).addScaledVector(c.dir, Math.sin(th) * 6 * c.k).setY(c.home.y + 9.5 * c.k + Math.sin(t * 3 + i) * 0.3 * c.k)
}
/** the cage: a hexagon round the target, across the line of fire, turning slowly */
function cageAt(c: SigCtx, i: number, t: number, out: THREE.Vector3, rad = 9.5): THREE.Vector3 {
  _l.crossVectors(c.dir, UP).normalize()
  const th = (i / N) * 6.2832 + 0.3 * (t - CAGE) + 0.26
  return out.copy(c.hit).addScaledVector(_l, Math.cos(th) * rad * c.k).addScaledVector(UP, Math.sin(th) * rad * c.k)
}
function droneAt(c: SigCtx, i: number, t: number, out: THREE.Vector3): THREE.Vector3 {
  const free = STAGE[FREE[i]!]! + (i >= 3 ? 0.12 : 0)
  if (t < free) return podAt(c, i, out)
  if (t < free + 0.45) {
    // off the pod, out and up to its place in the halo
    const k = eOut3(win(t, free, free + 0.45))
    podAt(c, i, _a); haloAt(c, i, t, _b)
    _c.copy(_a).lerp(_b, 0.5).addScaledVector(c.dir, -3 * c.k).setY(Math.max(_a.y, _b.y) + 1.5 * c.k)
    return bez(_a, _c, _b, k, out)
  }
  if (t < FORM) return haloAt(c, i, t, out)
  const fly = FORM + 0.05 * i, arrive = CAGE - 0.25 + 0.05 * i
  if (t < arrive) {
    // the formation flight: up off the halo, over the field, down round the target
    const k = eIO(win(t, fly, arrive))
    haloAt(c, i, Math.min(t, fly), _a); cageAt(c, i, arrive, _b)
    _c.copy(_a).lerp(_b, 0.5).setY(Math.max(_a.y, _b.y) + 12 * c.k)
    return bez(_a, _c, _b, k, out)
  }
  if (t < HIT) return cageAt(c, i, t, out)
  if (t < HIT + 0.22) { cageAt(c, i, HIT, _a); return out.copy(_a).lerp(c.hit, eIn(win(t, HIT, HIT + 0.22)) * 0.85) }
  if (t < HOMEWARD) {
    // thrown back out by the blast, tumbling, then they gather
    cageAt(c, i, HIT, _a); _a.lerp(c.hit, 0.85)
    const k = eOut(win(t, HIT + 0.22, HOMEWARD))
    cageAt(c, i, HIT, _b, 14).setY(_b.y + 4 * c.k)
    return out.copy(_a).lerp(_b, k)
  }
  if (t < DOCK + 0.1 * i / N) {
    const k = eIO(win(t, HOMEWARD + 0.04 * i, DOCK + 0.1 * i / N))
    cageAt(c, i, HIT, _a, 14).setY(_a.y + 4 * c.k); podAt(c, i, _b)
    _c.copy(_a).lerp(_b, 0.5).setY(Math.max(_a.y, _b.y) + 10 * c.k)
    return bez(_a, _c, _b, k, out)
  }
  return podAt(c, i, out)
}
function bez(a: THREE.Vector3, m: THREE.Vector3, b: THREE.Vector3, k: number, out: THREE.Vector3): THREE.Vector3 {
  const u = 1 - k
  return out.set(a.x * u * u + 2 * m.x * u * k + b.x * k * k, a.y * u * u + 2 * m.y * u * k + b.y * k * k, a.z * u * u + 2 * m.z * u * k + b.z * k * k)
}
/** one drone: a turning cross of light, a glow and its exhaust trail */
function drawDrone(c: SigCtx, i: number, t: number, a: number): void {
  const p = droneAt(c, i, t, P)
  const k = c.k, sp = t * 7 + i
  for (const [x, y, z] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const) {
    hA.set(x * Math.cos(sp) - z * Math.sin(sp), y, x * Math.sin(sp) + z * Math.cos(sp)).multiplyScalar(0.75 * k)
    hB.copy(p).add(hA); hC.copy(p).sub(hA)
    seg(c, hC, hB, 0.22 * k, 0.6, 1.1, 1.7, a)
  }
  dot(c, p, 2.4 * k, 0.6, 1.1, 1.8, 0.8 * a); dot(c, p, 0.9 * k, 2, 2.2, 2.4, a)
  // the trail: where it was a moment ago
  droneAt(c, i, t - 0.08 * Math.max(0.05, c.look.world), Q)
  if (Q.distanceToSquared(p) > 0.04 * k * k) seg(c, Q, p, 0.35 * k, 0.5, 0.95, 1.6, 0.7 * a, 0.12 * k)
}

export const zephyr: SignatureDef = {
  chassis: 'zephyr',
  label: 'Halo Cage',
  duration: END,
  hitAt: HIT,
  lines: o => [
    { at: 0.3, text: 'Halo out. Easy now.', side: 'l', pos: 'bottom' },
    { at: 2.4, text: "Ring's up. Close it.", side: 'r', pos: 'top' },
    { at: 5.05, text: `${o.name || NAME}!`, side: 'r', pos: 'bottom', shout: true },
    { at: HIT + 0.5, text: verdict(o), side: 'l', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir, S = c.side, k = c.k
    const Tg = c.v('Tg'); Tg.set(T.x, H.y, T.z)
    const p = c.pose.pos
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.dim = 0.22; c.look.desat = 0; c.look.tint = [0.97, 1.0, 1.04]; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0
    // the world speed is set first: everything drawn this frame takes its life from it
    c.look.world = t >= SLOW && t < SNAP ? 0.05 : t >= HIT && t < HIT + 0.07 ? 0.02 : t >= HIT && t < HIT + 0.55 ? 0.35 : 1
    c.push.set(0, 0, 0)
    p.copy(H)
    if (t > FIRE) p.addScaledVector(F, -0.8 * k * kick(t, FIRE, 0.3))
    // the pods hang off the chest as it was at the start (the ring is rigid with the torso)
    if (t <= c.dt + 1e-6 || c.v('chest0').lengthSq() === 0) c.node('chest', c.v('chest0'))
    const M = c.src.muzzleWorld(c.v('M'))

    c.title.text = c.name || NAME; c.title.sub = 'ZEPHYR'; c.title.style = 'sky'; c.title.color = '#8fe6ff'
    c.title.k = eOut3(win(t, 0.12, 0.34)); c.title.a = 1 - win(t, 1.45, 1.65)
    comms(c, zephyr.lines(c))

    // ---- the drones, every frame: docked ones are drawn faintly (the pods' lights), free ones in full ----
    const docked = (i: number): boolean => t < STAGE[FREE[i]!]! + (i >= 3 ? 0.12 : 0) || t >= DOCK + 0.1 * i / N
    for (let i = 0; i < N; i++) {
      if (docked(i)) { if (t > STAGE[0] - 0.5 && t < END - 0.2) dot(c, podAt(c, i, P), 1.2 * k, 0.5, 1.0, 1.6, 0.5 * win(t, STAGE[0] - 0.5, STAGE[0])) }
      else drawDrone(c, i, t, 1)
    }
    // the halo's own ring of light while they orbit, and the lines that join them at the third stage
    if (t > STAGE[0] && t < FORM + 0.2) {
      const a = (0.35 + 0.35 * eOut(win(t, STAGE[2], STAGE[2] + 0.3))) * (1 - win(t, FORM, FORM + 0.2))
      circle(c, hC.copy(H).setY(H.y + 9.5 * k), UP, 6 * k, 0.12 * k, 0.5, 1.0, 1.6, a, 28)
      const link = eOut(win(t, STAGE[2] + 0.1, STAGE[2] + 0.4)) * (1 - win(t, FORM, FORM + 0.15))
      if (link > 0) for (let i = 0; i < N; i++) { haloAt(c, i, t, hA); haloAt(c, (i + 1) % N, t, hB); seg(c, hA, hB, 0.16 * k, 0.8, 1.3, 1.9, link) }
    }
    // the detach of each pair: a puff and a click at the pod
    STAGE.forEach((a, s) => c.once(`free${s}`, a, () => {
      for (let i = 0; i < N; i++) if (FREE[i] === s) { podAt(c, i, P); c.fx.sparks(P, 10 + 6 * s, 0.7, 1.2, 1.8, 7, 0.4, 0.16); c.fx.glow(P, 4 + s * 1.5, 0.7, 1.2, 1.8, 0.2, 1) }
      c.fx.ring(P.set(H.x, 0.25, H.z), 0x9fe8ff, 2, 12 + s * 8, 0.5, 0.9)
      c.fx.shake = Math.max(c.fx.shake, 0.14 + 0.14 * s); c.fx.flash = Math.max(c.fx.flash, 0.03 + 0.04 * s); c.fx.chroma = 0.2 + 0.25 * s
      c.sound(s === 0 ? 'ability' : 'summon.deploy')
      if (s === 2) c.fx.after(0.25, () => { c.fx.glow(P.copy(H).setY(H.y + 9.5 * k), 16, 0.7, 1.2, 1.8, 0.3, 1); c.sound('strike.segment') })
    }))

    // ---- the cage: the drones linked by light round the target ----
    const cageLines = (a: number): void => {
      if (a <= 0.01) return
      const fr = c.v('fr').copy(T).addScaledVector(F, -8 * k), bk = c.v('bk').copy(T).addScaledVector(F, 8 * k)
      let n = 0
      const line = (x: THREE.Vector3, y: THREE.Vector3, w: number): void => {
        const show = win(t, CAGE + 0.03 * n, CAGE + 0.03 * n + 0.15); n++
        if (show <= 0) return
        hU.copy(x).lerp(y, show)
        seg(c, x, hU, w * 2.2, 0.35, 0.75, 1.4, 0.45 * a); seg(c, x, hU, w * 0.6, 1.4, 1.8, 2.2, a)
      }
      for (let i = 0; i < N; i++) {
        droneAt(c, i, t, V); droneAt(c, (i + 1) % N, t, W)
        line(V, W, 0.2 * k)
      }
      for (let i = 0; i < N; i++) { droneAt(c, i, t, V); line(V, fr, 0.12 * k) }
      for (let i = 0; i < N; i++) { droneAt(c, i, t, V); line(V, bk, 0.12 * k) }
      dot(c, fr, 2 * k, 0.6, 1.1, 1.8, 0.6 * a); dot(c, bk, 2 * k, 0.6, 1.1, 1.8, 0.6 * a)
    }
    if (t >= CAGE && t < HIT + 0.22) cageLines(t < HIT ? 1 : 1 - win(t, HIT, HIT + 0.22))
    c.once('cage', CAGE, () => c.sound('barrier.up'))

    if (t < STAGE[0]) {
      // 1 OPENING: low on the front flank, the ring of pods behind its shoulders catching the light
      at(c.cam.pos, c, H, 12, 13, 1.6); at(c.cam.target, c, H, 0.5, 0, 5.4)
      c.cam.fov = lerp(40, 36, eIO(win(t, 0, STAGE[0]))); c.cam.roll = 0.05
      c.once('open', 0.05, () => { c.fx.ring(P.set(H.x, 0.2, H.z), 0x9fe8ff, 2, 12, 0.5, 0.8); c.sound('strike.windup') })
    } else if (t < FORM) {
      // 2-4 THE HALO, THREE STAGES: two pods come off each time and join the ring turning over it
      const si = t < STAGE[1] ? 0 : t < STAGE[2] ? 1 : 2
      const k2 = win(t, STAGE[si]!, si < 2 ? STAGE[si + 1]! : FORM)
      if (si === 0) {
        // behind and above: the pods on its back, the first two lifting off
        orbit(c.cam.pos, c, H, lerp(-2.3, -1.9, eIO(k2)), 15, 10); at(c.cam.target, c, H, -1, 0, 7.5)
        c.cam.fov = 44; c.cam.roll = -0.04
      } else if (si === 1) {
        orbit(c.cam.pos, c, H, lerp(-0.9, 0, eIO(k2)), 22, 6); at(c.cam.target, c, H, 0, 0, 7.5)
        c.cam.fov = 46; c.cam.roll = lerp(-0.04, 0.04, k2)
      } else {
        // low in front, looking up into the full halo
        at(c.cam.pos, c, H, 17, 6, 0.9); at(c.cam.target, c, H, 0, 0, lerp(7.5, 8.5, k2))
        c.cam.fov = lerp(52, 46, eIO(k2)); c.cam.roll = 0.05 + Math.sin(t * 45) * 0.003 * k2
      }
      c.look.lines = 0.1 + 0.15 * si
    } else if (t < CAGE) {
      // 5 FORMATION: behind and above the drones as they cross the field together and drop round the target
      const k2 = win(t, FORM, CAGE)
      hC.set(0, 0, 0)
      for (let i = 0; i < N; i++) hC.add(droneAt(c, i, t, P))
      hC.divideScalar(N)
      c.cam.pos.copy(hC).addScaledVector(F, -lerp(18, 26, eIO(k2)) * k).addScaledVector(S, 6 * k).setY(hC.y + lerp(5, 3, k2) * k)
      c.cam.target.copy(hC).lerp(T, 0.35 * k2)
      c.cam.fov = 50; c.cam.roll = 0.05
      c.look.lines = 0.5
      c.once('form', FORM, () => c.sound('launch.whoosh'))
    } else if (t < STAR) {
      // 6 THE CAGE: a slow orbit round the target while the lines of light join drone to drone
      const k2 = win(t, CAGE, STAR)
      orbit(c.cam.pos, c, Tg, lerp(-0.7, -0.05, eIO(k2)), 28, 3.5); c.cam.target.copy(T)
      c.cam.fov = 44; c.cam.roll = 0.03
      c.look.tint = [0.95, 1.0, 1.08]
    } else if (t < SLOW) {
      // 7 THE STAR: down the line from over Zephyr's shoulder, through the cage; the drones fire inward one by one,
      // then the rifle
      const k2 = win(t, STAR, SLOW)
      at(c.cam.pos, c, H, -9, 4, 8.5); c.cam.target.copy(T)
      c.cam.fov = lerp(30, 24, eIO(k2)); c.cam.roll = 0
      c.look.lines = 0.3 * k2
    } else if (t < HIT) {
      // 8 THROUGH THE FRONT: side-on at the cage's front; the rifle shot crawls through the apex into the centre
      const k2 = win(t, SLOW, SNAP)
      const fr = c.v('fr')
      c.cam.pos.copy(fr).lerp(T, 0.4).addScaledVector(S, lerp(26, 22, eIO(k2)) * k).addScaledVector(F, -9 * k).setY(T.y + lerp(6, 4.5, k2) * k)
      c.cam.target.copy(fr).lerp(T, 0.5)
      c.cam.fov = t < SNAP ? lerp(46, 40, k2) : lerp(40, 33, win(t, SNAP, HIT)); c.cam.roll = lerp(0.05, -0.03, k2)
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.5; c.look.tint = [0.88, 0.99, 1.14]
      const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.4, 0.22) + 0.9 * kick(t, SLOW + 0.72, 0.18)
      c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.3 + 0.12 * beat
      c.once('slow', SLOW, () => c.sound('strike.windup'))
      // the fx clock runs at world speed, so the muzzle flash would hang over the whole crawl: let it die in real time
      if (t < SNAP) { const d = Math.exp(-c.dt * 9); c.fx.flash *= d; c.fx.shake *= d; c.fx.chroma *= d }
      if (c.braced) c.once('guard', SLOW + 0.3, () => c.playTarget('guard'))
    } else if (t < HOMEWARD + 0.3) {
      // 9 IMPLOSION: wide round the target; the cage falls in, the blast blows it back, the drones are flung out
      const k2 = win(t, HIT, HOMEWARD + 0.3)
      hC.copy(Tg).addScaledVector(F, 4 * k * c.power * eOut(win(t, HIT + 0.22, HIT + 0.6)) * 0.5)
      orbit(c.cam.pos, c, hC, lerp(-0.5, 0.1, eOut(k2)), lerp(32, 38, eOut(k2)), 4); c.cam.target.copy(hC).setY(H.y + 5 * k)
      c.cam.fov = 42; c.cam.roll = 0.03
      c.look.world = t < HIT + 0.07 ? 0.02 : t < HIT + 0.55 ? 0.35 : 1
      c.look.invert = t < HIT + 0.05 ? 1 : 0
    } else {
      // 10 HOME: in front of Zephyr as the drones come home one by one and lock back into the ring
      const k2 = win(t, HOMEWARD + 0.3, END)
      at(c.cam.pos, c, H, 17, 5, 2.8); at(c.cam.target, c, H, 0, -1.5, 5.5)
      c.cam.fov = lerp(44, 40, eIO(k2)); c.cam.roll = 0.04
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
      for (let i = 0; i < N; i++) c.once(`dock${i}`, DOCK + 0.1 * i / N, () => { podAt(c, i, P); c.fx.glow(P, 4, 0.8, 1.3, 1.9, 0.2, 1); c.fx.sparks(P, 6, 0.8, 1.3, 1.9, 5, 0.3, 0.14); if (i === 0) c.sound('barrier.up') })
    }

    // ---- the star: each drone fires inward in turn, the beams closing on the target ----
    for (let i = 0; i < N; i++) {
      const a = STAR + 0.1 + 0.1 * i
      if (t >= a && t < a + 0.5) {
        const k2 = win(t, a, a + 0.06), fade = 1 - win(t, a + 0.18, a + 0.5)
        droneAt(c, i, t, V); hA.copy(V).lerp(T, k2)
        seg(c, V, hA, 0.5 * k, 0.4, 0.85, 1.6, 0.7 * fade, 0.3 * k); seg(c, V, hA, 0.12 * k, 1.8, 2.0, 2.3, fade, 0.08 * k)
        if (k2 >= 1) dot(c, T, (3.5 + 0.4 * i) * k * (1 - win(t, a + 0.06, a + 0.3)), 0.8, 1.3, 2.0, 0.8)
      }
      c.once(`zap${i}`, a + 0.06, () => {
        c.fx.sparks(T, 6, 0.8, 1.3, 1.9, 9, 0.2, 0.14)
        c.fx.shake = Math.max(c.fx.shake, 0.15 + 0.03 * i); c.fx.flash = Math.max(c.fx.flash, 0.03)
        c.sound(i % 2 ? 'weapon.autocannon' : 'weapon.beam')
      })
    }

    if (t >= STAR && t < HIT) {
      let n = 0
      for (let i = 0; i < N; i++) if (t >= STAR + 0.16 + 0.1 * i) n++
      if (n > 0) circle(c, T, F, (1.5 + 0.35 * n) * k, 0.1 * k, 0.8, 1.3, 1.9, 0.5 + 0.06 * n, 20)
    }
    // ---- the rifle shot, last, down the axis ----
    c.once('fire', FIRE, () => {
      c.v('M0').copy(M)
      c.fx.glow(M, 7, 0.8, 1.3, 2.0, 0.12, 1); c.fx.sparks(M, 20, 0.8, 1.3, 1.9, 12, 0.25, 0.16)
      c.fx.ring(P.set(H.x, 0.25, H.z), 0x9fe8ff, 3, 12, 0.14, 0.9)
      c.fx.flash = Math.max(c.fx.flash, 0.16); c.fx.shake = Math.max(c.fx.shake, 0.7); c.fx.chroma = 0.8
      c.sound('weapon.beam')
    })
    if (t >= FIRE && t < HIT) {
      const M0 = c.v('M0')
      const bk = t < SLOW ? 0.8 * eOut(win(t, FIRE, SLOW)) : t < SNAP ? 0.8 + 0.18 * win(t, SLOW, SNAP) : 0.98 + 0.02 * eIn(win(t, SNAP, HIT))
      const bp = P.copy(M0).lerp(T, bk)
      hA.copy(M0).lerp(T, Math.max(0, bk - (t < SLOW ? 0.3 : 0.08)))
      seg(c, hA, bp, 0.9 * k, 0.4, 0.85, 1.6, t >= SLOW ? 0.3 : 0.6, 0.6 * k); seg(c, hA, bp, 0.22 * k, 1.8, 2.0, 2.3, 1, 0.2 * k)
      // in the crawl every head billboard lives several frames and the bloom piles up: keep it small there
      const sm = t >= SLOW ? 0.8 : 1
      dot(c, bp, 3.6 * k * sm, 0.7, 1.2, 1.9, 1); dot(c, bp, 1.3 * k * sm, 1.6, 1.8, 2.1, 1)
      if (t >= SLOW) {
        V.copy(T).sub(M0).normalize()
        for (const a of [SLOW + 0.15, SLOW + 0.5]) { const rk = win(t, a, a + 0.45); if (rk > 0 && rk < 1) circle(c, hB.copy(bp).addScaledVector(V, 1 * k), V, (0.6 + 3.5 * rk) * k, 0.1 * k, 0.8, 1.2, 1.8, 1 - rk, 20) }
        star(c, bp, 6 * k, 0.9, 1.2, 1.6, kick(t, SNAP - 0.1, 0.12))
      }
    }

    // ---- the hit: the cage falls in, then blows out ----
    c.once('hit', HIT, () => {
      c.land(c.v('M0'))
      const s = c.power
      c.fx.glow(T, 14, 0.9, 1.4, 2.0, 0.3, 1)
      c.fx.ring(P.copy(T), 0xdff8ff, 1, 16 * s, 0.4, 1, T.y)
      c.fx.flash = Math.max(c.fx.flash, 0.3); c.fx.shake = Math.max(c.fx.shake, 1.0 * s); c.fx.chroma = 1
      c.playTarget(c.braced ? 'guard' : 'hit')
    })
    c.once('implode', HIT + 0.22, () => {
      const s = c.power
      c.fx.explosion(T, (c.kill ? 3.6 : 2.2) * s, 0.8)
      c.fx.ring(P.set(T.x, 0.3, T.z), 0xffffff, 2, 46 * s, 0.6, 1)
      c.fx.ring(P.set(T.x, 0.3, T.z), 0x9fe8ff, 1, 30 * s, 0.8, 1)
      c.fx.after(0.12, () => c.fx.ring(P.set(T.x, 0.3, T.z), 0xdff8ff, 1, 22 * s, 0.7, 0.8))
      c.fx.sparks(T, 60, 0.9, 1.4, 2.0, 22, 0.9, 0.26)
      c.fx.debrisSpray(T, 30, 1.2)
      // the gale: a wall of air rolling off the blast, away from Zephyr
      if (c.fx.q.smoke) for (let i = 0; i < c.fx.n(24); i++) c.fx.smoke.emit({ x: T.x + R.sym(3), y: H.y + R.range(1, 8), z: T.z + R.sym(6), vx: F.x * R.range(10, 26) + R.sym(4), vy: R.range(0, 3), vz: F.z * R.range(10, 26) + R.sym(4), life: R.range(0.9, 1.6), size0: 3, size1: 9, r0: 0.75, g0: 0.85, b0: 0.95, a0: 0.35, drag: 2, spin: R.sym(1) })
      c.fx.flash = Math.max(c.fx.flash, 0.2); c.fx.shake = Math.max(c.fx.shake, 1.4 * s)
      c.sound('weapon.howitzer')
    })
    if (t > HIT + 0.22 && t < HOMEWARD) motes(c, P.copy(Tg).setY(H.y + 8 * k), 1, 10, 0.8, 1.3, 1.9, { vy: -1, life: 1.6, size: 0.4, drift: 3 })
    aim(c, t >= STAR - 0.3 && t < FIRE)
    c.badge.k = win(t, HIT + 0.07, HIT + 0.17) * (1 - win(t, HOMEWARD + 0.2, HOMEWARD + 0.35))
    // Soft Gale pushes the target back: a long shove from the implosion, eased back by the end
    c.push.copy(F).multiplyScalar(4 * k * c.power * eOut(win(t, HIT + 0.22, HIT + 0.6)) * (1 - eIO(win(t, HOMEWARD, DOCK))))
  },
}
