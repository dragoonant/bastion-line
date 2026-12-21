// WEASEL, "Light Fingers" (Vesper League raider: no visible weapon, a wrist gun in the right forearm, a right punch).
// Direction (docs/signatures/weasel.md): the delayed theft. It cloaks in three stages (a shimmering refraction
// outline, then glass, then almost nothing); a montage of very fast cuts from every side shows it all round the target
// at once, a flick of light at each touch; then it is back on its home spot, casually, back turned, holding up a
// stolen glowing part. Slow motion while the target realises; then every touch lands on it at once in a ripple of bursts.
import * as THREE from 'three'
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js'
import { R } from '../util'
import { at, comms, dust, eIO, eOut, eOut3, glint, kick, lerp, motes, orbit, win } from './kit'
import type { CommContext, SigCtx, SignatureDef } from './types'

const P = new THREE.Vector3(), Q = new THREE.Vector3(), W = new THREE.Vector3(), V = new THREE.Vector3()
const NAME = 'Quick Knife'
/** the cloak's shimmer (pale refraction) and the League's lights */
const GLASS: [number, number, number] = [0.75, 1.05, 1.25]
const MAG: [number, number, number] = [1.0, 0.35, 0.66]
const HAZ: [number, number, number] = [1.0, 0.54, 0.12]

// the beats (seconds)
const STAGE1 = 0.65, STAGE2 = 1.45, STAGE3 = 2.25, GONE = 3.2, MONTAGE = 3.4, TABLEAU = 5.12, BACKHOME = 5.42
const REALISE = 6.25, SNAP = 7.1, HIT = 7.2, TURN = 8.45, END = 9.7
/** the montage: when each cut starts (faster and faster), where it strikes from (angle round the target, 0 on the
 * camera's flank, -pi/2 the attacker's side, +pi/2 beyond the target), and that cut's camera (its own angle round the
 * target, about square to the strike and never out past the target's far side; radius, height, roll) */
const CUTS: { at: number; psi: number; cam: number; cr: number; cu: number; roll: number; hy: number }[] = [
  { at: 3.40, psi: -1.2, cam: 0.3, cr: 20, cu: 2.0, roll: -0.1, hy: 5.2 },
  { at: 3.66, psi: 1.9, cam: 0.33, cr: 22, cu: 8.5, roll: 0.12, hy: 6.4 },
  { at: 3.90, psi: 0.2, cam: -1.37, cr: 18, cu: 0.8, roll: 0.06, hy: 3.6 },
  { at: 4.11, psi: 3.0, cam: -1.71, cr: 22, cu: 4.0, roll: -0.14, hy: 5.8 },
  { at: 4.30, psi: -2.3, cam: -0.73, cr: 19, cu: 10, roll: 0.0, hy: 4.4 },
  { at: 4.47, psi: 1.0, cam: -0.57, cr: 18, cu: 1.2, roll: 0.15, hy: 6.8 },
  { at: 4.62, psi: -0.4, cam: -1.97, cr: 20, cu: 6.0, roll: -0.08, hy: 3.0 },
  { at: 4.76, psi: 2.5, cam: -2.21, cr: 18, cu: 2.6, roll: 0.1, hy: 5.0 },
  { at: 4.89, psi: -1.8, cam: -0.23, cr: 20, cu: 7.5, roll: -0.12, hy: 4.0 },
  { at: 5.01, psi: 0.6, cam: -0.97, cr: 18, cu: 1.6, roll: 0.08, hy: 6.0 },
]
const AFTER_N = 5
/** how long a cloak layer's scan band takes to run up the body */
const SCAN_LEN = 0.42

function verdict(o: CommContext): string {
  if (o.kill) return 'Thanks for shopping.'
  if (o.braced) return 'Tight grip. Rude.'
  if (o.timing === 'perfect') return 'Never felt a thing.'
  if (o.timing === 'good') return 'Lighter pockets now.'
  return 'Butterfingers.'
}

