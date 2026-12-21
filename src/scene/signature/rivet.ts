// RIVET, "Weld Line" (Vesper League brawler: a large claw on the right arm, heavy and slow).
// Direction (docs/signatures/rivet.md): the grab and weld. It charges in and the claw clamps the target and lifts it off
// its feet; welding torches flare at the claw tips in three stages, each hotter, under a shower of sparks; then a
// point-blank drumming of glowing rivets is punched in a line across the target; the last and biggest one crawls in
// slow motion; it snaps home, the Rivet throws the target away, and the rivet line glows white and pops.
import * as THREE from 'three'
import { R } from '../util'
import { at, comms, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, orbit, ribbon, win } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), W = new THREE.Vector3(), V = new THREE.Vector3()
const NAME = 'Rivet Gun'
const HAZ: [number, number, number] = [1.0, 0.54, 0.12]
const ARC: [number, number, number] = [0.6, 0.85, 1.6]

// the beats (seconds)
const DASH = 0.6, CLAMP = 1.22, WELD = 2.0, DRUM = 4.32, SLOW = 5.9, SNAP = 6.9, HIT = 7.0, THROW = 7.25, LANDS = 7.75
const POP = 7.95, HOME = 8.55, END = 9.7
const WELD_AT = [2.1, 2.72, 3.34]
/** the drum: one rivet every BEAT seconds along the line; the last and biggest one is the hit */
const RIVETS = 12, BEAT = 0.105

function verdict(o: CommContext): string {
  if (o.kill) return 'Scrapped. Mine now.'
  if (o.braced) return 'Tough plating. Huh.'
  if (o.timing === 'perfect') return 'Sealed shut. Nice.'
  if (o.timing === 'good') return "That'll hold."
  return 'Loose rivet. Again.'
}

// ---- run state and the claw arm hold ----
interface Run { holds: Map<string, THREE.Quaternion>; done: boolean; line: THREE.Vector3[]; release: THREE.Vector3; grip: THREE.Vector3; heads: THREE.Mesh[] }
const RUNS = new WeakMap<SigCtx, Run>()
const live = (c: SigCtx): boolean => c.src.root.rotation.order === 'YZX'
const _pq = new THREE.Quaternion(), _rq = new THREE.Quaternion(), _xq = new THREE.Quaternion(), _tq = new THREE.Quaternion(), _t = new THREE.Vector3(), _s = new THREE.Vector3()
const _qa = new THREE.Quaternion()
const IDQ = new THREE.Quaternion(), AZ = new THREE.Vector3(0, 0, 1)
/** the rivet heads: small hot studs left in the plate (the last one bigger); they clear themselves if the film stops */
function makeHeads(c: SigCtx, run: Run): void {
  const geo = new THREE.IcosahedronGeometry(0.17 * c.k, 1)
  for (let i = 0; i <= RIVETS; i++) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 0.7, 0.12), fog: false }))
    m.visible = false; m.frustumCulled = false; m.renderOrder = 16
    if (i === RIVETS) m.scale.setScalar(2.6)
    m.onBeforeRender = () => { if (!live(c) || run.done) dropHeads(run) }
    run.heads.push(m); c.fx.group.add(m)
  }
}
function dropHeads(run: Run): void {
  if (!run.heads.length) return
  const geo = run.heads[0]!.geometry
  for (const m of run.heads) { m.removeFromParent(); (m.material as THREE.Material).dispose() }
  geo.dispose(); run.heads.length = 0
}
/** lay an extra rotation (machine frame: x forward, y up, z across) over whatever clip the bone plays */
function patchBone(c: SigCtx, run: Run, name: string): void {
  const root = c.src.model.root
  const bone = root.getObjectByName(name)
  if (!bone || run.holds.has(name)) return
  const q = new THREE.Quaternion()
  run.holds.set(name, q)
  const b = bone as THREE.Object3D & { updateMatrix: () => void }
  let seen = false
  b.updateMatrix = function (this: THREE.Object3D): void {
    // the pose goes live on the frame after the run starts: until then play the clip as it is
    const on = live(c)
    if (on) seen = true
    if (!seen && !run.done && this.parent) { THREE.Object3D.prototype.updateMatrix.call(this); return }
    if (run.done || !on || !this.parent) {
      delete (this as { updateMatrix?: () => void }).updateMatrix
      THREE.Object3D.prototype.updateMatrix.call(this)
      return
    }
    this.parent.matrixWorld.decompose(_t, _pq, _s)
    root.matrixWorld.decompose(_t, _rq, _s)
    _xq.copy(_pq).invert().multiply(_rq).multiply(q).multiply(_rq.invert()).multiply(_pq)
    _tq.copy(_xq).multiply(this.quaternion)
    this.matrix.compose(this.position, _tq, this.scale)
    this.matrixWorldNeedsUpdate = true
  }
}
function setHold(run: Run, name: string, target: THREE.Quaternion, w: number): void {
  run.holds.get(name)?.slerpQuaternions(IDQ, target, Math.max(0, Math.min(1, w)))
}

