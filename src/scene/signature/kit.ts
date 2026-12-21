// Small shared pieces for the signature sequences: easing, shot placement, recurring effects.
import * as THREE from 'three'
import { R } from '../util'
import { COMM, planComms, type CommCue } from './comms'
import type { SigCtx } from './types'

/** 0..1 progress of t through [a, b] */
export const win = (t: number, a: number, b: number): number => Math.min(1, Math.max(0, (t - a) / Math.max(1e-6, b - a)))
export const eIn = (k: number): number => k * k
export const eIn3 = (k: number): number => k * k * k
export const eOut = (k: number): number => 1 - (1 - k) * (1 - k)
export const eOut3 = (k: number): number => 1 - (1 - k) ** 3
export const eIO = (k: number): number => k * k * (3 - 2 * k)
export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k
/** a decaying kick: 1 at t = at, about 0 after `len` */
export const kick = (t: number, at: number, len: number): number => (t < at ? 0 : Math.exp(-((t - at) / Math.max(1e-3, len)) * 4))

/** p = base + (dir*f + side*s + up*u) * c.k (shot offsets in the attacker's own frame, in machine-relative units) */
export function at(out: THREE.Vector3, c: SigCtx, base: THREE.Vector3, f: number, s: number, u: number): THREE.Vector3 {
  return out.copy(base).addScaledVector(c.dir, f * c.k).addScaledVector(c.side, s * c.k).setY(base.y + u * c.k)
}

/** heading (rotation about Y) for a ground direction */
export const yawOf = (d: THREE.Vector3): number => Math.atan2(-d.z, d.x)

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)

/** a lens-glint star: four rays in the camera's view plane and a core glow */
export function glint(c: SigCtx, p: THREE.Vector3, size: number, r: number, g: number, b: number, life = 0.35): void {
  const fx = c.fx
  _f.copy(c.cam.target).sub(c.cam.pos).normalize()
  _r.crossVectors(_f, UP).normalize(); _u.crossVectors(_r, _f).normalize()
  const rays: [number, number, number][] = [[1, 0, 1], [0, 1, 1], [0.7, 0.7, 0.45], [0.7, -0.7, 0.45]]
  for (const [x, y, k] of rays) {
    _a.copy(_r).multiplyScalar(x * size * k).addScaledVector(_u, y * size * k)
    fx.streaks.add({ a0: _b.copy(p).sub(_a).clone(), b0: p.clone().add(_a), width: size * 0.07, width1: size * 0.02, life, r: r * 2, g: g * 2, b: b * 2, fadeEnds: true, hold: 0.25 })
  }
  fx.glow(p, size * 0.9, r * 1.6, g * 1.6, b * 1.6, life * 0.8, 1)
}

/** light motes shed into the air (feathers of light, embers): `count` this frame around p */
export function motes(c: SigCtx, p: THREE.Vector3, count: number, spread: number, r: number, g: number, b: number, o: { vy?: number; life?: number; size?: number; drift?: number; gravity?: number } = {}): void {
  const n = c.fx.n(count)
  for (let i = 0; i < n; i++) {
    const d = o.drift ?? 1.5
    c.fx.add.emit({
      x: p.x + R.sym(spread), y: p.y + R.sym(spread * 0.6), z: p.z + R.sym(spread),
      vx: R.sym(d), vy: (o.vy ?? 1.2) * (0.6 + R.next() * 0.8), vz: R.sym(d),
      life: (o.life ?? 1.2) * (0.6 + R.next() * 0.6), size0: o.size ?? 0.45, size1: (o.size ?? 0.45) * 0.3,
      r0: r, g0: g, b0: b, r1: r * 0.5, g1: g * 0.5, b1: b * 0.6, a0: 0.9, drag: 1.2, gravity: o.gravity ?? 0, spin: R.sym(3),
    })
  }
}

