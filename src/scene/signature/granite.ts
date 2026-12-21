// GRANITE, "Tally" (Dominion brawler: big fists, no weapon, a dome on the left shoulder).
// Direction (docs/signatures/granite.md): it sets its stance and counts: tally marks light up one by one on its
// armour, five on the chest, five on the right forearm, five on the shoulder dome, a count of every hit it has
// taken, and with each five the plates lock and the right elbow's thrusters climb a stage. One rocket-driven
// straight right; the fist closes the last metre in slow motion, and the whole count lands at once: fifteen blows in
// a burst of hit flashes, the marks going out one by one as they land, then one big blast.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, orbit, win } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), E = new THREE.Vector3(), Hd = new THREE.Vector3(), J = new THREE.Vector3()
const A0 = new THREE.Vector3(), B0 = new THREE.Vector3(), CR = new THREE.Vector3(), CU = new THREE.Vector3(), TC = new THREE.Vector3()
const U1 = new THREE.Vector3(), U2 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0)
const NAME = 'Granite Fist'

// the beats (seconds)
const COUNT1 = 0.9, COUNT2 = 1.9, COUNT3 = 2.9, DRAW = 3.9, LAUNCH = 4.95, SLOW = 5.35, SNAP = 6.9, HIT = 7.0
const BURST = 7.46, AFTER = 8.3, HOME = 8.9, END = 9.5
/** the counted blows: fifteen marks, fifteen hits */
const MARKS = 15
/** when each mark lights: five per stage, a beat apart, the fifth (the slash) a little later */
const markAt = (i: number): number => [COUNT1, COUNT2, COUNT3][Math.floor(i / 5)]! + 0.14 + (i % 5) * 0.13 + (i % 5 === 4 ? 0.06 : 0)
/** when each counted blow lands in the release */
const blowAt = (i: number): number => HIT + 0.05 + i * 0.027

/** the lunge: off the mark at full thrust, the fist crawls through the last metre, then the snap */
function lungeK(t: number): number {
  if (t < LAUNCH) return 0
  if (t < SLOW) return 0.84 * eOut(win(t, LAUNCH, SLOW))
  if (t < SNAP) return 0.84 + 0.145 * win(t, SLOW, SNAP)
  return 0.985 + 0.015 * eIn(win(t, SNAP, HIT))
}

/** an expanding ring of force standing upright, across `nrm` */
function vring(c: SigCtx, ctr: THREE.Vector3, nrm: THREE.Vector3, r0: number, r1: number, width: number, r: number, g: number, b: number, life: number): void {
  U1.set(0, 1, 0).cross(nrm).normalize(); U2.crossVectors(nrm, U1).normalize()
  const n = 20
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.283, a2 = ((i + 1) / n) * 6.283
    const d0 = new THREE.Vector3().copy(U1).multiplyScalar(Math.cos(a)).addScaledVector(U2, Math.sin(a))
    const d1 = new THREE.Vector3().copy(U1).multiplyScalar(Math.cos(a2)).addScaledVector(U2, Math.sin(a2))
    c.fx.streaks.add({ a0: ctr.clone().addScaledVector(d0, r0), b0: ctr.clone().addScaledVector(d1, r0), a1: ctr.clone().addScaledVector(d0, r1), b1: ctr.clone().addScaledVector(d1, r1), width, width1: width * 0.3, life, r, g, b, alpha: 0.9 })
  }
}

/** a blast with no smoke cloud (fx.explosion's smoke hung over the target into the last shot): fireballs, sparks,
 * a soft glow and a ground ring */
