// GANNET, "Diver's Edge" (Concord brawler: a blade on each forearm, rigid wing binders, built to fall).
// Direction (docs/signatures/gannet.md): the seabird plunge. It climbs in a wide spiral with vanes of light spread off
// its binders, catching the light in three stages, each turn higher and brighter; at the top it folds the vanes tight,
// tips over head-down with the blades crossed, and drops in a corkscrew, a spinning star of light seen from the ground
// straight below. The last spin crawls in slow motion, the hit throws up a crown of light like the splash of a diver
// entering water, and it rises out of the crown and somersaults back to its spot.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, converge, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, orbit, ribbon, win, yawOf } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), W = new THREE.Vector3(), C = new THREE.Vector3()
const BU = new THREE.Vector3(), BF = new THREE.Vector3(), BL = new THREE.Vector3(), E = new THREE.Euler()
const UP = new THREE.Vector3(0, 1, 0)
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _a = new THREE.Vector3()
const NAME = "Diver's Edge"

// the beats (seconds)
const CLIMB = 0.7, STAGES = [1.15, 2.0, 2.85] as const, APEX = 3.4, FOLD = 3.8, TIP = 4.0, DROP = 4.6, SLOW = 5.85, SNAP = 6.9, HIT = 7.0
const RISE = 7.65, FLY = 8.3, LAND = 9.1, END = 9.7
/** apex height and the corkscrew's widest turn, in machine-relative units */
const APEX_U = 36, HELIX = 7

/** world time this frame: slow at the top, a crawl through the last spin, the hit-stop and the slow open */
function worldAt(t: number): number {
  if (t < APEX) return 1
  if (t < DROP) return 0.35
  if (t < SLOW) return 1
  if (t < SNAP) return 0.05
  if (t < HIT) return 1
  if (t < HIT + 0.08) return 0.02
  if (t < HIT + 0.55) return 0.35
  return 1
}

/** the climbing spiral: from home, out wide and round, tightening onto the apex above the dive point */
function climb(c: SigCtx, u: number, out: THREE.Vector3, ctr?: THREE.Vector3): THREE.Vector3 {
  const k = c.k
  const a = -Math.PI / 2 + Math.PI * 2 * 1.45 * (0.4 * u * u + 0.6 * u)
  const rr = 14 * k * Math.pow(Math.sin(Math.PI * u), 0.8)
  C.lerpVectors(c.home, c.v('D'), eIO(u))
  out.copy(C).addScaledVector(c.side, Math.cos(a) * rr).addScaledVector(c.dir, Math.sin(a) * rr)
  out.y = c.home.y + APEX_U * k * (0.85 * eIO(u) + 0.15 * u)
  if (ctr) ctr.copy(C).setY(out.y)
  return out
}

/** the corkscrew: the lead point (the crossed blades) on a helix that opens and closes round the line to the target */
function fall(c: SigCtx, q: number, out: THREE.Vector3): THREE.Vector3 {
  const A = c.v('A'), Le = c.v('Le')
  const rr = HELIX * c.k * Math.pow(Math.sin(Math.PI * Math.min(1, q)), 0.85)
  const ph = Math.PI * 2 * 2.1 * q
  out.lerpVectors(A, Le, q)
  out.addScaledVector(c.side, Math.cos(ph) * rr).addScaledVector(c.dir, Math.sin(ph) * rr)
  out.y = lerp(A.y, Le.y, q)
  return out
}
/** the fall's progress: accelerating to 80%, the last spin crawls, the snap into the hit */
function fallK(t: number): number {
  if (t < SLOW) { const u = win(t, DROP, SLOW); return 0.8 * (0.55 * eIn(u) + 0.45 * u) }
  if (t < SNAP) return 0.8 + 0.15 * win(t, SLOW, SNAP)
  return 0.95 + 0.05 * eIn(win(t, SNAP, HIT))
}
/** the spin about its own long axis (radians): winding up through the fall, one slow turn in the crawl */
function spinAt(t: number): number {
  const Td = SLOW - DROP, a = Math.min(t, SLOW) - DROP
  let s = 1.6 * a + 1.4 * a * a / Td
  if (t > SLOW) s += 0.45 * (Math.min(t, SNAP) - SLOW)
  if (t > SNAP) s += 4 * (t - SNAP)
  return s * Math.PI * 2
}