/** a ribbon from a to b (trails between two frames of a fast move) */
export function ribbon(c: SigCtx, a: THREE.Vector3, b: THREE.Vector3, width: number, r: number, g: number, bl: number, life: number, core = true): void {
  if (a.distanceToSquared(b) < 1e-4) return
  c.fx.streaks.add({ a0: a.clone(), b0: b.clone(), width, width1: width * 0.35, life, r: r * 1.4, g: g * 1.4, b: bl * 1.4, alpha: 0.8, fadeEnds: false })
  if (core) c.fx.streaks.add({ a0: a.clone(), b0: b.clone(), width: width * 0.3, life: life * 0.7, r: 2, g: 2, b: 2, alpha: 1 })
}

/** a dust and grit ring where something heavy meets the ground */
export function dust(c: SigCtx, p: THREE.Vector3, r1: number, strength = 1): void {
  const fx = c.fx
  fx.ring(_a.set(p.x, 0.2, p.z), 0xd8ccb0, r1 * 0.15, r1, 0.7, 0.75 * strength)
  if (fx.q.smoke) {
    const n = fx.n(Math.round(14 * strength))
    for (let i = 0; i < n; i++) {
      const th = R.next() * 6.283, sp = r1 * (0.6 + R.next() * 0.6)
      fx.smoke.emit({ x: p.x + Math.cos(th) * 2, y: 0.6, z: p.z + Math.sin(th) * 2, vx: Math.cos(th) * sp, vy: R.range(0.5, 2.5), vz: Math.sin(th) * sp, life: R.range(1.0, 1.8), size0: 2.2, size1: 6.5, r0: 0.42, g0: 0.38, b0: 0.32, r1: 0.3, g1: 0.28, b1: 0.25, a0: 0.5, drag: 2.6, spin: R.sym(1) })
    }
  }
}

/** fills `c.call` from the line playing now. Lines play as a queue (see ./comms): each is typed out, held long enough
 * to read, and gone before the next one slides in; a shout lands whole on its own beat. */
export function comms(c: SigCtx, cues: readonly CommCue[]): void {
  const t = c.t, call = c.call
  call.text = ''; call.k = 0; call.a = 0; call.reveal = 0; call.shout = 0
  const l = planComms(cues).find(s => t >= s.start && t < s.end)
  if (!l) return
  call.text = l.text; call.side = l.side; call.pos = l.pos
  call.k = eOut3(win(t, l.start, l.start + (l.shout ? COMM.shoutEnter : COMM.enter)))
  call.a = 1 - win(t, l.out, l.end)
  call.reveal = l.shout ? 1 : win(t, l.start + COMM.lead, l.shown)
  call.shout = l.shout ? 0.3 + 0.7 * kick(t, l.start, 0.45) : 0
}

/** a camera point on a circle round `center` in the attacker's frame: angle 0 on the flank, +pi/2 towards the target,
 * -pi/2 behind the attacker; radius and height in machine-relative units (times c.k) */
export function orbit(out: THREE.Vector3, c: SigCtx, center: THREE.Vector3, ang: number, rad: number, up: number): THREE.Vector3 {
  return out.copy(center).addScaledVector(c.side, Math.cos(ang) * rad * c.k).addScaledVector(c.dir, Math.sin(ang) * rad * c.k).setY(center.y + up * c.k)
}

/** energy drawn in to a point from a shrinking shell round it (charge-ups) */
export function converge(c: SigCtx, p: THREE.Vector3, count: number, rad: number, r: number, g: number, b: number, life = 0.3, size = 0.35): void {
  const n = c.fx.n(count)
  for (let i = 0; i < n; i++) {
    const th = R.next() * 6.283, ph = R.sym(1.2)
    _a.set(Math.cos(th) * Math.cos(ph), Math.sin(ph), Math.sin(th) * Math.cos(ph)).multiplyScalar(rad)
    const sp = 1 / life
    c.fx.add.emit({ x: p.x + _a.x, y: p.y + _a.y, z: p.z + _a.z, vx: -_a.x * sp, vy: -_a.y * sp, vz: -_a.z * sp, life, size0: size, size1: size * 0.3, r0: r, g0: g, b0: b, a0: 0.9, drag: 0 })
  }
}