// ---- a refraction outline: the machine's own mesh drawn as a fresnel rim (skinned, so it follows the clip) ----
const RIM_VERT = `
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
// uScan: the world height of a band of light running up the body as a cloak layer goes on (uScanA its strength);
// below the band the layer is on, so the band reads as the edge of the new layer
const RIM_FRAG = `
uniform vec3 uColor; uniform float uA; uniform float uFill; uniform float uT; uniform float uScan; uniform float uScanA; uniform float uScanW;
varying vec3 vN; varying vec3 vV; varying float vY;
void main(){
  float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
  float band = 0.65 + 0.35 * sin(gl_FragCoord.y * 0.42 + uT * 26.0);
  float a = (f * band + uFill) * uA;
  float d = (vY - uScan) / uScanW;
  float scan = exp(-d * d) * uScanA;
  // a thin lit layer left behind the band, fading as it settles
  float wake = step(vY, uScan) * uScanA * 0.18 * (0.5 + f);
  float s = scan * (0.55 + 0.9 * f) + wake;
  gl_FragColor = vec4(uColor * (a + s), a + s);
}`
interface Shell { holder: THREE.Group; src: THREE.Object3D[]; dst: THREE.Object3D[]; mat: THREE.ShaderMaterial; alive: boolean }
interface Run { shell: Shell; after: Shell[]; afterAt: number[]; part: THREE.Mesh; sentinel: THREE.Mesh; holds: Map<string, THREE.Quaternion>; sR: number; done: boolean; marks: THREE.Vector3[] }
const RUNS = new WeakMap<SigCtx, Run>()
const live = (c: SigCtx): boolean => c.src.root.rotation.order === 'YZX'

function makeShell(c: SigCtx, col: [number, number, number]): Shell {
  const inst = SkeletonUtils.clone(c.src.model.root)
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(col[0], col[1], col[2]) }, uA: { value: 0 }, uFill: { value: 0.04 }, uT: { value: 0 }, uScan: { value: -1e4 }, uScanA: { value: 0 }, uScanW: { value: 1 } },
    vertexShader: RIM_VERT, fragmentShader: RIM_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  })
  inst.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.material = mat; m.frustumCulled = false; m.renderOrder = 16 } })
  const src: THREE.Object3D[] = [], dst: THREE.Object3D[] = []
  c.src.model.root.traverse((o) => src.push(o)); inst.traverse((o) => dst.push(o))
  const holder = new THREE.Group(); holder.add(inst); holder.visible = false
  c.fx.group.add(holder)
  return { holder, src, dst, mat, alive: true }
}
function dropShell(s: Shell): void {
  if (!s.alive) return
  s.alive = false; s.holder.removeFromParent()
  s.holder.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh) m.skeleton.dispose() })
  s.mat.dispose()
}
/** place a shell; `copy` false keeps the pose it last copied (a frozen afterimage) */
function poseShell(s: Shell, pos: THREE.Vector3, yaw: number, a: number, t: number, copy = true, scale = 1, scanA = 0): void {
  if (!s.alive) return
  s.holder.visible = a > 0.01 || scanA > 0.01
  s.holder.position.copy(pos); s.holder.rotation.set(0, yaw, 0, 'YZX'); s.holder.scale.setScalar(scale)
  if (copy) { const n = Math.min(s.src.length, s.dst.length); for (let i = 0; i < n; i++) { const x = s.src[i]!, y = s.dst[i]!; y.position.copy(x.position); y.quaternion.copy(x.quaternion); y.scale.copy(x.scale) } }
  s.mat.uniforms.uA!.value = a; s.mat.uniforms.uT!.value = t; s.mat.uniforms.uScanA!.value = scanA
}
/** the scan band for a shell: world height and width of the band of light running up the body */
function scanShell(s: Shell, y: number, w: number): void {
  if (!s.alive) return
  s.mat.uniforms.uScan!.value = y; s.mat.uniforms.uScanW!.value = w
}

// ---- arm hold: an extra rotation (machine frame: x forward, y up, z across) laid over whatever clip a bone plays ----
const _pq = new THREE.Quaternion(), _rq = new THREE.Quaternion(), _xq = new THREE.Quaternion(), _tq = new THREE.Quaternion(), _t = new THREE.Vector3(), _s = new THREE.Vector3()
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion()
const IDQ = new THREE.Quaternion(), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1), AX = new THREE.Vector3(1, 0, 0)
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

function cleanup(c: SigCtx, run: Run): void {
  if (run.done) return
  run.done = true
  dropShell(run.shell); for (const s of run.after) dropShell(s)
  run.part.removeFromParent(); (run.part.material as THREE.Material).dispose(); run.part.geometry.dispose()
  run.sentinel.removeFromParent(); (run.sentinel.material as THREE.Material).dispose(); run.sentinel.geometry.dispose()
  c.src.setTranslucent(0)
}

/** the cut playing at t (the montage) */
function cutAt(t: number): number {
  let i = -1
  CUTS.forEach((q, j) => { if (t >= q.at) i = j })
  return i
}

export const weasel: SignatureDef = {
  chassis: 'weasel',
  label: 'Light Fingers',
  duration: END,
  hitAt: HIT,
  lines: o => [
    { at: 0.3, text: "Don't mind me.", side: 'l', pos: 'bottom' },
    { at: 2.25, text: 'Just browsing...', side: 'r', pos: 'top' },
    { at: BACKHOME + 0.33, text: `${o.name || NAME}!`, side: 'l', pos: 'bottom', shout: true },
    { at: HIT + 0.45, text: verdict(o), side: 'l', pos: 'bottom' },
  ],
  end(c) { const run = RUNS.get(c); if (run) cleanup(c, run) },
  update(c) {
    const t = c.t, H = c.home, T = c.hit, F = c.dir, S = c.side
    const Tg = c.v('Tg'); Tg.set(T.x, H.y, T.z)
    const p = c.pose.pos
    c.pose.on = true; c.pose.roll = 0; c.pose.pitch = 0; c.pose.yaw = c.yaw
    c.look.world = 1; c.look.invert = 0; c.look.letterbox = 1; c.look.lines = 0; c.look.dim = 0.22; c.look.desat = 0; c.look.tint = null
    c.push.set(0, 0, 0)

    let run = RUNS.get(c)
    if (!run) {
      const part = new THREE.Mesh(new THREE.OctahedronGeometry(0.55 * c.k, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 0.6, 0.12), fog: false }))
      part.visible = false; part.frustumCulled = false; part.renderOrder = 17
      // an invisible sentinel: it is drawn every frame, and if the signature stops without handing back through here it cleans up
      const sentinel = new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.01), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }))
      sentinel.frustumCulled = false
      run = { shell: makeShell(c, GLASS), after: [], afterAt: [], part, sentinel, holds: new Map(), sR: 1, done: false, marks: [] }
      for (let i = 0; i < AFTER_N; i++) { run.after.push(makeShell(c, [GLASS[0] * 0.9, GLASS[1] * 0.9, GLASS[1] * 1.1])); run.afterAt.push(-1) }
      RUNS.set(c, run)
      const r0 = run
      sentinel.onBeforeRender = () => { if (!live(c)) cleanup(c, r0) }
      c.fx.group.add(part, sentinel)
      const hr = c.src.model.root.getObjectByName('hand_R')
      if (hr) { hr.getWorldPosition(P); c.src.model.root.worldToLocal(P); run.sR = P.z >= 0 ? 1 : -1 }
      patchBone(c, run, 'upperarm_R')
      // where each touch lands on the target (offsets from its chest), picked from the side each cut strikes from
      for (const q of CUTS) {
        V.copy(S).multiplyScalar(Math.cos(q.psi)).addScaledVector(F, Math.sin(q.psi))
        run.marks.push(new THREE.Vector3().copy(V).multiplyScalar(1.6 * c.k).setY((q.hy - 5) * 0.55 * c.k))
      }
    }
    if (run.done) return
    const ru = run

    // ---- the cloak: how see-through the machine is, and how bright its refraction outline ----
    // each layer goes on with the scan band (SCAN_LEN to run up the body), so the step is seen, not just a fade
    const s1 = eIO(win(t, STAGE1, STAGE1 + SCAN_LEN)), s2 = eIO(win(t, STAGE2, STAGE2 + SCAN_LEN)), s3 = eIO(win(t, STAGE3, STAGE3 + SCAN_LEN))
    const reveal = eIO(win(t, BACKHOME, BACKHOME + 0.35))
    let ghost = (0.3 * s1 + 0.5 * s2 + 0.5 * s3) * (1 - reveal)
    // the outline: a bright glass edge at stage one, brighter as the body thins at two, a faint shimmer at three
    let rim = (0.95 * s1 + 0.45 * s2 - 0.95 * s3) * (1 - win(t, GONE - 0.1, GONE + 0.1))
    // the band running up the body at each stage, and its strength (it flares as it starts, fades at the top)
    let scanY = -1e4, scanA = 0
    for (const a of [STAGE1, STAGE2, STAGE3]) {
      const u = win(t, a, a + SCAN_LEN)
      if (t >= a && t < a + SCAN_LEN + 0.12) { scanY = H.y + lerp(-0.6, 9.2, eIO(u)) * c.k; scanA = 0.75 * (1 - win(t, a + SCAN_LEN - 0.05, a + SCAN_LEN + 0.12)) }
    }
    if (t >= MONTAGE && t < TABLEAU) { ghost = 1.3; rim = 0.75 }
    if (t >= BACKHOME) rim = 1.2 * kick(t, BACKHOME, 0.35)
    rim = Math.max(0, rim) * (0.8 + 0.2 * Math.sin(t * 53)) * (R.next() < 0.05 ? 0.4 : 1)
    // stage three keeps a heat-haze shimmer on the outline until it winks out, so the nearly invisible body still reads
    if (t >= STAGE3 + SCAN_LEN && t < GONE) rim = Math.max(rim, 0.32 + 0.14 * Math.sin(t * 23) + (R.next() < 0.12 ? 0.25 : 0))
    c.src.setTranslucent(Math.min(1.32, ghost))

    // ---- where the Weasel is ----
    const cut = cutAt(t)
    const cq = cut >= 0 && t < TABLEAU ? CUTS[cut]! : null
    if (cq) {
      // in the montage: close in on the target from the cut's side, facing it
      V.copy(S).multiplyScalar(Math.cos(cq.psi)).addScaledVector(F, Math.sin(cq.psi))
      p.copy(Tg).addScaledVector(V, 6.2 * c.k)
      c.pose.yaw = Math.atan2(V.z, -V.x)
      c.pose.pitch = -0.12
    } else if (t >= TABLEAU) {
      p.copy(H)
      // back on its home spot with its back to the target; it turns round again at the end
      c.pose.yaw = c.yaw + Math.PI * (1 - eIO(win(t, TURN, TURN + 0.55)))
    } else p.copy(H)

    // the montage: a punch on each cut, a flick of light where it lands, an afterimage left behind
    CUTS.forEach((q, i) => {
      c.once(`cut${i}`, q.at, () => {
        c.play('melee')
        const a = i % AFTER_N
        ru.afterAt[a] = i
        c.fx.flash = Math.max(c.fx.flash, 0.03)
      })
      c.once(`flick${i}`, q.at + 0.07, () => {
        const m = P.copy(T).add(ru.marks[i]!)
        glint(c, m, 3.2, 1.8, 1.8, 2.0, 0.22)
        c.fx.sparks(m, 10, GLASS[0] * 1.5, GLASS[1] * 1.5, GLASS[2] * 1.5, 9, 0.3, 0.14)
        V.copy(m).sub(T).normalize()
        c.fx.streaks.add({ a0: m.clone().addScaledVector(V, 2.5 * c.k), b0: m.clone().addScaledVector(V, -1.2 * c.k), width: 0.35, width1: 0.05, life: 0.12, r: 2, g: 2, b: 2.2, fadeEnds: true })
        c.fx.shake = Math.max(c.fx.shake, 0.18)
        c.sound(i % 2 ? 'hit.light' : 'weapon.blade.swing')
      })
    })
    // the shell: the refraction outline over the machine itself
    scanShell(ru.shell, scanY, 0.9 * c.k)
    poseShell(ru.shell, p, c.pose.yaw, rim, t, true, 1.035, scanA)
    // the afterimages: frozen outlines where it struck, all shown at once in the tableau, then they shatter
    ru.after.forEach((s, a) => {
      const i = ru.afterAt[a]!
      if (i < 0 || !s.alive) return
      const q = CUTS[i]!
      V.copy(S).multiplyScalar(Math.cos(q.psi)).addScaledVector(F, Math.sin(q.psi))
      W.copy(Tg).addScaledVector(V, 6.2 * c.k)
      const age = t - q.at
      const fresh = age < 0.09 // copy the pose a few frames into the punch, then freeze
      let a1 = t < TABLEAU ? 0.6 * (1 - win(age, 0.15, 0.45)) : 1.15 * eOut(win(t, TABLEAU, TABLEAU + 0.08)) * (1 - win(t, BACKHOME - 0.12, BACKHOME + 0.05))
      a1 *= 0.85 + 0.15 * Math.sin(t * 40 + a)
      poseShell(s, W, Math.atan2(V.z, -V.x), a1, t + a, fresh, 1.035)
      if (t >= BACKHOME + 0.05) {
        dropShell(s)
      }
    })
    c.once('shatter', BACKHOME - 0.1, () => {
      for (const s of ru.after) { if (!s.alive) continue; P.copy(s.holder.position); P.y = H.y + 5 * c.k; motes(c, P, 14, 3 * c.k, GLASS[0] * 1.5, GLASS[1] * 1.5, GLASS[2] * 1.5, { vy: 2, life: 0.8, size: 0.4, drift: 5 }) }
      c.sound('status.stealth')
    })

    // ---- the stolen part: held up in the right hand, back at home ----
    const holdUp = eOut3(win(t, BACKHOME + 0.05, BACKHOME + 0.4)) * (1 - eIO(win(t, TURN + 0.3, TURN + 0.8)))
    setHold(ru, 'upperarm_R', _qa.setFromAxisAngle(AZ, 2.5).premultiply(_qb.setFromAxisAngle(AX, 0.25 * ru.sR)), holdUp)
    const partOn = t >= BACKHOME && t < END - 0.35
    ru.part.visible = partOn
    if (partOn) {
      c.node('hand_R', W); W.y += 1.1 * c.k
      const pop = 1 - win(t, END - 0.75, END - 0.4)
      ru.part.position.copy(W); ru.part.rotation.set(t * 2.1, t * 3.3, 0.4); ru.part.scale.setScalar(Math.max(0.01, pop) * (1 + 0.1 * Math.sin(t * 9)))
      c.fx.glow(W, (4.2 + 0.6 * Math.sin(t * 13)) * pop, HAZ[0] * 1.6, HAZ[1] * 1.6, HAZ[2] * 1.6, 0.06, 1)
      if (R.next() < 0.4) motes(c, W, 1, 0.6 * c.k, HAZ[0] * 1.5, HAZ[1] * 1.5, HAZ[2] * 1.5, { vy: 1.2, life: 0.6, size: 0.25 })
      c.once('part-in', BACKHOME + 0.1, () => { glint(c, W, 4, HAZ[0] * 1.8, HAZ[1] * 1.8, HAZ[2] * 1.8, 0.45) })
      c.once('pocket', END - 0.5, () => { motes(c, W, 16, 1 * c.k, HAZ[0] * 1.6, HAZ[1] * 1.6, HAZ[2] * 1.6, { vy: 1, life: 0.6, size: 0.3, drift: 2.5 }) })
    }

    // ---- title and comms ----
    c.title.text = c.name || NAME; c.title.sub = 'WEASEL'; c.title.style = 'forge'; c.title.color = '#ff5aa8'
    c.title.k = eOut3(win(t, 0.1, 0.34)); c.title.a = 1 - win(t, 1.65, 1.85)
    comms(c, weasel.lines(c))

    // ---- beats and cameras ----
    if (t < STAGE1) {
      // 1 OPENING: low on the front flank, at ease; the title slams in
      at(c.cam.pos, c, H, 14, 14, 1.4); at(c.cam.target, c, H, 1, 0, 5.2)
      c.cam.fov = lerp(40, 36, eIO(win(t, 0, STAGE1))); c.cam.roll = 0.05
      c.once('open', 0.04, () => { c.fx.ring(P.set(H.x, 0.2, H.z), 0xff5aa8, 2, 11, 0.5, 0.8); c.sound('strike.windup') })
    } else if (t < GONE + 0.2) {
      // 2-4 THE CLOAK, three stages: a slow orbit from the front flank round to the side while it fades from sight
      const k = win(t, STAGE1, GONE + 0.2)
      // from the target's side and above, looking back down the lane: the glass stands against the lit deck and the
      // home works behind it, not open space (a refraction needs something behind it to bend)
      // (while the title card is up the frame sits a little higher, so the head stays clear of it)
      orbit(c.cam.pos, c, H, lerp(1.2, 0.62, eIO(k)), lerp(21, 16, eIO(k)), lerp(7.5, 8.5, k)); at(c.cam.target, c, H, 0, 0, lerp(6.2, 3.9, eIO(win(t, 1.4, 2.2))))
      c.cam.fov = lerp(40, 33, eIO(k)); c.cam.roll = lerp(0.05, -0.05, k)
      c.look.tint = [1 - 0.06 * s3, 1 - 0.02 * s3, 1 + 0.06 * s3]
      c.look.lines = 0.2 * s2 + 0.4 * kick(t, STAGE3, 0.5)
      const stages = [STAGE1, STAGE2, STAGE3]
      stages.forEach((a, i) => c.once(`stage${i}`, a, () => {
        P.set(H.x, H.y + 0.2, H.z)
        // a scan of light runs up the body as each layer of the cloak goes on
        c.fx.ring(P, 0xbfe8ff, 3.2 * c.k, 3.8 * c.k, 0.45 + 0.1 * i, 0.9, H.y + 8.5 * c.k)
        c.fx.ring(P.set(H.x, 0.25, H.z), 0xbfe8ff, 2, 10 + i * 6, 0.45, 0.7 + 0.1 * i)
        motes(c, Q.copy(H).setY(H.y + 4 * c.k), 10 + i * 8, 3 * c.k, GLASS[0] * 1.6, GLASS[1] * 1.6, GLASS[2] * 1.6, { vy: 2.5, life: 0.7, size: 0.35, drift: 3 })
        c.fx.shake = Math.max(c.fx.shake, 0.18 + 0.14 * i); c.fx.flash = Math.max(c.fx.flash, 0.03 + 0.04 * i); c.fx.chroma = 0.4 + 0.3 * i
        c.sound(i === 0 ? 'status.stealth' : i === 1 ? 'strike.segment' : 'ability')
      }))
      // shimmer: refraction glints sliding over the outline
      if (t > STAGE1 && R.next() < 0.5) motes(c, P.copy(H).setY(H.y + R.next() * 8 * c.k), 1, 2.4 * c.k, GLASS[0] * 1.3, GLASS[1] * 1.3, GLASS[2] * 1.3, { vy: 0.4, life: 0.5, size: 0.28, drift: 0.6 })
      // it looks over at the target, and is gone with a wink of light
      c.once('gone', GONE, () => { glint(c, P.copy(H).setY(H.y + 6.2 * c.k), 3, 1.4, 1.6, 1.8, 0.3); c.fx.shake = Math.max(c.fx.shake, 0.3); c.sound('hit.dodge') })
    } else if (t < TABLEAU) {
      // 5 THE MONTAGE: a hard cut on every touch, each from a new side and height, faster and faster
      const q = CUTS[Math.max(0, cut)]!
      const ang = q.cam
      W.copy(S).multiplyScalar(Math.cos(ang)).addScaledVector(F, Math.sin(ang))
      V.copy(S).multiplyScalar(Math.cos(q.psi)).addScaledVector(F, Math.sin(q.psi))
      const ck = win(t, q.at, q.at + 0.3)
      c.cam.pos.copy(Tg).addScaledVector(W, lerp(q.cr, q.cr - 1.5, ck) * c.k).addScaledVector(V, 2 * c.k); c.cam.pos.y = H.y + q.cu * c.k
      c.cam.target.copy(Tg).addScaledVector(V, 3 * c.k); c.cam.target.y = H.y + 4.5 * c.k
      c.cam.fov = 38; c.cam.roll = q.roll
      c.look.lines = 0.7 * kick(t, q.at, 0.12); c.look.tint = [0.95, 1.0, 1.08]
    } else if (t < BACKHOME) {
      // 6 EVERYWHERE AT ONCE: wide and high; the afterimages stand all round the target for a breath
      const k = win(t, TABLEAU, BACKHOME)
      orbit(c.cam.pos, c, Tg, lerp(-0.35, -0.5, k), 25, 11); c.cam.target.copy(Tg).setY(H.y + 3.5 * c.k)
      c.cam.fov = lerp(40, 37, k); c.cam.roll = 0.02
      c.look.world = 0.2; c.look.tint = [0.92, 1.0, 1.1]; c.look.desat = 0.25
    } else if (t < REALISE) {
      // 7 BACK HOME: in front of it, the target far off behind its back; it holds up what it took
      const k = win(t, BACKHOME, REALISE)
      W.copy(H).addScaledVector(F, -21 * c.k).addScaledVector(S, 8 * c.k); W.y = H.y + 3.0 * c.k
      c.cam.pos.copy(W)
      c.cam.target.copy(H).addScaledVector(F, 4 * c.k).setY(H.y + lerp(5.0, 6.4, eIO(k)) * c.k)
      c.cam.fov = lerp(38, 33, eIO(k)); c.cam.roll = -0.04
      c.once('reveal', BACKHOME, () => {
        c.fx.ring(P.set(H.x, 0.25, H.z), 0xbfe8ff, 2, 14, 0.5, 0.9)
        motes(c, Q.copy(H).setY(H.y + 4 * c.k), 20, 3 * c.k, GLASS[0] * 1.6, GLASS[1] * 1.6, GLASS[2] * 1.6, { vy: 1, life: 0.7, size: 0.35, drift: 4 })
        dust(c, H, 10, 0.6); c.sound('launch.land')
      })
    } else if (t < HIT) {
      // 8 THE PENNY DROPS: slow motion on the target; the marks of every touch light up one by one, then the snap
      const k = win(t, REALISE, SNAP)
      // from behind the target's shoulder, looking back down the lane at the thief holding up what it took
      W.copy(Tg).addScaledVector(F, lerp(13, 11, eIO(k)) * c.k).addScaledVector(S, lerp(8, 6, eIO(k)) * c.k); W.y = H.y + 5.5 * c.k
      c.cam.pos.copy(W); c.cam.target.copy(T).lerp(H, 0.2).setY(H.y + 4.6 * c.k)
      c.cam.fov = t < SNAP ? lerp(42, 36, k) : lerp(36, 31, win(t, SNAP, HIT)); c.cam.roll = lerp(0.06, -0.03, k)
      c.look.world = t < SNAP ? 0.05 : 1; c.look.desat = 0.5; c.look.dim = 0.32; c.look.tint = [1.02, 0.97, 1.05]
      const beat = kick(t, REALISE, 0.22) + 0.8 * kick(t, REALISE + 0.38, 0.22) + 0.9 * kick(t, REALISE + 0.72, 0.18)
      c.look.lines = 0.15 + 0.6 * beat; c.look.dim = 0.32 + 0.12 * beat
      c.once('slow', REALISE, () => { c.sound('strike.windup'); c.playTarget(c.braced ? 'guard' : 'hit') })
      // a mark lights for each touch, in the order they were made; light threads between them
      ru.marks.forEach((m, i) => {
        const on = REALISE + 0.05 + i * 0.07
        if (t < on) return
        P.copy(T).add(m)
        // per-frame lives in world time (the slow motion): each mark one clean point, not a smear
        c.fx.glow(P, (0.9 + 0.9 * kick(t, on, 0.3)) * c.k, MAG[0] * 2, MAG[1] * 2, MAG[2] * 2, 0.1 * c.look.world, 1)
        c.fx.glow(P, 0.35 * c.k, 2.4, 1.6, 2.0, 0.1 * c.look.world, 1)
        c.once(`mark${i}`, on, () => { c.fx.sparks(P, 4, MAG[0] * 1.6, MAG[1] * 1.6, MAG[2] * 1.6, 3, 0.8, 0.14) })
        if (i > 0 && t < SNAP) { Q.copy(T).add(ru.marks[i - 1]!); c.fx.streaks.add({ a0: Q.clone(), b0: P.clone(), width: 0.1 * c.k, life: 0.08 * c.look.world, r: MAG[0] * 1.8, g: MAG[1] * 1.8, b: MAG[2] * 1.8, alpha: 0.7 }) }
      })
      for (const a of [REALISE + 0.3, REALISE + 0.62]) c.once(`ripple${a}`, a, () => c.fx.ring(P.copy(T), 0xffb0d8, 0.5, 7 * c.k, 0.6, 0.5))
      c.once('last-glint', SNAP - 0.12, () => { glint(c, P.copy(T).add(ru.marks[ru.marks.length - 1]!), 6, 1.8, 1.4, 1.8, 0.3); c.fx.flash = Math.max(c.fx.flash, 0.05) })
    } else if (t < TURN) {
      // 9 IT ALL LANDS: wide and low round the target as the bursts ripple over it, the Weasel far off behind
      const k = win(t, HIT, TURN)
      orbit(c.cam.pos, c, Tg, lerp(-0.4, -0.15, eOut(k)), 27, 2.6); c.cam.target.copy(Tg).lerp(H, 0.08).setY(H.y + 4 * c.k)
      c.cam.fov = 38; c.cam.roll = 0.03
      c.look.world = t < HIT + 0.08 ? 0.02 : t < HIT + 0.55 ? 0.3 : 1
      c.look.invert = t < HIT + 0.05 ? 1 : 0
    } else {
      // 10 NOT ITS PROBLEM: in front of the Weasel as it turns back round; the target smoulders far behind
      const k = win(t, TURN, END)
      W.copy(H).addScaledVector(F, lerp(-16, 12, eIO(win(t, TURN, TURN + 0.9))) * c.k).addScaledVector(S, lerp(15, 14, k) * c.k); W.y = H.y + 2.4 * c.k
      c.cam.pos.copy(W); c.cam.target.copy(H).addScaledVector(F, 3 * c.k).setY(H.y + 5 * c.k)
      c.cam.fov = 38; c.cam.roll = -0.03
      c.look.letterbox = 1 - 0.4 * win(t, END - 0.3, END)
    }

    // ---- the hit: every touch at once ----
    c.once('hit', HIT, () => {
      c.land(H)
      const s = c.power
      c.fx.explosion(T, 1.8 * s)
      c.fx.ring(P.set(T.x, 0.3, T.z), 0xff5aa8, 2, 36 * s, 0.7, 1)
      c.fx.ring(P.set(T.x, 0.3, T.z), 0xffffff, 1, 20 * s, 0.4, 0.9)
      c.fx.flash = Math.max(c.fx.flash, 0.15); c.fx.shake = Math.max(c.fx.shake, 1.2 * s); c.fx.chroma = 1
      c.playTarget(c.braced ? 'guard' : 'hit')
      c.sound('hit.crit')
      // the ripple: each touch bursts in the order it was made
      ru.marks.forEach((m, i) => {
        const q = new THREE.Vector3().copy(T).add(m)
        c.fx.after(0.03 + i * 0.035, () => {
          c.fx.explosion(q, (c.kill ? 1.5 : 1.0) * s * (0.8 + 0.04 * i))
          c.fx.sparks(q, 14, MAG[0] * 1.6, MAG[1] * 1.6, MAG[2] * 1.6, 12, 0.5, 0.18)
          c.fx.glow(q, 5, MAG[0] * 1.8, MAG[1] * 1.8, MAG[2] * 1.8, 0.14, 1)
        })
      })
      if (c.timing === 'perfect') c.fx.after(0.45, () => { c.fx.explosion(T, 2.6 * s); c.fx.ring(P.set(T.x, 0.3, T.z), 0xffd0a0, 2, 30 * s, 0.6, 1); c.fx.shake = Math.max(c.fx.shake, 0.8) })
      if (c.kill) c.fx.after(0.55, () => { c.fx.explosion(T, 3.8); c.fx.debrisSpray(T, 40, 1.4); c.fx.shake = Math.max(c.fx.shake, 1.1) })
    })
    c.once('hit-snd', HIT + 0.2, () => c.sound('strike.impact.medium'))
    if (t >= HIT && t < TURN + 0.6) motes(c, P.copy(T), 1, 4, 1.6, 0.55, 0.8, { vy: 3, life: 1.2, size: 0.3, gravity: 3 })
    c.badge.k = win(t, HIT + 0.07, HIT + 0.17) * (1 - win(t, TURN - 0.1, TURN + 0.05))
    if (t >= HIT) c.push.copy(F).multiplyScalar(2.2 * c.power * (1 - kick(t, HIT, 0.6)) * (1 - win(t, HIT + 0.9, HIT + 1.3)))
    // in the montage the target is jostled by every touch
    if (cq) c.push.addScaledVector(V.copy(S).multiplyScalar(-Math.cos(cq.psi)).addScaledVector(F, -Math.sin(cq.psi)), -0.4 * kick(t, cq.at + 0.07, 0.15))

    if (t >= END - 0.05) cleanup(c, ru)
  },
}