/** the rivet line across the target's chest (machine-relative offsets from its chest point, across and up): from high
 * on the far side down to low on the near side, the big one in the middle */
const LINE_A = [1.6, 2.0], LINE_B = [-1.7, -0.3], BIG = [0.0, 0.7]
/** lay each rivet on the target's front surface: sample its mesh once, and for each rivet take the front-most point
 * near its place across the chest (a fallback depth when nothing is there) */
function layLine(c: SigCtx, run: Run): void {
  const F = c.dir, S = c.side, k = c.k, T = c.hit
  const spots: [number, number][] = []
  for (let i = 0; i < RIVETS; i++) { const u = i / (RIVETS - 1); spots.push([lerp(LINE_A[0]!, LINE_B[0]!, u) * k, lerp(LINE_A[1]!, LINE_B[1]!, u) * k]) }
  spots.push([BIG[0]! * k, BIG[1]! * k])
  const front = spots.map(() => Infinity)
  const tgt = c.tgt
  if (tgt) {
    tgt.model.root.updateMatrixWorld(true)
    const v = new THREE.Vector3(), r2 = (0.75 * k) ** 2
    tgt.model.root.traverse((o) => {
      const m = o as THREE.SkinnedMesh
      if (!m.isMesh) return
      const pos = m.geometry.attributes.position
      if (!pos) return
      for (let i = 0; i < pos.count; i += 2) {
        v.fromBufferAttribute(pos, i)
        if (m.isSkinnedMesh) m.applyBoneTransform(i, v)
        v.applyMatrix4(m.matrixWorld).sub(T)
        const f = v.dot(F), sd = v.dot(S), y = v.y
        if (f > 0.5 * k) continue
        spots.forEach(([ss, yy], j) => { const ds = sd - ss, dy = y - yy; if (ds * ds + dy * dy < r2 && f < front[j]!) front[j] = f })
      }
    })
  }
  spots.forEach(([ss, yy], j) => {
    const f = Number.isFinite(front[j]!) ? front[j]! - 0.12 * k : -2.0 * k
    run.line.push(new THREE.Vector3().copy(S).multiplyScalar(ss).addScaledVector(F, f).setY(yy))
  })
}
/** a welding torch: a soft wide glare with a hot white core and two flickering streaks, sized by its heat */
function torch(c: SigCtx, p: THREE.Vector3, heat: number, ph: number): void {
  const k = c.k, fl = 0.8 + 0.2 * Math.sin(c.t * 83 + ph) + (R.next() < 0.15 ? 0.25 : 0)
  c.fx.glow(p, (2.2 + 1.3 * heat) * k * fl, ARC[0] * 0.9, ARC[1] * 0.9, ARC[2] * 0.9, 0.1, 0.55)
  c.fx.glow(p, (0.9 + 0.4 * heat) * k * fl, ARC[0] * 2.2, ARC[1] * 2.2, ARC[2] * 2.0, 0.1, 1)
  c.fx.glow(p, (0.35 + 0.12 * heat) * k, 3.0, 3.0, 3.2, 0.1, 1)
  _tf.copy(c.cam.target).sub(c.cam.pos).normalize()
  _tr.crossVectors(_tf, _tu.set(0, 1, 0)).normalize(); _tu.crossVectors(_tr, _tf).normalize()
  const len = (0.9 + 0.75 * heat) * k * fl
  for (const [ax, l] of [[_tr, len], [_tu, len * 0.55]] as const) {
    const d = ax.clone().multiplyScalar(l)
    c.fx.streaks.add({ a0: p.clone().sub(d), b0: p.clone().add(d), width: 0.09 * k, width1: 0.02 * k, life: 0.07, r: ARC[0] * 2.4, g: ARC[1] * 2.4, b: ARC[2] * 2, fadeEnds: true, hold: 0.2 })
  }
}
const _tf = new THREE.Vector3(), _tr = new THREE.Vector3(), _tu = new THREE.Vector3()
/** the torches' own light, flickering on both machines (the last light of the effect pool; nothing explodes in the weld) */
function torchLight(c: SigCtx, p: THREE.Vector3, heat: number): void {
  const L = c.fx.pulses[c.fx.pulses.length - 1]
  if (!L) return
  L.light.position.copy(p); L.light.color.setHex(0xa8c8ff); L.t = 0.2; L.max = 0.2
  L.i = (90 + 70 * heat) * (0.75 + 0.25 * Math.sin(c.t * 71) + (R.next() < 0.12 ? 0.3 : 0))
}

