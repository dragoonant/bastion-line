import * as THREE from 'three'
import type { Lane, PlacementHit, PlacementSpec, SceneCallbacks, Side } from './types'
import { US, LAT_REACH, dirOf, FIELD_LEN, LANE_W, laneZ, posToX, wx, WORLD_PER_UNIT, xToPos } from './util'
import { UnitView } from './units'
import { LANE_HALF } from './lanes'
import { GLOW_COLORS } from './rigs/createRigModel'
import type { ModelProvider } from './rigs/modelProvider'

/** pointer lateral reach: lat +-1 maps to +-LAT_REACH world units from the lane centre */
export { LAT_REACH }
const SIDE_COL: Record<Side, number> = { A: 0x35e0ff, B: 0xffb030 }
const LAUNCH_Y = 7.5 * US
const HOVER = 1.3 * 3.3

export { posToX, xToPos }

const surfaceMat = (): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, fog: false,
  uniforms: { uLo: { value: 0 }, uHi: { value: 1 }, uColor: { value: new THREE.Color(0x35e0ff) }, uOn: { value: 0 }, uHot: { value: 0 }, uT: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `varying vec2 vUv; uniform float uLo,uHi,uOn,uHot,uT; uniform vec3 uColor;
    void main(){
      float u = vUv.x;
      float legal = step(uLo,u)*step(u,uHi);
      vec2 g = abs(fract(vec2(u*50.0, vUv.y*20.0))-0.5);
      float grid = smoothstep(0.46,0.5,max(g.x,g.y));
      float edge = (1.0-smoothstep(0.0,0.008,abs(u-uLo))) + (1.0-smoothstep(0.0,0.008,abs(u-uHi)));
      float hatch = step(0.5, fract((u*100.0+vUv.y*40.0)*0.5));
      vec3 lc = uColor*(0.55+0.5*uHot) ;
      float la = (0.12+0.1*uHot) + grid*0.22 + edge*0.7*(0.6+0.4*sin(uT*5.0));
      float ia = 0.42 + hatch*0.12;
      vec3 col = mix(vec3(0.02,0.03,0.05), lc, legal);
      float a = mix(ia, la, legal) * uOn;
      gl_FragColor = vec4(col, a);
    }`,
})

const markerMat = (): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
  uniforms: { uFill: { value: 0 }, uColor: { value: new THREE.Color(1, 1, 1) }, uT: { value: 0 }, uFade: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `varying vec2 vUv; uniform float uFill,uT,uFade; uniform vec3 uColor;
    void main(){
      vec2 p = (vUv-0.5)*2.0; float r = length(p);
      float a = atan(p.x,-p.y)/6.2831853 + 0.5;
      float ring = smoothstep(0.78,0.82,r)*(1.0-smoothstep(0.94,0.98,r));
      float sweep = smoothstep(0.42,0.46,r)*(1.0-smoothstep(0.74,0.78,r))*step(a,uFill);
      float head = (1.0-smoothstep(0.0,0.02,abs(a-uFill)))*step(r,0.8)*step(0.42,r);
      float cross = max(step(abs(p.x),0.03)*step(r,0.3), step(abs(p.y),0.03)*step(r,0.3));
      float pulse = 0.65+0.35*sin(uT*8.0);
      float al = ring*1.0 + sweep*0.55 + head*0.9 + cross*0.7*pulse + (1.0-smoothstep(0.0,0.5,r))*0.2;
      gl_FragColor = vec4(uColor*al*uFade, al*uFade);
    }`,
})

interface Marker { mesh: THREE.Mesh; col: THREE.Mesh; mat: THREE.ShaderMaterial; t: number; eta: number; on: boolean }

