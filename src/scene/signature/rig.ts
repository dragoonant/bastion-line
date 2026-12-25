// Helpers shared by several signature films: holding bones after the mixer (auger, deepbore, gimlet, mattock, redoubt),
// cracks, clods and the gash (a trench torn in the deck: auger, deepbore). Not a signature itself.
import * as THREE from 'three'
import { R } from '../util'
import { at, lerp } from './kit'
import type { SigCtx } from './types'

// ---------------------------------------------------------------------------------------------------------------
// Pose helpers shared by the League films (auger, deepbore, mattock): the GLB mixer poses the bones every frame
// after the sequence has run, so a bone the film wants to hold (an arm overhead, a spinning drill) is set in a
// hook that runs right after the mixer. The hook removes itself the first frame the sequence stops asking for it.
interface Hook { orig: (dt: number) => void; fn: ((dt: number) => void) | null; live: boolean }
const HOOKS = new WeakMap<object, Hook>()
/** run `fn` after the attacker's mixer this frame (call it every frame the film needs it) */
export function afterMixer(c: SigCtx, fn: (dt: number) => void): void {
  const m = c.src.model
  let h = HOOKS.get(m)
  if (!h) {
    const orig = m.update
    if (!orig) return
    const hk: Hook = { orig, fn: null, live: false }
    m.update = (dt: number): void => {
      hk.orig.call(m, dt)
      if (!hk.live) { m.update = hk.orig; HOOKS.delete(m); return }
      hk.live = false
      hk.fn?.(dt)
      m.heroOver?.(0.6)
    }
    HOOKS.set(m, hk); h = hk
  }
  h.fn = fn; h.live = true
}
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _qi = new THREE.Quaternion()
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3()
/** orientation of `o` in the model root's frame (+X forward, +Y up) */
function rootQ(o: THREE.Object3D, root: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion {
  out.identity()
  for (let n: THREE.Object3D | null = o; n && n !== root; n = n.parent) out.premultiply(n.quaternion)
  return out
}
/** position of `o` in the model root's frame */
export function rootPos(o: THREE.Object3D, root: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
  out.set(0, 0, 0)
  for (let n: THREE.Object3D | null = o; n && n !== root; n = n.parent) out.multiply(n.scale).applyQuaternion(n.quaternion).add(n.position)
  return out
}
/** turn `bone` so its local `axis` points along `want` (model frame, unit), blended by k */
export function aimBone(root: THREE.Object3D, bone: THREE.Object3D | undefined, axis: THREE.Vector3, want: THREE.Vector3, k: number): void {
  if (!bone || !bone.parent || k <= 0.001) return
  rootQ(bone, root, _q1)
  _v1.copy(axis).applyQuaternion(_q1).normalize()
  _q2.setFromUnitVectors(_v1, _v2.copy(want).normalize())
  if (k < 1) _q2.copy(_qi.identity().slerp(_q2, k))
  rootQ(bone.parent, root, _q3).invert()
  bone.quaternion.copy(_q3.multiply(_q2).multiply(_q1))
}
/** a two-bone arm (upper, fore) laid along `want`; `tipAxis` is the forearm-frame axis that must point there */
export function aimArm(c: SigCtx, upper: string, fore: string, tipAxis: THREE.Vector3, want: THREE.Vector3, k: number): void {
  const root = c.src.model.root
  const u = root.getObjectByName(upper), f = root.getObjectByName(fore)
  if (!u || !f) return
  aimBone(root, u, _a0.copy(f.position).normalize(), want, k)
  aimBone(root, f, tipAxis, want, k)
}
const _a0 = new THREE.Vector3()
/** spin a node about its own local axis by `ang` (after the mixer) */
export function spinNode(o: THREE.Object3D | null | undefined, axis: THREE.Vector3, ang: number): void {
  if (!o) return
  o.quaternion.multiply(_q1.setFromAxisAngle(axis, ang))
}

// ---------------------------------------------------------------------------------------------------------------
// ground effects
const UP = new THREE.Vector3(0, 1, 0)
/** a jagged glowing crack lying on the ground from a to b */
export function groundCrack(c: SigCtx, a: THREE.Vector3, b: THREE.Vector3, segs: number, jag: number, width: number, r: number, g: number, bl: number, life: number, y = 0.22): void {
  const nx = -(b.z - a.z), nz = b.x - a.x, nl = Math.hypot(nx, nz) || 1
  let px = a.x, pz = a.z
  for (let i = 1; i <= segs; i++) {
    const k = i / segs, j = i < segs ? R.sym(jag) : 0
    const qx = a.x + (b.x - a.x) * k + (nx / nl) * j, qz = a.z + (b.z - a.z) * k + (nz / nl) * j
    c.fx.streaks.add({ a0: new THREE.Vector3(px, y, pz), b0: new THREE.Vector3(qx, y, qz), width: width * (0.6 + R.next() * 0.6), width1: width * 0.3, life: life * (0.7 + R.next() * 0.5), r: r * 1.6, g: g * 1.6, b: bl * 1.6, hold: 0.35 })
    px = qx; pz = qz
  }
}
/** clods of earth and deck plating thrown up (dark, normal blending) */
export function clods(c: SigCtx, p: THREE.Vector3, count: number, spread: number, up: number, size = 1.1): void {
  if (!c.fx.q.smoke) return
  const n = c.fx.n(count)
  for (let i = 0; i < n; i++) {
    const th = R.next() * 6.283, sp = spread * (0.3 + R.next())
    const d = 0.12 + R.next() * 0.1
    c.fx.smoke.emit({ x: p.x + R.sym(1), y: p.y + R.next(), z: p.z + R.sym(1), vx: Math.cos(th) * sp, vy: up * (0.6 + R.next() * 0.7), vz: Math.sin(th) * sp, life: 0.9 + R.next() * 0.6, size0: size * (0.6 + R.next() * 0.8), size1: size * 0.5, r0: d * 1.1, g0: d, b0: d * 0.95, r1: d, g1: d, b1: d, a0: 0.95, drag: 0.4, gravity: 26, spin: R.sym(5) })
  }
}

// ---------------------------------------------------------------------------------------------------------------
// A crack or a chasm torn in the deck (used by auger and deepbore): a strip mesh laid along a path on the deck. Its
// shader opens the gash up to `run` along the path, draws the inside with depth (a ray from the camera into a trench
// of the given depth: dark rock walls near the lip, warming into light from the deep, a molten floor), a hot lip
// and a heated halo on the deck round it. One mesh per gash and nothing additive, so slow motion and bloom cannot
// stack it into a wash. The meshes are pooled per effect group and hidden every frame the film does not ask for them.
const gashVert = `attribute float aS; attribute float aX; attribute vec3 aSide;
varying float vS; varying float vX; varying vec3 vSide; varying vec3 vW;
void main(){ vS = aS; vX = aX; vSide = aSide; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`
const gashFrag = `uniform float uRun, uOpen, uHalfW, uDepth, uGlow, uRim, uK, uTrail, uSeed, uFall, uHalo, uStart, uBumpS, uBump, uJag;
uniform vec3 uGlowCol, uRimCol;
varying float vS; varying float vX; varying vec3 vSide; varying vec3 vW;
float h1(float n){ return fract(sin(n * 127.1 + uSeed * 17.31) * 43758.5453); }
float vn(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
void main(){
  float a = vS, x = vX;
  if (a > uRun || a < uStart - 1e-3) discard;
  float sc = a / uK;
  // it opens up behind the running front and narrows to a point at both ends
  float grow = smoothstep(0.0, uTrail, uRun - a) * smoothstep(uStart, uStart + 1.5 * uK, a);
  float w0 = uHalfW * uOpen * grow * (1.0 + uBump * exp(-pow((a - uBumpS) / (3.5 * uK), 2.0)));
  float cx = (vn(sc * 0.35) - 0.5) * 0.7 * w0;
  float wl = w0 * (0.65 + 0.45 * vn(sc * 0.8 + 13.0) + uJag * (0.2 * vn(sc * 3.3 + 7.0) + 0.12 * vn(sc * 9.0 + 3.0) - 0.16));
  float wr = w0 * (0.65 + 0.45 * vn(sc * 0.8 + 41.0) + uJag * (0.2 * vn(sc * 3.3 + 29.0) + 0.12 * vn(sc * 9.0 + 17.0) - 0.16));
  float xl = cx - wl, xr = cx + wr;
  float rimW = 0.22 * uK + 0.12 * w0;
  float dE = max(xl - x, x - xr);
  float halo = uHalo * uK * (0.6 + 0.4 * grow) * (0.8 + 0.4 * vn(sc * 1.7 + 3.0));
  if (dE > halo) discard;
  vec3 col; float al;
  if (dE > 0.0) {
    // the deck just outside the lip, heated: a soft halo with a hot line right at the edge
    float h = 1.0 - dE / halo;
    float line = exp(-dE / (0.12 * uK));
    col = uRimCol * uRim * (0.2 + 1.2 * line);
    al = clamp(uRim, 0.0, 1.0) * min(1.0, h * h * 0.75 + line * 0.9) * smoothstep(0.0, 0.4 * uK, uRun - a + 0.4 * uK);
  } else {
    // inside: follow the view ray down into the trench until it meets a wall or the floor
    vec3 d = normalize(vW - cameraPosition);
    float dx = dot(d, normalize(vSide)), dy = min(d.y, -0.03);
    float sF = uDepth / -dy;
    float sW = dx > 1e-4 ? (xr - x) / dx : (dx < -1e-4 ? (xl - x) / dx : 1e6);
    // the walls are not straight: a ray running along the gash meets a jag of rock within a few half widths
    float hs = max(length(d.xz), 1e-3);
    float sJ = uHalfW * (1.8 + 1.2 * vn(sc * 0.6 + 71.0)) / hs;
    float s = min(min(sF, sW), sJ);
    float dk = clamp(s * -dy / uDepth, 0.0, 1.0);
    float st = 0.5 + 0.5 * vn(dk * 11.0 + sc * 0.5 + (dx > 0.0 ? 5.0 : 0.0));
    vec3 rock = vec3(0.04, 0.028, 0.034) * st;
    // the walls stay dark rock most of the way down, warming only near the floor; the floor is a molten seam
    col = mix(rock, uGlowCol * uGlow * (0.45 + 0.35 * st), pow(dk, uFall));
    if (sF <= min(sW, sJ)) col = uGlowCol * uGlow * (1.1 + 0.5 * vn(sc * 2.0 + x)) + vec3(0.2) * uGlow;
    // the lip itself, lit hot
    float lip = smoothstep(-rimW, 0.0, dE);
    col = mix(col, uRimCol * uRim * 1.25, lip * lip * clamp(uRim, 0.0, 1.0));
    al = 1.0;
  }
  gl_FragColor = vec4(col, al);
}`
export interface GashLook {
  /** opened length along the path (0..1 of the path parameter), and where it starts (0..1) */
  run: number; start?: number
  /** how wide it is open (0..1 of halfW), its full half width and depth (world units) */
  open: number; halfW: number; depth: number
  /** light from the deep, and the heat of the lip and the halo round it (0 cold) */
  glow: number; rim: number
  /** world units behind the running front over which it opens to full width */
  trail: number
  /** how fast the walls warm with depth (higher: dark further down), and the halo width (machine units) */
  fall?: number; halo?: number
  /** a local widening (0 none, 1 twice as wide) round `bumpAt` (0..1 of the path) */
  bump?: number; bumpAt?: number
  /** how broken the edges are (1 default) */
  jag?: number
  glowCol: readonly [number, number, number]; rimCol: readonly [number, number, number]
}
interface GashObj { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; at: number; run: object | null; ss: number[] }
const GASH = { fx: null as unknown, list: new Map<string, GashObj>() }
function gashPool(c: SigCtx): Map<string, GashObj> {
  if (GASH.fx !== c.fx) {
    for (const g of GASH.list.values()) { g.mesh.removeFromParent(); g.mesh.geometry.dispose(); g.mat.dispose() }
    GASH.list.clear(); GASH.fx = c.fx
  }
  return GASH.list
}
/** hide every gash; call at the top of each frame of a film that draws them (a gash shows only while asked for) */
export function gashFrame(c: SigCtx): void { for (const g of gashPool(c).values()) g.mesh.visible = false }
/** drop the gashes (the film's end hook) */
export function gashEnd(c: SigCtx): void { gashFrame(c) }
/** draw the gash `key` along the path `pts(u)` (sampled once per run, `n` points, on the deck), opened as `o` says */
export function gash(c: SigCtx, key: string, n: number, pts: (u: number, out: THREE.Vector3) => THREE.Vector3, o: GashLook): void {
  const pool = gashPool(c)
  let g = pool.get(key)
  if (!g) {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uRun: { value: 0 }, uStart: { value: 0 }, uOpen: { value: 0 }, uHalfW: { value: 1 }, uDepth: { value: 4 }, uGlow: { value: 1 }, uRim: { value: 1 }, uK: { value: 1 },
        uTrail: { value: 2 }, uSeed: { value: pool.size * 3.7 + 1 }, uFall: { value: 2 }, uHalo: { value: 1 }, uBump: { value: 0 }, uBumpS: { value: 0 }, uJag: { value: 1 }, uGlowCol: { value: new THREE.Color() }, uRimCol: { value: new THREE.Color() },
      },
      vertexShader: gashVert, fragmentShader: gashFrag, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    })
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat)
    mesh.frustumCulled = false; mesh.renderOrder = 4; mesh.visible = false
    const gg: GashObj = { mesh, mat, at: 0, run: null, ss: [] }
    // a film cut off part way (a reset) must not leave its gash behind
    mesh.onBeforeRender = () => { if (performance.now() - gg.at > 400) mesh.visible = false }
    c.fx.group.add(mesh); pool.set(key, gg); g = gg
  }
  if (g.run !== c) {
    // lay the strip along the path for this run
    g.run = c
    const wMax = o.halfW * 1.9 + (o.halo ?? 1) * c.k * 1.3
    const pos: number[] = [], sA: number[] = [], xA: number[] = [], side: number[] = [], idx: number[] = []
    const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), tg = new THREE.Vector3()
    let s = 0; g.ss = []
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1)
      pts(u, p0)
      if (i > 0) s += p0.distanceTo(p1)
      pts(Math.min(1, u + 0.5 / n), tg); tg.sub(pts(Math.max(0, u - 0.5 / n), new THREE.Vector3())).setY(0).normalize()
      const sx = -tg.z, sz = tg.x
      for (const sg of [-1, 1]) { pos.push(p0.x + sx * sg * wMax, p0.y + 0.06, p0.z + sz * sg * wMax); sA.push(s); xA.push(sg * wMax); side.push(sx, 0, sz) }
      if (i > 0) { const b = (i - 1) * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2) }
      g.ss.push(s); p1.copy(p0)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('aS', new THREE.Float32BufferAttribute(sA, 1)); geo.setAttribute('aX', new THREE.Float32BufferAttribute(xA, 1))
    geo.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 3)); geo.setIndex(idx)
    g.mesh.geometry.dispose(); g.mesh.geometry = geo
  }
  const at = (u: number): number => { const f = Math.min(1, Math.max(0, u)) * (g!.ss.length - 1), i = Math.min(g!.ss.length - 2, Math.floor(f)); return lerp(g!.ss[i]!, g!.ss[i + 1]!, f - i) }
  const U = g.mat.uniforms
  U.uRun!.value = at(o.run) + (o.run >= 1 ? 1 : 0); U.uStart!.value = o.start ? at(o.start) : 0; U.uOpen!.value = o.open; U.uHalfW!.value = o.halfW; U.uDepth!.value = o.depth
  U.uGlow!.value = o.glow; U.uRim!.value = o.rim; U.uK!.value = c.k; U.uTrail!.value = o.trail; U.uFall!.value = o.fall ?? 2; U.uHalo!.value = o.halo ?? 1
  U.uJag!.value = o.jag ?? 1; U.uBump!.value = o.bump ?? 0; U.uBumpS!.value = at(o.bumpAt ?? 0)
  ;(U.uGlowCol!.value as THREE.Color).setRGB(o.glowCol[0], o.glowCol[1], o.glowCol[2]); (U.uRimCol!.value as THREE.Color).setRGB(o.rimCol[0], o.rimCol[1], o.rimCol[2])
  g.mesh.visible = o.run > 0.001 && (o.open > 0.001 || o.rim > 0.01)
  g.at = performance.now()
}