/** the machine's own axes this frame (from the pose just written): up the body, forward out of the chest, to its right */
function axes(c: SigCtx): void {
  E.set(c.pose.roll, c.pose.yaw, c.pose.pitch, 'YZX')
  BU.set(0, 1, 0).applyEuler(E); BF.set(1, 0, 0).applyEuler(E); BL.set(0, 0, 1).applyEuler(E)
}

/** a star of light whose rays turn with `ang` (in the camera's view plane) */
function star(c: SigCtx, p: THREE.Vector3, size: number, ang: number, r: number, g: number, b: number, life: number): void {
  _f.copy(c.cam.target).sub(c.cam.pos).normalize()
  _r.crossVectors(_f, UP)
  if (_r.lengthSq() < 1e-3) _r.copy(c.side)
  _r.normalize(); _u.crossVectors(_r, _f).normalize()
  for (let i = 0; i < 4; i++) {
    const a = ang + (i * Math.PI) / 4, len = size * (i % 2 === 0 ? 1 : 0.5)
    _a.copy(_r).multiplyScalar(Math.cos(a) * len).addScaledVector(_u, Math.sin(a) * len)
    c.fx.streaks.add({ a0: p.clone().sub(_a), b0: p.clone().add(_a), width: size * 0.08, width1: size * 0.02, life, r: r * 2, g: g * 2, b: b * 2, fadeEnds: true })
  }
  c.fx.glow(p, size * 0.8, r * 1.6, g * 1.6, b * 1.6, Math.max(life, 0.02), 1)
}

/** vanes of light off the wing binders, `len` machine units each side; writes the two tips */
function vanes(c: SigCtx, len: number, bright: number, life: number, tipL: THREE.Vector3, tipR: THREE.Vector3): void {
  const k = c.k, p = c.pose.pos
  axes(c)
  W.copy(p).addScaledVector(BU, 5.4 * k).addScaledVector(BF, -0.9 * k)
  for (const s of [-1, 1]) {
    const root = Q.copy(W).addScaledVector(BL, s * 1.3 * k).clone()
    const tip = (s < 0 ? tipL : tipR).copy(root).addScaledVector(BL, s * len * k).addScaledVector(BU, len * 0.2 * k).addScaledVector(BF, -len * 0.32 * k)
    if (len < 0.2) continue
    const cr = c.col.r * bright, cg = c.col.g * bright, cb = c.col.b * bright
    const sp = Math.min(1, len / 6)
    // the leading edge, bright, with a white core
    c.fx.streaks.add({ a0: root, b0: tip.clone(), width: 1.6 * k, width1: 0.25 * k, life, r: cr * 1.3, g: cg * 1.4, b: cb * 1.8, alpha: 0.85 })
    c.fx.streaks.add({ a0: root, b0: tip.clone(), width: 0.4 * k, width1: 0.08 * k, life, r: 2 * bright, g: 2.1 * bright, b: 2.3 * bright })
    // the trailing edge closes the wing
    const tr = root.clone().addScaledVector(BF, -1.4 * k).addScaledVector(BU, -1.3 * k)
    c.fx.streaks.add({ a0: tr, b0: tip.clone(), width: 0.9 * k, width1: 0.2 * k, life, r: cr * 0.9, g: cg * 1.0, b: cb * 1.4, alpha: 0.6 })
    // feathers of light standing back off the trailing edge, longest at the middle of the span
    for (let i = 1; i <= 5; i++) {
      const f = i / 5.6
      _a.copy(tr).lerp(tip, f)
      const fl = (1.2 + 2.2 * Math.sin(Math.PI * f)) * k * sp
      c.fx.streaks.add({ a0: _a.clone(), b0: _a.clone().addScaledVector(BF, -fl).addScaledVector(BU, -0.35 * fl), width: 0.55 * k, width1: 0.08 * k, life, r: cr * 1.3, g: cg * 1.45, b: cb * 1.9, alpha: 0.7 })
    }
    if (len > 2) c.fx.glow(tip, 2.2 * k * sp, cr * 1.6, cg * 1.7, cb * 2, life, 0.9)
  }
}

function verdict(o: CommContext): string {
  if (o.kill) return 'Door is open.'
  if (o.braced) return 'They held. Barely.'
  if (o.timing === 'perfect') return 'Clean entry.'
  if (o.timing === 'good') return 'Good fall.'
  return 'Too much splash.'
}

