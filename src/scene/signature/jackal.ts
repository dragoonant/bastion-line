// JACKAL, "Night Pack" (Vesper League raider: a shoulder gun rigid with the torso, a blade in each hand).
// Direction (docs/signatures/jackal.md): the pack in the dark. The lights go down in three breaker clunks until the
// field is near black; red lantern eyes open; two magenta hologram decoys split off from the Jackal, and the three
// circle the target in the dark. One by one the decoys dart in from different angles (their cuts flicker and fade),
// then the real one leaps in last with both blades crossed; the last metres crawl in slow motion as the blades close.
// A double slash, the shoulder gun fired point blank, and the lights come back up.
import * as THREE from 'three'
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js'
import { R } from '../util'
import { at, comms, dust, eIn, eIO, eOut, eOut3, glint, kick, lerp, motes, orbit, ribbon, win, yawOf } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), W = new THREE.Vector3(), V = new THREE.Vector3()
const NAME = 'Snap Bite'
const MAG: [number, number, number] = [1.0, 0.35, 0.66]
const RED: [number, number, number] = [2.4, 0.22, 0.12]
/** the lantern eyes' glow (bright enough to bloom through the dark) */
const EYE: [number, number, number] = [6.0, 0.55, 0.3]

// the beats (seconds)
const DARK = 0.7, EYES = 1.55, SPLIT = 2.35, CIRCLE = 3.25, DART1 = 4.75, DART2 = 5.25, LUNGE = 5.75, SLOW = 6.1, SNAP = 6.95, HIT = 7.05
const BACK = 8.45, END = 9.7
/** the three breaker clunks that put the lights out */
const CLUNKS = [0.8, 1.05, 1.3]
/** circle radius round the target, and the pack's angular speed: the real one comes round once, back to the home side */
const RAD = 15, OMEGA = (2 * Math.PI) / (LUNGE - CIRCLE)
/** each member's start angle on the circle (0 the real one, 1 and 2 the decoys); -pi/2 is the home side */
const PHI0 = [-Math.PI / 2, -Math.PI / 2 + (2 * Math.PI) / 3, -Math.PI / 2 - (2 * Math.PI) / 3]
const DARTS = [DART1, DART2]
const DART_LEN = 0.14

function verdict(o: CommContext): string {
  if (o.kill) return 'The pack eats.'
  if (o.braced) return 'You saw me? Lucky.'
  if (o.timing === 'perfect') return 'Never saw us coming.'
  if (o.timing === 'good') return 'Bit deep enough.'
  return 'Only a nip.'
}

/** how dark the field is (0 lit, 1 near black): three clunks down, held, then back up after the hit */
function darkness(t: number): number {
  let d = 0
  CLUNKS.forEach((a, i) => { if (t >= a) d = Math.max(d, (i + 1) / 3 - 0.33 * (1 - eOut(win(t, a, a + 0.09)))) })
  // a dying flicker after each clunk
  for (const a of CLUNKS) if (t > a && t < a + 0.22) d -= 0.18 * Math.max(0, Math.sin((t - a) * 70)) * (1 - win(t, a, a + 0.22))
  return Math.max(0, d) * (1 - eIO(win(t, HIT + 0.1, HIT + 0.4)))
}
/** world speed for the frame (set before anything is drawn, so per-frame glows can live in world time) */
function worldAt(t: number): number {
  if (t >= SLOW && t < SNAP) return 0.05
  if (t >= HIT && t < HIT + 0.08) return 0.02
  if (t >= HIT && t < HIT + 0.55) return 0.3
  return 1
}
/** the lunge's progress: fast to 80%, a crawl while the blades close, then the snap */
function lungeK(t: number): number {
  if (t < SLOW) return 0.8 * eOut(win(t, LUNGE, SLOW))
  if (t < SNAP) return 0.8 + 0.175 * win(t, SLOW, SNAP)
  return 0.975 + 0.025 * eIn(win(t, SNAP, HIT))
}

// ---- run state: the two hologram decoys and the arm holds, kept for one run ----
interface Holo { holder: THREE.Group; src: THREE.Object3D[]; dst: THREE.Object3D[]; mat: THREE.ShaderMaterial; alive: boolean }
interface Run { holos: Holo[]; holds: Map<string, THREE.Quaternion>; sR: number; done: boolean }
const RUNS = new WeakMap<SigCtx, Run>()
const _pq = new THREE.Quaternion(), _rq = new THREE.Quaternion(), _xq = new THREE.Quaternion(), _tq = new THREE.Quaternion(), _t = new THREE.Vector3(), _s = new THREE.Vector3()
const IDQ = new THREE.Quaternion()
const AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1)
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion(), _qd = new THREE.Quaternion(), _qe = new THREE.Quaternion()

/** a signature is live while the field poses the attacker by hand (the runtime sets this rotation order every frame) */
const live = (c: SigCtx): boolean => c.src.root.rotation.order === 'YZX'

