import * as THREE from 'three'
import { Billboards, Streaks } from './particles'
import { canvasTex, clamp, lerp, R } from './util'
import type { QualitySettings } from './quality'

const ringVert = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`
const ringFrag = `uniform vec3 uColor; uniform float uA; varying vec2 vUv;
void main(){ float r = length(vUv-0.5)*2.0; float a = smoothstep(0.78,0.93,r)*smoothstep(1.0,0.96,r); gl_FragColor = vec4(uColor*a*uA, a*uA); }`

interface Ring { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; life: number; max: number; r0: number; r1: number; y0: number; y1: number; a: number }
interface Scorch { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }
interface Proj { on: boolean; p: THREE.Vector3; v: THREE.Vector3; t: number; dur: number; from: THREE.Vector3; to: THREE.Vector3; arc: number; col: THREE.Color; cb: (() => void) | null; smoke: boolean; trailT: number }
interface Later { t: number; fn: () => void }
interface Fan { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; life: number; max: number; radius: number }
const FAN_ARC = 1.15
const fanVert = `varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`
const fanFrag = `uniform vec3 uColor; uniform float uA; uniform float uProg; varying vec2 vP;
void main(){
  float r = length(vP); float ang = abs(atan(vP.y, vP.x)) / ${(FAN_ARC / 2).toFixed(3)};
  float side = 1.0 - smoothstep(0.55, 1.0, ang);
  float body = smoothstep(0.0, 0.25, r) * pow(max(1.0 - r, 0.0), 0.6) * side;
  float front = smoothstep(uProg - 0.14, uProg, r) * smoothstep(uProg + 0.03, uProg - 0.01, r) * side;
  float rim = smoothstep(0.86, 1.0, ang) * (1.0 - r) * 0.7 * step(r, uProg);
  float a = (body * 0.5 + front * 1.3 + rim) * uA * step(r, uProg + 0.03);
  gl_FragColor = vec4(uColor * a, a);
}`
interface Drone { on: boolean; mesh: THREE.Mesh; owner: string; t: number; life: number; fire: number; ph: number; col: THREE.Color }
interface Pulse { light: THREE.PointLight; t: number; max: number; i: number }

export interface FxHooks {
  posOf(id: string): THREE.Vector3 | null
  enemyNear(id: string): THREE.Vector3 | null
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3()

/** All pooled visual effects. Created once; nothing is allocated per frame. */
export class Fx {
  add: Billboards; smoke: Billboards; streaks: Streaks
  group = new THREE.Group()
  rings: Ring[] = []; scorches: Scorch[] = []; scorchHead = 0
  projs: Proj[] = []; later: Later[] = []; drones: Drone[] = []; pulses: Pulse[] = []; fans: Fan[] = []
  /** camera shake amplitude, white flash, chroma kick (decay on their own) */
  shake = 0; flash = 0; chroma = 0
  hooks: FxHooks = { posOf: () => null, enemyNear: () => null }
  q: QualitySettings
  /** undersea: thrusters shed bubbles instead of flame sparks */
  deep = false
  private clock = 0

  constructor(q: QualitySettings) {
    this.q = q
    this.add = new Billboards(4200, true); this.smoke = new Billboards(1500, false); this.streaks = new Streaks(900)
    this.group.add(this.smoke.mesh, this.add.mesh, this.streaks.mesh)
    const ringGeo = new THREE.PlaneGeometry(2, 2); ringGeo.rotateX(-Math.PI / 2)
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.ShaderMaterial({ uniforms: { uColor: { value: new THREE.Color() }, uA: { value: 0 } }, vertexShader: ringVert, fragmentShader: ringFrag, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
      const mesh = new THREE.Mesh(ringGeo, mat); mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 18
      this.group.add(mesh); this.rings.push({ mesh, mat, life: 0, max: 1, r0: 1, r1: 5, y0: 0.2, y1: 0.2, a: 1 })
    }
    const scTex = canvasTex(128, 128, (g, w, h) => {
      const gr = g.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2)
      gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.55, 'rgba(10,6,4,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = gr; g.fillRect(0, 0, w, h)
      g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 2
      for (let i = 0; i < 14; i++) { const a = Math.random() * 6.28; g.beginPath(); g.moveTo(w / 2, h / 2); g.lineTo(w / 2 + Math.cos(a) * w * 0.48, h / 2 + Math.sin(a) * h * 0.48); g.stroke() }
    })
    const scGeo = new THREE.PlaneGeometry(2, 2); scGeo.rotateX(-Math.PI / 2)
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: scTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, opacity: 0.0 })
      const mesh = new THREE.Mesh(scGeo, mat); mesh.visible = false; mesh.renderOrder = 2
      this.group.add(mesh); this.scorches.push({ mesh, mat })
    }
    const fanGeo = new THREE.CircleGeometry(1, 28, -FAN_ARC / 2, FAN_ARC); fanGeo.rotateX(-Math.PI / 2)
    for (let i = 0; i < 2; i++) {
      const mat = new THREE.ShaderMaterial({ uniforms: { uColor: { value: new THREE.Color() }, uA: { value: 0 }, uProg: { value: 0 } }, vertexShader: fanVert, fragmentShader: fanFrag, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
      const mesh = new THREE.Mesh(fanGeo, mat); mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 17
      this.group.add(mesh); this.fans.push({ mesh, mat, life: 0, max: 1, radius: 10 })
    }
    for (let i = 0; i < 64; i++) this.projs.push({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), t: 0, dur: 1, from: new THREE.Vector3(), to: new THREE.Vector3(), arc: 0, col: new THREE.Color(), cb: null, smoke: true, trailT: 0 })
    const droneGeo = new THREE.OctahedronGeometry(0.28, 0)
    for (let i = 0; i < 8; i++) {
      const mesh = new THREE.Mesh(droneGeo, new THREE.MeshBasicMaterial({ color: 0xffffff })); mesh.visible = false
      this.group.add(mesh); this.drones.push({ on: false, mesh, owner: '', t: 0, life: 0, fire: 0, ph: 0, col: new THREE.Color() })
    }
    for (let i = 0; i < 3; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 46, 1.6); this.group.add(light)
      this.pulses.push({ light, t: 0, max: 1, i: 0 })
    }
  }

  setQuality(q: QualitySettings): void {
    this.q = q
    this.add.limit = Math.max(300, Math.round(4200 * Math.max(0.35, q.particleScale)))
    this.smoke.limit = q.smoke ? Math.max(200, Math.round(1500 * q.particleScale)) : 120
    this.streaks.limit = Math.max(150, Math.round(900 * Math.max(0.4, q.particleScale)))
  }
  reset(): void {
    this.add.clear(); this.smoke.clear(); this.streaks.clear()
    for (const r of this.rings) { r.life = 0; r.mesh.visible = false }
    for (const f of this.fans) { f.life = 0; f.mesh.visible = false }
    for (const s of this.scorches) { s.mesh.visible = false; s.mat.opacity = 0 }
    for (const p of this.projs) p.on = false
    for (const d of this.drones) { d.on = false; d.mesh.visible = false }
    for (const p of this.pulses) { p.t = 0; p.light.intensity = 0 }
    this.later.length = 0; this.shake = 0; this.flash = 0; this.chroma = 0; this.scorchHead = 0
  }

  /** run `fn` after `delay` seconds of fx time */
  after(delay: number, fn: () => void): void { this.later.push({ t: delay, fn }) }

  n(count: number): number { return Math.max(1, Math.round(count * this.q.particleScale)) }

  sparks(p: THREE.Vector3, count: number, r: number, g: number, b: number, speed = 9, life = 0.5, size = 0.22): void {
    const n = this.n(count)
    for (let i = 0; i < n; i++) {
      const th = R.next() * 6.283, ph = Math.acos(R.sym(1)), s = speed * (0.3 + R.next())
      this.add.emit({ x: p.x, y: p.y, z: p.z, vx: Math.sin(ph) * Math.cos(th) * s, vy: Math.abs(Math.cos(ph)) * s * 0.9 + 1, vz: Math.sin(ph) * Math.sin(th) * s, life: life * (0.5 + R.next()), size0: size, size1: size * 0.2, r0: r, g0: g, b0: b, r1: r * 0.6, g1: g * 0.25, b1: b * 0.2, drag: 1.5, gravity: 14 })
    }
  }
  glow(p: THREE.Vector3, size: number, r: number, g: number, b: number, life = 0.18, a = 1): void {
    this.add.emit({ x: p.x, y: p.y, z: p.z, life: life * 0.8, size0: size * 0.7, size1: size * 0.3, r0: r, g0: g, b0: b, a0: a * 0.65 })
  }
  pulse(p: THREE.Vector3, color: number, intensity: number, life: number): void {
    let best = this.pulses[0]!
    for (const q of this.pulses) if (q.t <= 0) { best = q; break }
    best.light.position.copy(p); best.light.color.setHex(color); best.t = life; best.max = life; best.i = intensity
  }

  ring(p: THREE.Vector3, color: number, r0: number, r1: number, life: number, a = 1, y1?: number): void {
    let rg = this.rings[0]!
    for (const r of this.rings) if (r.life <= 0) { rg = r; break }
    rg.life = life; rg.max = life; rg.r0 = r0; rg.r1 = r1; rg.y0 = p.y + 0.15; rg.y1 = y1 ?? p.y + 0.15; rg.a = a
    rg.mat.uniforms.uColor!.value.setHex(color).multiplyScalar(1.6)
    rg.mesh.position.set(p.x, rg.y0, p.z); rg.mesh.visible = true
  }

  /** a ground sector sweeping out from p (cone attacks); yaw is the facing in world (rotation about Y) */
  fan(p: THREE.Vector3, yaw: number, radius: number, color: number, life: number): void {
    let f = this.fans[0]!
    for (const x of this.fans) if (x.life <= 0) { f = x; break }
    f.life = life; f.max = life; f.radius = radius
    f.mat.uniforms.uColor!.value.setHex(color).multiplyScalar(1.5)
    f.mesh.position.set(p.x, 0.16, p.z); f.mesh.rotation.y = yaw; f.mesh.scale.set(radius, 1, radius); f.mesh.visible = true
  }
  /** a shot turned aside: short streaks and sparks leaving the surface point along n */
  ricochet(p: THREE.Vector3, nx: number, ny: number, nz: number, r: number, g: number, b: number): void {
    for (let i = 0; i < 3; i++) {
      _a.set(nx + R.sym(0.7), ny + R.range(0.1, 0.8), nz + R.sym(0.7)).normalize()
      _b.copy(p); _c.copy(p).addScaledVector(_a, 3.2)
      const a1 = _a.clone().multiplyScalar(11).add(p), b1 = _a.clone().multiplyScalar(14).add(p)
      this.streaks.add({ a0: _b.clone(), b0: _c.clone(), a1, b1, width: 0.14, life: 0.24 + R.next() * 0.08, r: r * 1.6, g: g * 1.6, b: b * 1.6, fadeEnds: true })
    }
    this.sparks(p, 14, r, g, b, 10, 0.5, 0.18)
    this.glow(p, 3.6, r * 1.3, g * 1.3, b * 1.3, 0.16, 0.9)
  }

  scorch(p: THREE.Vector3, r: number): void {
    const s = this.scorches[this.scorchHead]!; this.scorchHead = (this.scorchHead + 1) % this.scorches.length
    s.mesh.position.set(p.x, 0.09, p.z); s.mesh.scale.setScalar(r); s.mesh.rotation.y = R.next() * 6; s.mat.opacity = 0.9; s.mesh.visible = true
  }

  beam(a: THREE.Vector3, b: THREE.Vector3, r: number, g: number, bl: number, width: number, life: number): void {
    life *= 0.75; width *= 0.6
    this.streaks.add({ a0: a, b0: b, width: width * 1.8, life, r: r * 0.35, g: g * 0.35, b: bl * 0.35, hold: 0.4, alpha: 0.45 })
    this.streaks.add({ a0: a, b0: b, width, life, r: r * 1.3, g: g * 1.3, b: bl * 1.3, hold: 0.45, width1: width * 0.5 })
    this.streaks.add({ a0: a, b0: b, width: width * 0.3, life: life * 0.85, r: 1.8, g: 1.8, b: 1.8, hold: 0.5 })
  }
  /** a bolt flying from a to b at speed; tail length len */
  tracer(a: THREE.Vector3, b: THREE.Vector3, r: number, g: number, bl: number, speed = 150, len = 3, width = 0.14): number {
    _a.copy(b).sub(a); const d = _a.length(); _a.divideScalar(Math.max(d, 0.001))
    const dur = Math.max(0.04, d / speed)
    _b.copy(a).addScaledVector(_a, 0); _c.copy(a).addScaledVector(_a, -len)
    const tailEnd = _c.clone() // allocation at event time only
    this.streaks.add({ a0: _b.clone(), b0: tailEnd, a1: b.clone(), b1: b.clone().addScaledVector(_a, -len), width, life: dur, r: r * 1.6, g: g * 1.6, b: bl * 1.6, alpha: 1, fadeEnds: true })
    return dur
  }

  missile(from: THREE.Vector3, to: THREE.Vector3, dur: number, arc: number, smoke: boolean, cb: (() => void) | null): void {
    let m = this.projs[0]!
    for (const p of this.projs) if (!p.on) { m = p; break }
    m.on = true; m.t = 0; m.dur = dur; m.from.copy(from); m.to.copy(to); m.arc = arc; m.cb = cb; m.smoke = smoke; m.p.copy(from); m.trailT = 0
  }

  lightning(a: THREE.Vector3, b: THREE.Vector3, r: number, g: number, bl: number, segs = 7, jag = 0.9, width = 0.12): void {
    _a.copy(a)
    for (let i = 1; i <= segs; i++) {
      const t = i / segs
      _b.lerpVectors(a, b, t)
      if (i < segs) { _b.x += R.sym(jag); _b.y += R.sym(jag); _b.z += R.sym(jag) }
      this.streaks.add({ a0: _a.clone(), b0: _b.clone(), width, life: 0.16 + R.next() * 0.1, r: r * 1.8, g: g * 1.8, b: bl * 1.8 })
      _a.copy(_b)
    }
  }

  /** curved slash through three arc points in the plane spanned by (fwd, up) around centre */
  slash(c: THREE.Vector3, fwdX: number, fwdZ: number, radius: number, r: number, g: number, b: number, tilt = 0.6, life = 0.26, width = 0.45): void {
    const N = 11
    const sweep = 2.2
    for (let i = 0; i < N; i++) {
      const a0 = -sweep / 2 + sweep * (i / N), a1 = -sweep / 2 + sweep * ((i + 1) / N)
      const f = (a: number, out: THREE.Vector3) => {
        const fw = Math.cos(a) * radius, up = Math.sin(a) * radius
        out.set(c.x + fwdX * fw + (-fwdZ) * up * tilt * 0.0, c.y + up * 0.8 + Math.cos(a) * 0.0 + 0.0, c.z + fwdZ * fw)
        out.x += -fwdZ * up * tilt * 0.35; out.z += fwdX * up * tilt * 0.35
        return out
      }
      const A = f(a0, new THREE.Vector3()), B = f(a1, new THREE.Vector3())
      const k = i / N
      this.streaks.add({ a0: A, b0: B, width: width * (0.25 + Math.sin(k * 3.14) * 0.9), life: life * (0.6 + k * 0.5), r: r * 1.6, g: g * 1.6, b: bl2(b), alpha: 0.95, hold: 0.2 })
    }
  }

  explosion(p: THREE.Vector3, s: number, hot = 1): void {
    const n = this.n(Math.round(16 + 20 * s))
    for (let i = 0; i < n; i++) {
      const th = R.next() * 6.283, ph = R.next() * 3.1416, sp = s * (3 + R.next() * 9)
      // fireballs go from orange to deep red (kept dark so stacked additive layers do not white out)
      this.add.emit({ x: p.x + R.sym(0.4 * s), y: p.y + R.sym(0.3 * s), z: p.z + R.sym(0.4 * s), vx: Math.sin(ph) * Math.cos(th) * sp, vy: Math.cos(ph) * sp * 0.7 + s * 2, vz: Math.sin(ph) * Math.sin(th) * sp, life: 0.55 + R.next() * 0.7, size0: s * (0.9 + R.next() * 1.0), size1: s * (2.2 + R.next() * 1.4), r0: 0.95 * hot, g0: 0.42 * hot, b0: 0.1 * hot, r1: 0.35, g1: 0.05, b1: 0.02, a0: 0.55, drag: 2.2, spin: R.sym(2) })
    }
    if (this.q.smoke) for (let i = 0; i < Math.max(2, Math.round(n * 0.5)); i++) {
      this.smoke.emit({ x: p.x + R.sym(s), y: p.y + R.range(0, s), z: p.z + R.sym(s), vx: R.sym(2 * s), vy: R.range(1.5, 4.5) * Math.sqrt(s), vz: R.sym(2 * s), life: R.range(1.6, 3.2), size0: s * 1.2, size1: s * 4.2, r0: 0.12, g0: 0.1, b0: 0.1, r1: 0.22, g1: 0.2, b1: 0.2, a0: 0.62, spin: R.sym(0.7), drag: 0.8 })
    }
    this.sparks(p, 14 + 10 * s, 1.4, 0.7, 0.25, 8 + 8 * s, 0.9, 0.2)
    this.glow(p, s * 3.1, 1.0, 0.6, 0.25, 0.14, 0.9)
    this.pulse(p, 0xffa050, 14 * s * s + 6, 0.35)
    this.ring(p, 0xffb060, s * 0.8, s * 9, 0.55, 0.9)
    this.shake = Math.max(this.shake, Math.min(1.2, 0.12 * s))
  }
  smallBurst(p: THREE.Vector3, r: number, g: number, b: number, s = 1): void {
    this.sparks(p, 8, r, g, b, 7 * s, 0.35, 0.16)
    this.glow(p, 1.3 * s, r, g, b, 0.12, 0.8)
  }
  debrisSpray(p: THREE.Vector3, count: number, s: number): void {
    const n = this.n(count)
    for (let i = 0; i < n; i++) {
      const th = R.next() * 6.283, sp = s * (4 + R.next() * 9)
      this.add.emit({ x: p.x, y: p.y, z: p.z, vx: Math.cos(th) * sp, vy: R.range(5, 14) * Math.sqrt(s), vz: Math.sin(th) * sp, life: 1.2 + R.next(), size0: 0.35, size1: 0.15, r0: 1.2, g0: 0.5, b0: 0.15, r1: 0.2, g1: 0.05, b1: 0.02, gravity: 16, drag: 0.4, a0: 0.9 })
    }
  }
  smokeTrail(p: THREE.Vector3, size = 0.7, life = 1.2, dark = 0.18): void {
    if (!this.q.smoke) return
    this.smoke.emit({ x: p.x + R.sym(0.2), y: p.y, z: p.z + R.sym(0.2), vx: R.sym(0.5), vy: R.range(0.6, 1.6), vz: R.sym(0.5), life, size0: size * 0.6, size1: size * 2.4, r0: dark, g0: dark, b0: dark, a0: 0.5, spin: R.sym(1), drag: 0.6 })
  }
  fireTrail(p: THREE.Vector3, size = 0.6): void {
    this.add.emit({ x: p.x, y: p.y, z: p.z, vx: R.sym(0.5), vy: R.range(1, 3), vz: R.sym(0.5), life: 0.45 + R.next() * 0.25, size0: size, size1: size * 0.3, r0: 0.9, g0: 0.4, b0: 0.08, r1: 0.3, g1: 0.04, b1: 0.01, a0: 0.5 })
  }

  spawnDrones(ownerId: string, count: number, color: number, life: number): void {
    let k = 0
    for (const d of this.drones) {
      if (d.on) continue
      d.on = true; d.owner = ownerId; d.t = 0; d.life = life; d.fire = R.next(); d.ph = (k / count) * 6.283 + R.next(); d.col.setHex(color); d.mesh.visible = true
      ;(d.mesh.material as THREE.MeshBasicMaterial).color.copy(d.col).multiplyScalar(2.5)
      if (++k >= count) break
    }
  }

  update(dt: number): void {
    this.clock += dt
    // delayed calls
    for (let i = this.later.length - 1; i >= 0; i--) {
      const l = this.later[i]!
      l.t -= dt
      if (l.t <= 0) { this.later.splice(i, 1); l.fn() }
    }
    // rings
    for (const r of this.rings) {
      if (r.life <= 0) continue
      r.life -= dt
      if (r.life <= 0) { r.mesh.visible = false; continue }
      const k = 1 - r.life / r.max, e = 1 - Math.pow(1 - k, 2.4)
      const rad = lerp(r.r0, r.r1, e)
      r.mesh.scale.set(rad, 1, rad); r.mesh.position.y = lerp(r.y0, r.y1, k)
      r.mat.uniforms.uA!.value = r.a * (1 - k) * Math.min(1, k * 14)
    }
    for (const f of this.fans) {
      if (f.life <= 0) continue
      f.life -= dt
      if (f.life <= 0) { f.mesh.visible = false; continue }
      const k = 1 - f.life / f.max, e = 1 - Math.pow(1 - Math.min(1, k * 3.2), 2)
      f.mat.uniforms.uProg!.value = e; f.mat.uniforms.uA!.value = (1 - k) * Math.min(1, k * 14)
    }
    // scorch slow fade
    for (const s of this.scorches) if (s.mesh.visible) { s.mat.opacity = Math.max(0, s.mat.opacity - dt * 0.012); if (s.mat.opacity <= 0.02) s.mesh.visible = false }
    // projectiles
    for (const m of this.projs) {
      if (!m.on) continue
      m.t += dt
      const k = clamp(m.t / m.dur, 0, 1)
      _a.copy(m.p)
      m.p.lerpVectors(m.from, m.to, k); m.p.y += Math.sin(k * Math.PI) * m.arc
      m.trailT += dt
      if (m.trailT > 0.012) {
        m.trailT = 0
        this.fireTrail(m.p, 0.45)
        if (m.smoke) this.smokeTrail(m.p, 0.55, 1.0, 0.3)
      }
      this.add.emit({ x: m.p.x, y: m.p.y, z: m.p.z, life: 0.06, size0: 0.7, r0: 1.4, g0: 0.9, b0: 0.5, a0: 0.8 })
      if (k >= 1) { m.on = false; const cb = m.cb; m.cb = null; if (cb) cb() }
    }
    // drones
    for (const d of this.drones) {
      if (!d.on) continue
      d.t += dt
      const o = this.hooks.posOf(d.owner)
      if (d.t > d.life || !o) { d.on = false; d.mesh.visible = false; continue }
      const a = d.ph + d.t * 2.6
      d.mesh.position.set(o.x + Math.cos(a) * 2.6, o.y + 3.8 + Math.sin(d.t * 3 + d.ph) * 0.5, o.z + Math.sin(a) * 2.6)
      d.mesh.rotation.y += dt * 6; d.mesh.rotation.x += dt * 3
      this.add.emit({ x: d.mesh.position.x, y: d.mesh.position.y, z: d.mesh.position.z, life: 0.25, size0: 0.9, size1: 0.2, r0: d.col.r * 1.6, g0: d.col.g * 1.6, b0: d.col.b * 1.6, a0: 0.5 })
      d.fire -= dt
      if (d.fire <= 0) {
        d.fire = 0.35 + R.next() * 0.3
        const e = this.hooks.enemyNear(d.owner)
        if (e) { this.tracer(d.mesh.position, e, d.col.r, d.col.g, d.col.b, 120, 1.8, 0.1); const ec = e.clone(); this.after(0.1, () => this.smallBurst(ec, d.col.r * 1.5, d.col.g * 1.5, d.col.b * 1.5, 0.7)) }
      }
    }
    // lights
    for (const p of this.pulses) {
      if (p.t <= 0) { p.light.intensity = 0; continue }
      p.t -= dt
      p.light.intensity = Math.max(0, p.t / p.max) * p.i
    }
    this.shake = Math.max(0, this.shake - dt * 1.8)
    this.flash = Math.max(0, this.flash - dt * 3.2)
    this.chroma = Math.max(0, this.chroma - dt * 2.0)
    this.add.update(dt); this.smoke.update(dt); this.streaks.update(dt)
  }
}
function bl2(b: number): number { return b * 1.6 }