function blast(c: SigCtx, p: THREE.Vector3, s: number): void {
  const n = c.fx.n(Math.round(12 + 14 * s))
  for (let i = 0; i < n; i++) {
    const th = R.next() * 6.283, ph = R.next() * 3.1416, sp = s * R.range(3, 10)
    c.fx.add.emit({ x: p.x + R.sym(0.4 * s), y: p.y + R.sym(0.3 * s), z: p.z + R.sym(0.4 * s), vx: Math.sin(ph) * Math.cos(th) * sp, vy: Math.cos(ph) * sp * 0.7 + s * 2, vz: Math.sin(ph) * Math.sin(th) * sp, life: R.range(0.35, 0.75), size0: s * R.range(0.8, 1.5), size1: s * R.range(1.8, 2.6), r0: 0.85, g0: 0.38, b0: 0.1, r1: 0.3, g1: 0.04, b1: 0.02, a0: 0.45, drag: 2.4, spin: R.sym(2) })
  }
  c.fx.sparks(p, 14 + 8 * s, 1.6, 0.8, 0.25, 8 + 7 * s, 0.8, 0.2)
  c.fx.ring(p, 0xffb060, s * 0.8, s * 8, 0.5, 0.85)
}

function verdict(o: CommContext): string {
  if (o.kill) return 'Paid in full.'
  if (o.braced) return "Keep it. I'll add."
  if (o.timing === 'perfect') return "Count's settled."
  if (o.timing === 'good') return 'Most of it landed.'
  return 'Short change. Again.'
}