/** lay an extra rotation (in the machine's own frame: x forward, y up, z across) over whatever clip a bone plays */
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
    // the rotation expressed in the parent's frame, about the joint: pq^-1 * rq * q * rq^-1 * pq
    _xq.copy(_pq).invert().multiply(_rq).multiply(q).multiply(_rq.invert()).multiply(_pq)
    _tq.copy(_xq).multiply(this.quaternion)
    this.matrix.compose(this.position, _tq, this.scale)
    this.matrixWorldNeedsUpdate = true
  }
}
function setHold(run: Run, name: string, target: THREE.Quaternion, w: number): void {
  run.holds.get(name)?.slerpQuaternions(IDQ, target, Math.max(0, Math.min(1, w)))
}
/** hologram: the machine's own skinned mesh as a lit rim over a thin fill, with scan bands running up it */
const HOLO_VERT = `
#include <common>
#include <skinning_pars_vertex>
varying vec3 vN; varying vec3 vV; varying float vY;
void main(){
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <beginnormal_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
  vN = normalize(normalMatrix * objectNormal); vV = normalize(-mv.xyz); vY = (modelMatrix * vec4(transformed, 1.0)).y;
  gl_Position = projectionMatrix * mv;
}`
const HOLO_FRAG = `
uniform vec3 uColor; uniform float uA; uniform float uFill; uniform float uT;
varying vec3 vN; varying vec3 vV; varying float vY;
void main(){
  float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.8);
  float scan = 0.7 + 0.3 * step(0.5, fract(vY * 0.9 - uT * 2.5));
  float a = (f * 1.3 + uFill) * scan * uA;
  gl_FragColor = vec4(uColor * a, a);
}`
/** a hologram copy of the attacker: its own additive material, the attacker's bone pose copied each frame */
function makeHolo(c: SigCtx): Holo {
  const inst = SkeletonUtils.clone(c.src.model.root)
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(MAG[0] * 2.4, MAG[1] * 2.4, MAG[2] * 2.4) }, uA: { value: 0 }, uFill: { value: 0.34 }, uT: { value: 0 } },
    vertexShader: HOLO_VERT, fragmentShader: HOLO_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  })
  inst.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.isMesh) { m.material = mat; m.frustumCulled = false; m.renderOrder = 16 }
  })
  const src: THREE.Object3D[] = [], dst: THREE.Object3D[] = []
  c.src.model.root.traverse((o) => src.push(o)); inst.traverse((o) => dst.push(o))
  const holder = new THREE.Group(); holder.add(inst); holder.visible = false
  const h: Holo = { holder, src, dst, mat, alive: true }
  // a guard: if the signature stops without handing back through here, the decoy takes itself away
  inst.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.isMesh) m.onBeforeRender = () => { if (!live(c)) dropHolo(h) }
  })
  c.fx.group.add(holder)
  return h
}
function dropHolo(h: Holo): void {
  if (!h.alive) return
  h.alive = false
  h.holder.removeFromParent()
  h.holder.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh) m.skeleton.dispose() })
  h.mat.dispose()
}
function poseHolo(h: Holo, pos: THREE.Vector3, yaw: number, pitch: number, op: number, t: number): void {
  if (!h.alive) return
  h.holder.visible = op > 0.01
  h.holder.position.copy(pos); h.holder.rotation.set(0, yaw, pitch, 'YZX')
  const n = Math.min(h.src.length, h.dst.length)
  for (let i = 0; i < n; i++) { const s = h.src[i]!, d = h.dst[i]!; d.position.copy(s.position); d.quaternion.copy(s.quaternion); d.scale.copy(s.scale) }
  h.mat.uniforms.uA!.value = op; h.mat.uniforms.uT!.value = t
}

/** a point on the pack's circle round the target */
function onCircle(c: SigCtx, Tg: THREE.Vector3, phi: number, rad: number, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(Tg).addScaledVector(c.side, Math.cos(phi) * rad * c.k).addScaledVector(c.dir, Math.sin(phi) * rad * c.k)
}
/** member j's place this frame while the pack circles (the entry swings round the target, it does not cut through it) */
function circlePos(c: SigCtx, j: number, t: number, start: THREE.Vector3, Tg: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const phi = PHI0[j]! + OMEGA * (t - CIRCLE)
  const k = eIO(win(t, CIRCLE, CIRCLE + 0.45))
  if (k >= 1) return onCircle(c, Tg, phi, RAD, out)
  // polar blend round the target from where it stood
  const dx = start.x - Tg.x, dz = start.z - Tg.z
  const r0 = Math.hypot(dx, dz) / c.k
  const a0 = Math.atan2(dx * c.dir.x + dz * c.dir.z, dx * c.side.x + dz * c.side.z)
  let da = phi - a0; da = Math.atan2(Math.sin(da), Math.cos(da))
  return onCircle(c, Tg, a0 + da * k, lerp(r0, RAD, k), out)
}

