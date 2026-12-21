// KESTREL, "Skyfall" (Concord raider: rifle in the right hand, blade on the left forearm, light and fast).
// Direction (docs/signature-attacks.md): a long power-up first (the blade wakes, the thrusters climb through three
// stages, the eyes flare), then it rockets straight up, hangs at the apex and rolls blade-down while the pilot calls
// the attack, dives in one bright line, and the last metres before the cut crawl in slow motion. The cut snaps,
// it kneels past the target with its back turned, the cut lands a beat late, and feathers of light settle.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, converge, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, orbit, ribbon, win } from './kit'
import type { CommContext, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), W = new THREE.Vector3()
const NAME = 'Falling Feather'

// the beats (seconds)
const BLADE = 0.55, THRUST = 1.35, EYES = 2.6, LAUNCH = 3.3, APEX = 3.9, DIVE = 5.2, SLOW = 5.6, SNAP = 6.75, HIT = 6.85
const AFTER = 8.05, HOME = 8.95, END = 9.5

/** the dive's progress along its line: fast to 82%, a crawl through the last metres, then the snap into the cut */
function diveK(t: number): number {
  if (t < SLOW) { const k = win(t, DIVE, SLOW); return 0.82 * (0.4 * eIn(k) + 0.6 * k) }
  if (t < SNAP) return 0.82 + 0.165 * win(t, SLOW, SNAP)
  return 0.985 + 0.015 * eIn(win(t, SNAP, HIT))
}

/** what the pilot says after the cut, from how it went */
function verdict(o: CommContext): string {
  if (o.kill) return 'Logged. Next target.'
  if (o.braced) return 'Blocked?! Not bad.'
  if (o.timing === 'perfect') return 'Clean cut. Textbook.'
  if (o.timing === 'good') return 'Not bad at all.'
  return 'Sloppy. Again.'
}