export const granite: SignatureDef = {
  chassis: 'granite',
  label: 'Tally',
  duration: END,
  hitAt: HIT,
  // one short lunge, not a run: the duel starts close
  duel: { gap: 10 },
  lines: o => [
    { at: 0.3, text: 'Every dent counts.', side: 'l', pos: 'bottom' },
    { at: COUNT2 + 0.45, text: 'Paying it all back.', side: 'r', pos: 'top' },
    { at: DRAW + 0.65, text: `${o.name || NAME}!`, side: 'l', pos: 'bottom', shout: true },
    { at: HIT + 0.5, text: verdict(o), side: 'r', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir
    const Tg = c.v('Tg'); Tg.set(T.x, H.y, T.z)
    // where the lunge stops: the fist at full reach against the target's chest
    const stop = c.v('stop'); stop.copy(Tg).addScaledVector(F, -7.2 * c.k)
    const p = c.pose.pos
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.dim = 0.2; c.look.desat = 0; c.look.tint = null; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0; c.look.world = 1
    c.push.set(0, 0, 0)

    // last frame's body: the shoulder dome (the muzzle socket sits on it), the right elbow and fist, the chest
    const M = c.src.muzzleWorld(c.v('M'))
    c.node('forearm_R', E); c.node('hand_R', Hd)
    const chest = c.node('chest', c.v('chest'))
    // the elbow jets point back along the forearm
    J.copy(E).sub(Hd); if (J.lengthSq() < 1e-4) J.copy(F).negate(); J.normalize()

    c.title.text = c.name || NAME; c.title.sub = 'GRANITE'; c.title.style = 'siege'; c.title.color = '#f2b81c'
    c.title.k = eOut3(win(t, 0.2, 0.36)); c.title.a = 1 - win(t, 1.5, 1.7)
    comms(c, granite.lines(c))

    const lk = lungeK(t)
    // ---- the body ----
    if (t < LAUNCH) {
      p.copy(H)
      // the stance: two stomps wide, then it sinks; each lock jolts it lower; the right side draws back to load
      const stomp = (a: number): number => Math.sin(Math.PI * win(t, a, a + 0.15))
      p.y -= 0.4 * (stomp(0.15) + stomp(0.5)) + 0.6 * eIO(win(t, 0.5, 0.9))
      p.y -= 0.15 * (kick(t, COUNT1 + 0.85, 0.25) + kick(t, COUNT2 + 0.85, 0.25) + 1.4 * kick(t, COUNT3 + 0.85, 0.25))
      const load = eIO(win(t, COUNT3, LAUNCH - 0.1))
      p.y -= 0.4 * load
      p.addScaledVector(F, -0.5 * c.k * load)
      c.pose.yaw = c.yaw - 0.42 * load
      c.pose.pitch = -0.04 - 0.06 * load
      if (t > DRAW) { p.x += Math.sin(t * 87) * 0.05 * load; p.z += Math.cos(t * 73) * 0.05 * load }
    } else if (t < HOME) {
      p.lerpVectors(H, stop, lk); p.y = H.y - 0.6
      // the right shoulder goes through with the punch
      c.pose.yaw = c.yaw + lerp(-0.42, 0.3, eOut(win(t, LAUNCH, LAUNCH + 0.2))) * (1 - eIO(win(t, AFTER, HOME)))
      c.pose.pitch = -0.2 * (1 - eIO(win(t, BURST, AFTER)))
      if (t >= HIT) p.addScaledVector(F, -0.5 * c.k * kick(t, BURST, 0.3) * (t >= BURST ? 1 : 0))
    } else {
      // home: a heavy step back to its post
      const k = eIO(win(t, HOME, END - 0.08))
      p.lerpVectors(stop, H, k); p.y = lerp(H.y - 0.6, H.y, k) + 0.8 * Math.sin(Math.PI * k)
    }

    // ---- the tally: marks drawn on the armour, facing the camera ----
    TC.copy(c.cam.pos)
    /** draw group g's marks (0 chest, 1 right forearm, 2 shoulder dome); `lit(i)` 0..1 per mark */
    const marks = (g: number, lit: (i: number) => number, glow: number): void => {
      const anchor = g === 0 ? chest : g === 1 ? E.clone().lerp(Hd, 0.45) : M
      const out = g === 0 ? 1.4 : 0.9
      U1.copy(TC).sub(anchor); const dist = U1.length(); U1.normalize()
      CR.crossVectors(U1, UP).normalize(); CU.crossVectors(CR, U1).normalize()
      const base = P.copy(anchor).addScaledVector(U1, Math.min(out * c.k, dist * 0.5))
      const sz = (g === 0 ? 1.0 : 0.75) * c.k, gap = sz * 0.3
      const life = Math.max(0.002, c.dt * c.look.world * 1.5)
      for (let j = 0; j < 5; j++) {
        const l = lit(g * 5 + j); if (l <= 0) continue
        const hot = 1 + 1.5 * glow
        if (j < 4) {
          const x = (j - 1.5) * gap
          A0.copy(base).addScaledVector(CR, x).addScaledVector(CU, -sz / 2); B0.copy(base).addScaledVector(CR, x).addScaledVector(CU, sz / 2)
        } else {
          A0.copy(base).addScaledVector(CR, -2.4 * gap).addScaledVector(CU, -sz * 0.38); B0.copy(base).addScaledVector(CR, 2.4 * gap).addScaledVector(CU, sz * 0.38)
        }
        c.fx.streaks.add({ a0: A0.clone(), b0: B0.clone(), width: 0.16 * c.k * (0.6 + 0.4 * l), life, r: 1.9 * hot * l, g: 1.15 * hot * l, b: 0.3 * hot * l, alpha: 1, hold: 1, fadeEnds: true })
      }
    }
    const litAt = (i: number): number => {
      const on = win(t, markAt(i), markAt(i) + 0.06)
      // in the release each mark goes out with its blow
      return t < HIT ? on : on * (1 - win(t, blowAt(i), blowAt(i) + 0.03))
    }
    const blaze = t < DRAW ? 0 : t < HIT ? eIO(win(t, DRAW, DRAW + 0.5)) : 1

    /** the right elbow's thrusters: a stage at a time */
    const jets = (stage: number): void => {
      if (stage < 0) return
      const life = Math.max(0.002, c.dt * c.look.world * 1.5)
      const flick = stage === 0 ? (Math.sin(t * 47) > 0.2 ? 1 : 0.35) : 1
      const len = (0.8 + 1.0 * stage) * c.k * flick
      A0.copy(E).addScaledVector(J, len)
      c.fx.streaks.add({ a0: E.clone(), b0: A0.clone(), width: (0.45 + 0.25 * stage) * c.k, width1: 0.15, life, r: 1.7, g: 0.85 + 0.15 * stage, b: 0.25 + 0.2 * stage, alpha: 0.85, hold: 1, fadeEnds: true })
      if (stage >= 1) c.fx.streaks.add({ a0: E.clone(), b0: A0.clone().lerp(E, 0.5), width: 0.25 * c.k, life, r: 2.3, g: 2.0, b: 1.5, alpha: 1, hold: 1, fadeEnds: true })
      // (the glow is kept small in the crawl: the lens is close and the bloom would wash the machine out)
      const gs = t >= SLOW && t < AFTER ? 0.3 : 1
      c.fx.glow(E, (0.8 + 0.6 * stage) * c.k * gs, 1.9, 1.0 + 0.2 * stage, 0.3 + 0.2 * stage, 0.07 * c.look.world + 0.001, gs < 1 ? 0.6 : 1)
      // (flame particles live in world time: any still alive when the world slows hang as a blob through the
      // crawl and the release, so none from just before the slow motion until the aftermath)
      const n = t > SLOW - 0.4 && t < AFTER ? 0 : R.next() < c.look.world ? c.fx.n(stage + 1) : 0
      for (let i = 0; i < n; i++) c.fx.add.emit({ x: E.x, y: E.y, z: E.z, vx: J.x * (10 + 8 * stage) + R.sym(2), vy: J.y * (10 + 8 * stage) + R.sym(2), vz: J.z * (10 + 8 * stage) + R.sym(2), life: 0.2 + 0.06 * stage, size0: 0.5 + 0.3 * stage, size1: 0.15, r0: 1.7, g0: 0.9, b0: 0.3, r1: 0.7, g1: 0.2, b1: 0.05, a0: 0.85, drag: 1.4 })
    }
    const jetStage = t < COUNT2 + 0.3 ? -1 : t < COUNT3 + 0.3 ? 0 : t < DRAW + 0.2 ? 1 : t < AFTER ? 2 : -1

    // ---- the shots ----
    if (t < COUNT1) {
      // 1 STANCE: low on the front flank; two stomps wide and it sinks into them
      at(c.cam.pos, c, H, 14, 15, 1.2); at(c.cam.target, c, H, 1.5, 0, lerp(3.6, 4.4, eIO(win(t, 0.3, 0.9))))
      c.cam.fov = 40; c.cam.roll = -0.07
      for (const [i, a] of [0.2, 0.55].entries()) c.once(`stomp${i}`, a, () => {
        c.node(i ? 'foot_R' : 'foot_L', P); P.y = 0.3
        dust(c, P, 10, 0.9); c.fx.scorch(P, 3); c.fx.debrisSpray(P.setY(0.5), 8, 0.6)
        c.fx.shake = Math.max(c.fx.shake, 0.45 + 0.1 * i); c.sound('launch.land')
      })
    } else if (t < COUNT2) {
      // 2 THE FIRST FIVE: on the chest, from the front; the marks tick on, then the chest plates lock
      const k = win(t, COUNT1, COUNT2)
      c.cam.pos.copy(chest).addScaledVector(F, 10 * c.k).addScaledVector(c.side, 3.5 * c.k); c.cam.pos.y = chest.y + 0.4 * c.k
      c.cam.target.copy(chest).addScaledVector(c.side, 0.3 * c.k)
      c.cam.fov = lerp(36, 31, eIO(k)); c.cam.roll = 0.04
      c.look.tint = [1.05, 0.99, 0.92]
    } else if (t < COUNT3) {
      // 3 THE SECOND FIVE: on the right forearm from its flank; the elbow thrusters catch
      const k = win(t, COUNT2, COUNT3)
      P.copy(E).lerp(Hd, 0.4)
      c.cam.pos.copy(P).addScaledVector(c.side, 9 * c.k).addScaledVector(F, 4 * c.k); c.cam.pos.y = P.y + 0.8 * c.k
      c.cam.target.copy(P).addScaledVector(F, -0.6 * c.k)
      c.cam.fov = lerp(36, 32, eIO(k)); c.cam.roll = -0.05
      c.look.tint = [1.07, 0.98, 0.9]
    } else if (t < DRAW) {
      // 4 THE LAST FIVE: from the front on the far side, the shoulder dome; it draws the right arm back, the jets climb
      const k = win(t, COUNT3, DRAW)
      at(c.cam.pos, c, H, lerp(12, 10, k), -9, lerp(6.0, 5.2, k)); c.cam.target.copy(M).lerp(chest, 0.45)
      c.cam.fov = lerp(38, 33, eIO(k)); c.cam.roll = 0.05
      c.look.tint = [1.09, 0.98, 0.88]; c.look.lines = 0.25 * k
    } else if (t < LAUNCH) {
      // 5 THE DRAW: head on, low, pushing in; all fifteen marks blaze, the frame shudders under the jets
      const k = win(t, DRAW, LAUNCH)
      at(c.cam.pos, c, H, lerp(13, 10, eIO(k)), 2.5, 3.0); at(c.cam.target, c, H, 0, 0.5, 4.6)
      c.cam.fov = lerp(38, 31, eIO(k)); c.cam.roll = 0.03 + Math.sin(t * 80) * 0.006 * k
      c.look.tint = [1.12, 0.97, 0.84]; c.look.lines = 0.4 + 0.5 * k
      c.look.world = lerp(1, 0.45, win(t, LAUNCH - 0.42, LAUNCH - 0.32))
      c.fx.glow(Hd, (1.0 + 1.4 * k) * c.k, 1.9, 1.2, 0.4, 0.07 * c.look.world + 0.001, 1)
    } else if (t < SLOW) {
      // 6 THE PUNCH: wide on the flank; the jets fire and it goes off the mark, fist first
      const mid = Q.copy(H).lerp(Tg, 0.5)
      at(c.cam.pos, c, mid, 0, 19, 2.4); c.cam.target.copy(mid).setY(H.y + 3.8 * c.k)
      c.cam.fov = 40; c.cam.roll = 0
      c.look.lines = 1; c.look.tint = [1.1, 0.98, 0.86]
    } else if (t < HIT) {
      // 7 THE LAST METRE: bullet time, low by the target, a slow orbit round the fist closing on it
      const k = win(t, SLOW, SNAP)
      const mid = Q.copy(Hd).lerp(T, 0.5).setY(H.y)
      orbit(c.cam.pos, c, mid, lerp(0.15, -0.3, eIO(k)), 17, 1.5); c.cam.target.copy(Hd).lerp(T, 0.5)
      c.cam.fov = t < SNAP ? lerp(42, 34, k) : lerp(34, 27, win(t, SNAP, HIT)); c.cam.roll = lerp(0.06, -0.03, k)
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.45; c.look.tint = [1.14, 0.96, 0.84]
      const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.45, 0.22) + 0.9 * kick(t, SLOW + 0.85, 0.18)
      c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.26 + 0.12 * beat
      // the fist's heat: small, the lens is close and the bloom spreads it over the target
      c.fx.glow(Hd, 0.9 * c.k, 1.9, 1.2, 0.4, 0.07 * c.look.world + 0.001, 0.6)
      c.once('slow', SLOW, () => c.sound('strike.windup'))
      if (c.braced) c.once('guard-t', SLOW + 0.35, () => c.playTarget('guard'))
      // (lives in world time, sized to run out at the snap: at world 0.05 a 0.5 s ring hung on through the hit and the
      // release, a bright frame over the fifteen blows)
      for (const a of [SLOW + 0.3, SLOW + 0.7]) c.once(`ripple${a}`, a, () => vring(c, P.copy(Hd).addScaledVector(F, 1.6 * c.k), F, 0.8 * c.k, 3.5 * c.k, 0.3, 1.6, 1.3, 0.8, (SNAP - a) * 0.05))
      c.once('last-glint', SNAP - 0.12, () => { glint(c, P.copy(Hd).addScaledVector(F, 0.6 * c.k), 6, 2.0, 1.6, 0.9, 0.12 * 0.05 + 0.004); c.fx.flash = Math.max(c.fx.flash, 0.03) })
      if (t >= SNAP) { c.look.desat = 0.2; c.look.lines = 1 }
    } else if (t < AFTER) {
      // 8 THE COUNT PAID: low on the flank and pulling back; the fifteen blows, then the blast
      const k = win(t, HIT, AFTER)
      const mid = Q.copy(stop).lerp(Tg, 0.6)
      at(c.cam.pos, c, mid, lerp(1, 3, eOut(k)), lerp(18, 24, eOut(win(t, BURST, AFTER))), lerp(1.8, 2.6, k)); c.cam.target.copy(mid).setY(H.y + 3.8 * c.k)
      c.cam.fov = 40; c.cam.roll = 0.03
      const b2 = t < BURST ? 1 : t < BURST + 0.06 ? 0.02 : t < BURST + 0.45 ? 0.4 : 1
      c.look.world = Math.min(t < HIT + 0.07 ? 0.02 : t < BURST ? 0.35 : 1, b2)
      c.look.invert = t < HIT + 0.06 || (t >= BURST && t < BURST + 0.04) ? 1 : 0
      c.look.tint = [1.1, 0.97, 0.86]
      c.look.lines = t < BURST ? 0.5 : 0
    } else {
      // 9 THE STANCE AGAIN: low behind its right shoulder, the fist still out and the elbow smoking; it steps home
      const k = win(t, AFTER, END)
      at(c.cam.pos, c, H, -15, 11, 3.4); c.cam.target.copy(p).lerp(Tg, 0.4).setY(H.y + 4 * c.k)
      c.cam.fov = lerp(42, 38, eIO(k)); c.cam.roll = -0.03
      c.look.tint = [1.06, 0.98, 0.9]
      if (c.fx.q.smoke && R.next() < 0.6) c.fx.smoke.emit({ x: E.x, y: E.y, z: E.z, vx: J.x * 2 + R.sym(0.5), vy: R.range(1.5, 3), vz: J.z * 2 + R.sym(0.5), life: 1.4, size0: 0.6, size1: 2.8, r0: 0.6, g0: 0.6, b0: 0.6, a0: 0.4, drag: 1.2 })
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
    }
    jets(t >= LAUNCH && t < SLOW ? 3 : jetStage)
    // the marks are drawn after the shot is set: their one-frame life is scaled by this frame's world speed (drawn
    // before it, they lived thirty frames each in the slow motion and piled up into a white-out)
    TC.copy(c.cam.pos)
    if (t < BURST) for (let g = 0; g < 3; g++) marks(g, litAt, t >= SLOW && t < HIT ? 0.6 * blaze : blaze)

    // ---- each mark: a tick of light and the sound of a hit it took ----
    for (let i = 0; i < MARKS; i++) {
      c.once(`mark${i}`, markAt(i), () => {
        const g = Math.floor(i / 5)
        const anchor = g === 0 ? chest : g === 1 ? Q.copy(E).lerp(Hd, 0.45) : M
        P.copy(c.cam.pos).sub(anchor).normalize().multiplyScalar(1.2 * c.k).add(anchor)
        c.fx.glow(P, (i % 5 === 4 ? 2.4 : 1.4) * c.k, 2.0, 1.3, 0.4, 0.14, 1)
        c.fx.sparks(P, i % 5 === 4 ? 10 : 4, 1.8, 1.1, 0.35, 6, 0.3, 0.14)
        c.fx.shake = Math.max(c.fx.shake, i % 5 === 4 ? 0.2 : 0.08)
        c.sound(i % 5 === 4 ? 'hit.crit' : 'hit.light')
      })
    }
    // ---- the three stages: the plates lock, the elbow climbs ----
    for (const [i, a] of [COUNT1 + 0.85, COUNT2 + 0.85, COUNT3 + 0.85].entries()) {
      c.once(`lock${i}`, a, () => {
        const at0 = i === 0 ? chest : i === 1 ? E : M
        c.fx.sparks(at0, 18 + 10 * i, 1.8, 1.1, 0.35, 10, 0.45, 0.18)
        c.fx.glow(at0, (3 + 1.5 * i) * c.k, 2.0, 1.2 + 0.2 * i, 0.35 + 0.3 * i, 0.22, 1)
        c.fx.ring(P.set(H.x, 0.25, H.z), 0xf2b81c, 2, (12 + 8 * i) * c.k, 0.5, 0.9)
        dust(c, P.copy(H), 8 + 5 * i, 0.5 + 0.3 * i)
        c.fx.pulse(at0, 0xffb040, 10 + 10 * i, 0.35)
        c.fx.shake = Math.max(c.fx.shake, 0.25 + 0.17 * i); c.fx.flash = Math.max(c.fx.flash, 0.04 + 0.03 * i)
        c.sound(i === 1 ? 'ability' : 'strike.segment')
      })
    }
    c.once('ignite', COUNT2 + 0.3, () => { c.fx.glow(E, 4 * c.k, 2.0, 1.2, 0.4, 0.2, 1); c.fx.sparks(E, 16, 1.8, 1.0, 0.35, 9, 0.4, 0.16); c.sound('launch.whoosh') })
    c.once('blaze', DRAW + 0.05, () => {
      for (let g = 0; g < 3; g++) { const a = g === 0 ? chest : g === 1 ? E : M; c.fx.glow(a, 4 * c.k, 2.0, 1.4, 0.5, 0.25, 1) }
      glint(c, P.copy(chest).addScaledVector(F, 1.4 * c.k), 4, 2.0, 1.6, 0.9, 0.4)
      c.fx.flash = Math.max(c.fx.flash, 0.1); c.fx.shake = Math.max(c.fx.shake, 0.5); c.sound('strike.segment')
    })

    // ---- the launch ----
    c.once('launch', LAUNCH, () => {
      // (kept small: whatever is in the air when the world slows hangs there for the whole crawl)
      P.copy(E).addScaledVector(J, 1.2 * c.k)
      c.fx.glow(P, 5 * c.k, 2.0, 1.4, 0.5, 0.12, 1); c.fx.sparks(P, 24, 1.8, 1.1, 0.4, 14, 0.35, 0.2)
      // no smoke here: it would hang between the lens and the fist through the crawl
      c.fx.debrisSpray(P.copy(H).setY(0.5), 14, 0.8); c.fx.ring(P.set(H.x, 0.25, H.z), 0xffc070, 2, 26, 0.5, 1); c.fx.scorch(P.copy(H), 5)
      c.fx.flash = Math.max(c.fx.flash, 0.18); c.fx.shake = Math.max(c.fx.shake, 0.9); c.fx.chroma = 0.7
      c.play('melee'); c.sound('launch.whoosh')
    })
    if (t >= LAUNCH && t < SLOW - 0.2) {
      // the fist burns a wake (stopping short of the slow motion, where it would hang)
      const pf = c.v('pf')
      if (pf.lengthSq() > 0) c.fx.streaks.add({ a0: pf.clone(), b0: Hd.clone(), width: 1.0 * c.k, width1: 0.3, life: 0.2, r: 1.7, g: 1.0, b: 0.3, alpha: 0.7 })
      pf.copy(Hd)
    }

    // ---- the hit: the count released, blow by blow, then the blast ----
    c.once('hit', HIT, () => {
      c.land(H)
      c.fx.glow(T, 4 * c.k, 2.2, 1.8, 1.2, 0.03, 1)
      c.fx.flash = Math.max(c.fx.flash, 0.16); c.fx.shake = Math.max(c.fx.shake, 1.0); c.fx.chroma = 1
      c.playTarget(c.braced ? 'guard' : 'hit')
    })
    for (let i = 0; i < MARKS; i++) {
      c.once(`blow${i}`, blowAt(i), () => {
        const s = c.power
        P.copy(T).addScaledVector(c.side, R.sym(1.6 * c.k)).setY(T.y + R.sym(1.8 * c.k)).addScaledVector(F, -0.8 * c.k)
        // a crisp flash per blow (short in world time: the world is slowed), a starburst, frozen sparks
        // (kept small and short: fifteen of them land in 0.4 s and stack under the bloom)
        c.fx.glow(P, (1.4 + R.next() * 0.8) * c.k * Math.min(1.2, s), 2.0, 1.5, 0.7, 0.01, 0.9)
        glint(c, P, (1.2 + 0.7 * R.next()) * c.k, 1.8, 1.4, 0.7, 0.016)
        c.fx.sparks(P, 5, 1.9, 1.3, 0.5, 14, 0.3, 0.18)
        if (i % 3 === 0) vring(c, P.clone(), F, 0.4 * c.k, 3 * c.k, 0.18, 1.8, 1.3, 0.6, 0.05)
        c.fx.shake = Math.max(c.fx.shake, 0.4 + 0.03 * i)
        if (i % 5 === 4) c.fx.flash = Math.max(c.fx.flash, 0.04)
        c.sound(i % 5 === 4 ? 'hit.crit' : 'hit.light')
      })
    }
    c.once('burst', BURST, () => {
      const s = c.power
      blast(c, T, 1.6 * s)
      c.fx.glow(T, 5 * c.k, 2.2, 1.8, 1.2, 0.1, 1)
      vring(c, P.copy(T).addScaledVector(F, -1 * c.k), F, 1 * c.k, 16 * c.k * s, 0.9, 2.0, 1.5, 0.7, 0.55)
      c.fx.ring(Q.set(T.x, 0.3, T.z), 0xffffff, 2, 40 * s, 0.5, 1)
      const q0 = Q.clone()
      c.fx.after(0.06, () => c.fx.ring(q0, 0xffb040, 2, 30 * s, 0.7, 1))
      if (c.timing === 'perfect') c.fx.after(0.14, () => c.fx.ring(q0, 0xffd8a0, 1, 22 * s, 0.8, 0.9))
      dust(c, q0, 18 * s, 1.3); c.fx.debrisSpray(T, 40, 1.3); c.fx.scorch(q0, 10)
      c.fx.pulse(T, 0xffc060, 30 * s, 0.4)
      c.fx.flash = Math.max(c.fx.flash, 0.28); c.fx.shake = Math.max(c.fx.shake, 1.6 * s); c.fx.chroma = 1
      if (!c.braced) c.playTarget('hit')
      c.sound('weapon.howitzer.impact')
    })
    c.once('stun', BURST + 0.25, () => { if (!c.kill) c.sound('status.stun') })
    if (t >= BURST && t < AFTER + 0.5) motes(c, P.copy(Tg).setY(H.y + 3 * c.k), 1, 5 * c.k, 1.6, 0.8, 0.25, { vy: 3, life: 1.4, size: 0.3, drift: 3, gravity: 2 })
    // the white flash decays in world time, and the release runs slow: held to the impact frames and brought back
    // within about 0.15 s of each (otherwise it hung over the blows as a beige wash)
    if (t >= HIT) {
      const cap = t < HIT + 0.07 ? 1 : t < BURST ? lerp(0.12, 0.03, win(t, HIT + 0.07, HIT + 0.2)) : t < BURST + 0.06 ? 1 : lerp(0.16, 0, win(t, BURST + 0.06, BURST + 0.22))
      c.fx.flash = Math.min(c.fx.flash, cap)
    }
    c.badge.k = win(t, HIT + 0.08, HIT + 0.2) * (1 - win(t, AFTER - 0.2, AFTER - 0.05))
    // the blows rock it, the blast rams it back down the lane
    const ram = (t >= HIT && t < BURST ? 0.5 * win(t, HIT, BURST) : 0) + (t >= BURST ? 0.5 + 5.0 * (1 - kick(t, BURST, 0.5)) : 0)
    c.push.copy(F).multiplyScalar(ram * c.k * c.power * (1 - eIO(win(t, AFTER, HOME + 0.3))))
    if (t >= HIT && t < BURST) c.push.addScaledVector(c.side, Math.sin(t * 140) * 0.25 * c.k)
  },
}