/** the claw arm's raise (radians forward and up from the clip pose) through the film */
function armRaise(t: number): number {
  let a = 1.45 * eOut(win(t, CLAMP - 0.12, CLAMP + 0.08)) // swing up to grab
  a += 0.4 * eIO(win(t, CLAMP + 0.15, CLAMP + 0.6)) // the lift
  a += 0.06 * Math.sin(t * 7) * win(t, WELD, DRUM) // the strain of holding it up
  a -= 0.3 * eIO(win(t, SLOW - 0.35, SLOW)) // rears back for the last one
  a += 0.3 * eIn(win(t, SNAP, HIT)) // and drives it in
  a += 0.6 * eOut(win(t, THROW - 0.1, THROW + 0.12)) // the heave
  return a * (1 - eIO(win(t, THROW + 0.2, HOME + 0.2)))
}

/** the claw tips: a little ahead of the right hand, along the forearm */
function clawTip(c: SigCtx, out: THREE.Vector3): THREE.Vector3 {
  c.node('hand_R', out); c.node('forearm_R', _t)
  _t.subVectors(out, _t); const l = _t.length()
  if (l > 1e-3) out.addScaledVector(_t, (1.6 * c.k) / l)
  return out
}

export const rivet: SignatureDef = {
  chassis: 'rivet',
  label: 'Weld Line',
  duration: END,
  hitAt: HIT,
  lines: o => [
    { at: 0.3, text: 'Hold still.', side: 'l', pos: 'bottom' },
    { at: 2.1, text: 'Bit of a weld here.', side: 'r', pos: 'top' },
    { at: DRUM - 0.12, text: `${o.name || NAME}!`, side: 'l', pos: 'bottom', shout: true },
    { at: HIT + 0.45, text: verdict(o), side: 'l', pos: 'bottom' }, // left: a kill's pilot-retreat card takes the right
  ],
  end(c) { const run = RUNS.get(c); if (run) { run.done = true; dropHeads(run) } },
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir, S = c.side
    const Tg = c.v('Tg'); Tg.set(T.x, H.y, T.z)
    const p = c.pose.pos
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.world = 1; c.look.invert = 0; c.look.letterbox = 1; c.look.lines = 0; c.look.dim = 0.2; c.look.desat = 0; c.look.tint = null
    c.push.set(0, 0, 0)

    let run = RUNS.get(c)
    if (!run) {
      run = { holds: new Map(), done: false, line: [], release: new THREE.Vector3(), grip: new THREE.Vector3(), heads: [] }
      RUNS.set(c, run)
      makeHeads(c, run)
      patchBone(c, run, 'upperarm_R')
      // the rivet line across the target's chest, each rivet laid on its front surface
      layLine(c, run)
    }
    const ru = run
    if (ru.done) return

    // ---- where it stands: the charge in, the grip spot, the walk home ----
    const G = c.v('G'); G.copy(Tg).addScaledVector(F, -7.2 * c.k)
    const prev = c.v('prev'); prev.copy(p.lengthSq() ? p : H)
    if (t < DASH) p.copy(H)
    else if (t < CLAMP) p.lerpVectors(H, G, eIO(win(t, DASH, CLAMP - 0.05)))
    else if (t < HOME) p.copy(G)
    else p.lerpVectors(G, H, eIO(win(t, HOME, END - 0.35)))
    // braced against the weight it holds; a lean into the drum; the charge
    c.pose.pitch = -0.18 * Math.sin(Math.PI * win(t, DASH, CLAMP)) + 0.08 * win(t, CLAMP, CLAMP + 0.4) * (1 - win(t, THROW, THROW + 0.5))
      - 0.05 * win(t, DRUM, SLOW) * (1 - win(t, HIT, HIT + 0.2))
    p.y -= 0.35 * eIO(win(t, CLAMP, CLAMP + 0.4)) * (1 - win(t, THROW, THROW + 0.5))

    // ---- the claw arm ----
    setHold(ru, 'upperarm_R', _qa.setFromAxisAngle(AZ, armRaise(t)), 1)
    const tip = clawTip(c, c.v('tip'))

    // ---- the target: clamped at the claw and lifted, then thrown, then eased back to where the field has it ----
    const grip = eOut(win(t, CLAMP - 0.02, CLAMP + 0.1))
    if (t < THROW) {
      // its chest follows the claw tips (a little beyond them), never pulled into the Rivet
      W.copy(tip).addScaledVector(F, 2.6 * c.k).sub(T)
      const hz = Math.hypot(W.x, W.z), lim = 3.5 * c.k
      if (hz > lim) { W.x *= lim / hz; W.z *= lim / hz }
      // off its feet: a clear lift, then the strain of holding it there
      W.y = (2.4 * eOut(win(t, CLAMP + 0.05, CLAMP + 0.6)) + 0.15 * Math.sin(t * 7) * win(t, WELD, DRUM)) * c.k
      c.push.copy(W).multiplyScalar(grip)
      ru.release.copy(c.push)
    } else if (t < HOME) {
      const k = win(t, THROW, LANDS)
      c.push.copy(ru.release).multiplyScalar(1 - eOut(k)).addScaledVector(F, 14 * c.k * eOut(k))
      c.push.y = ru.release.y * (1 - k) + 4.5 * c.k * Math.sin(Math.PI * k)
      if (t >= LANDS) { c.push.copy(F).multiplyScalar(14 * c.k); c.push.addScaledVector(F, 1.2 * c.k * eOut(win(t, LANDS, LANDS + 0.3))) }
    } else c.push.copy(F).multiplyScalar(15.2 * c.k * (1 - eIO(win(t, HOME + 0.1, END - 0.3))))
    // the target's chest now (rivets ride on it)
    const TC = c.v('TC'); TC.copy(T).add(c.push)
    const welded = (i: number, out: THREE.Vector3): THREE.Vector3 => out.copy(TC).add(ru.line[i]!)

    // ---- title and comms ----
    c.title.text = c.name || NAME; c.title.sub = 'RIVET'; c.title.style = 'forge'; c.title.color = '#ff8a1f'
    c.title.k = eOut3(win(t, 0.1, 0.34)); c.title.a = 1 - win(t, 1.6, 1.8)
    comms(c, rivet.lines(c))

    // ---- cameras and beats ----
    if (t < DASH) {
      // 1 OPENING: low on the front flank; the claw flexes, sparks off its tips
      at(c.cam.pos, c, H, 14, 15, 1.1); at(c.cam.target, c, H, 1.5, 0, 5.2)
      c.cam.fov = lerp(40, 36, eIO(win(t, 0, DASH))); c.cam.roll = -0.05
      c.once('open', 0.04, () => { c.fx.ring(P.set(H.x, 0.2, H.z), 0xff8a1f, 2, 12, 0.5, 0.8); c.sound('strike.windup') })
      c.once('flex', 0.35, () => { c.fx.sparks(tip, 14, HAZ[0] * 1.6, HAZ[1] * 1.6, HAZ[2] * 1.6, 7, 0.4, 0.15); c.sound('weapon.shield') })
    } else if (t < CLAMP + 0.2) {
      // 2 THE CHARGE: low beside its path, panning with it; thrusters, dust, the ground scraped
      at(c.cam.pos, c, H, lerp(6, 14, eIO(win(t, DASH, CLAMP))), 17, 1.2); c.cam.target.copy(p).lerp(Tg, 0.35).setY(H.y + 4.4 * c.k)
      c.cam.fov = 44; c.cam.roll = 0.05
      c.look.lines = 0.7 * Math.sin(Math.PI * win(t, DASH, CLAMP))
      c.once('dash', DASH, () => { dust(c, H, 16, 1.0); c.sound('launch.whoosh') })
      if (t < CLAMP) {
        for (const n of c.src.model.nozzles) { n.getWorldPosition(Q); c.fx.glow(Q, 2.6, 1.8, 1.0, 0.4, 0.06, 1); c.fx.fireTrail(Q, 0.8) }
        ribbon(c, prev, p, 1.6, HAZ[0], HAZ[1], HAZ[2], 0.35, false)
        if (R.next() < 0.6) c.fx.sparks(P.copy(p).setY(H.y + 0.3), 3, 1.6, 0.9, 0.3, 7, 0.4, 0.14)
      }
    } else if (t < WELD) {
      // 3 THE LIFT: low on the flank, looking up as the target comes off its feet
      const k = win(t, CLAMP + 0.2, WELD)
      orbit(c.cam.pos, c, P.copy(p).lerp(Tg, 0.5), lerp(0.1, -0.12, eIO(k)), 22, 0.6); c.cam.target.copy(tip).setY(lerp(tip.y, TC.y, 0.5))
      c.cam.fov = 42; c.cam.roll = -0.06
    } else if (t < DRUM) {
      // 4 THE WELD, three stages: tight on the claw tips, a slow orbit, pushing in as the torches go white
      const k = win(t, WELD, DRUM)
      // from the Rivet's side of the pair, both machines in, the torches between them
      W.copy(tip).lerp(TC, 0.3)
      orbit(c.cam.pos, c, P.copy(p).lerp(TC, 0.45), lerp(-0.2, -0.45, eIO(k)), lerp(24, 18, eIO(k)), lerp(1.6, 1.1, k)); c.cam.target.copy(W)
      c.cam.fov = lerp(40, 31, eIO(k)); c.cam.roll = 0.05 + Math.sin(t * 60) * 0.004 * k
      c.look.tint = [1 - 0.04 * k, 1.0, 1 + 0.08 * k]; c.look.lines = 0.3 * kick(t, WELD_AT[2]!, 0.5)
    } else if (t < SLOW) {
      // 5 THE DRUM: high on the flank, close on the target as the line grows across it; then a cut wider and lower
      const half = t >= DRUM + 0.62
      // from the Rivet's side of the pair, facing the target's front so the line reads across its chest
      if (!half) { orbit(c.cam.pos, c, TC, -0.92, 11.5, 2.0); c.cam.target.copy(TC).lerp(tip, 0.15); c.cam.fov = 36; c.cam.roll = -0.04 }
      else { orbit(c.cam.pos, c, P.copy(p).lerp(TC, 0.6), -0.62, 22, 1.6); c.cam.target.copy(TC).lerp(tip, 0.25); c.cam.fov = 38; c.cam.roll = 0.05 }
      c.look.lines = 0.4 * kick(t, DRUM + Math.floor((t - DRUM) / BEAT) * BEAT, 0.08)
    } else if (t < HIT) {
      // 6 THE LAST ONE: low on the flank, both machines in frame; the big rivet crawls the last gap
      const k = win(t, SLOW, SNAP)
      const mid = P.copy(p).lerp(TC, 0.55)
      orbit(c.cam.pos, c, mid, lerp(-0.25, 0.25, eIO(k)), 24, 0.6); c.cam.target.copy(mid).setY(lerp(mid.y, TC.y, 0.5))
      c.cam.fov = t < SNAP ? lerp(42, 34, k) : lerp(34, 28, win(t, SNAP, HIT)); c.cam.roll = lerp(0.06, -0.04, k)
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.5; c.look.tint = [1.12, 0.98, 0.86]
      const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.4, 0.22) + 0.9 * kick(t, SLOW + 0.76, 0.18)
      c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.3 + 0.12 * beat
      c.once('slow', SLOW, () => c.sound('strike.windup'))
      if (c.braced) c.once('guard', SLOW + 0.3, () => c.playTarget('guard'))
    } else if (t < HOME) {
      // 7 THE THROW: wide and low, pulling back; it hurls the target off, the line pops where it lands
      const k = win(t, HIT, HOME)
      // from the Rivet's side, so the line on the target's front faces the lens as it glows and pops
      orbit(c.cam.pos, c, P.copy(G).lerp(Tg, 0.7), lerp(-0.3, -0.48, eOut(k)), lerp(32, 42, eOut(k)), 3.4); c.cam.target.copy(G).lerp(TC, 0.6).setY(H.y + 5.5 * c.k)
      c.cam.fov = 44; c.cam.roll = 0.03
      c.look.world = t < HIT + 0.08 ? 0.02 : t < HIT + 0.45 ? 0.3 : 1
      c.look.invert = t < HIT + 0.05 ? 1 : 0
    } else {
      // 8 HOME: in front of it, low, as it walks back to its spot with the claw steaming; the wreck out of shot behind
      const k = win(t, HOME, END)
      // well off its path (it walks home along the lane): the lens is never in the machine
      at(c.cam.pos, c, H, lerp(11, 8, eIO(k)), lerp(18, 15, eIO(k)), 1.6); c.cam.target.copy(p).addScaledVector(F, 1 * c.k).setY(H.y + 4.6 * c.k)
      c.cam.fov = 40; c.cam.roll = -0.03
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
      if (c.fx.q.smoke && R.next() < 0.5) c.fx.smoke.emit({ x: tip.x, y: tip.y, z: tip.z, vx: R.sym(0.5), vy: R.range(1.5, 3), vz: R.sym(0.5), life: 1.2, size0: 0.5, size1: 2.4, r0: 0.7, g0: 0.7, b0: 0.7, a0: 0.35, drag: 1.2 })
    }

    // ---- the clamp ----
    c.once('clamp', CLAMP, () => {
      c.fx.sparks(tip, 34, 1.7, 1.1, 0.5, 12, 0.5, 0.2); c.fx.glow(tip, 7, 2, 1.3, 0.6, 0.2, 1)
      c.fx.ring(P.copy(tip), 0xffd0a0, 1, 9 * c.k, 0.35, 0.9)
      dust(c, Tg, 12, 0.9)
      c.fx.shake = Math.max(c.fx.shake, 0.8); c.fx.flash = Math.max(c.fx.flash, 0.06)
      c.playTarget('hit'); c.sound('hit.crit')
    })
    c.once('lift', CLAMP + 0.4, () => { dust(c, Tg, 10, 0.6); c.sound('launch.land') })

    // ---- the weld: torches at the claw tips, three stages, each hotter ----
    if (t >= WELD && t < DRUM + 0.1) {
      const st = WELD_AT.filter(a => t >= a).length
      const heat = st === 0 ? 0.3 : st
      const face = welded(RIVETS, P)
      // the torches stay hot between the stage beats: a glare at each tip, the light flickering over both machines
      torchLight(c, V.copy(tip).lerp(face, 0.3), heat)
      for (const s of [-1, 1]) {
        Q.copy(tip).addScaledVector(S, s * 0.55 * c.k)
        torch(c, Q, heat, s)
        if (st > 0 && R.next() < 0.55 + 0.15 * st) c.fx.lightning(Q, W.copy(face).addScaledVector(S, s * 0.5 * c.k + R.sym(0.6) * c.k).setY(face.y + R.sym(0.8) * c.k), ARC[0], ARC[1], ARC[2], 4, 0.35 * c.k, (0.14 + 0.05 * st) * c.k)
        // the shower: hot sparks falling off the join, more each stage
        c.fx.sparks(Q, Math.round(1 + 2 * heat), 1.8, 1.1 + 0.2 * st, 0.45 + 0.2 * st, 6 + 2 * st, 0.6, 0.15)
      }
      if (st >= 2 && R.next() < 0.5) motes(c, face, 1, 0.8 * c.k, 1.8, 0.8, 0.2, { vy: -1, life: 0.9, size: 0.35, gravity: 18, drift: 2 })
    }
    WELD_AT.forEach((a, i) => c.once(`weld${i}`, a, () => {
      c.fx.glow(tip, (3.6 + i * 1.6) * c.k, ARC[0] * 1.6, ARC[1] * 1.6, ARC[2] * 1.6, 0.22, 0.8)
      c.fx.sparks(tip, 24 + i * 18, 1.8, 1.2, 0.6, 10 + i * 3, 0.7, 0.18)
      glint(c, tip, (1.8 + 0.7 * i) * c.k, ARC[0] * 1.4, ARC[1] * 1.4, ARC[2] * 1.4, 0.3 + 0.05 * i)
      c.fx.shake = Math.max(c.fx.shake, 0.2 + 0.15 * i); c.fx.flash = Math.max(c.fx.flash, 0.04 + 0.04 * i); c.fx.chroma = 0.4 + 0.3 * i
      c.sound(i === 0 ? 'status.heal' : i === 1 ? 'strike.segment' : 'ability')
    }))

    // ---- the drum: rivets punched in a line, each one left glowing in the plate ----
    for (let i = 0; i < RIVETS; i++) {
      const a = DRUM + i * BEAT
      c.once(`rivet${i}`, a, () => {
        welded(i, P)
        c.fx.tracer(Q.copy(tip), P.clone(), 2.0, 1.1, 0.35, 220, 1.5 * c.k, 0.3)
        c.fx.sparks(P, 16, 1.8, 1.0, 0.35, 10, 0.4, 0.18); c.fx.glow(P, 1.8 * c.k, 2, 1.2, 0.4, 0.12, 1); c.fx.ring(P.clone(), 0xffb060, 0.3, 1.6 * c.k, 0.18, 0.8)
        c.fx.shake = Math.max(c.fx.shake, 0.3); c.fx.chroma = 0.3
        c.sound(i % 2 ? 'weapon.autocannon' : 'hit.light')
      })
    }
    for (const h of ru.heads) h.visible = false
    if (t >= DRUM && t < POP + 0.7) {
      const white = eOut(win(t, HIT, HIT + 0.2))
      for (let i = 0; i < RIVETS; i++) {
        const a = DRUM + i * BEAT
        if (t < a) continue
        if (t > POP + i * 0.05 + 0.02) continue
        welded(i, P)
        const fresh = kick(t, a, 0.2)
        const h = ru.heads[i]
        if (h) { h.visible = true; h.position.copy(P); h.scale.setScalar(1 + 0.6 * fresh + 0.3 * white); (h.material as THREE.MeshBasicMaterial).color.setRGB(2.0 + 0.8 * white, 0.7 + 1.6 * white, 0.12 + 1.8 * white) }
        // each rivet a small hot stud with its own halo, spaced so the line can be counted
        c.fx.glow(P, (0.55 + 0.6 * fresh + 0.35 * white) * c.k, HAZ[0] * 2 + white, HAZ[1] * 2 + white, HAZ[2] * 2 + white * 1.5, 0.1 * Math.min(1, c.look.world), 1)
      }
    }
    // the last, biggest rivet: drawn back in the claw, then point blank the last gap in slow motion
    if (t >= SLOW - 0.4 && t < HIT) {
      const k = t < SLOW ? 0 : t < SNAP ? 0.75 * win(t, SLOW, SNAP) : 0.75 + 0.25 * eIn(win(t, SNAP, HIT))
      const end = welded(RIVETS, W)
      P.copy(tip).lerp(end, k)
      const wl = Math.min(1, c.look.world)
      c.fx.glow(P, 3.2 * c.k, 2.2, 1.3, 0.45, 0.1 * wl, 1); c.fx.glow(P, 1.2 * c.k, 2.6, 2.4, 2.0, 0.1 * wl, 1)
      if (t >= SLOW) ribbon(c, Q.copy(tip), P, 0.5 * c.k, 1.8, 0.9, 0.3, 0.08, true)
      const big = ru.heads[RIVETS]
      if (big) { big.visible = true; big.position.copy(P) }
      for (const a of [SLOW + 0.28, SLOW + 0.62]) c.once(`ripple${a}`, a, () => c.fx.ring(P.clone(), 0xffd8a0, 0.5, 5 * c.k, 0.6, 0.5))
      c.once('last-glint', SNAP - 0.12, () => { glint(c, P, 6, 2.0, 1.6, 0.9, 0.3); c.fx.flash = Math.max(c.fx.flash, 0.05) })
    }

    // ---- the hit, the throw, the pops ----
    c.once('hit', HIT, () => {
      c.land(G)
      const s = c.power
      const e = welded(RIVETS, P).clone()
      c.fx.explosion(e, 1.8 * s)
      c.fx.sparks(e, 60, 1.8, 1.2, 0.5, 16, 0.6, 0.22)
      c.fx.ring(e, 0xffd0a0, 1, 16 * c.k * s, 0.45, 1)
      c.fx.ring(P.set(TC.x, 0.3, TC.z), 0xff8a1f, 2, 34 * s, 0.7, 1)
      c.fx.flash = Math.max(c.fx.flash, 0.3); c.fx.shake = Math.max(c.fx.shake, 1.3 * s); c.fx.chroma = 1
      c.playTarget(c.braced ? 'guard' : 'hit')
      c.sound('weapon.howitzer.impact')
    })
    c.once('throw', THROW, () => { c.play('melee'); c.sound('launch.whoosh'); c.fx.sparks(tip, 20, 1.8, 1.0, 0.4, 10, 0.5, 0.18) })
    c.once('lands', LANDS, () => { dust(c, P.copy(TC).setY(H.y), 22, 1.4); c.fx.debrisSpray(P.copy(TC).setY(H.y + 0.8), 18, 1.0); c.fx.shake = Math.max(c.fx.shake, 0.9); c.sound('launch.land'); c.playTarget('hit') })
    for (let i = 0; i < RIVETS; i++) {
      c.once(`pop${i}`, POP + i * 0.05, () => {
        welded(i, P)
        c.fx.explosion(P, (c.kill ? 1.3 : 0.9) * c.power)
        c.fx.sparks(P, 10, 2, 1.6, 1.2, 10, 0.4, 0.16)
        if (i % 3 === 0) c.sound('hit.light')
      })
    }
    if (c.kill) c.once('kill', POP + 0.65, () => { c.fx.explosion(TC, 4.0, 1.2); c.fx.debrisSpray(TC, 50, 1.6); c.fx.shake = Math.max(c.fx.shake, 1.2) })
    if (c.timing === 'perfect') c.once('perfect', POP + 0.62, () => { c.fx.ring(P.set(TC.x, 0.3, TC.z), 0xffd0a0, 2, 40, 0.7, 1); c.fx.explosion(TC, 2.4); c.sound('strike.impact.large') })
    if (t >= HIT && t < HOME + 0.5) motes(c, TC, 1, 3, 1.6, 0.7, 0.2, { vy: 3, life: 1.0, size: 0.28, gravity: 4 })
    c.badge.k = win(t, HIT + 0.07, HIT + 0.17) * (1 - win(t, HOME - 0.15, HOME))

    if (t >= END - 0.05) { ru.done = true; dropHeads(ru) }
  },
}