export const jackal: SignatureDef = {
  chassis: 'jackal',
  label: 'Night Pack',
  duration: END,
  hitAt: HIT,
  lines: o => [
    { at: 0.3, text: 'Lights out. Eyes on me.', side: 'l', pos: 'bottom' },
    { at: 2.55, text: "The pack's all here.", side: 'r', pos: 'bottom' },
    { at: LUNGE - 0.1, text: `${o.name || NAME}!`, side: 'l', pos: 'bottom', shout: true },
    { at: HIT + 0.45, text: verdict(o), side: 'l', pos: 'bottom' }, // left: a kill's pilot-retreat card takes the right
  ],
  end(c) { const run = RUNS.get(c); if (run) { run.done = true; for (const h of run.holos) dropHolo(h) } },
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir, S = c.side
    const Tg = c.v('Tg'); Tg.set(T.x, H.y, T.z)
    const p = c.pose.pos
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.world = worldAt(t); c.look.invert = 0; c.look.letterbox = 1; c.look.lines = 0
    c.push.set(0, 0, 0)
    /** the life of anything drawn every frame, in world time */
    const pl = 0.1 * Math.min(1, c.look.world)

    // ---- run state ----
    let run = RUNS.get(c)
    if (!run) {
      run = { holos: [], holds: new Map(), sR: 1, done: false }
      RUNS.set(c, run)
      // which way is the machine's right in its own frame
      const hr = c.src.model.root.getObjectByName('hand_R')
      if (hr) { hr.getWorldPosition(P); c.src.model.root.worldToLocal(P); run.sR = P.z >= 0 ? 1 : -1 }
      run.holos.push(makeHolo(c), makeHolo(c))
      for (const b of ['upperarm_R', 'upperarm_L']) patchBone(c, run, b)
    }
    const sR = run.sR

    // ---- the dark ----
    const d = darkness(t)
    c.look.dim = lerp(0.22, 1, d); c.look.desat = 0.32 * d
    c.look.tint = d > 0.01 ? [1 - 0.4 * d, 1 - 0.5 * d, 1 - 0.36 * d] : null

    // ---- title card and comms ----
    c.title.text = c.name || NAME; c.title.sub = 'JACKAL'; c.title.style = 'forge'; c.title.color = '#ff5aa8'
    c.title.k = eOut3(win(t, 0.1, 0.34)); c.title.a = 1 - win(t, 1.6, 1.8)
    comms(c, jackal.lines(c))

    // where each member of the pack stands (0 the real Jackal, 1 and 2 the decoys), and where it looks
    const starts = [c.v('st0'), c.v('st1'), c.v('st2')]
    const pos = [p, c.v('h1'), c.v('h2')]
    const yaws = [c.yaw, c.yaw, c.yaw]
    const prevs = [c.v('pv0'), c.v('pv1'), c.v('pv2')]
    for (let j = 0; j < 3; j++) prevs[j]!.copy(pos[j]!.lengthSq() > 0 ? pos[j]! : H)
    const split = eOut3(win(t, SPLIT + 0.08, SPLIT + 0.45))
    const lungeS = c.v('lS'), lungeE = c.v('lE')
    onCircle(c, Tg, PHI0[0]! + OMEGA * (LUNGE - CIRCLE), RAD, lungeS)
    lungeE.copy(Tg).addScaledVector(F, -4.6 * c.k)

    for (let j = 0; j < 3; j++) {
      const out = pos[j]!
      if (t < CIRCLE) {
        // at home; the decoys slide out to either side of it
        const lat = j === 0 ? 0 : (j === 1 ? 1 : -1) * 9 * split
        out.copy(H).addScaledVector(S, lat * c.k).addScaledVector(F, (j === 0 ? 0 : -1.5) * split * c.k)
        starts[j]!.copy(out)
      } else if (j === 0 && t >= LUNGE) {
        // the real one: the leap, both blades crossed
        if (t < HIT) {
          const k = lungeK(t)
          out.lerpVectors(lungeS, lungeE, k); out.y = H.y + 6 * c.k * Math.sin(Math.PI * Math.min(1, k * 1.05)) * (1 - 0.6 * k)
        } else if (t < BACK + 0.15) out.copy(lungeE)
        else {
          // a hop back home
          const k = eIO(win(t, BACK + 0.15, BACK + 0.7))
          out.lerpVectors(lungeE, H, k); out.y = H.y + 5 * c.k * Math.sin(Math.PI * k)
        }
      } else {
        const dart = j > 0 ? DARTS[j - 1]! : Infinity
        if (t < dart) circlePos(c, j, t, starts[j]!, Tg, out)
        else {
          // the dart: from its place on the circle straight in at the target, then it stays and fades
          const from = c.v(`df${j}`), to = c.v(`dt${j}`)
          if (from.lengthSq() === 0) {
            circlePos(c, j, dart, starts[j]!, Tg, from)
            to.copy(from).sub(Tg).setY(0).normalize().multiplyScalar(4.2 * c.k).add(Tg)
          }
          out.lerpVectors(from, to, eIn(win(t, dart, dart + DART_LEN)))
        }
      }
      // facing: the run's tangent while circling, the target otherwise
      if (t >= CIRCLE && t < (j === 0 ? LUNGE : DARTS[j - 1]!)) {
        const phi = PHI0[j]! + OMEGA * (t - CIRCLE)
        V.copy(S).multiplyScalar(-Math.sin(phi)).addScaledVector(F, Math.cos(phi))
        yaws[j] = yawOf(V)
      } else if (t >= CIRCLE) { V.copy(Tg).sub(out).setY(0); if (V.lengthSq() > 1e-4) yaws[j] = yawOf(V) }
    }
    c.pose.yaw = yaws[0]!
    if (t >= BACK + 0.15) c.pose.yaw = c.yaw
    if (t >= LUNGE && t < HIT) c.pose.pitch = -0.32 * Math.sin(Math.PI * Math.min(1, lungeK(t)))
    c.once('loco-on', CIRCLE, () => c.src.model.setLocomotion?.(true))
    c.once('loco-off', LUNGE, () => c.src.model.setLocomotion?.(false))

    // ---- the decoys ----
    for (let j = 1; j < 3; j++) {
      const h = run.holos[j - 1]!
      const dart = DARTS[j - 1]!
      const appear = win(t, SPLIT + 0.05, SPLIT + 0.3)
      const fade = 1 - win(t, dart + DART_LEN + 0.06, dart + DART_LEN + 0.42)
      const flick = 0.78 + 0.22 * Math.sin(t * 41 + j * 2) - (R.next() < 0.06 ? 0.35 : 0)
      // its cut flickers out: hard strobing as it fades
      const strobe = t > dart + DART_LEN ? (Math.floor(t * 30) % 2 === 0 ? 1 : 0.25) : 1
      const op = 0.5 * appear * fade * flick * strobe
      const hp = pos[j]!
      W.copy(hp); if (R.next() < 0.05) W.addScaledVector(S, R.sym(0.5) * c.k)
      poseHolo(h, W, yaws[j]!, 0, op, t + j)
      if (op > 0.02 && t < dart + DART_LEN + 0.3) {
        // its lantern eyes and blade glow
        eyeAt(c, h.dst, yaws[j]!, Q); lanterns(c, Q, yaws[j]!, 1.0)
        if (t >= CIRCLE) ribbon(c, c.v(`ey${j}`).lengthSq() ? c.v(`ey${j}`) : Q, Q, 0.6, 2.2, 0.15, 0.1, 0.4, false)
        c.v(`ey${j}`).copy(Q)
      }
      if (fade < 1 && fade > 0 && R.next() < 0.6) motes(c, P.copy(hp).setY(H.y + R.next() * 8 * c.k), 2, 2.5 * c.k, MAG[0] * 1.6, MAG[1] * 1.6, MAG[2] * 1.6, { vy: 3, life: 0.6, size: 0.4 })
      if (t >= dart + DART_LEN + 0.45) dropHolo(h)
      // the cut
      c.once(`dart${j}`, dart + DART_LEN, () => {
        V.copy(Tg).sub(hp).setY(0).normalize()
        c.fx.slash(P.copy(T), V.x, V.z, 7.5, MAG[0], MAG[1], MAG[2], j === 1 ? 0.9 : -0.9, 0.35, 0.8)
        c.fx.sparks(T, 26, MAG[0] * 1.6, MAG[1] * 1.6, MAG[2] * 1.6, 12, 0.45, 0.2)
        c.fx.glow(T, 6, MAG[0] * 1.6, MAG[1] * 1.6, MAG[2] * 1.6, 0.16, 1)
        c.fx.ring(P.set(T.x, 0.3, T.z), 0xff5aa8, 1, 12 * c.k, 0.4, 0.8)
        c.fx.shake = Math.max(c.fx.shake, 0.4 + 0.12 * j); c.fx.flash = Math.max(c.fx.flash, 0.05)
        c.playTarget(c.braced ? 'guard' : 'hit')
        c.sound('weapon.blade.swing')
      })
      c.once(`dartgo${j}`, dart, () => c.sound('launch.whoosh'))
    }
    // the target flinches from each decoy's cut
    for (const [i, a] of DARTS.entries()) {
      V.copy(T).sub(pos[i + 1]!).setY(0).normalize()
      c.push.addScaledVector(V, 0.9 * kick(t, a + DART_LEN, 0.25))
    }

    // ---- the real one's arms: crossed for the leap, thrown open by the double slash ----
    {
      const wc = eIO(win(t, LUNGE - 0.05, LUNGE + 0.25))
      const qcR = _qa.setFromAxisAngle(AY, 0.6 * sR).multiply(_qb.setFromAxisAngle(AZ, 1.35))
      const qcL = _qc.setFromAxisAngle(AY, -0.6 * sR).multiply(_qb.setFromAxisAngle(AZ, 1.35))
      if (t < HIT) { setHold(run, 'upperarm_R', qcR, wc); setHold(run, 'upperarm_L', qcL, wc) }
      else {
        const ko = eOut(win(t, HIT, HIT + 0.09)), rel = 1 - eIO(win(t, HIT + 0.5, HIT + 0.9))
        const qoR = _qd.setFromAxisAngle(AY, -0.95 * sR).multiply(_qb.setFromAxisAngle(AZ, 0.85))
        const qoL = _qe.setFromAxisAngle(AY, 0.95 * sR).multiply(_qb.setFromAxisAngle(AZ, 0.85))
        qcR.slerp(qoR, ko); qcL.slerp(qoL, ko)
        setHold(run, 'upperarm_R', qcR, rel); setHold(run, 'upperarm_L', qcL, rel)
      }
    }

    // ---- the real one's lantern eyes and blades ----
    if (t >= EYES + 0.15) {
      eyeAt(c, null, c.pose.yaw, W)
      const flare = kick(t, EYES + 0.15, 0.4) + 1.3 * kick(t, EYES + 0.5, 0.35)
      lanterns(c, W, c.pose.yaw, 1 + 1.6 * flare)
      if (t >= CIRCLE && t < BACK) ribbon(c, c.v('ey0').lengthSq() ? c.v('ey0') : W, W, 0.7, 2.4, 0.15, 0.1, 0.45 * Math.min(1, c.look.world * 4), false)
      c.v('ey0').copy(W)
    }
    if (t < HIT + 0.3) for (const b of ['weapon_R', 'weapon_L']) {
      c.node(b, Q)
      const gk = t < DARK ? 0.6 : t < LUNGE ? 0.5 + 0.3 * d : 1.4
      c.fx.glow(Q, 1.2 * gk + (t >= SLOW ? 1.4 : 0), MAG[0] * 1.5, MAG[1] * 1.5, MAG[2] * 1.5, pl, 1)
    }

    // ---- the lantern light: one red (or magenta) light carried through the dark ----
    if (t >= EYES + 0.15 && t < SPLIT) { eyeAt(c, null, c.yaw, Q); lantern(c, Q.addScaledVector(F, 3 * c.k), 0xff2a1a, 40 * eOut(win(t, EYES + 0.15, EYES + 0.4))) }
    else if (t >= SPLIT && t < CIRCLE) lantern(c, P.copy(H).addScaledVector(F, 7 * c.k).setY(H.y + 6 * c.k), 0xff3c9a, 90 * eOut(win(t, SPLIT + 0.1, SPLIT + 0.3)))
    else if (t >= CIRCLE && t < LUNGE) lantern(c, P.copy(Tg).addScaledVector(F, -2 * c.k).setY(H.y + 10 * c.k), 0xff2a1a, 600)
    else if (t >= LUNGE && t < HIT) { c.node('weapon_R', W); c.node('weapon_L', Q); lantern(c, W.lerp(Q, 0.5).addScaledVector(F, 2.5 * c.k), 0xff3c9a, 220) }

    // ---- cameras and beats ----
    if (t < DARK) {
      // 1 OPENING: low on the front flank, a slow push in; the blades catch the light
      at(c.cam.pos, c, H, 14, 15, 1.1); at(c.cam.target, c, H, 1.5, 0, 5.4)
      c.cam.fov = lerp(40, 35, eIO(win(t, 0, DARK))); c.cam.roll = -0.06
      c.look.lines = 0.3
      c.once('open', 0.04, () => { c.fx.ring(P.set(H.x, 0.2, H.z), 0xff5aa8, 2, 12, 0.5, 0.85); c.sound('strike.windup') })
      c.once('blade-glint', 0.42, () => { c.node('weapon_R', Q); glint(c, Q, 5, MAG[0] * 1.6, MAG[1] * 1.6, MAG[2] * 1.6, 0.4) })
    } else if (t < EYES) {
      // 2 LIGHTS OUT, three clunks: the frame pulls back as the field goes dark around it
      const k = win(t, DARK, EYES)
      at(c.cam.pos, c, H, lerp(16, 19, eIO(k)), lerp(17, 21, eIO(k)), lerp(1.4, 2.6, k)); at(c.cam.target, c, H, 2, 0, 5)
      c.cam.fov = 40; c.cam.roll = lerp(-0.06, 0.03, k)
      for (const [i, a] of CLUNKS.entries()) {
        c.once(`clunk${i}`, a, () => {
          c.fx.ring(P.set(H.x, 0.25, H.z), 0xff5aa8, 2, 10 + i * 7, 0.45, 0.6 + 0.15 * i)
          for (const b of ['weapon_R', 'weapon_L']) { c.node(b, Q); c.fx.sparks(Q, 6 + i * 5, MAG[0] * 1.5, MAG[1] * 1.5, MAG[2] * 1.5, 6, 0.4, 0.16) }
          c.fx.shake = Math.max(c.fx.shake, 0.18 + i * 0.12); c.fx.chroma = 0.3 + 0.2 * i
          c.sound(i === 2 ? 'ability' : 'strike.segment')
        })
      }
    } else if (t < SPLIT) {
      // 3 THE EYES: tight on the head in the dark; two red lanterns open, then flare
      const k = win(t, EYES, SPLIT)
      c.node('head', W)
      c.cam.pos.copy(W).addScaledVector(F, 13 * c.k).addScaledVector(S, 4 * c.k); c.cam.pos.y = W.y + 0.7 * c.k
      c.cam.target.copy(W).addScaledVector(F, 0.6 * c.k); c.cam.target.y = W.y + 0.1 * c.k
      c.cam.fov = lerp(32, 21, eIO(k)); c.cam.roll = 0.05 + Math.sin(t * 50) * 0.004 * k
      c.look.lines = 0.3 * k
      // one flare on each eye, the left a beat before the right: a pair, not one glint
      c.once('eyes', EYES + 0.15, () => { eyeAt(c, null, c.yaw, Q); eyeFlare(c, eyeL(c, Q, _ea), 1.5 * c.k, 0.45); c.fx.shake = Math.max(c.fx.shake, 0.35); c.fx.flash = Math.max(c.fx.flash, 0.04); c.sound('strike.segment') })
      c.once('eyes1b', EYES + 0.22, () => { eyeAt(c, null, c.yaw, Q); eyeFlare(c, eyeR(c, Q, _ea), 1.5 * c.k, 0.45) })
      c.once('eyes2', EYES + 0.5, () => {
        eyeAt(c, null, c.yaw, Q); eyeFlare(c, eyeL(c, Q, _ea), 2.3 * c.k, 0.55); eyeFlare(c, eyeR(c, Q, _ea), 2.3 * c.k, 0.55)
        // lantern beams sweep out of the eyes
        for (const s of [-1, 1]) c.fx.streaks.add({ a0: Q.clone(), b0: Q.clone().addScaledVector(F, 30 * c.k).addScaledVector(S, s * 6 * c.k), width: 0.5, width1: 2.2, life: 0.45, r: RED[0], g: RED[1], b: RED[2], alpha: 0.6, fadeEnds: true })
        c.fx.shake = Math.max(c.fx.shake, 0.5); c.fx.chroma = 0.7; c.sound('ability')
      })
    } else if (t < CIRCLE) {
      // 4 THE SPLIT: front and wide; two magenta copies tear off to either side, red eyes in all three
      const k = win(t, SPLIT, CIRCLE)
      at(c.cam.pos, c, H, 22, 6, 2.6); at(c.cam.target, c, H, 0, 0, 4.4)
      c.cam.fov = lerp(44, 40, eIO(k)); c.cam.roll = 0.03
      c.look.lines = 0.2 + 0.3 * kick(t, SPLIT + 0.1, 0.4)
      c.once('split', SPLIT + 0.1, () => {
        for (const j of [1, 2]) { const hp = pos[j]!; c.fx.ring(P.set(hp.x, 0.25, hp.z), 0xff5aa8, 1, 12 * c.k, 0.5, 1) }
        c.fx.glow(P.copy(H).setY(H.y + 4 * c.k), 14, MAG[0] * 1.6, MAG[1] * 1.6, MAG[2] * 1.6, 0.25, 1)
        c.fx.flash = Math.max(c.fx.flash, 0.1); c.fx.shake = Math.max(c.fx.shake, 0.7); c.fx.chroma = 1
        c.sound('status.stealth')
      })
      c.once('split2', SPLIT + 0.55, () => {
        for (const hp of pos) { c.fx.sparks(P.copy(hp).setY(H.y + 5 * c.k), 14, MAG[0] * 1.6, MAG[1] * 1.6, MAG[2] * 1.6, 8, 0.5, 0.18) }
        c.fx.shake = Math.max(c.fx.shake, 0.45); c.sound('strike.segment')
      })
      if (t > SPLIT + 0.1) for (const j of [1, 2]) motes(c, P.copy(pos[j]!).setY(H.y + 3 * c.k), 1, 3 * c.k, MAG[0] * 1.5, MAG[1] * 1.5, MAG[2] * 1.5, { vy: 2, life: 0.8, size: 0.35 })
    } else if (t < DART1) {
      // 5 THE CIRCLE: high and wide over the target; three pairs of red eyes run round it in the dark
      const k = win(t, CIRCLE, DART1)
      orbit(c.cam.pos, c, Tg, lerp(-0.75, -0.2, eIO(k)), 34, 17); c.cam.target.copy(Tg).setY(H.y + 2.5 * c.k)
      c.cam.fov = lerp(42, 36, eIO(k)); c.cam.roll = lerp(0.05, -0.04, k)
      c.once('circle', CIRCLE, () => { dust(c, H, 18, 0.9); c.sound('launch.whoosh') })
      // a thin magenta ring of dust where they run
      if (R.next() < 0.5) { onCircle(c, Tg, R.next() * 6.283, RAD, P); P.y = H.y + 0.5; motes(c, P, 1, 1, MAG[0], MAG[1], MAG[2], { vy: 0.6, life: 0.9, size: 0.35 }) }
    } else if (t < LUNGE) {
      // 6 THE DARTS: a hard cut to the side each decoy comes in from
      const j = t < DART2 ? 1 : 2
      const dart = DARTS[j - 1]!
      const from = c.v(`df${j}`)
      if (from.lengthSq() > 0) {
        V.copy(from).sub(Tg).setY(0).normalize() // from the target towards the decoy
        W.set(-V.z, 0, V.x).multiplyScalar(j === 1 ? 1 : -1) // across the line of the dart
        const k = win(t, dart, dart + 0.5)
        c.cam.pos.copy(Tg).addScaledVector(W, lerp(21, 18, k) * c.k).addScaledVector(V, 7 * c.k); c.cam.pos.y = H.y + 2.2 * c.k
        c.cam.target.copy(Tg).addScaledVector(V, 4 * c.k); c.cam.target.y = H.y + 4.2 * c.k
        c.cam.fov = 40; c.cam.roll = (j === 1 ? 1 : -1) * 0.07
        c.look.lines = 0.5 * kick(t, dart + DART_LEN, 0.3) + (t > dart && t < dart + DART_LEN ? 0.8 : 0)
      }
    } else if (t < SLOW) {
      // 7 THE LEAP: behind its shoulder, low, the target ahead; it comes up off the circle with both blades crossed
      // low on the front flank: it rises off the circle towards the lens, crossed blades lit, the target beyond
      at(c.cam.pos, c, lungeS, 5, 15, 0.8); c.cam.pos.y = Math.max(c.cam.pos.y, H.y + 1.2 * c.k)
      c.cam.target.copy(p).lerp(T, 0.35); c.cam.target.y = p.y + 3.5 * c.k
      c.cam.fov = 44; c.cam.roll = -0.08
      c.look.lines = 0.45
      ribbon(c, prevs[0]!, p, 2.4, MAG[0], MAG[1], MAG[2], 0.5)
      c.once('leap', LUNGE, () => { dust(c, lungeS, 12, 0.9); c.sound('launch.whoosh') })
    } else if (t < HIT) {
      // 8 THE CRAWL: low on the flank, both machines in frame; the crossed blades close in slow motion
      const k2 = win(t, SLOW, SNAP)
      const mid = P.copy(p).lerp(T, 0.5)
      orbit(c.cam.pos, c, mid, lerp(-0.28, 0.3, eIO(k2)), 30, 0.4); c.cam.target.copy(mid).setY(mid.y + 0.4 * c.k)
      c.cam.pos.y = Math.max(c.cam.pos.y, H.y + 1.4 * c.k)
      c.cam.fov = t < SNAP ? lerp(44, 37, k2) : lerp(37, 31, win(t, SNAP, HIT)); c.cam.roll = lerp(0.07, -0.05, k2)
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.4
      const beat = kick(t, SLOW, 0.22) + 0.8 * kick(t, SLOW + 0.4, 0.22) + 0.9 * kick(t, SLOW + 0.78, 0.18)
      c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 1
      c.look.tint = [0.78 - 0.12 * beat, 0.62 - 0.1 * beat, 0.82 - 0.12 * beat]; c.look.dim = 0.85
      c.once('slow', SLOW, () => c.sound('strike.windup'))
      if (c.braced) c.once('guard', SLOW + 0.3, () => c.playTarget('guard'))
      // the blades close: the gap between them lit, the air ahead of them rippling
      c.node('weapon_R', W); c.node('weapon_L', Q)
      if (t < SNAP) c.fx.streaks.add({ a0: W.clone(), b0: Q.clone(), width: 0.4, life: 0.08 * c.look.world, r: MAG[0] * 2, g: MAG[1] * 2, b: MAG[2] * 2, alpha: 0.9 })
      for (const a of [SLOW + 0.25, SLOW + 0.6]) c.once(`ripple${a}`, a, () => c.fx.ring(P.copy(W).lerp(Q, 0.5).addScaledVector(F, 2 * c.k), 0xffb0d8, 0.5, 6 * c.k, 0.6, 0.5))
      c.once('last-glint', SNAP - 0.12, () => { glint(c, P.copy(W).lerp(Q, 0.5), 7, 1.0, 1.0, 1.0, 0.3); c.fx.flash = Math.max(c.fx.flash, 0.05) })
      if (t >= SNAP) ribbon(c, prevs[0]!, p, 2.6, MAG[0], MAG[1], MAG[2], 0.4)
    } else if (t < BACK) {
      // 9 THE BITE: a slow orbit round the pair while the slash opens, the gun goes off and the lights come up
      const k = win(t, HIT, BACK)
      const mid = P.copy(lungeE).lerp(Tg, 0.5)
      orbit(c.cam.pos, c, mid, lerp(0.35, -0.15, eOut(k)), 26, 2.2); c.cam.target.copy(mid).setY(H.y + 3.6 * c.k)
      c.cam.fov = 36; c.cam.roll = 0.04
      c.look.world = t < HIT + 0.08 ? 0.02 : t < HIT + 0.55 ? 0.3 : 1
      c.look.invert = t < HIT + 0.05 ? 1 : 0
    } else {
      // 10 HOME: low on the home spot; it hops back out of the smoke and lands where the field has it
      const k = win(t, BACK, END)
      at(c.cam.pos, c, H, 1, 24, 2.0); c.cam.target.copy(p).lerp(H, 0.15); c.cam.target.y = H.y + 4.4 * c.k + 0.6 * (p.y - H.y)
      c.cam.fov = lerp(44, 37, eIO(k)); c.cam.roll = -0.03
      c.once('land', BACK + 0.7, () => { dust(c, H, 14, 1.0); c.fx.shake = Math.max(c.fx.shake, 0.4); c.sound('launch.land') })
      if (t > BACK + 0.15 && t < BACK + 0.7) ribbon(c, prevs[0]!, p, 1.8, MAG[0], MAG[1], MAG[2], 0.3)
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
    }

    // ---- the back light through the dark middle: the subject of each shot keeps its edges ----
    if (t >= CIRCLE && t < DART1) rimLight(c, P.copy(p).setY(H.y + 4 * c.k), 0xa080ff, 620)
    else if (t >= DART1 && t < LUNGE) rimLight(c, P.copy(Tg).setY(H.y + 4 * c.k), 0xa080ff, 820)
    else if (t >= LUNGE && t < HIT) rimLight(c, P.copy(p).lerp(Tg, 0.3).setY(p.y + 4 * c.k), 0xa080ff, 620)

    // ---- the hit: a double slash, then the shoulder gun point blank ----
    c.once('hit', HIT, () => {
      c.land(lungeS)
      const s = c.power
      c.fx.slash(T, F.x, F.z, 9.5 * s, MAG[0], MAG[1], MAG[2], 0.95, 0.5, 1.1)
      c.fx.after(0.05, () => c.fx.slash(T, F.x, F.z, 9.5 * s, 1.0, 0.55, 0.12, -0.95, 0.5, 1.1))
      if (c.timing === 'perfect') c.fx.after(0.1, () => c.fx.slash(T, F.x, F.z, 11.5 * s, 1.2, 0.9, 1.05, 0.0, 0.45, 1.0))
      c.fx.ring(P.set(T.x, 0.3, T.z), 0xff5aa8, 2, 32 * s, 0.7, 1)
      // the double slash, crossed in the frame whatever the angle: magenta one way, hazard orange the other
      cross(c, T, 12 * c.k * s, 1.0 * s)
      c.fx.sparks(T, 50, MAG[0] * 1.6, MAG[1] * 1.6, MAG[2] * 1.6, 16, 0.6, 0.22)
      c.fx.flash = Math.max(c.fx.flash, 0.1); c.fx.shake = Math.max(c.fx.shake, 1.2 * s); c.fx.chroma = 1
      c.playTarget(c.braced ? 'guard' : 'hit')
      c.sound('weapon.blade.hit')
    })
    c.once('gun', HIT + 0.2, () => {
      c.play('shoot')
      const M = c.src.muzzleWorld(V).clone()
      c.fx.beam(M, T, 1.9, 0.8, 0.3, 2.6, 0.3)
      c.fx.glow(M, 6, 2, 1.1, 0.4, 0.2, 1)
      c.fx.explosion(T, (c.kill ? 3.2 : 1.5) * c.power)
      c.fx.debrisSpray(T, 26, 1.0)
      c.fx.flash = Math.max(c.fx.flash, 0.12); c.fx.shake = Math.max(c.fx.shake, 1.0 * c.power); c.fx.chroma = 1
      c.sound('weapon.autocannon')
    })
    c.once('lights', HIT + 0.24, () => { c.fx.flash = Math.max(c.fx.flash, 0.06); c.fx.ring(P.set(T.x, 0.3, T.z), 0xffd0a0, 2, 40, 0.8, 0.8) })
    if (t >= HIT && t < BACK) motes(c, P.copy(T), 1, 4, 1.6, 0.6, 0.25, { vy: 3, life: 1.2, size: 0.3, gravity: 3 })
    c.badge.k = win(t, HIT + 0.07, HIT + 0.17) * (1 - win(t, BACK - 0.1, BACK + 0.05))
    if (t >= HIT) c.push.copy(F).multiplyScalar(2.8 * c.power * (1 - kick(t, HIT + 0.2, 0.6)) * (1 - win(t, HIT + 0.9, HIT + 1.3)))

    // hand back: the decoys gone, the arm holds off
    if (t >= DART2 + DART_LEN + 0.45) for (const h of run.holos) dropHolo(h)
    if (t >= END - 0.05) run.done = true
  },
}