/** landing markers: a faction ring that fills as the eta counts down, for both sides */
export class LandingMarkers {
  readonly group = new THREE.Group()
  private pool: Marker[] = []
  private colGeo = new THREE.CylinderGeometry(0.35, 0.35, 30, 8, 1, true).translate(0, 15, 0)
  constructor() {
    for (let i = 0; i < 12; i++) {
      const mat = markerMat()
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat)
      mesh.renderOrder = 4; mesh.position.y = 0.2; mesh.visible = false; mesh.frustumCulled = false
      const cm = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide })
      const col = new THREE.Mesh(this.colGeo, cm); col.visible = false; col.renderOrder = 4
      this.group.add(mesh, col)
      this.pool.push({ mesh, col, mat, t: 0, eta: 1, on: false })
    }
  }
  add(side: Side, lane: Lane, x: number, lat: number, eta: number): void {
    const m = this.pool.find((p) => !p.on) ?? this.pool[0]!
    m.on = true; m.t = 0; m.eta = Math.max(0.2, eta)
    const z = laneZ(lane) + lat
    m.mesh.position.set(wx(x), 0.2, z); m.col.position.set(wx(x), 0.2, z)
    m.mesh.scale.set(17, 1, 17)
    const c = new THREE.Color(SIDE_COL[side]); m.mat.uniforms.uColor!.value.copy(c)
    ;(m.col.material as THREE.MeshBasicMaterial).color.copy(c)
    m.mesh.visible = true; m.col.visible = true
  }
  update(dt: number): void {
    for (const m of this.pool) {
      if (!m.on) continue
      m.t += dt
      const k = Math.min(1, m.t / m.eta), late = Math.max(0, (m.t - m.eta) / 0.35)
      m.mat.uniforms.uFill!.value = k; m.mat.uniforms.uT!.value = m.t; m.mat.uniforms.uFade!.value = 1 - late
      m.mesh.scale.setScalar(17 * (1 + late * 0.5))
      ;(m.col.material as THREE.MeshBasicMaterial).opacity = (0.05 + 0.22 * k) * (1 - late)
      if (late >= 1) { m.on = false; m.mesh.visible = false; m.col.visible = false }
    }
  }
  clear(): void { for (const m of this.pool) { m.on = false; m.mesh.visible = false; m.col.visible = false } }
}

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _from = new THREE.Vector3(), _to = new THREE.Vector3()
const _o = new THREE.Object3D()

