import * as THREE from 'three'
import { canvasTex, R, clamp } from './util'

/** Soft puff texture (round falloff with a little noise) shared by all billboards. */
let puffTex: THREE.CanvasTexture | null = null
export function getPuffTexture(): THREE.CanvasTexture {
  if (puffTex) return puffTex
  puffTex = canvasTex(128, 128, (g, w, h) => {
    const img = g.createImageData(w, h)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (x / w - 0.5) * 2, dy = (y / h - 0.5) * 2
      const r = Math.hypot(dx, dy)
      let a = Math.max(0, 1 - r); a = a * a * (3 - 2 * a)
      const n = 0.82 + 0.18 * Math.sin(dx * 9.1 + 1.3) * Math.sin(dy * 7.7 + 0.4) + 0.08 * Math.sin((dx + dy) * 17.0)
      const v = Math.max(0, Math.min(255, a * n * 255))
      const i = (y * w + x) * 4
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = v
    }
    g.putImageData(img, 0, 0)
  }, false)
  return puffTex
}

const billVert = `
attribute vec4 aPosSize; attribute vec4 aColor; attribute float aRot;
varying vec4 vColor; varying vec2 vUv;
void main(){
  vUv = uv; vColor = aColor;
  vec4 mv = viewMatrix * vec4(aPosSize.xyz, 1.0);
  float c = cos(aRot), s = sin(aRot);
  vec2 p = vec2(position.x*c - position.y*s, position.x*s + position.y*c) * aPosSize.w;
  mv.xy += p;
  gl_Position = projectionMatrix * mv;
}`
const billFrag = `
uniform sampler2D uTex; varying vec4 vColor; varying vec2 vUv;
void main(){
  float a = texture2D(uTex, vUv).a;
  gl_FragColor = vec4(vColor.rgb * a * vColor.a, a * vColor.a);
}`
const billFragNormal = `
uniform sampler2D uTex; varying vec4 vColor; varying vec2 vUv;
void main(){
  float a = texture2D(uTex, vUv).a * vColor.a;
  gl_FragColor = vec4(vColor.rgb, a);
}`

export interface Emit {
  x: number; y: number; z: number
  vx?: number; vy?: number; vz?: number
  life: number
  size0: number; size1?: number
  r0: number; g0: number; b0: number; a0?: number
  r1?: number; g1?: number; b1?: number
  drag?: number; gravity?: number; spin?: number
}

/** A pooled system of camera-facing soft quads. One draw call, no per-frame allocation. */
export class Billboards {
  readonly mesh: THREE.Mesh
  private cap: number
  private pos: Float32Array; private vel: Float32Array
  private life: Float32Array; private maxLife: Float32Array
  private s0: Float32Array; private s1: Float32Array
  private c0: Float32Array; private c1: Float32Array
  private a0: Float32Array
  private drag: Float32Array; private grav: Float32Array; private spin: Float32Array; private rot: Float32Array
  private aPosSize: THREE.InstancedBufferAttribute; private aColor: THREE.InstancedBufferAttribute; private aRot: THREE.InstancedBufferAttribute
  private head = 0
  limit: number