/** the lantern eyes: a little ahead of and above the head bone (on a decoy, from its own copy of the head) */
function eyeAt(c: SigCtx, holo: THREE.Object3D[] | null, yaw: number, out: THREE.Vector3): THREE.Vector3 {
  if (holo) { const h = holo.find((o) => o.name === 'head'); if (h) h.getWorldPosition(out); else out.set(0, 0, 0) }
  else c.node('head', out)
  // on the visor band (above the head bone), then lifted towards the lens so the lanterns read in front of the helmet
  out.add(_t.set(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(1.2 * c.k)).setY(out.y + 0.3 * c.k)
  return out.add(_t.copy(c.cam.pos).sub(out).normalize().multiplyScalar(1.5 * c.k))
}

/** half the gap between the two lantern eyes (machine-relative) */
const EYE_GAP = 0.36
/** the eyes' across axis: the camera's own horizontal, so the pair always reads side by side in the frame */
function eyeAcross(c: SigCtx, out: THREE.Vector3): THREE.Vector3 {
  out.copy(c.cam.target).sub(c.cam.pos); out.set(-out.z, 0, out.x)
  if (out.lengthSq() < 1e-6) out.set(1, 0, 0)
  return out.normalize()
}
function eyeL(c: SigCtx, center: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 { return out.copy(center).addScaledVector(eyeAcross(c, _ex), -EYE_GAP * c.k) }
function eyeR(c: SigCtx, center: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 { return out.copy(center).addScaledVector(eyeAcross(c, _ex), EYE_GAP * c.k) }
/** two red lanterns side by side at the eyes: each a small hot core in a halo that stays clear of the other, over a
 * faint shared haze (the haze is wide and dim, so it never fills the gap between them) */
function lanterns(c: SigCtx, center: THREE.Vector3, _yaw: number, size: number): void {
  // a glow fades and shrinks over its life: a life of a few frames keeps a steady point bright at 30 fps
  const k = c.k, s = Math.min(size, 2.2), pl = 0.2 * Math.min(1, c.look.world)
  for (const e of [eyeL(c, center, _lp), eyeR(c, center, _lq)]) {
    // the core is near white: the dark look drains and tints the frame, and only a hot core survives it as a point
    c.fx.glow(e, (0.6 + 0.1 * s) * k, EYE[0] * 1.5, EYE[1] * 1.8, EYE[2] * 1.6, pl, 1)
    c.fx.glow(e, (0.26 + 0.04 * s) * k, 9, 4.5, 3.5, pl, 1)
  }
  c.fx.glow(center, (1.6 + 0.6 * s) * k, EYE[0] * 0.22, EYE[1] * 0.2, EYE[2] * 0.2, pl, 0.45)
}
/** a lens flare on one eye: a long thin horizontal streak, a short vertical one and a small core */
function eyeFlare(c: SigCtx, p: THREE.Vector3, len: number, life: number): void {
  _f1.copy(c.cam.target).sub(c.cam.pos).normalize()
  _f2.crossVectors(_f1, _f3.set(0, 1, 0)).normalize(); _f3.crossVectors(_f2, _f1).normalize()
  for (const [ax, l, w] of [[_f2, len, 0.07], [_f3, len * 0.45, 0.05]] as const) {
    const d = ax.clone().multiplyScalar(l)
    c.fx.streaks.add({ a0: p.clone().sub(d), b0: p.clone().add(d), width: w * c.k, width1: 0.015 * c.k, life, r: RED[0] * 1.2, g: RED[1] * 2, b: RED[2] * 2, fadeEnds: true, hold: 0.25 })
  }
  c.fx.glow(p, 0.7 * c.k, EYE[0], EYE[1] * 1.6, EYE[2] * 1.6, life * 0.6, 1)
}
const _lp = new THREE.Vector3(), _lq = new THREE.Vector3(), _ex = new THREE.Vector3(), _ea = new THREE.Vector3()
const _f1 = new THREE.Vector3(), _f2 = new THREE.Vector3(), _f3 = new THREE.Vector3()
/** a cold back light on whatever the shot is about: behind it from the camera and above, so its edges catch in the
 * dark (the second light of the effect pool; the lantern takes the last, explosions the first) */
function rimLight(c: SigCtx, subject: THREE.Vector3, color: number, intensity: number): void {
  const L = c.fx.pulses[1]
  if (!L) return
  _rl.copy(subject).sub(c.cam.pos).setY(0)
  if (_rl.lengthSq() < 1e-6) _rl.copy(c.dir)
  _rl.normalize().multiplyScalar(8 * c.k).add(subject); _rl.y = subject.y + 7 * c.k
  L.light.position.copy(_rl); L.light.color.setHex(color); L.t = 0.25; L.max = 0.25; L.i = intensity
}
const _rl = new THREE.Vector3()
/** keep one of the effect lights lit at p this frame (the last of the pool; explosions take the others) */
function lantern(c: SigCtx, p: THREE.Vector3, color: number, intensity: number): void {
  const L = c.fx.pulses[c.fx.pulses.length - 1]
  if (!L) return
  L.light.position.copy(p); L.light.color.setHex(color); L.t = 0.25; L.max = 0.25; L.i = intensity
}

/** two long cuts crossing at p, laid in the camera's view plane */
function cross(c: SigCtx, p: THREE.Vector3, len: number, width: number): void {
  _cf.copy(c.cam.target).sub(c.cam.pos).normalize()
  _cr.crossVectors(_cf, _cu.set(0, 1, 0)).normalize(); _cu.crossVectors(_cr, _cf).normalize()
  const cuts: [number, number, number, number, number, number][] = [[1, 0.8, MAG[0], MAG[1], MAG[2], 0], [1, -0.8, 1.0, 0.54, 0.12, 0.05]]
  for (const [x, y, r, g, b, delay] of cuts) {
    const d = new THREE.Vector3().copy(_cr).multiplyScalar(x).addScaledVector(_cu, y).normalize().multiplyScalar(len / 2)
    const a0 = p.clone().sub(d), b0 = p.clone().add(d)
    c.fx.after(delay, () => {
      // short lives: the hit-stop and slow motion stretch them about three times over
      c.fx.streaks.add({ a0, b0, width: width * 0.85, width1: width * 0.2, life: 0.3, r: r * 1.3, g: g * 1.3, b: b * 1.3, alpha: 0.85, fadeEnds: true, hold: 0.3 })
      c.fx.streaks.add({ a0: a0.clone(), b0: b0.clone(), width: width * 0.2, life: 0.22, r: 1.15, g: 1.1, b: 1.15, alpha: 1, fadeEnds: true, hold: 0.3 })
    })
  }
}
const _cf = new THREE.Vector3(), _cr = new THREE.Vector3(), _cu = new THREE.Vector3()