/** the placement surface, ghost, engagement ring, catapult arc and flight-time readout; pointer handling lives here too */
export class PlacementTool {
  readonly group = new THREE.Group()
  private spec: PlacementSpec | null = null
  private surfaces: { lane: Lane; mat: THREE.ShaderMaterial; mesh: THREE.Mesh }[] = []
  private ring: THREE.Mesh; private ringFill: THREE.Mesh
  private dashes: THREE.InstancedMesh
  private rangeRings: { ring: THREE.Mesh; fill: THREE.Mesh }[] = []
  private ghost: UnitView | null = null; private ghostKey = ''
  private k = 0; private t = 0
  private cur = { lane: 0 as Lane, pos: 0.3, lat: 0, has: false }
  private label: HTMLDivElement
  private ray = new THREE.Raycaster(); private ndc = new THREE.Vector2(); private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.2)
  private bound: [string, (e: PointerEvent) => void][] = []
  constructor(private canvas: HTMLCanvasElement, host: HTMLElement, private getCamera: () => THREE.Camera, private provider: () => ModelProvider, private cb: () => SceneCallbacks) {
    this.group.visible = false
    for (const lane of [0, 1] as const) {
      const mat = surfaceMat()
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat)
      mesh.scale.set(FIELD_LEN, 1, LANE_W - 1); mesh.position.set(0, 0.14, laneZ(lane)); mesh.renderOrder = 3
      this.group.add(mesh); this.surfaces.push({ lane, mat, mesh })
    }
    const rg = new THREE.RingGeometry(0.965, 1, 96).rotateX(-Math.PI / 2)
    this.ring = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
    this.ringFill = new THREE.Mesh(new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
    for (const m of [this.ring, this.ringFill]) { m.renderOrder = 5; m.position.y = 0.22; this.group.add(m) }
    this.dashes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.35, 0.8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), 34)
    this.dashes.frustumCulled = false; this.dashes.renderOrder = 5; this.group.add(this.dashes)
    for (let i = 0; i < 8; i++) {
      const col = new THREE.Color(0xffffff)
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
      const fill = new THREE.Mesh(new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.035, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
      for (const m of [ring, fill]) { m.renderOrder = 3; m.position.y = 0.17; m.visible = false; this.group.add(m) }
      this.rangeRings.push({ ring, fill })
    }
    this.label = document.createElement('div')
    this.label.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;display:none;transform:translate(-50%,-100%);padding:4px 10px;font:700 15px/1.1 "Saira Condensed","Arial Narrow",sans-serif;letter-spacing:.12em;text-transform:uppercase;color:#e8fbff;background:rgba(6,14,24,.78);border:1px solid rgba(110,230,255,.7);border-left-width:4px;white-space:nowrap'
    host.appendChild(this.label)
  }

  info(): { active: boolean; ghost: string | null; ghostVisible: boolean } { return { active: !!this.spec, ghost: this.ghost?.chassis ?? null, ghostVisible: !!this.ghost?.root.visible && this.group.visible } }
  get active(): boolean { return !!this.spec }
  set(spec: PlacementSpec | null): void {
    const was = this.spec
    this.spec = spec
    this.unbind()
    if (spec) {
      this.bind()
      const col = new THREE.Color(SIDE_COL[spec.side])
      for (const s of this.surfaces) {
        const r = spec.ranges[s.lane]
        const a = Math.min(r.min, r.max), b = Math.max(r.min, r.max)
        s.mat.uniforms.uLo!.value = spec.side === 'A' ? a : 1 - b
        s.mat.uniforms.uHi!.value = spec.side === 'A' ? b : 1 - a
        s.mat.uniforms.uColor!.value.copy(col)
      }
      ;(this.ring.material as THREE.MeshBasicMaterial).color.copy(col); (this.ringFill.material as THREE.MeshBasicMaterial).color.copy(col); (this.dashes.material as THREE.MeshBasicMaterial).color.copy(col)
      const r = (spec.engageRadius ?? 0) * WORLD_PER_UNIT
      this.ring.scale.set(Math.max(0.01, r), 1, Math.max(0.01, r)); this.ringFill.scale.copy(this.ring.scale)
      this.ring.visible = this.ringFill.visible = r > 0
      this.ensureGhost(spec)
      if (!was) { this.cur.has = false }
      this.label.textContent = spec.label ?? ''
    }
  }
  /** faint fire-range rings of the Bastions and Carriers (called every frame by the runtime while placing) */
  setRanges(list: { x: number; z: number; r: number; side: Side }[]): void {
    for (let i = 0; i < this.rangeRings.length; i++) {
      const e = list[i], rr = this.rangeRings[i]!
      const on = !!e && this.active
      rr.ring.visible = rr.fill.visible = on
      if (!e) continue
      rr.ring.position.set(e.x, 0.17, e.z); rr.fill.position.copy(rr.ring.position)
      rr.ring.scale.set(e.r, 1, e.r); rr.fill.scale.copy(rr.ring.scale)
      for (const m of [rr.ring, rr.fill]) (m.material as THREE.MeshBasicMaterial).color.setHex(e.side === this.spec?.side ? 0x7fe0ff : 0xff9a50)
    }
  }
  /** snap fade (tests and scrubbing) */
  snap(): void { this.k = this.spec ? 1 : 0; this.update(0) }

  private ensureGhost(spec: PlacementSpec): void {
    const g = spec.ghost
    const key = g ? `${spec.side}|${g.chassis}|${g.faction}|${g.class}` : ''
    if (key === this.ghostKey) return
    if (this.ghost) { this.ghost.detach(); this.ghost.dispose(); this.ghost = null }
    this.ghostKey = key
    if (!g) return
    const u = new UnitView({ id: '__ghost', side: spec.side, lane: 0, x: 50, hullPct: 100, shieldPct: 0, gaugePct: 0, class: g.class, doctrine: 'hunter', faction: g.faction, chassis: g.chassis, state: 'attacking' }, this.provider())
    u.attach(this.group); u.blob.visible = false; u.setTranslucent(0.4, SIDE_COL[spec.side]); u.root.visible = true
    u.root.rotation.y = spec.side === 'A' ? 0 : Math.PI
    this.ghost = u
  }

  /** place the ghost directly (tests, or a client that does its own picking): lane, raw pos, lat */
  pointAt(lane: Lane, rawPos: number, lat: number, phase: 'move' | 'release', inside = true): PlacementHit | null {
    const spec = this.spec; if (!spec) return null
    const r = spec.ranges[lane]
    const lo = Math.min(r.min, r.max), hi = Math.max(r.min, r.max)
    const pos = Math.min(hi, Math.max(lo, rawPos))
    const l = Math.max(-1, Math.min(1, lat))
    const hit: PlacementHit = { phase, lane, pos, lat: l, valid: inside && rawPos >= lo - 1e-6 && rawPos <= hi + 1e-6 && Math.abs(lat) <= 1, rawPos }
    this.cur = { lane, pos, lat: l, has: true }
    for (const s of this.surfaces) s.mat.uniforms.uHot!.value = s.lane === lane ? 1 : 0
    this.update(0)
    this.cb().onPlace?.(hit)
    return hit
  }

  private fromPointer(e: PointerEvent, phase: 'move' | 'release'): void {
    const spec = this.spec; if (!spec) return
    const rect = this.canvas.getBoundingClientRect()
    this.ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
    this.ray.setFromCamera(this.ndc, this.getCamera())
    if (!this.ray.ray.intersectPlane(this.plane, _v)) return
    const lane: Lane = Math.abs(_v.z - laneZ(0)) <= Math.abs(_v.z - laneZ(1)) ? 0 : 1
    const rawPos = xToPos(spec.side, _v.x / WORLD_PER_UNIT + 50)
    const dz = _v.z - laneZ(lane)
    this.pointAt(lane, rawPos, dz / LAT_REACH, phase, Math.abs(dz) <= LANE_HALF)
  }
  private bind(): void {
    const mv = (e: PointerEvent) => this.fromPointer(e, 'move'), up = (e: PointerEvent) => this.fromPointer(e, 'release')
    this.bound = [['pointermove', mv], ['pointerup', up]]
    for (const [n, f] of this.bound) this.canvas.addEventListener(n, f as EventListener)
  }
  private unbind(): void { for (const [n, f] of this.bound) this.canvas.removeEventListener(n, f as EventListener); this.bound = [] }

  update(dt: number): void {
    this.t += dt
    this.k += ((this.spec ? 1 : 0) - this.k) * (dt === 0 ? 1 : 1 - Math.exp(-10 * dt))
    const on = this.k > 0.01
    this.group.visible = on
    if (!on) { this.label.style.display = 'none'; this.cb().onPlaceAnchor?.({ x: 0, y: 0, visible: false }); return }
    for (const s of this.surfaces) { s.mat.uniforms.uOn!.value = this.k; s.mat.uniforms.uT!.value = this.t }
    const spec = this.spec
    const show = !!spec && this.cur.has
    const set = (v: boolean) => { this.ring.visible = v && (spec?.engageRadius ?? 0) > 0; this.ringFill.visible = this.ring.visible; this.dashes.visible = v; if (this.ghost) this.ghost.root.visible = v }
    set(show)
    if (!spec || !show) { this.label.style.display = 'none'; return }
    const x = posToX(spec.side, this.cur.pos), z = laneZ(this.cur.lane) + this.cur.lat * LAT_REACH
    const dir = dirOf(spec.side)
    if (this.ghost) {
      this.ghost.root.position.set(wx(x), HOVER + Math.sin(this.t * 2.4) * 0.25, z)
      this.ghost.root.rotation.y = spec.side === 'A' ? 0 : Math.PI
    }
    const pulse = 1 + 0.025 * Math.sin(this.t * 4)
    this.ring.position.set(wx(x), 0.22, z); this.ringFill.position.copy(this.ring.position)
    const r = (spec.engageRadius ?? 0) * WORLD_PER_UNIT
    this.ring.scale.set(Math.max(0.01, r) * pulse, 1, Math.max(0.01, r) * pulse); this.ringFill.scale.copy(this.ring.scale)
    // catapult arc from the Carrier deck to the ghost
    const front = spec.side === 'A' ? wx(0) : wx(100)
    _from.set(front - dir * 16, LAUNCH_Y, laneZ(this.cur.lane)); _to.set(wx(x), HOVER, z)
    const N = this.dashes.count
    for (let i = 0; i < N; i++) {
      const kk = ((i / N) + this.t * 0.35) % 1
      UnitView.arcPoint(_from, _to, kk, _v); UnitView.arcPoint(_from, _to, Math.min(1, kk + 0.012), _w)
      _o.position.copy(_v); _o.lookAt(_w); _o.rotateY(-Math.PI / 2); _o.scale.set(2.2, 1, 1); _o.updateMatrix()
      this.dashes.setMatrixAt(i, _o.matrix)
    }
    this.dashes.instanceMatrix.needsUpdate = true
    // readout anchor above the ghost
    _v.set(wx(x), 15, z).project(this.getCamera())
    const rect = this.canvas.getBoundingClientRect()
    const px = (_v.x * 0.5 + 0.5) * rect.width, py = (-_v.y * 0.5 + 0.5) * rect.height
    const vis = _v.z < 1
    this.cb().onPlaceAnchor?.({ x: px, y: py, visible: vis })
    if (spec.label && vis) { this.label.style.display = 'block'; this.label.style.transform = `translate(${px}px,${py}px) translate(-50%,-100%)`; if (this.label.textContent !== spec.label) this.label.textContent = spec.label }
    else this.label.style.display = 'none'
  }
  dispose(): void { this.unbind(); this.label.remove() }
}

void GLOW_COLORS