  constructor(cap: number, additive: boolean) {
    this.cap = cap; this.limit = cap
    this.pos = new Float32Array(cap * 3); this.vel = new Float32Array(cap * 3)
    this.life = new Float32Array(cap); this.maxLife = new Float32Array(cap).fill(1)
    this.s0 = new Float32Array(cap); this.s1 = new Float32Array(cap)
    this.c0 = new Float32Array(cap * 3); this.c1 = new Float32Array(cap * 3); this.a0 = new Float32Array(cap)
    this.drag = new Float32Array(cap); this.grav = new Float32Array(cap); this.spin = new Float32Array(cap); this.rot = new Float32Array(cap)
    const geo = new THREE.InstancedBufferGeometry()
    const quad = new THREE.PlaneGeometry(1, 1)
    geo.index = quad.index
    geo.setAttribute('position', quad.getAttribute('position'))
    geo.setAttribute('uv', quad.getAttribute('uv'))
    this.aPosSize = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.aPosSize.setUsage(THREE.DynamicDrawUsage)
    this.aColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.aColor.setUsage(THREE.DynamicDrawUsage)
    this.aRot = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1); this.aRot.setUsage(THREE.DynamicDrawUsage)
    geo.setAttribute('aPosSize', this.aPosSize); geo.setAttribute('aColor', this.aColor); geo.setAttribute('aRot', this.aRot)
    geo.instanceCount = cap
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: getPuffTexture() } },
      vertexShader: billVert, fragmentShader: additive ? billFrag : billFragNormal,
      transparent: true, depthWrite: false, fog: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    })
    this.mesh = new THREE.Mesh(geo, mat)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = additive ? 20 : 15
    this.life.fill(0)
  }

  emit(e: Emit): void {
    const i = this.head; this.head = (this.head + 1) % this.limit
    const i3 = i * 3
    this.pos[i3] = e.x; this.pos[i3 + 1] = e.y; this.pos[i3 + 2] = e.z
    this.vel[i3] = e.vx ?? 0; this.vel[i3 + 1] = e.vy ?? 0; this.vel[i3 + 2] = e.vz ?? 0
    this.life[i] = e.life; this.maxLife[i] = e.life
    this.s0[i] = e.size0; this.s1[i] = e.size1 ?? e.size0
    this.c0[i3] = e.r0; this.c0[i3 + 1] = e.g0; this.c0[i3 + 2] = e.b0
    this.c1[i3] = e.r1 ?? e.r0; this.c1[i3 + 1] = e.g1 ?? e.g0; this.c1[i3 + 2] = e.b1 ?? e.b0
    this.a0[i] = e.a0 ?? 1
    this.drag[i] = e.drag ?? 0; this.grav[i] = e.gravity ?? 0; this.spin[i] = e.spin ?? 0
    this.rot[i] = R.next() * 6.28
  }

  update(dt: number): void {
    const ps = this.aPosSize.array as Float32Array, col = this.aColor.array as Float32Array, rt = this.aRot.array as Float32Array
    for (let i = 0; i < this.cap; i++) {
      const i3 = i * 3, i4 = i * 4
      if (this.life[i]! <= 0) { ps[i4 + 3] = 0; col[i4 + 3] = 0; continue }
      this.life[i]! -= dt
      const l = this.life[i]!
      if (l <= 0) { ps[i4 + 3] = 0; col[i4 + 3] = 0; continue }
      const k = 1 - l / this.maxLife[i]!
      const d = Math.exp(-this.drag[i]! * dt)
      this.vel[i3]! *= d; this.vel[i3 + 1]! = this.vel[i3 + 1]! * d - this.grav[i]! * dt; this.vel[i3 + 2]! *= d
      this.pos[i3]! += this.vel[i3]! * dt; this.pos[i3 + 1]! += this.vel[i3 + 1]! * dt; this.pos[i3 + 2]! += this.vel[i3 + 2]! * dt
      this.rot[i]! += this.spin[i]! * dt
      ps[i4] = this.pos[i3]!; ps[i4 + 1] = this.pos[i3 + 1]!; ps[i4 + 2] = this.pos[i3 + 2]!
      ps[i4 + 3] = this.s0[i]! + (this.s1[i]! - this.s0[i]!) * k
      col[i4] = this.c0[i3]! + (this.c1[i3]! - this.c0[i3]!) * k
      col[i4 + 1] = this.c0[i3 + 1]! + (this.c1[i3 + 1]! - this.c0[i3 + 1]!) * k
      col[i4 + 2] = this.c0[i3 + 2]! + (this.c1[i3 + 2]! - this.c0[i3 + 2]!) * k
      // fade in quickly, out over the life
      col[i4 + 3] = this.a0[i]! * Math.min(1, k * 12) * (1 - k) * (1 - k * 0.2)
      rt[i] = this.rot[i]!
    }
    this.aPosSize.needsUpdate = true; this.aColor.needsUpdate = true; this.aRot.needsUpdate = true
  }

  clear(): void { this.life.fill(0) }
  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose() }
}

const strVert = `
attribute vec4 aA; attribute vec4 aB; attribute vec4 aColor; attribute vec2 aMode;
varying vec4 vColor; varying vec2 vUv; varying float vFade;
void main(){
  vUv = uv; vColor = aColor; vFade = aMode.x;
  float u = uv.x; float v = uv.y*2.0-1.0;
  vec3 p = mix(aA.xyz, aB.xyz, u);
  vec3 dir = aB.xyz - aA.xyz;
  vec3 toCam = cameraPosition - p;
  vec3 side = normalize(cross(dir, toCam) + vec3(1e-5));
  float w = mix(aA.w, aB.w, u);
  p += side * v * w;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`
const strFrag = `
varying vec4 vColor; varying vec2 vUv; varying float vFade;
void main(){
  float v = vUv.y*2.0-1.0;
  float across = exp(-v*v*3.2);
  float core = exp(-v*v*14.0);
  float along = mix(1.0, smoothstep(0.0,0.12,vUv.x)*smoothstep(1.0,0.88,vUv.x), vFade);
  float a = (across*0.7 + core*0.9) * along;
  gl_FragColor = vec4(vColor.rgb * a * vColor.a, a*vColor.a);
}`

export interface StreakOpts {
  a0: THREE.Vector3; b0: THREE.Vector3
  a1?: THREE.Vector3; b1?: THREE.Vector3
  width: number; width1?: number; widthB?: number
  life: number
  r: number; g: number; b: number; alpha?: number
  fadeEnds?: boolean
  /** hold full alpha for this fraction of life, then fade */
  hold?: number
}