export const kestrel: SignatureDef = {
  chassis: 'kestrel',
  label: 'Skyfall',
  duration: END,
  hitAt: HIT,
  // short lines, at most two before the shout; the queue (./comms) keeps each up long enough to read
  lines: o => [
    { at: 0.3, text: 'Rail clear. Show them.', side: 'l', pos: 'bottom' },
    { at: 2.2, text: 'Red line... GOOD!', side: 'r', pos: 'bottom' },
    { at: APEX + 0.6, text: `${o.name || NAME}!`, side: 'r', pos: 'bottom', shout: true },
    { at: HIT + 0.6, text: verdict(o), side: 'l', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir
    const cr = c.col.r, cg = c.col.g, cb = c.col.b
    // fixed marks for this run
    const Tg = c.v('Tg'); Tg.set(T.x, H.y, T.z)
    const apex = c.v('apex'); apex.copy(H).lerp(Tg, 0.38); apex.y = H.y + 30 * c.k
    const land = c.v('land'); land.copy(Tg).addScaledVector(F, 17 * c.k); land.y = H.y
    // the dive stops a body length short: the machine leads head and blade first, so its hips stay that far back
    const end = c.v('end'); end.copy(T).sub(apex).normalize(); end.multiplyScalar(-6 * c.k).add(T)
    const prev = c.v('prev')
    const p = c.pose.pos
    if (t === c.dt || prev.lengthSq() === 0) prev.copy(H)
    else prev.copy(p)
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.dim = 0.22; c.look.desat = 0; c.look.tint = null; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0; c.look.world = 1
    c.push.set(0, 0, 0)

    // ---- title card: in over the opening, gone as the thrusters light ----
    c.title.text = c.name || NAME; c.title.sub = 'KESTREL'; c.title.style = 'sky'; c.title.color = '#8fe6ff'
    c.title.k = eOut3(win(t, 0.1, 0.32)); c.title.a = 1 - win(t, 1.3, 1.5)
    // ---- the pilot on comms ----
    comms(c, kestrel.lines(c))

    // the coil: it sinks lower as the thrusters climb, and springs at the launch
    const coil = t < LAUNCH ? eIO(win(t, THRUST, EYES + 0.3)) : 0
    const nozzles = (scale: number, sparks: number): void => {
      for (const n of c.src.model.nozzles) { n.getWorldPosition(Q); c.fx.glow(Q, scale, cr * 1.3, cg * 1.3, cb * 1.7, 0.08, 0.95); if (sparks) c.fx.sparks(Q, sparks, cr, cg, cb * 1.4, 7, 0.3, 0.16) }
    }

    if (t < BLADE) {
      // 1 OPENING: low and close from the front flank; the machine settles into its stance under the title
      p.copy(H)
      at(c.cam.pos, c, H, 15, 19, 1.0); at(c.cam.target, c, H, 1.5, 0, 5.6)
      c.cam.fov = lerp(40, 36, eIO(win(t, 0, BLADE))); c.cam.roll = 0.07
      c.look.lines = 0.35
      c.once('open', 0.04, () => { c.fx.ring(P.set(H.x, 0.2, H.z), 0x9fe8ff, 2, 12, 0.5, 0.8); c.sound('strike.windup') })
      motes(c, P.copy(H).setY(H.y + 1), 1, 6, 1.1, 1.3, 1.5, { vy: 2.5, life: 1.1, size: 0.4 })
    } else if (t < THRUST) {
      // 2 THE BLADE WAKES: tight on the left forearm; light is drawn into the blade in three pulses, then it glints
      const k = win(t, BLADE, THRUST)
      p.copy(H)
      c.node('weapon_L', W)
      // from whichever flank the blade arm is on (it may be the far one), a little ahead of it
      const ls = Math.sign(Q.copy(W).sub(H).dot(c.side)) || 1
      c.cam.pos.copy(W).addScaledVector(c.side, ls * 9 * c.k).addScaledVector(F, 5 * c.k); c.cam.pos.y = W.y + 1.2 * c.k
      c.cam.target.copy(W).addScaledVector(F, -0.6 * c.k); c.cam.target.y = W.y - 0.4 * c.k
      c.cam.fov = lerp(34, 27, eIO(k)); c.cam.roll = -0.06 * ls
      c.look.tint = [0.94, 1.0, 1.1]; c.look.lines = 0.2 * k
      c.fx.glow(W, 1.2 + 3.6 * eIO(k), cr * 1.5, cg * 1.5, cb * 1.9, 0.07, 1)
      converge(c, W, 3, 6 - 3 * k, cr * 1.4, cg * 1.4, cb * 1.8, 0.3, 0.3)
      for (const [i, a] of [0.72, 0.95, 1.16].entries()) {
        c.once(`pulse${i}`, a, () => {
          c.fx.glow(W, 5 + i * 1.6, cr * 2, cg * 2, cb * 2.2, 0.22, 1)
          c.fx.sparks(W, 10 + i * 6, cr * 1.4, cg * 1.4, cb * 1.8, 8, 0.4, 0.16)
          c.fx.streaks.add({ a0: W.clone().addScaledVector(F, -3 * c.k).setY(W.y - 0.6 * c.k), b0: W.clone().addScaledVector(F, 2 * c.k).setY(W.y + 0.4 * c.k), width: 0.5, width1: 0.1, life: 0.3, r: 2, g: 2.3, b: 2.6, fadeEnds: true })
          c.fx.shake = Math.max(c.fx.shake, 0.12 + i * 0.08)
          c.sound('strike.segment')
        })
      }
      c.once('blade-glint', 1.25, () => { glint(c, W, 6, 1.0, 1.0, 1.0, 0.5); c.fx.flash = Math.max(c.fx.flash, 0.08); c.sound('weapon.blade.swing') })
    } else if (t < EYES) {
      // 3 THRUSTERS, THREE STAGES: a slow orbit from behind to the front flank while it sinks and the light spirals up
      const k = win(t, THRUST, EYES)
      p.copy(H); p.y -= 1.2 * coil
      c.pose.pitch = 0.14 * coil
      orbit(c.cam.pos, c, H, lerp(-1.35, 0.25, eIO(k)), 17, 1.4); at(c.cam.target, c, H, 0, 0, 4.6)
      c.cam.fov = 42; c.cam.roll = lerp(-0.06, 0.06, k)
      c.look.lines = 0.25 + 0.35 * k
      const stage = t < THRUST + 0.55 ? 0 : t < THRUST + 0.95 ? 1 : 2
      nozzles(2.2 + stage * 1.4 + Math.sin(t * 60) * 0.3, 1 + stage)
      // a helix of light motes climbing round the machine
      for (let i = 0; i < c.fx.n(2); i++) {
        const a = t * 7 + i * Math.PI + R.sym(0.3), rr = (5 - 1.5 * k) * c.k
        P.copy(H).addScaledVector(c.side, Math.cos(a) * rr).addScaledVector(F, Math.sin(a) * rr).setY(H.y + R.next() * 2)
        c.fx.add.emit({ x: P.x, y: P.y, z: P.z, vx: R.sym(0.5), vy: 7 + R.next() * 4, vz: R.sym(0.5), life: 0.9, size0: 0.45, size1: 0.12, r0: cr * 1.3, g0: cg * 1.3, b0: cb * 1.7, a0: 0.9, drag: 0.6 })
      }
      for (const [i, a] of [THRUST + 0.15, THRUST + 0.55, THRUST + 0.95].entries()) {
        c.once(`stage${i}`, a, () => {
          c.fx.ring(P.set(H.x, 0.25, H.z), 0x9fe8ff, 2, 12 + i * 7, 0.45, 0.9)
          dust(c, H, 10 + i * 5, 0.6 + i * 0.3)
          c.fx.shake = Math.max(c.fx.shake, 0.2 + i * 0.15); c.fx.flash = Math.max(c.fx.flash, 0.04 + i * 0.03)
          c.sound(i === 0 ? 'ability' : 'strike.segment')
        })
      }
      c.once('clip-jump', EYES - 0.1, () => c.play('jump'))
    } else if (t < LAUNCH) {
      // 4 THE EYES: tight on the head from the front, pushing in; the eyes flare and the frame shakes with the load
      const k = win(t, EYES, LAUNCH)
      p.copy(H); p.y -= 1.2 * coil
      c.pose.pitch = 0.14 * coil
      at(c.cam.pos, c, H, 9, 3.5, 6.2 - 1.2 * coil / c.k); at(c.cam.target, c, H, 0, 0, 6.4 - 1.2 * coil / c.k)
      c.cam.fov = lerp(24, 17, eIO(k)); c.cam.roll = 0.04 + Math.sin(t * 50) * 0.004
      c.look.lines = 0.6 + 0.4 * k; c.look.world = 0.5
      c.fx.shake = Math.max(c.fx.shake, 0.12 + 0.2 * k)
      nozzles(5.5, 3)
      c.once('eyes', EYES + 0.15, () => {
        at(Q, c, H, 1.6, 0, 6.6 - 1.2 * coil / c.k)
        glint(c, Q, 1.8, cr * 1.3, cg * 1.3, cb * 1.6, 0.5); c.fx.flash = Math.max(c.fx.flash, 0.05)
      })
      // white-out into the launch
      c.fx.flash = Math.max(c.fx.flash, 0.25 * eIn(win(t, LAUNCH - 0.12, LAUNCH)))
    } else if (t < APEX) {
      // 5 LAUNCH: it rockets up out of frame; the camera stays on the ground and tilts after it
      const k = win(t, LAUNCH, APEX)
      p.lerpVectors(H, apex, eIO(k)); p.y = lerp(H.y - 1.2, apex.y, eOut(k))
      c.pose.pitch = -0.18 * Math.sin(k * Math.PI)
      at(c.cam.pos, c, H, -9, 13, 1.6); c.cam.target.copy(p).setY(lerp(p.y + 3, p.y - 2, k))
      c.cam.fov = 46; c.cam.roll = -0.1
      c.look.lines = 0.9
      c.once('launch', LAUNCH, () => {
        dust(c, H, 28, 1.5); c.fx.ring(P.set(H.x, 0.25, H.z), 0x9fe8ff, 2, 32, 0.45, 0.85)
        c.fx.debrisSpray(P.set(H.x, 0.5, H.z), 22, 0.9)
        c.fx.flash = Math.max(c.fx.flash, 0.2); c.fx.shake = Math.max(c.fx.shake, 0.85); c.fx.chroma = 0.8
        c.sound('launch.whoosh')
      })
      c.once('sonic', LAUNCH + 0.22, () => { c.fx.ring(P.copy(p), 0xdff8ff, 1, 16 * c.k, 0.4, 0.8); c.fx.glow(p, 8, 1.4, 1.6, 1.8, 0.15, 0.8) })
      ribbon(c, prev, p, 2.4, cr, cg, cb * 1.2, 1.1)
      nozzles(3.4, 2)
    } else if (t < DIVE) {
      // 6 APEX: hang time against the sky; a roll, then blade-down while the pilot calls it. Slow motion, cold light
      const k = win(t, APEX, DIVE)
      p.copy(apex); p.y += 2.5 * eOut(k)
      c.pose.roll = 6.283 * eOut3(win(t, APEX, APEX + 0.4))
      c.pose.pitch = lerp(-0.1, -1.95, eIO(win(t, APEX + 0.35, DIVE - 0.2)))
      // side-on at its own height, a little below: the roll and the turn blade-down read against the sky
      at(c.cam.pos, c, apex, -3, 19, -3.5); at(c.cam.target, c, apex, 1.2, 0, 5.2)
      c.cam.fov = lerp(42, 33, eIO(k)); c.cam.roll = 0.13
      c.look.world = 0.3; c.look.desat = 0.3; c.look.tint = [0.9, 1.0, 1.14]
      c.once('clip-fly', APEX, () => c.src.model.setLocomotion?.(true))
      c.node('weapon_L', W); c.fx.glow(W, 3 + 1.5 * k, cr * 1.6, cg * 1.6, cb * 2, 0.06, 1)
      c.once('glint', DIVE - 0.4, () => { c.node('weapon_L', Q); glint(c, Q, 8, 1.0, 1.0, 1.0, 0.5); c.fx.flash = Math.max(c.fx.flash, 0.07) })
      c.once('clip-melee', DIVE - 0.33, () => c.play('melee'))
      motes(c, P.copy(p).setY(p.y - 2), 1, 3, 1.1, 1.35, 1.6, { vy: -1.4, life: 2.0, size: 0.5, drift: 1 })
    } else if (t < HIT) {
      // 7 THE DIVE, THEN THE CRAWL: down the line at full speed, then the last metres in slow motion
      const k = diveK(t)
      p.lerpVectors(apex, end, k)
      const hz = Math.hypot(end.x - apex.x, end.z - apex.z)
      c.pose.pitch = -Math.atan2(apex.y - end.y, hz)
      c.node('weapon_L', W)
      if (t < SLOW) {
        // low behind the target's shoulder: the target fills the bottom of frame, the line comes down at the lens
        at(c.cam.pos, c, Tg, 10, 6, 1.2); c.cam.target.copy(T).setY(T.y + 2 * c.k).lerp(p, 0.62)
        c.cam.fov = lerp(50, 40, win(t, DIVE, SLOW)); c.cam.roll = -0.08
        c.look.lines = 1
        ribbon(c, prev, p, 4.2, cr, cg, cb * 1.2, 0.9)
        motes(c, p, 2, 1.5, 1.2, 1.4, 1.6, { vy: 0.5, life: 1.4, size: 0.55, drift: 3 })
        c.once('dive', DIVE, () => c.sound('launch.whoosh'))
      } else {
        // bullet time: a slow orbit round the gap between blade and target; the world all but stops
        const k2 = win(t, SLOW, SNAP)
        // framed from the flank, wide enough for both machines: the blade comes down at the target in profile
        const mid = P.copy(p).lerp(T, 0.5)
        orbit(c.cam.pos, c, mid, lerp(-0.3, 0.35, eIO(k2)), 24, 0.4); c.cam.target.copy(mid)
        c.cam.fov = t < SNAP ? lerp(42, 34, k2) : lerp(34, 27, win(t, SNAP, HIT)); c.cam.roll = lerp(0.08, -0.05, k2)
        c.look.world = 0.05; c.look.desat = 0.42; c.look.tint = [0.88, 0.99, 1.14]
        // the heartbeat: the frame thumps twice while the blade closes
        const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.5, 0.22) + 0.9 * kick(t, SLOW + 0.95, 0.18)
        c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.24 + 0.12 * beat
        c.once('slow', SLOW, () => { c.fx.ring(P.copy(W), 0xdff8ff, 1, 10 * c.k, 0.5, 0.7); c.sound('strike.windup') })
        // the blade sheds light slowly back along the line; the air ahead of it ripples
        c.fx.glow(W, 3.2, cr * 1.8, cg * 1.8, cb * 2.2, 0.06, 1)
        if (R.next() < 0.5) c.fx.sparks(W, 1, cr * 1.3, cg * 1.3, cb * 1.7, 1.5, 1.2, 0.16)
        ribbon(c, Q.copy(p).addScaledVector(F, -0.6 * c.k).setY(p.y + 0.3 * c.k), p, 3.0, cr, cg, cb * 1.2, 0.25, false)
        for (const a of [SLOW + 0.3, SLOW + 0.7]) c.once(`ripple${a}`, a, () => c.fx.ring(P.copy(W).addScaledVector(F, 2 * c.k), 0xbff4ff, 0.5, 6 * c.k, 0.6, 0.5))
        c.once('last-glint', SNAP - 0.12, () => { glint(c, W, 7, 1.0, 1.0, 1.0, 0.3); c.fx.flash = Math.max(c.fx.flash, 0.05) })
        if (c.braced) c.once('guard', SLOW + 0.45, () => c.playTarget('guard'))
        if (t >= SNAP) { c.look.world = 1; c.look.desat = 0.2; c.look.lines = 1; ribbon(c, prev, p, 4.2, cr, cg, cb * 1.2, 0.5) }
      }
    } else {
      // 8 THROUGH: it is already past and kneeling, back to the target; the cut opens a beat late
      const kThrough = win(t, HIT, HIT + 0.11)
      if (kThrough < 1) { p.lerpVectors(end, land, eOut(kThrough)); ribbon(c, prev, p, 3.4, cr, cg, cb, 0.6) }
      else p.copy(land)
      const kneel = eIO(win(t, HIT + 0.05, HIT + 0.25)) * (1 - eIO(win(t, HOME - 0.2, HOME)))
      p.y = land.y - 1.1 * kneel
      c.pose.pitch = 0.18 * kneel
      const mid = P.copy(Tg).lerp(land, 0.5)
      if (t < AFTER) {
        // the slow orbit round the pair
        const a = lerp(-0.32, 0.22, eOut(win(t, HIT, AFTER)))
        const rad = 26 * c.k
        c.cam.pos.copy(mid).addScaledVector(c.side, Math.cos(a) * rad).addScaledVector(F, Math.sin(a) * rad).setY(H.y + 2 * c.k)
        c.cam.target.copy(mid).setY(H.y + 3.2 * c.k)
        c.cam.fov = 35; c.cam.roll = 0.04
      } else {
        // 9 AFTERMATH: low in front of the kneeling machine, the target burning behind it; a slow push in
        const k = win(t, AFTER, END)
        at(c.cam.pos, c, land, 14, 8, 1.0); at(c.cam.target, c, land, -2, 0, 3.6)
        c.cam.fov = lerp(38, 31, eIO(k)); c.cam.roll = -0.03
        c.look.desat = 0.1
      }
      // hit-stop, then slow motion while the cut opens
      c.look.world = t < HIT + 0.08 ? 0.02 : t < HIT + 0.5 ? 0.35 : 1
      c.look.invert = t < HIT + 0.05 ? 1 : 0
      c.badge.k = win(t, HIT + 0.07, HIT + 0.17) * (1 - win(t, AFTER + 0.1, AFTER + 0.25))
      c.once('hit', HIT, () => {
        c.land(apex)
        const s = c.power
        c.fx.slash(T, F.x, F.z, 9.5 * s, cr, cg, cb, 0.95, 0.5, 1.1)
        c.fx.after(0.05, () => c.fx.slash(T, F.x, F.z, 9.0 * s, cr, cg, cb, -0.95, 0.5, 1.0))
        if (c.timing === 'perfect') c.fx.after(0.11, () => c.fx.slash(T, F.x, F.z, 11 * s, 1.6, 1.25, 0.4, 0.02, 0.55, 1.2))
        c.fx.ring(P.set(T.x, 0.3, T.z), 0xbff4ff, 2, 34 * s, 0.7, 1)
        c.fx.ring(P.set(T.x, 0.3, T.z), 0xffd8a0, 1, 20 * s, 0.5, 0.9)
        c.fx.explosion(T, 1.6 * s)
        c.fx.flash = Math.max(c.fx.flash, 0.3); c.fx.shake = Math.max(c.fx.shake, 1.35 * s); c.fx.chroma = 1
        c.playTarget(c.braced ? 'guard' : 'hit')
      })
      c.push.copy(F).multiplyScalar(3.2 * c.power * (1 - kick(t, HIT, 0.6)) * (1 - win(t, HIT + 0.8, HIT + 1.2)))
      // the late cut: a line of light across the target, then it bursts
      c.once('late-line', HIT + 0.37, () => {
        const a0 = Q.copy(T).addScaledVector(F, -9).setY(T.y + 4).clone(), b0 = Q.copy(T).addScaledVector(F, 9).setY(T.y - 3).clone()
        c.fx.streaks.add({ a0, b0, width: 0.9, width1: 0.2, life: 0.4, r: 2.2, g: 2.4, b: 2.6, hold: 0.5 })
        c.fx.glow(T, 9, 1.4, 1.6, 1.8, 0.25, 1)
      })
      c.once('late-burst', HIT + 0.47, () => {
        c.fx.explosion(T, c.kill ? 3.8 : 1.7 * c.power); c.fx.sparks(T, 40, 1.2, 1.4, 1.6, 16, 0.8, 0.24)
        c.fx.shake = Math.max(c.fx.shake, c.kill ? 1.1 : 0.6); c.fx.flash = Math.max(c.fx.flash, c.kill ? 0.2 : 0.08)
      })
      // feathers of light settle over both
      motes(c, Q.copy(mid).setY(H.y + 18), 2, 14, 1.15, 1.35, 1.6, { vy: -2.2, life: 2.2, size: 0.55, drift: 1.2 })
      // home again in a blur (the sequence hands back with the machine where the field has it)
      if (t > HOME) {
        const k = eIO(win(t, HOME, END - 0.08))
        p.lerpVectors(land, H, k)
        if (k > 0 && k < 1) ribbon(c, prev, p, 2.6, cr, cg, cb, 0.35)
        c.look.letterbox = 1 - 0.4 * k
      }
    }
  },
}