export const gannet: SignatureDef = {
  chassis: 'gannet',
  label: 'Seabird Plunge',
  duration: END,
  hitAt: HIT,
  lines: o => [
    { at: 0.3, text: 'Vanes open. Going up.', side: 'l', pos: 'bottom' },
    { at: 2.4, text: 'Fold. Fall. Mean it.', side: 'r', pos: 'bottom' },
    { at: DROP - 0.05, text: `${o.name || NAME}!`, side: 'r', pos: 'bottom', shout: true },
    { at: HIT + 0.55, text: verdict(o), side: 'l', pos: 'bottom' },
  ],
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir, S = c.side, k = c.k
    const cr = c.col.r, cg = c.col.g, cb = c.col.b
    // fixed marks for this run
    const Tg = c.v('Tg').set(T.x, H.y, T.z)
    const D = c.v('D').copy(Tg).addScaledVector(F, -5 * k)
    const A = c.v('A').copy(D).setY(H.y + APEX_U * k)
    const Le = c.v('Le').copy(Tg).addScaledVector(F, -3.6 * k).setY(T.y + 3 * k)
    const kneel = c.v('kneel').copy(Tg).addScaledVector(F, -6 * k)
    const p = c.pose.pos
    const flags = c.v('flags'), first = flags.x === 0; flags.x = 1
    const tipL = c.v('tipL'), tipR = c.v('tipR'), pL = c.v('pL'), pR = c.v('pR')
    const lead = c.v('lead'), pLead = c.v('pLead'), b1 = c.v('b1'), b2 = c.v('b2'), pb1 = c.v('pb1'), pb2 = c.v('pb2')
    pL.copy(tipL); pR.copy(tipR); pLead.copy(lead); pb1.copy(b1); pb2.copy(b2)

    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    const world = worldAt(t)
    c.look.dim = 0.22; c.look.desat = 0; c.look.tint = null; c.look.letterbox = 1; c.look.lines = 0; c.look.invert = 0; c.look.world = world
    c.push.set(0, 0, 0)
    /** a per-frame streak's life (fx time runs at world speed: this keeps it one or two frames long) */
    const fl = (x: number): number => x * Math.max(0.02, world)

    // ---- title card: in over the opening, gone as the first turn lights (the lift-off keeps the machine under it) ----
    c.title.text = c.name || NAME; c.title.sub = 'GANNET'; c.title.style = 'sky'; c.title.color = '#8fe6ff'
    c.title.k = eOut3(win(t, 0.1, 0.32)); c.title.a = 1 - win(t, 1.2, 1.4)
    comms(c, gannet.lines(c))

    const nozzles = (scale: number, sparks: number): void => {
      for (const n of c.src.model.nozzles) { n.getWorldPosition(Q); c.fx.glow(Q, scale, cr * 1.3, cg * 1.3, cb * 1.7, 0.08, 0.95); if (sparks) c.fx.sparks(Q, sparks, cr, cg, cb * 1.4, 7, 0.3, 0.16) }
    }
    // the vane length through the climb: each stage spreads them wider
    const stageN = STAGES.filter(a => t >= a).length
    const vaneLen = (): number => {
      let v = t < STAGES[0] ? 2.5 * eIO(win(t, CLIMB, STAGES[0])) : 4.5 + 2.6 * (stageN - 1)
      for (const a of STAGES) v += 1.6 * kick(t, a, 0.35)
      return v
    }

    if (t < CLIMB) {
      // 1 OPENING: low behind its shoulder, looking up past it at the empty sky it is about to climb into
      const kk = win(t, 0, CLIMB)
      p.copy(H); p.y -= 0.7 * k * eIO(win(t, 0.3, CLIMB))
      c.pose.pitch = 0.1 * eIO(win(t, 0.3, CLIMB))
      at(c.cam.pos, c, H, -13, 17, 0.8); at(c.cam.target, c, H, 3, 0, 6.5 + 2 * kk)
      c.cam.fov = lerp(46, 42, eIO(kk)); c.cam.roll = -0.08
      c.look.lines = 0.3
      c.once('open', 0.04, () => { c.fx.ring(P.set(H.x, 0.2, H.z), 0x9fe8ff, 2, 12, 0.5, 0.8); c.sound('strike.windup') })
      vanes(c, 1.2 * eIO(win(t, 0.25, CLIMB)), 0.8, fl(0.06), tipL, tipR)
      motes(c, P.copy(H).setY(H.y + 1), 1, 6, 1.1, 1.3, 1.5, { vy: 3, life: 1.1, size: 0.4 })
      c.once('clip-jump', CLIMB - 0.15, () => c.play('jump'))
    } else if (t < APEX) {
      // 2 THE CLIMB, THREE TURNS: a wide spiral up, vanes spread and catching the light, each turn higher and brighter
      const u = win(t, CLIMB, APEX)
      const ctr = c.v('ctr'), tan = c.v('tan')
      climb(c, u, p, ctr)
      climb(c, Math.min(1, u + 0.01), Q)
      tan.copy(Q).sub(p); tan.y = 0
      const face = eIO(win(u, 0.8, 1))
      let yaw = tan.lengthSq() > 1e-6 ? yawOf(tan) : c.yaw
      let dy = c.yaw - yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); yaw += dy * face
      c.pose.yaw = yaw
      // bank into the turn
      if (tan.lengthSq() < 1e-6) tan.copy(F)
      tan.normalize()
      // the spiral turns one way: the inside of the turn is the same side all the way up
      _r.copy(F).cross(UP)
      const inward = Math.sign(-S.dot(_r)) || 1
      c.pose.roll = inward * 0.55 * (1 - face) * win(u, 0, 0.12)
      c.pose.pitch = -0.3 * (1 - face)
      const len = vaneLen()
      vanes(c, len, 1 + 0.25 * stageN, fl(0.06), tipL, tipR)
      // twin contrails off the vane tips draw the helix
      if (t > CLIMB + 0.35) { ribbon(c, pL, tipL, 0.9 * k, cr, cg, cb * 1.2, 1.8, false); ribbon(c, pR, tipR, 0.9 * k, cr, cg, cb * 1.2, 1.8, false) }
      nozzles(2 + stageN * 1.2, stageN)
      c.once('lift', CLIMB, () => {
        dust(c, H, 20, 1.2); c.fx.ring(P.set(H.x, 0.25, H.z), 0x9fe8ff, 2, 24, 0.45, 0.85)
        c.fx.flash = Math.max(c.fx.flash, 0.08); c.fx.shake = Math.max(c.fx.shake, 0.5)
        c.sound('launch.whoosh')
      })
      for (const [i, a] of STAGES.entries()) {
        c.once(`stage${i}`, a, () => {
          // a ring of air round the spiral at its height, a glint where the light catches the vane, a harder shake each turn
          climb(c, win(a, CLIMB, APEX), P, C)
          c.fx.ring(C, 0xbff4ff, 3, (16 + i * 8) * k, 0.6, 0.85)
          glint(c, i % 2 === 0 ? tipR : tipL, 6 + i * 3, 1.0, 1.05, 1.1, 0.45)
          c.fx.glow(P.copy(p).addScaledVector(UP, 5 * k), 6 + i * 3, cr * 2, cg * 2, cb * 2.3, 0.25, 1)
          c.fx.sparks(P, 14 + i * 8, cr * 1.4, cg * 1.4, cb * 1.8, 10, 0.5, 0.18)
          c.fx.flash = Math.max(c.fx.flash, 0.05 + i * 0.04); c.fx.shake = Math.max(c.fx.shake, 0.25 + i * 0.17)
          c.sound(i === 0 ? 'ability' : 'strike.segment')
        })
      }
      if (t < 1.55) {
        // 2a lift-off: from the ground, wide, as it swings out and starts to circle. Framed on the air above its head,
        // so the machine rides the lower half of the frame, clear of the title card at the top
        at(c.cam.pos, c, H, -4, 26, 1.2); c.cam.target.copy(p).setY(p.y + 7 * k).lerp(P.copy(H).setY(H.y + 9 * k), 0.3)
        c.cam.fov = 50; c.cam.roll = 0.05
        c.look.lines = 0.3
      } else if (t < 2.45) {
        // 2b alongside: riding the outside of the turn with it, the vanes spread across the frame
        const r = _f.copy(p).sub(ctr).setY(0)
        if (r.lengthSq() < 1e-4) r.copy(S)
        r.normalize()
        c.cam.pos.copy(p).addScaledVector(r, 15 * k).addScaledVector(tan, -6 * k); c.cam.pos.y = p.y + 3.5 * k
        c.cam.target.copy(p).addScaledVector(tan, 2 * k); c.cam.target.y = p.y + 4.5 * k
        c.cam.fov = 44; c.cam.roll = -0.12
        c.look.lines = 0.45; c.look.tint = [0.95, 1.0, 1.08]
      } else {
        // 2c the helix: far out and low, the whole spiral of contrail standing on the field
        at(c.cam.pos, c, D, -6, 34, 5); c.cam.target.copy(D).setY(lerp(H.y + 12 * k, p.y, 0.7))
        c.cam.fov = lerp(52, 46, win(t, 2.45, APEX)); c.cam.roll = 0.04
        c.look.lines = 0.55; c.look.tint = [0.94, 1.0, 1.1]
      }
    } else if (t < DROP) {
      // 3 THE FOLD: it hangs at the top in slow light, folds the vanes tight, tips over head-down, the blades cross
      const kk = win(t, APEX, DROP)
      const tip = eIO(win(t, TIP, DROP - 0.08))
      c.pose.pitch = -Math.PI * tip
      axes(c)
      // turn about the middle of the body, not the feet
      P.copy(A).setY(A.y + (1.5 * eOut(win(t, APEX, TIP)) + 4) * k)
      p.copy(P).addScaledVector(BU, -4 * k)
      const len = t < FOLD ? vaneLen() + 1.5 * eOut(win(t, APEX, FOLD)) : (vaneLen() + 1.5) * (1 - eIn(win(t, FOLD, FOLD + 0.16)))
      vanes(c, len, 1.8, fl(0.06), tipL, tipR)
      if (t < FOLD + 0.2) { ribbon(c, pL, tipL, 0.9 * k, cr, cg, cb * 1.2, 1.2, false); ribbon(c, pR, tipR, 0.9 * k, cr, cg, cb * 1.2, 1.2, false) }
      c.cam.pos.copy(P).addScaledVector(S, 25 * k).addScaledVector(F, -5 * k); c.cam.pos.y = P.y - 1 * k
      c.cam.target.copy(P)
      c.cam.fov = lerp(42, 34, eIO(kk)); c.cam.roll = 0.1
      c.look.desat = 0.3; c.look.tint = [0.9, 1.0, 1.14]; c.look.lines = 0.2 + 0.6 * win(t, TIP, DROP)
      c.once('fold', FOLD, () => {
        c.fx.glow(W, 6, cr * 2, cg * 2, cb * 2.4, 0.3, 1); c.fx.flash = Math.max(c.fx.flash, 0.08); c.fx.shake = Math.max(c.fx.shake, 0.5)
        c.sound('weapon.shield')
      })
      if (t > FOLD && t < FOLD + 0.3) converge(c, W, 4, 9, cr * 1.4, cg * 1.4, cb * 1.8, 0.25, 0.4)
      c.once('clip-melee', TIP + 0.1, () => c.play('melee'))
      c.once('cross', DROP - 0.2, () => {
        // the blades cross in front of the head: an X of light and a glint
        axes(c)
        P.copy(p).addScaledVector(BU, 8.3 * k)
        for (const s of [-1, 1]) {
          const a0 = P.clone().addScaledVector(BL, 3 * k).addScaledVector(BF, s * 3 * k), b0 = P.clone().addScaledVector(BL, -3 * k).addScaledVector(BF, -s * 3 * k)
          c.fx.streaks.add({ a0, b0, width: 0.9, width1: 0.2, life: 0.5, r: 2.2, g: 2.4, b: 2.7, hold: 0.4, fadeEnds: true })
        }
        glint(c, P, 3.5, 0.8, 1.0, 1.2, 0.45); c.fx.flash = Math.max(c.fx.flash, 0.05)
        c.sound('weapon.blade.swing')
      })
      lead.copy(p).addScaledVector(BU, 8.3 * k)
    } else if (t < HIT) {
      // 4 THE CORKSCREW: head-down, spinning, down a helix onto the target; 5 the last spin crawls
      const q = fallK(t), spin = spinAt(t)
      fall(c, q, lead)
      c.pose.pitch = -Math.PI + 0.12
      c.pose.yaw = c.yaw + spin
      axes(c)
      p.copy(lead).addScaledVector(BU, -8.3 * k)
      // the crossed blades turn with it: their two edges draw a double helix
      const X = P.copy(lead).addScaledVector(BU, 0.4 * k)
      b1.copy(X).addScaledVector(BL, 2.4 * k); b2.copy(X).addScaledVector(BL, -2.4 * k)
      const slow = t >= SLOW && t < SNAP
      // (kept thin and short-lived: the falling machine itself must stay readable inside its own light)
      if (t > DROP + 0.04) {
        ribbon(c, pb1, b1, (slow ? 0.6 : 0.8) * k, cr, cg, cb * 1.2, slow ? 0.12 : 0.55, true)
        ribbon(c, pb2, b2, (slow ? 0.6 : 0.8) * k, cr, cg, cb * 1.2, slow ? 0.12 : 0.55, true)
        ribbon(c, pLead, lead, 1.4 * k, cr * 0.7, cg * 0.8, cb * 1.0, slow ? 0.1 : 0.4, false)
      }
      for (const s of [-1, 1]) c.fx.streaks.add({ a0: X.clone().addScaledVector(BL, 2.6 * k).addScaledVector(BF, s * 2.6 * k), b0: X.clone().addScaledVector(BL, -2.6 * k).addScaledVector(BF, -s * 2.6 * k), width: 0.3 * k, width1: 0.08 * k, life: fl(0.06), r: 1.9, g: 2.1, b: 2.4, fadeEnds: true })
      c.once('drop', DROP, () => { c.sound('launch.whoosh'); c.fx.ring(P.copy(A), 0xdff8ff, 1, 14 * k, 0.4, 0.8); c.fx.flash = Math.max(c.fx.flash, 0.1) })
      c.once('drop-swing', DROP + 0.7, () => c.sound('weapon.blade.swing'))
      if (t < SLOW) {
        // from the ground just off the line below it: a spinning star falling at the lens, the machine inside it
        const kk = win(t, DROP, SLOW)
        star(c, X, (3 + 1.6 * kk) * k, -spin * 0.5, cr, cg * 1.05, cb * 1.2, fl(0.06))
        P.copy(D).addScaledVector(S, 7 * k).addScaledVector(F, -4 * k).setY(H.y + 0.6 * k)
        c.cam.pos.copy(P); c.cam.target.copy(lead).lerp(P.copy(A).setY(lead.y), 0.3)
        // long lens at the top, widening as it comes: the machine reads large from the start and rushes the frame
        c.cam.fov = lerp(40, 58, eIn(kk)); c.cam.roll = 0.5 * kk
        c.look.lines = 1; c.look.tint = [0.92, 1.0, 1.1]
        motes(c, X, 2, 2, 1.2, 1.4, 1.6, { vy: 9, life: 1.0, size: 0.5, drift: 3 })
      } else {
        // bullet time from the flank: the target below, the star turning slowly over it
        const k2 = win(t, SLOW, SNAP)
        star(c, X, 5.5 * k, -spin * 0.5, cr * 1.2, cg * 1.25, cb * 1.4, fl(0.06))
        const mid = Q.copy(lead).lerp(Tg, 0.5); mid.y = H.y + (lead.y - H.y + 8 * k) * 0.5
        orbit(c.cam.pos, c, mid, lerp(-0.25, 0.3, eIO(k2)), 36, -3); c.cam.target.copy(mid)
        c.cam.fov = t < SNAP ? lerp(48, 42, k2) : lerp(42, 36, win(t, SNAP, HIT)); c.cam.roll = lerp(0.06, -0.04, k2)
        c.look.desat = 0.45; c.look.tint = [0.88, 0.99, 1.14]
        const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.5, 0.22) + 0.9 * kick(t, SLOW + 0.9, 0.18)
        c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.24 + 0.12 * beat
        c.once('slow', SLOW, () => { c.fx.ring(X.clone(), 0xdff8ff, 1, 10 * k, 0.5, 0.7); c.sound('strike.windup') })
        // the air ripples under it, and the ground below trembles like a surface about to be broken
        for (const a of [SLOW + 0.3, SLOW + 0.65]) c.once(`ripple${a}`, a, () => c.fx.ring(P.copy(lead).setY(lead.y - 2 * k), 0xbff4ff, 0.5, 7 * k, 0.6, 0.5))
        for (const a of [SLOW + 0.1, SLOW + 0.45, SLOW + 0.8]) c.once(`surface${a}`, a, () => c.fx.ring(P.set(T.x, 0.3, T.z), 0x8fe6ff, 2 * k, 9 * k, 0.8, 0.6))
        c.once('last-glint', SNAP - 0.12, () => { glint(c, X, 8, 1.0, 1.0, 1.0, 0.3); c.fx.flash = Math.max(c.fx.flash, 0.05) })
        if (c.braced) c.once('guard', SLOW + 0.4, () => c.playTarget('guard'))
        if (t >= SNAP) c.look.lines = 1
      }
    } else {
      // 6 THE CROWN: it is down and kneeling in the splash; a ring wall of light rises and falls outward
      const s = c.power
      if (t < RISE) {
        const sq = kick(t, HIT, 0.5)
        p.copy(kneel); p.y -= (1.3 * eOut(win(t, HIT, HIT + 0.08)) * (1 - 0.5 * win(t, HIT + 0.3, RISE))) * k
        c.pose.pitch = 0.2 + 0.1 * sq
      } else if (t < FLY) {
        // 7 OUT OF THE CROWN: straight up, the vanes opening again, light running off it
        const u = win(t, RISE, FLY)
        p.copy(kneel); p.y += lerp(-0.65, 9, eOut(u)) * k
        c.pose.pitch = 0.15 * (1 - u)
        vanes(c, 7 * eOut(u), 1.4, fl(0.06), tipL, tipR)
        motes(c, P.copy(p).setY(p.y + 4 * k), 2, 3, 1.1, 1.35, 1.6, { vy: -4, life: 1.1, size: 0.5, gravity: 10 })
        if (u < 0.6) c.fx.streaks.add({ a0: P.copy(kneel).setY(H.y).clone(), b0: P.copy(p).setY(p.y + 2 * k).clone(), width: 3 * k * (1 - u), width1: 0.6 * k, life: fl(0.06), r: cr * 1.6, g: cg * 1.7, b: cb * 2, alpha: 0.7 })
        c.once('rise', RISE, () => { c.sound('launch.whoosh'); c.fx.ring(P.copy(kneel).setY(0.3), 0xdff8ff, 1, 12 * k, 0.5, 0.8) })
      } else if (t < LAND) {
        // 8 HOME: a back somersault in one arc, vanes half open and drawing the circle
        const u = eIO(win(t, FLY, LAND))
        c.pose.pitch = Math.PI * 2 * u
        axes(c)
        P.copy(kneel).setY(H.y + 13 * k).lerp(Q.copy(H).setY(H.y + 4 * k), u)
        P.y += Math.sin(Math.PI * u) * 5 * k
        p.copy(P).addScaledVector(BU, -4 * k)
        vanes(c, 7 - 3 * Math.sin(Math.PI * u), 1.2, fl(0.06), tipL, tipR)
        if (t > FLY + 0.04) { ribbon(c, pL, tipL, 0.7 * k, cr, cg, cb * 1.2, 0.6, false); ribbon(c, pR, tipR, 0.7 * k, cr, cg, cb * 1.2, 0.6, false) }
      } else {
        const u = win(t, LAND, END)
        p.copy(H); p.y -= 0.9 * k * kick(t, LAND, 0.5) * (1 - win(t, END - 0.25, END))
        c.pose.pitch = 0.12 * kick(t, LAND, 0.5)
        vanes(c, 4 * (1 - eIn(u)), 1, fl(0.06), tipL, tipR)
        c.once('land', LAND, () => { dust(c, H, 16, 1.0); c.fx.ring(P.set(H.x, 0.25, H.z), 0x9fe8ff, 2, 16, 0.45, 0.8); c.fx.shake = Math.max(c.fx.shake, 0.45); c.sound('launch.land') })
        c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
      }
      // cameras: a slow low orbit round the crown, then out front of home for the somersault and the landing
      if (t < FLY) {
        const mid = Q.copy(Tg).lerp(kneel, 0.45)
        orbit(c.cam.pos, c, mid, lerp(-0.3, 0.25, eOut(win(t, HIT, FLY))), 34, 2.2)
        c.cam.target.copy(mid).setY(H.y + lerp(4.5, 8, eIO(win(t, RISE, FLY))) * k)
        c.cam.fov = 40; c.cam.roll = 0.04
      } else {
        at(c.cam.pos, c, H, 12, 30, 4.5); c.cam.target.copy(P.copy(p).setY(p.y + 4 * k)).lerp(Q.copy(H).setY(H.y + 4 * k), 0.35 + 0.65 * win(t, LAND - 0.3, END))
        c.cam.fov = lerp(48, 38, eIO(win(t, FLY, END))); c.cam.roll = -0.03
        c.look.desat = 0.1
      }
      c.look.invert = t < HIT + 0.05 ? 1 : 0
      c.badge.k = win(t, HIT + 0.07, HIT + 0.17) * (1 - win(t, FLY + 0.1, FLY + 0.25))
      c.once('hit', HIT, () => {
        c.land(A)
        c.fx.slash(T, F.x, F.z, 9 * s, cr, cg, cb, 0.95, 0.5, 1.1)
        c.fx.after(0.05, () => c.fx.slash(T, F.x, F.z, 8.5 * s, cr, cg, cb, -0.95, 0.5, 1.0))
        c.fx.ring(P.set(T.x, 0.3, T.z), 0xdff8ff, 2, 30 * s, 0.7, 1)
        c.fx.ring(P.set(T.x, 0.3, T.z), 0x8fe6ff, 1, 18 * s, 0.5, 0.9)
        c.fx.explosion(T, 1.4 * s); c.fx.debrisSpray(P.copy(Tg).setY(0.5), 30, 1.0)
        c.fx.flash = Math.max(c.fx.flash, 0.32); c.fx.shake = Math.max(c.fx.shake, 1.4 * s); c.fx.chroma = 1
        c.playTarget(c.braced ? 'guard' : 'hit')
        c.sound('launch.land')
      })
      if (c.kill) c.once('kill-burst', HIT + 0.45, () => { c.fx.explosion(T, 3.6); c.fx.shake = Math.max(c.fx.shake, 1.0); c.fx.flash = Math.max(c.fx.flash, 0.15) })
      // the crown: a ring wall of light round the target, rising, flaring outward and falling back
      const q = (t - HIT) / 1.15
      if (q < 1) {
        const ss = Math.sqrt(s), N = 44, fade = 1 - eIn(q)
        const rc = (2.5 + 14 * eOut(Math.min(1, q * 1.1))) * k * ss
        const hc = 11 * k * ss * Math.pow(Math.sin(Math.PI * Math.min(1, q)), 0.6)
        let prevTop: THREE.Vector3 | null = null
        for (let i = 0; i <= N; i++) {
          const th = (i / N) * Math.PI * 2, spike = i % 4 === 0 ? 1.3 : 1
          const cx = Math.cos(th), cz = Math.sin(th)
          const base = new THREE.Vector3(T.x + cx * rc, 0.2, T.z + cz * rc)
          const top = new THREE.Vector3(T.x + cx * rc * 1.16, H.y + hc * spike, T.z + cz * rc * 1.16)
          if (i < N) c.fx.streaks.add({ a0: base, b0: top, width: 0.9 * k, width1: 0.2 * k, life: fl(0.06), r: 1.3 * fade * cr * 1.4, g: 1.4 * fade * cg * 1.2, b: 1.8 * fade * cb, alpha: 0.75 })
          if (prevTop) c.fx.streaks.add({ a0: prevTop, b0: top, width: 0.45 * k, life: fl(0.06), r: 2 * fade, g: 2.2 * fade, b: 2.5 * fade })
          if (spike > 1 && R.next() < 0.5) c.fx.glow(top, 1.6 * k, 1.6 * fade, 1.8 * fade, 2.1 * fade, fl(0.08), 1)
          prevTop = top
        }
        if (c.timing === 'perfect' && q > 0.12) {
          // a perfect entry throws a second, gold crown inside the first
          const q2 = (q - 0.12) / 0.88, r2 = rc * 0.55, h2 = hc * 0.7 * Math.sin(Math.PI * q2)
          for (let i = 0; i < 24; i++) {
            const th = (i / 24) * Math.PI * 2
            c.fx.streaks.add({ a0: new THREE.Vector3(T.x + Math.cos(th) * r2, 0.2, T.z + Math.sin(th) * r2), b0: new THREE.Vector3(T.x + Math.cos(th) * r2 * 1.1, H.y + h2, T.z + Math.sin(th) * r2 * 1.1), width: 0.6 * k, width1: 0.15 * k, life: fl(0.06), r: 1.9 * fade, g: 1.5 * fade, b: 0.6 * fade, alpha: 0.8 })
          }
        }
        // drops of light thrown off the rim, falling outward
        if (q < 0.7) {
          const n = c.fx.n(8)
          for (let i = 0; i < n; i++) {
            const th = R.next() * Math.PI * 2, sp = R.range(7, 14)
            c.fx.add.emit({ x: T.x + Math.cos(th) * rc * 1.1, y: H.y + hc * R.range(0.6, 1.1), z: T.z + Math.sin(th) * rc * 1.1, vx: Math.cos(th) * sp, vy: R.range(5, 12), vz: Math.sin(th) * sp, life: R.range(0.9, 1.5), size0: 0.6, size1: 0.2, r0: 1.2, g0: 1.45, b0: 1.8, r1: 0.4, g1: 0.6, b1: 0.9, a0: 0.9, drag: 0.6, gravity: 24 })
          }
        }
      }
      c.push.copy(F).multiplyScalar(2.6 * s * (1 - kick(t, HIT, 0.6)) * (1 - win(t, HIT + 0.8, HIT + 1.2)))
      c.push.y = -0.6 * k * kick(t, HIT + 0.02, 0.4)
    }
    if (first) { pL.copy(tipL); pR.copy(tipR) }
  },
}