/** Pooled camera-facing ribbons between two points: beams, tracers, slashes, lightning, speed lines. */
export class Streaks {
  readonly mesh: THREE.Mesh
  private cap: number; private head = 0
  private a0: Float32Array; private b0: Float32Array; private a1: Float32Array; private b1: Float32Array
  private w0: Float32Array; private w1: Float32Array; private wb: Float32Array
  private life: Float32Array; private maxLife: Float32Array; private col: Float32Array; private alpha: Float32Array; private hold: Float32Array
  private fade: Float32Array
  private aA: THREE.InstancedBufferAttribute; private aB: THREE.InstancedBufferAttribute; private aColor: THREE.InstancedBufferAttribute; private aMode: THREE.InstancedBufferAttribute
  limit: number

  constructor(cap: number) {
    this.cap = cap; this.limit = cap
    const f3 = () => new Float32Array(cap * 3), f1 = () => new Float32Array(cap)
    this.a0 = f3(); this.b0 = f3(); this.a1 = f3(); this.b1 = f3()
    this.w0 = f1(); this.w1 = f1(); this.wb = f1(); this.life = f1(); this.maxLife = f1().fill(1); this.alpha = f1(); this.hold = f1(); this.fade = f1()
    this.col = f3()
    const quad = new THREE.PlaneGeometry(1, 1, 1, 1)
    const geo = new THREE.InstancedBufferGeometry()
    geo.index = quad.index
    geo.setAttribute('position', quad.getAttribute('position')); geo.setAttribute('uv', quad.getAttribute('uv'))
    const mk = (n: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * n), n); a.setUsage(THREE.DynamicDrawUsage); return a }
    this.aA = mk(4); this.aB = mk(4); this.aColor = mk(4); this.aMode = mk(2)
    geo.setAttribute('aA', this.aA); geo.setAttribute('aB', this.aB); geo.setAttribute('aColor', this.aColor); geo.setAttribute('aMode', this.aMode)
    geo.instanceCount = cap
    const mat = new THREE.ShaderMaterial({
      vertexShader: strVert, fragmentShader: strFrag, transparent: true, depthWrite: false, fog: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    })
    this.mesh = new THREE.Mesh(geo, mat)
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 22
  }

  add(o: StreakOpts): void {
    const i = this.head; this.head = (this.head + 1) % this.limit
    const i3 = i * 3
    o.a0.toArray(this.a0, i3); o.b0.toArray(this.b0, i3)
    ;(o.a1 ?? o.a0).toArray(this.a1, i3); (o.b1 ?? o.b0).toArray(this.b1, i3)
    this.w0[i] = o.width; this.w1[i] = o.width1 ?? o.width; this.wb[i] = o.widthB ?? o.width
    this.life[i] = o.life; this.maxLife[i] = o.life
    this.col[i3] = o.r; this.col[i3 + 1] = o.g; this.col[i3 + 2] = o.b
    this.alpha[i] = o.alpha ?? 1; this.hold[i] = o.hold ?? 0; this.fade[i] = o.fadeEnds ? 1 : 0
  }

  update(dt: number): void {
    const A = this.aA.array as Float32Array, B = this.aB.array as Float32Array, C = this.aColor.array as Float32Array, M = this.aMode.array as Float32Array
    for (let i = 0; i < this.cap; i++) {
      const i3 = i * 3, i4 = i * 4
      if (this.life[i]! <= 0) { C[i4 + 3] = 0; continue }
      this.life[i]! -= dt
      if (this.life[i]! <= 0) { C[i4 + 3] = 0; continue }
      const k = 1 - this.life[i]! / this.maxLife[i]!
      const kk = k < 0.5 ? k * 2 * k * 2 * 0.5 : 1 - Math.pow(2 - k * 2, 2) * 0.5 // smoothish
      const m = clamp(k, 0, 1)
      for (let j = 0; j < 3; j++) {
        A[i4 + j] = this.a0[i3 + j]! + (this.a1[i3 + j]! - this.a0[i3 + j]!) * m
        B[i4 + j] = this.b0[i3 + j]! + (this.b1[i3 + j]! - this.b0[i3 + j]!) * m
        C[i4 + j] = this.col[i3 + j]!
      }
      void kk
      const w = this.w0[i]! + (this.w1[i]! - this.w0[i]!) * m
      A[i4 + 3] = w; B[i4 + 3] = this.wb[i]! === this.w0[i]! ? w : w * (this.wb[i]! / this.w0[i]!)
      const h = this.hold[i]!
      const fadeK = k <= h ? 1 : 1 - (k - h) / (1 - h)
      C[i4 + 3] = this.alpha[i]! * Math.min(1, k * 20) * fadeK
      M[i * 2] = this.fade[i]!
    }
    this.aA.needsUpdate = true; this.aB.needsUpdate = true; this.aColor.needsUpdate = true; this.aMode.needsUpdate = true
  }
  clear(): void { this.life.fill(0) }
  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose() }
}
