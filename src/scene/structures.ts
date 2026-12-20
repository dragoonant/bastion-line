import * as THREE from 'three'
import type { Faction, Lane, Side } from './types'
import { PALETTES } from './rigs/createRigModel'
import type { Fx } from './fx'
import { WORLD_PER_UNIT, BASTION_SCALE, BASTION_K, CARRIER_K, bastionX, CARRIER_HALF_X, CARRIER_XS, CARRIER_YS, CARRIER_ZS, LANE_W, LANE_Z, clamp, damp, laneZ, mergeStaticChildren, R, wx } from './util'
import { shieldFrag, shieldVert } from './units'
import { StructureModel } from './structureModel'
import { structureAssets, type StructureAsset } from './rigs/structureProvider'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const bx = new Map<string, THREE.BufferGeometry>()
const B = (w: number, h: number, d: number) => { const k = `${w},${h},${d}`; let g = bx.get(k); if (!g) { g = new THREE.BoxGeometry(w, h, d); bx.set(k, g) } return g }
const C = (rt: number, rb: number, h: number, s = 10) => { const k = `c${rt},${rb},${h},${s}`; let g = bx.get(k); if (!g) { g = new THREE.CylinderGeometry(rt, rb, h, s); bx.set(k, g) } return g }
function put(p: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh {
  const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); p.add(o); return o
}

function hazardTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 128; c.height = 32
  const g = c.getContext('2d')!
  g.fillStyle = '#1b1f24'; g.fillRect(0, 0, 128, 32); g.fillStyle = '#e8b21c'
  for (let i = -32; i < 160; i += 32) { g.beginPath(); g.moveTo(i, 32); g.lineTo(i + 16, 32); g.lineTo(i + 32, 0); g.lineTo(i + 16, 0); g.fill() }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; return t
}
let hazard: THREE.CanvasTexture | null = null

const barrierFrag = `uniform vec3 uColor; uniform float uA; uniform float uT; varying vec2 vUv;
float hexd(vec2 p){ p=abs(p); return max(dot(p,normalize(vec2(1.0,1.732))), p.x); }
void main(){
  vec2 p = vUv*vec2(34.0,6.0); vec2 r = vec2(1.0,1.732); vec2 h = r*0.5;
  vec2 a = mod(p,r)-h, b = mod(p-h,r)-h; vec2 g = dot(a,a)<dot(b,b)?a:b;
  float e = 0.5-hexd(g); float line = smoothstep(0.08,0.0,e);
  float sweep = smoothstep(0.0,0.2,sin(vUv.x*6.0+vUv.y*3.0-uT*1.6)*0.5+0.5);
  float edge = smoothstep(0.0,0.1,vUv.y)*smoothstep(1.0,0.9,vUv.y);
  float a2 = (0.05 + line*0.5 + sweep*0.06)*edge*uA;
  gl_FragColor = vec4(uColor*a2*1.4, a2);
}`

export class StructureView {
  readonly id: string
  readonly side: Side
  readonly kind: 'bastion' | 'carrier'
  readonly lane?: Lane
  readonly group = new THREE.Group()
  pos = new THREE.Vector3()
  hullPct = 100
  fallen = false
  exposed = false
  /** world-space top point for hull bars / numbers */
  top = new THREE.Vector3()
  flash = 0
  private body = new THREE.Group()
  /** the box stand-in (hidden once the model is attached) */
  private blocks = new THREE.Group()
  private accentMats: THREE.MeshBasicMaterial[] = []
  private stdMats: THREE.MeshStandardMaterial[] = []
  private turrets: { grp: THREE.Group; muzzle: THREE.Object3D; yaw: number; pitch: THREE.Group }[] = []
  private breach: THREE.Mesh[] = []
  private fireT = 0
  private fx = 0
  private smokeT = 0
  private collapseT = -1
  private tower = new THREE.Group()
  private turretBase = new THREE.Group()
  private towerBlown = false
  private destroyT = -1
  private sections: { g: THREE.Group; v: THREE.Vector3; w: THREE.Vector3 }[] = []
  private barrier: THREE.Mesh | null = null
  private barrierMat: THREE.ShaderMaterial | null = null
  private barrierFlicker = 0
  private dir: number
  private lamps: THREE.Mesh[] = []
  private nextPD = 0
  /** the GLB instance (null while only the box stand-in is shown) */
  mdl: StructureModel | null = null
  faction: Faction | null = null
  private orbital = true
  private chunkT = 0
  readonly radius: number
  /** half-extent across the lanes (z) */
  get radiusZ(): number { return this.kind === 'bastion' ? this.radius * 0.5 : LANE_Z + LANE_W / 2 - 4 }
  /** GUARD-1: a Warden at its post makes this Bastion take a quarter damage: drawn as a hex dome, a ground ring and a link */
  guarded = false; guardBy: string | undefined
  private dome: THREE.Mesh | null = null; private domeMat: THREE.ShaderMaterial | null = null; private domeRing: THREE.Mesh | null = null
  private domeRip: THREE.Vector4[] = []; private ripI = 0; private domeK = 0; private domeFlash = 0
  readonly domeR = 8.4 * BASTION_SCALE

  constructor(id: string, side: Side, kind: 'bastion' | 'carrier', lane?: Lane) {
    this.id = id; this.side = side; this.kind = kind; this.lane = lane
    this.dir = side === 'A' ? 1 : -1
    this.group.add(this.body); this.body.add(this.blocks)
    if (kind === 'bastion') { this.pos.set(wx(bastionX(side)), 0, laneZ(lane ?? 0)); this.radius = 5 * BASTION_SCALE; this.buildBastion(); this.group.scale.setScalar(BASTION_SCALE); this.buildDome() }
    else { this.pos.set(wx(side === 'A' ? 0 : 100) + (side === 'A' ? -CARRIER_HALF_X : CARRIER_HALF_X), 0, 0); this.radius = 22 * CARRIER_K; this.buildCarrier() }
    // draw-call budget: fold the static parts of each hull group into one mesh per material
    // hull lamps burn out with damage: bucket them by their burn-out threshold, one mesh per bucket
    if (this.lamps.length) {
      const buckets: THREE.Mesh[][] = [[], [], [], [], [], []]
      this.lamps.forEach((l, i) => buckets[Math.min(5, Math.floor(((i * 0.137) % 1) * 6))]!.push(l))
      this.lamps = []
      buckets.forEach((list, bi) => {
        if (!list.length) return
        const parent = list[0]!.parent!, mat = list[0]!.material as THREE.Material
        const geos = list.map((m) => { m.updateMatrix(); const g = m.geometry.clone(); g.applyMatrix4(m.matrix); return g })
        const mesh = new THREE.Mesh(mergeGeometries(geos, false)!, mat); mesh.userData.key = bi / 6; mesh.frustumCulled = false
        list.forEach((m) => m.removeFromParent()); parent.add(mesh); this.lamps.push(mesh)
      })
    }
    const keep = new Set<THREE.Object3D>([...this.lamps, ...this.breach])
    for (const t of this.turrets) { mergeStaticChildren(t.grp, keep); mergeStaticChildren(t.pitch, keep) }
    mergeStaticChildren(this.blocks, keep)
    if (kind === 'bastion') mergeStaticChildren(this.tower, keep)
    else for (const s of this.sections) mergeStaticChildren(s.g, keep)
    this.group.position.copy(this.pos)
    this.body.rotation.y = side === 'A' ? 0 : Math.PI
    this.top.copy(this.pos); this.top.y = kind === 'bastion' ? 11 * BASTION_SCALE : 12 * CARRIER_K
    this.applyPalette(side === 'A' ? 'concord' : 'dominion')
    structureAssets.onLoaded(() => this.wantModel())
  }
  /** the frame's field x for this structure (Bastions only; the Carrier is fixed behind its line) */
  /** fire range in field units from the frame; undefined = art default */
  fieldRange: number | undefined = undefined
  setFieldX(x: number): void {
    if (this.kind !== 'bastion') return
    const w = wx(x)
    if (Math.abs(w - this.pos.x) < 1e-6) return
    this.pos.x = w; this.group.position.x = w; this.top.x = w
  }

  private std(color: number, m = 0.5, r = 0.55): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({ color, metalness: m, roughness: r, flatShading: true, envMapIntensity: 0.8 })
    this.stdMats.push(mat); return mat
  }
  private accent(mult = 2.6): THREE.MeshBasicMaterial {
    const m = new THREE.MeshBasicMaterial({ color: 0xffffff }); (m as THREE.MeshBasicMaterial & { mult: number }).mult = mult
    this.accentMats.push(m); return m
  }

  private buildDome(): void {
    for (let i = 0; i < 4; i++) this.domeRip.push(new THREE.Vector4(0, 1, 0, -1))
    this.domeMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(0x35e6ff) }, uA: { value: 0 }, uRip: { value: this.domeRip }, uT: { value: 0 } },
      vertexShader: shieldVert, fragmentShader: shieldFrag, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
    })
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 30, 14, 0, Math.PI * 2, 0, Math.PI / 2), this.domeMat)
    this.dome.scale.setScalar(8.4); this.dome.position.y = 0.4; this.dome.visible = false; this.dome.renderOrder = 19
    this.group.add(this.dome)
    this.domeRing = new THREE.Mesh(new THREE.RingGeometry(8.0, 8.4, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
    this.domeRing.position.y = 0.14; this.domeRing.visible = false; this.domeRing.renderOrder = 4
    this.group.add(this.domeRing)
  }
  setGuard(on: boolean, by?: string): void { this.guarded = on; this.guardBy = on ? by : undefined }
  /** warm-up helper: show the dome so its program compiles */
  warmDome(on: boolean): void { if (this.dome) this.dome.visible = on; if (this.domeRing) this.domeRing.visible = on }
  /** a shot that the guard turns aside: ripple + flash on the dome; returns the point on the dome where it landed */
  readonly domeN = new THREE.Vector3()
  /** where a shot from `from` meets the dome; leaves the outward normal in domeN */
  domePoint(from: THREE.Vector3 | null, out: THREE.Vector3): THREE.Vector3 {
    const dx = from ? from.x - this.pos.x : -this.dir, dz = from ? from.z - this.pos.z : 0
    const l = Math.hypot(dx, dz) || 1
    const e = 0.3 + R.next() * 0.4
    this.domeN.set((dx / l) * Math.cos(e), Math.sin(e), (dz / l) * Math.cos(e))
    return out.set(this.pos.x + this.domeN.x * this.domeR, 0.4 + this.domeN.y * this.domeR, this.pos.z + this.domeN.z * this.domeR)
  }
  /** the ripple + flash of a shot turned aside at normal n */
  domeHit(n: THREE.Vector3): void {
    this.domeRip[this.ripI]!.set(n.x, n.y, n.z, 0); this.ripI = (this.ripI + 1) % 4
    this.domeFlash = 1
  }

  /** load (or swap to) the structure model of this side's faction; the box stand-in stays until it is there */
  private wantModel(): void {
    const f = this.faction; if (!f || !structureAssets.enabled) return
    if (this.mdl && this.mdl.faction === f) return
    const a = structureAssets.get(f, this.kind)
    if (a) this.attachModel(a); else void structureAssets.request(f, this.kind)
  }
  private attachModel(a: StructureAsset): void {
    if (this.mdl) { this.mdl.dispose(); this.mdl = null }
    const m = new StructureModel(a, this.kind === 'bastion' ? BASTION_SCALE : 1, PALETTES[a.entry.faction].glow, this.kind === 'bastion' ? BASTION_K : CARRIER_K)
    this.mdl = m; this.body.add(m.root); this.blocks.visible = false
    m.setOrbital(this.orbital)
    const maxX = a.entry.bounds.max[0]! * (this.kind === 'carrier' ? CARRIER_K : 1)
    if (this.kind === 'carrier') {
      // placed by its bounds: the front edge sits on the field line, whatever the depth of the hull
      this.pos.x = wx(this.side === 'A' ? 0 : 100) - this.dir * maxX; this.group.position.x = this.pos.x; this.top.x = this.pos.x
      this.top.y = a.entry.bounds.max[1]! * 0.85 * CARRIER_K
      if (this.barrier) this.barrier.position.x = maxX + 0.8
    } else this.top.y = a.entry.bounds.max[1]! * BASTION_K + 2
    this.group.updateMatrixWorld(true)
    if (this.destroyT >= 0 || this.collapseT >= 0) this.mdl.scatter(0, 0, 0)
  }
  /** orbital maps hide the gear and light the thrusters; ground maps show the gear */
  setOrbital(on: boolean): void { this.orbital = on; this.mdl?.setOrbital(on) }
  /** half-extent of the hull along x from the structure origin to its front edge */
  get frontX(): number { return this.mdl ? this.mdl.asset.entry.bounds.max[0]! * (this.kind === 'carrier' ? CARRIER_K : 1) : this.kind === 'carrier' ? CARRIER_HALF_X : 5 }
  /** catapult of a Carrier lane in world space (false while the stand-in is shown) */
  launchPoints(lane: number, start: THREE.Vector3, end: THREE.Vector3): boolean {
    const m = this.mdl
    if (!m || this.kind !== 'carrier') return false
    const zt = laneZ(lane); let best = -1, bd = 1e9
    for (const i of [0, 1]) { const p = m.socketWorld(`launch_start_${i}`, _a2); if (p && Math.abs(p.z - zt) < bd) { bd = Math.abs(p.z - zt); best = i } }
    if (best < 0) return false
    m.socketWorld(`launch_start_${best}`, start); m.socketWorld(`launch_end_${best}`, end)
    return true
  }
  /** world point on the hull: fx, fz in -1..1 across the footprint (x toward the field), fy 0..1 up the hull */
  private mp(fx: number, fy: number, fz: number, out: THREE.Vector3): THREE.Vector3 {
    const m = this.mdl!
    return m.root.localToWorld(m.hullLocal(fx, fy, fz, out))
  }

  /** the faction of this side: tints the stand-in and lazily loads its structure model */
  setFaction(f: Faction): void {
    this.applyPalette(f); this.faction = f; this.wantModel()
    this.mdl?.setGlow(PALETTES[f].glow)
  }
  private applyPalette(f: Faction): void {
    const p = PALETTES[f]
    for (const m of this.accentMats) m.color.setHex(p.glow).multiplyScalar((m as THREE.MeshBasicMaterial & { mult: number }).mult)
    this.stdMats[0]?.color.setHex(p.primary); this.stdMats[1]?.color.setHex(p.secondary)
    if (this.barrierMat) this.barrierMat.uniforms.uColor!.value.setHex(p.glow)
    if (this.domeMat) this.domeMat.uniforms.uColor!.value.setHex(p.glow)
    if (this.domeRing) (this.domeRing.material as THREE.MeshBasicMaterial).color.setHex(p.glow).multiplyScalar(1.6)
  }

  private buildBastion(): void {
    const b = this.blocks
    if (!hazard) hazard = hazardTexture()
    const prim = this.std(0xcfd6e0, 0.35, 0.5), sec = this.std(0x2a4fb0, 0.4, 0.5), dark = this.std(0x232830, 0.7, 0.5), trim = this.std(0xb48a36, 0.8, 0.35)
    const haz = new THREE.MeshStandardMaterial({ map: hazard.clone(), roughness: 0.6, metalness: 0.3 }); haz.map!.repeat.set(4, 1); haz.map!.needsUpdate = true
    const glow = this.accent(2.8), glowSoft = this.accent(1.6)
    // base bastion foundation: octagonal drum with hazard rim
    put(b, C(5.6, 6.2, 1.1, 8), dark, 0, 0.55, 0)
    put(b, C(5.7, 5.7, 0.35, 8), haz, 0, 1.2, 0)
    put(b, C(4.6, 5.0, 0.8, 8), prim, 0, 1.75, 0)
    // tower
    const t = this.tower; b.add(t)
    put(t, B(5.4, 3.2, 5.4), prim, 0, 3.9, 0)
    put(t, B(5.7, 0.5, 5.7), trim, 0, 5.65, 0)
    put(t, B(4.2, 2.2, 4.2), sec, 0, 7.0, 0)
    put(t, B(1.2, 2.6, 0.2), glow, 2.15, 3.9, 0) // front slit lights
    for (const s of [-1, 1]) { put(t, B(0.2, 2.0, 1.0), glowSoft, 2.75 * s * 0, 3.9, s * 2.75); put(t, B(0.2, 0.2, 3.4), glowSoft, 2.2, 6.3, s * 0.0 + 0) }
    put(t, B(2.2, 0.5, 2.2), dark, 0, 8.3, 0)
    put(t, C(0.08, 0.08, 3.0, 4), trim, -1.2, 9.6, -1.0)
    put(t, B(0.6, 0.3, 0.6), glow, -1.2, 11.1, -1.0)
    // corner pylons (barrier emitters)
    for (const [x, z] of [[3.6, 3.6], [3.6, -3.6], [-3.6, 3.6], [-3.6, -3.6]] as const) {
      put(b, B(0.9, 2.6, 0.9), dark, x, 2.4, z); put(b, B(0.5, 0.5, 0.5), glow, x, 4.0, z)
    }
    // turrets on the tower top: two gun mounts + a rotary mount
    this.turretBase = new THREE.Group(); this.turretBase.position.y = 8.6; b.add(this.turretBase)
    for (const s of [-1, 1]) {
      const grp = new THREE.Group(); grp.position.set(0.4, 0, s * 1.4)
      put(grp, C(0.9, 1.0, 0.5, 8), dark, 0, 0.1, 0)
      put(grp, B(1.4, 0.9, 1.2), prim, 0, 0.8, 0)
      const pitch = new THREE.Group(); pitch.position.set(0.5, 0.9, 0); grp.add(pitch)
      put(pitch, C(0.12, 0.14, 3.0, 6), dark, 1.5, 0, 0.28, 0, 0, Math.PI / 2); put(pitch, C(0.12, 0.14, 3.0, 6), dark, 1.5, 0, -0.28, 0, 0, Math.PI / 2)
      const muzzle = new THREE.Object3D(); muzzle.position.set(3.1, 0, 0); pitch.add(muzzle)
      this.turretBase.add(grp); this.turrets.push({ grp, muzzle, yaw: 0, pitch })
    }
    // hull breach plates (appear with damage)
    const breachMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.38, 0.08).multiplyScalar(2.2) })
    const spots: [number, number, number, number][] = [[2.8, 3.8, 1.0, 0], [-1.0, 4.6, 2.75, Math.PI / 2], [1.2, 6.9, -2.15, Math.PI / 2], [-2.8, 3.2, -0.8, 0]]
    for (const [x, y, z, ry] of spots) { const m = put(t, B(1.2, 1.0, 0.12), breachMat, x, y, z, 0, ry, 0); m.visible = false; this.breach.push(m) }
    // wide ground ring decal frame
    put(b, C(7.4, 7.4, 0.12, 24), dark, 0, 0.1, 0).scale.set(1, 1, 1)
  }

  private buildCarrier(): void {
    const b = this.blocks
    const prim = this.std(0xd0d6e0, 0.35, 0.5), sec = this.std(0x2a4fb0, 0.4, 0.5), dark = this.std(0x1e232b, 0.7, 0.55), trim = this.std(0xb48a36, 0.8, 0.35)
    const glow = this.accent(2.8), glowSoft = this.accent(1.5)
    if (!hazard) hazard = hazardTexture()
    const hazM = new THREE.MeshStandardMaterial({ map: hazard.clone(), roughness: 0.6 }); hazM.map!.repeat.set(10, 1); hazM.map!.needsUpdate = true
    // each section is a pair: `part` is unscaled (engines, turrets: they keep their round shapes) and `hull` is stretched
    // to span both lanes (CARRIER_XS/YS/ZS); everything below is authored in the hull's own frame
    const XS = CARRIER_XS, YS = CARRIER_YS, ZS = CARRIER_ZS
    const mk = (): { part: THREE.Group; hull: THREE.Group } => {
      const part = new THREE.Group(); b.add(part)
      const hull = new THREE.Group(); hull.scale.set(XS, YS, ZS); part.add(hull)
      return { part, hull }
    }
    const S = mk(), M = mk(), Bw = mk()
    const stern = S.hull, mid = M.hull, bow = Bw.hull
    // local frame: +x toward the field. the hull spans x in [-11.5, +11.5] and z in [-17, 17] before scaling
    put(stern, B(9, 6, 32), dark, -7.2, 3.2, 0)
    put(stern, B(7, 1.4, 28), prim, -7.2, 6.6, 0)
    for (const z of [-30, -22, -14, -6, 6, 14, 22, 30]) { // engine banks, in world scale
      put(S.part, C(2.1, 2.5, 2.6, 12), dark, -12.6 * XS, 3.2 * YS, z, 0, 0, Math.PI / 2)
      put(S.part, C(1.5, 1.5, 0.4, 12), glow, -14.2 * XS, 3.2 * YS, z, 0, 0, Math.PI / 2)
    }
    // mid hull with flight deck
    put(mid, B(10, 4.4, 34), prim, 0, 2.4, 0)
    put(mid, B(10, 0.6, 34.4), dark, 0, 4.9, 0)
    put(mid, B(9.4, 0.35, 34.8), hazM, 0, 5.3, 0)
    for (const lz of [-LANE_Z / ZS, LANE_Z / ZS]) { // catapult rails sit on the lane centres
      put(mid, B(10.2, 0.14, 0.5), dark, 0, 5.55, lz); put(mid, B(10.0, 0.1, 0.12), glow, 0, 5.65, lz + 0.35); put(mid, B(10.0, 0.1, 0.12), glow, 0, 5.65, lz - 0.35)
    }
    // bridge tower
    put(mid, B(3.6, 5.5, 4.2), prim, -1.5, 8.2, -13.5)
    put(mid, B(3.8, 1.5, 4.6), sec, -1.5, 11.6, -13.5)
    put(mid, B(0.2, 0.7, 4.2), glow, 0.4, 11.6, -13.5)
    put(mid, C(0.07, 0.07, 3.2, 4), trim, -2.2, 14.0, -13.0)
    put(mid, B(3.6, 2.0, 3.0), sec, -2.0, 7.0, 12.8)
    // side hull lamps
    for (let i = 0; i < 9; i++) for (const s of [-1, 1]) { const l = put(mid, B(0.4, 0.22, 0.12), glowSoft, -4 + i * 1.0, 3.2, s * 17.1); this.lamps.push(l) }
    // bow with hangars and prow
    put(bow, B(4.2, 4.0, 32), sec, 6.4, 2.2, 0)
    put(bow, B(3.4, 0.8, 34), prim, 6.8, 4.8, 0)
    for (const s of [-1, 1]) {
      put(bow, B(0.2, 2.4, 6.0), glow, 8.55, 2.6, s * 7.5)
      put(bow, B(0.25, 2.8, 6.6), dark, 8.5, 2.6, s * 7.5)
      put(bow, B(1.4, 0.35, 8), hazM, 7.4, 0.6, s * 7.5)
    }
    put(bow, B(1.0, 1.0, 34), trim, 8.6, 4.3, 0)
    // deck PD turrets (unscaled, world-frame offsets from the deck)
    for (const [x, z] of [[2.5, -36], [2.5, 36], [-5, 36], [-5, -36], [6.5, -22], [6.5, 22], [-6, -8], [-6, 8], [10, 0]] as const) {
      const grp = new THREE.Group(); grp.position.set(x * XS, 5.5 * YS, z); M.part.add(grp)
      put(grp, C(0.9, 1.0, 0.6, 8), dark, 0, 0.1, 0); put(grp, B(1.2, 0.8, 1.1), prim, 0, 0.7, 0)
      const pitch = new THREE.Group(); pitch.position.set(0.3, 1.0, 0); grp.add(pitch)
      put(pitch, C(0.1, 0.1, 2.2, 5), dark, 1.1, 0, 0.22, 0, 0, Math.PI / 2); put(pitch, C(0.1, 0.1, 2.2, 5), dark, 1.1, 0, -0.22, 0, 0, Math.PI / 2)
      const muzzle = new THREE.Object3D(); muzzle.position.set(2.2, 0, 0); pitch.add(muzzle)
      this.turrets.push({ grp, muzzle, yaw: 0, pitch })
    }
    this.sections = [S.part, M.part, Bw.part].map((g) => ({ g, v: new THREE.Vector3(), w: new THREE.Vector3() }))
    const breachMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.35, 0.06).multiplyScalar(2.2) })
    const spots: [THREE.Group, number, number, number][] = [[mid, 0, 5.4, 9], [mid, 2, 5.5, -6], [stern, -7, 6.8, 6], [bow, 6.5, 4.9, -10], [stern, -7, 6.9, -8], [mid, -2, 5.5, 14], [bow, 6.8, 5.0, 12]]
    for (const [g, x, y, z] of spots) { const m = put(g, B(2.6, 0.14, 2.6), breachMat, x, y + 0.1, z); m.visible = false; this.breach.push(m) }
    // approach barrier: shield wall in front of the Carrier while both Bastions stand, across both lanes
    this.barrierMat = new THREE.ShaderMaterial({ uniforms: { uColor: { value: new THREE.Color(0x35e6ff) }, uA: { value: 1 }, uT: { value: 0 } }, vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`, fragmentShader: barrierFrag, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })
    this.barrier = new THREE.Mesh(new THREE.PlaneGeometry(2 * (LANE_Z + LANE_W / 2), 14), this.barrierMat)
    this.barrier.rotation.y = Math.PI / 2; this.barrier.position.set(11.8 * XS, 7, 0); this.barrier.renderOrder = 17; this.body.add(this.barrier)
  }

  setExposed(e: boolean, fx: Fx): void {
    if (this.kind !== 'carrier' || e === this.exposed) return
    this.exposed = e
    if (e) {
      this.barrierFlicker = 1.4
      const p = this.mdl ? this.mp(1, 0.35, 0, _p) : this.worldPoint(11.8, 6, 0, _p)
      fx.sparks(p, 40, 0.5, 0.9, 1.4, 14, 0.9, 0.3)
      fx.flash += 0.12
    } else { this.barrierFlicker = 0 }
  }

  /** point in this structure's local frame to world */
  worldPoint(lx: number, ly: number, lz: number, out: THREE.Vector3): THREE.Vector3 {
    const k = this.kind === 'carrier'
    return out.set(this.pos.x + lx * this.dir * (k ? CARRIER_XS : 1), ly * (k ? CARRIER_YS : 1), this.pos.z + lz * this.dir * (k ? CARRIER_ZS : 1))
  }

  hit(fx: Fx, amount: number, from: THREE.Vector3 | null): void {
    this.flash = Math.min(1, this.flash + 0.55)
    const p = _p.set(this.pos.x + R.sym(this.radius * 0.5), 3 + R.next() * (this.kind === 'bastion' ? 6 : 4), this.pos.z + R.sym(this.radiusZ))
    if (from) { _q.copy(from).sub(this.pos); _q.y = 0; _q.normalize().multiplyScalar(this.radius * 0.7); p.x = this.pos.x + _q.x; if (this.kind === 'bastion') p.z = this.pos.z + _q.z + R.sym(2) }
    if (this.mdl) {
      // on the face toward the attacker, somewhere on the hull
      const fz = this.kind === 'bastion' ? (from ? clamp((from.z - this.pos.z) / 8, -0.8, 0.8) : R.sym(0.7)) + R.sym(0.15) : R.sym(0.8)
      const face = from && (from.x - this.pos.x) * this.dir < 0 ? -1 : 1
      this.mp(this.kind === 'bastion' ? 0.85 * face : 0.8, 0.25 + R.next() * 0.55, fz, p)
    }
    fx.smallBurst(p, 1.6, 0.8, 0.3, amount > 150 ? 1.6 : 1)
    fx.sparks(p, 6, 1.6, 0.9, 0.4, 10, 0.5, 0.2)
  }

  beginCollapse(): void {
    if (this.kind !== 'bastion' || this.collapseT >= 0) return
    this.collapseT = 0; this.fallen = true
  }
  beginDestroy(): void { if (this.destroyT < 0) { this.destroyT = 0; this.fallen = true } }
  get destroyed(): boolean { return this.destroyT >= 0 }
  get collapsing(): boolean { return this.collapseT >= 0 }

  reset(): void {
    this.mdl?.reset(); this.body.position.set(0, 0, 0)
    this.collapseT = -1; this.destroyT = -1; this.towerBlown = false; this.fallen = false; this.exposed = false; this.hullPct = 100; this.flash = 0
    this.tower.scale.set(1, 1, 1); this.tower.position.set(0, 0, 0); this.tower.rotation.set(0, 0, 0); this.tower.visible = true; this.turretBase.visible = true
    this.turretBase.position.y = 8.6; this.turretBase.rotation.set(0, 0, 0)
    for (const s of this.sections) { s.g.position.set(0, 0, 0); s.g.rotation.set(0, 0, 0); s.g.visible = true; s.v.set(0, 0, 0); s.w.set(0, 0, 0) }
    for (const t of this.turrets) t.grp.visible = true
    for (const bm of this.breach) bm.visible = false
    this.body.scale.setScalar(1)
    if (this.barrier) { this.barrier.visible = true; this.barrierMat!.uniforms.uA!.value = 1 }
    this.barrierFlicker = 0
    this.guarded = false; this.guardBy = undefined; this.domeK = 0; this.domeFlash = 0
    for (const r of this.domeRip) r.w = -1
  }

  setHull(pct: number): void { this.hullPct = pct }

  /** dust, fire and a ring where a chunk lands: hides the broken edge for the first second */
  private landFx = (p: THREE.Vector3, size: number): void => {
    const fx = this.fxRef; if (!fx) return
    _c.set(p.x, 0.2, p.z)
    fx.ring(_c, 0xb8a078, size * 0.4, size * 3, 0.9, 0.55)
    for (let i = 0; i < 4; i++) { _d.set(p.x + R.sym(size), 0.8 + R.next() * size * 0.5, p.z + R.sym(size)); fx.smokeTrail(_d, size * 0.9, 3.2, 0.25) }
    fx.sparks(p, 8, 1.4, 0.8, 0.3, 9, 0.5, 0.2); fx.shake = Math.max(fx.shake, 0.2 + size * 0.04)
    if (this.kind === 'carrier') { fx.explosion(_d.set(p.x, 1.5, p.z), 0.8 + size * 0.2); fx.scorch(_c, size * 1.4) }
  }
  private fxRef: Fx | null = null

  private modelCollapse(dt: number, fx: Fx): void {
    const m = this.mdl!; this.fxRef = fx
    const t = (this.collapseT += dt)
    if (t < 0.9) { // stage 1: internal blasts, shaking
      this.body.position.x = R.sym(0.12); this.body.position.z = R.sym(0.12)
      if (R.next() < dt * 18) { this.mp(R.sym(0.6), 0.25 + R.next() * 0.6, R.sym(0.6), _p); fx.explosion(_p, 0.6 + R.next() * 0.4) }
      fx.shake = Math.max(fx.shake, 0.3)
    } else if (!this.towerBlown) { // stage 2: the shell bursts, turrets and chunks fly
      this.towerBlown = true; this.body.position.set(0, 0, 0)
      this.mp(0, 0.5, 0, _p)
      fx.explosion(_p, 4.6); fx.ring(_q.set(this.pos.x, 0.2, this.pos.z), 0xffc070, 3, 50, 0.9, 0.2); fx.debrisSpray(_p, 46, 1.7)
      fx.flash = Math.max(fx.flash, 0.25); fx.chroma = 1; fx.shake = 1.2
      m.scatter(8, 9, 3.4)
      for (let i = 0; i < 5; i++) { this.mp(R.sym(0.7), 0.3 + R.next() * 0.6, R.sym(0.7), _p); const pp = _p.clone(); fx.after(0.1 + i * 0.12, () => fx.explosion(pp, 1.2 + R.next() * 0.8)) }
      fx.scorch(this.pos, 13)
    } else {
      m.stepChunks(dt, t, fx, this.landFx, 9)
      m.burnHoles(dt, fx)
      if (t < 3.2 && R.next() < dt * 12) { this.mp(R.sym(0.7), 0.1 + R.next() * 0.4, R.sym(0.7), _p); fx.explosion(_p, 0.8 + R.next() * 0.9, 0.9) }
      if (t < 4 && R.next() < dt * 30) { _p.set(this.pos.x + R.sym(5), 1.5, this.pos.z + R.sym(5)); fx.smokeTrail(_p, 4, 3.5, 0.12) }
    }
  }

  private modelDestroy(dt: number, fx: Fx): void {
    const m = this.mdl!; this.fxRef = fx
    const t = (this.destroyT += dt)
    if (t < 3.2) {
      if (R.next() < dt * 11) { this.mp(R.sym(0.9), 0.2 + R.next() * 0.7, R.sym(0.9), _p); fx.explosion(_p, 1.3 + R.next() * 1.5) }
      fx.shake = Math.max(fx.shake, 0.4 + t * 0.12)
      this.body.position.y = Math.sin(t * 25) * 0.06
    }
    if (t >= 2.4 && !this.towerBlown) {
      this.towerBlown = true; this.body.position.set(0, 0, 0)
      this.mp(0, 0.5, 0, _p)
      fx.explosion(_p, 10.5); fx.ring(this.mp(0, 0, 0, _q).setY(0.2), 0xffd090, 6, 130, 1.5, 1, 0.2); fx.ring(_q.setY(1), 0xff8040, 3, 87, 1.1, 0.8, 1)
      fx.debrisSpray(_p, 120, 3.2); fx.pulse(_p, 0xffb070, 150, 0.9)
      fx.flash = Math.max(fx.flash, 0.4); fx.chroma = 1; fx.shake = 2.4
      m.scatter(14, 6, 1.4)
      fx.scorch(_q.set(this.pos.x, 0, 0), 29)
    }
    if (this.towerBlown) { m.stepChunks(dt, t, fx, this.landFx, 11, !this.orbital); m.burnHoles(dt, fx) }
  }

  /** @param aim returns a world-space target for turrets (or null) */
  update(dt: number, time: number, fx: Fx, aim: (s: StructureView, range: number) => THREE.Vector3 | null): void {
    this.flash = Math.max(0, this.flash - dt * 6)
    for (const m of this.stdMats) { m.emissive.setRGB(this.flash * 0.9, this.flash * 0.7, this.flash * 0.5); m.emissiveIntensity = this.flash > 0.01 ? 1.2 : 0 }
    if (this.mdl) { this.mdl.setFlash(this.flash); this.mdl.setDamaged(this.hullPct <= 55 && this.destroyT < 0 && this.collapseT < 0); this.mdl.updateFlames(time, 0, this.destroyT < 0 && !this.mdl.scattered) }
    if (this.barrierMat) this.barrierMat.uniforms.uT!.value = time
    // guard dome
    if (this.dome && this.domeMat && this.domeRing) {
      const on = this.guarded && !this.fallen && this.collapseT < 0 && this.destroyT < 0
      this.domeK = damp(this.domeK, on ? 1 : 0, 4, dt)
      this.domeFlash = Math.max(0, this.domeFlash - dt * 6)
      const vis = this.domeK > 0.03
      this.dome.visible = vis; this.domeRing.visible = vis
      if (vis) {
        this.domeMat.uniforms.uA!.value = this.domeK * (Math.min(0.9, 0.5 + this.domeFlash * 0.4 + 0.06 * Math.sin(time * 3)))
        for (const r of this.domeRip) if (r.w >= 0) { r.w += dt * 1.6; if (r.w >= 1) r.w = -1 }
        ;(this.domeRing.material as THREE.MeshBasicMaterial).opacity = this.domeK * (0.5 + this.domeFlash * 0.5 + 0.12 * Math.sin(time * 4))
      }
    }
    // barrier states
    if (this.barrier && this.barrierMat) {
      if (this.exposed) {
        this.barrierFlicker = Math.max(0, this.barrierFlicker - dt)
        const a = this.barrierFlicker > 0 ? (Math.sin(time * 70) > 0 ? 1.4 : 0.1) * Math.min(1, this.barrierFlicker) : 0
        this.barrierMat.uniforms.uA!.value = a; this.barrier.visible = a > 0.01
      }
    }
    const h = this.hullPct
    // damage states
    const stages = this.breach.length
    for (let i = 0; i < stages; i++) this.breach[i]!.visible = h < 74 - i * (this.kind === 'bastion' ? 16 : 14) && this.destroyT < 0
    if (this.destroyT < 0 && this.collapseT < 0) {
      const dmg = clamp((75 - h) / 75, 0, 1)
      if (dmg > 0) {
        this.smokeT -= dt
        if (this.smokeT <= 0) {
          this.smokeT = 0.16 / (0.4 + dmg * 2)
          const sx = this.pos.x + R.sym(this.radius * 0.5), sz = this.pos.z + R.sym(this.radiusZ)
          const y = this.kind === 'bastion' ? 4 + R.next() * 4 : 5.5
          _p.set(sx, y, sz)
          if (this.mdl) { this.mp(R.sym(0.7), 0.55 + R.next() * 0.4, R.sym(0.7), _p); }
          fx.smokeTrail(_p, 1.5 + dmg * 1.4, 2.4, 0.1)
          if (h < 45) { fx.fireTrail(this.mdl ? _p : _p.setY(y - 0.2), 1.3 + dmg); if (R.next() < 0.3) fx.sparks(_p, 3, 1.6, 0.7, 0.2, 6, 0.4, 0.15) }
        }
      }
    }
    // turrets: aim and fire at the nearest enemy sortie
    const alive = !this.fallen && this.destroyT < 0 && this.collapseT < 0
    const range = this.fieldRange !== undefined ? this.fieldRange * WORLD_PER_UNIT : (this.kind === 'bastion' ? 22 : 32) * WORLD_PER_UNIT
    this.fireT -= dt
    const target = alive ? aim(this, range) : null
    if (this.mdl) this.mdl.aim(target, this.body.rotation.y, dt, alive)
    else for (let i = 0; i < this.turrets.length; i++) {
      const tu = this.turrets[i]!
      if (target) {
        tu.grp.getWorldPosition(_a2)
        const dx = target.x - _a2.x, dz = target.z - _a2.z
        // world yaw relative to the body's own yaw
        const want = Math.atan2(-dz, dx) - this.body.rotation.y
        let d = want - tu.yaw; d = Math.atan2(Math.sin(d), Math.cos(d))
        tu.yaw += d * clamp(dt * 9, 0, 1)
        tu.grp.rotation.y = tu.yaw
        const dist = Math.hypot(dx, dz)
        tu.pitch.rotation.z = damp(tu.pitch.rotation.z, Math.atan2(target.y - _a2.y, dist) * 0.8, 8, dt)
      }
    }
    if (target && this.fireT <= 0) {
      const pd = this.kind === 'carrier'
      this.fireT = pd ? 0.1 : 0.62
      const n = pd ? 1 : 2
      for (let k = 0; k < n; k++) {
        if (this.mdl) this.mdl.muzzle(this.nextPD++, _a2)
        else this.turrets[pd ? (this.nextPD++ % this.turrets.length) : k]!.muzzle.getWorldPosition(_a2)
        _b2.copy(target); _b2.x += R.sym(1.2); _b2.y += R.sym(1.2); _b2.z += R.sym(1.2)
        const col = this.faction === 'league' ? [1.0, 0.35, 0.8] : this.side === 'A' ? [0.4, 0.95, 1.0] : [1.0, 0.7, 0.2]
        const dur = fx.tracer(_a2, _b2, col[0]!, col[1]!, col[2]!, pd ? 190 : 150, pd ? 2.6 : 4.2, pd ? 0.12 : 0.2)
        fx.glow(_a2, pd ? 1.2 : 2.4, col[0]!, col[1]!, col[2]!, 0.1)
        const bp = _b2.clone()
        fx.after(dur, () => { fx.smallBurst(bp, col[0]! * 1.4, col[1]! * 1.4, col[2]! * 1.4, pd ? 0.7 : 1.2) })
      }
    }
    // bastion collapse sequence
    if (this.collapseT >= 0 && this.kind === 'bastion' && this.mdl) this.modelCollapse(dt, fx)
    else if (this.collapseT >= 0 && this.kind === 'bastion') {
      const t = (this.collapseT += dt)
      if (t < 0.9) { // stage 1: internal blasts, shaking
        this.body.position.x = R.sym(0.12); this.body.position.z = R.sym(0.12)
        if (R.next() < dt * 18) { _p.set(this.pos.x + R.sym(2.5), 3 + R.next() * 6, this.pos.z + R.sym(2.5)); fx.explosion(_p, 0.6 + R.next() * 0.4) }
        fx.shake = Math.max(fx.shake, 0.3)
      } else if (!this.towerBlown) { // stage 2: turrets eject and a main blast
        this.towerBlown = true
        _p.set(this.pos.x, 7, this.pos.z)
        fx.explosion(_p, 4.3); fx.ring(_p.set(this.pos.x, 0.2, this.pos.z), 0xffc070, 3, 45, 0.9, 0.2); fx.debrisSpray(_p.setY(7), 40, 1.6)
        fx.flash = Math.max(fx.flash, 0.25); fx.chroma = 1; fx.shake = 1.2
        this.turretBase.visible = false
        for (let i = 0; i < 5; i++) { _p.set(this.pos.x + R.sym(2.5), 6 + R.next() * 4, this.pos.z + R.sym(2.5)); const pp = _p.clone(); fx.after(0.1 + i * 0.12, () => fx.explosion(pp, 1.2 + R.next() * 0.8)) }
        fx.scorch(this.pos, 12)
      } else if (t < 3.2) { // stage 3: sink and tilt
        const k = clamp((t - 0.9) / 2.0, 0, 1)
        this.tower.scale.y = 1 - 0.82 * k * k
        this.tower.rotation.z = 0.22 * k * (this.side === 'A' ? 1 : -1)
        this.tower.rotation.x = 0.12 * k
        this.body.position.x = R.sym(0.08 * (1 - k)); this.body.position.z = R.sym(0.08 * (1 - k))
        if (R.next() < dt * 14) { _p.set(this.pos.x + R.sym(3), 1 + R.next() * 4 * (1 - k) + 1, this.pos.z + R.sym(3)); fx.explosion(_p, 0.8 + R.next() * 0.9, 0.9) }
        if (R.next() < dt * 40) { _p.set(this.pos.x + R.sym(3), 1.5, this.pos.z + R.sym(3)); fx.smokeTrail(_p, 4, 3.5, 0.12) }
      } else {
        this.body.position.set(0, 0, 0)
        this.smokeT -= dt
        if (this.smokeT <= 0) { this.smokeT = 0.1; _p.set(this.pos.x + R.sym(3), 1.5, this.pos.z + R.sym(3)); fx.smokeTrail(_p, 2.6, 3, 0.1); if (R.next() < 0.5) fx.fireTrail(_p.setY(1), 1.4) }
      }
    }
    // carrier destruction sequence
    if (this.destroyT >= 0 && this.kind === 'carrier' && this.mdl) this.modelDestroy(dt, fx)
    else if (this.destroyT >= 0 && this.kind === 'carrier') {
      const t = (this.destroyT += dt)
      if (t < 3.2) {
        if (R.next() < dt * 11) { this.worldPoint(R.range(-13, 9), 3 + R.next() * 6, R.sym(15), _p); fx.explosion(_p, 1.1 + R.next() * 1.3) }
        fx.shake = Math.max(fx.shake, 0.4 + t * 0.12)
        this.body.position.y = Math.sin(t * 25) * 0.06
      }
      if (t >= 2.4 && !this.towerBlown) {
        this.towerBlown = true
        this.worldPoint(0, 6, 0, _p)
        fx.explosion(_p, 10.5); fx.ring(this.worldPoint(0, 0.2, 0, _q), 0xffd090, 6, 130, 1.5, 1, 0.2); fx.ring(this.worldPoint(0, 1, 0, _q), 0xff8040, 3, 87, 1.1, 0.8, 1)
        fx.debrisSpray(_p, 120, 3.2); fx.pulse(_p, 0xffb070, 150, 0.9)
        fx.flash = Math.max(fx.flash, 0.4); fx.chroma = 1; fx.shake = 2.4
        this.sections.forEach((s, i) => { s.v.set((i - 1) * 4 * this.dir + R.sym(1), 5 + R.next() * 5, (R.next() - 0.5) * 12); s.w.set(R.sym(0.7), R.sym(0.4), R.sym(0.9)) })
        fx.scorch(_q.set(this.pos.x, 0, 0), 29)
      }
      if (this.towerBlown) {
        const tt = t - 2.4
        for (const s of this.sections) {
          s.v.y -= 9 * dt; s.g.position.addScaledVector(s.v, dt); s.g.rotation.x += s.w.x * dt; s.g.rotation.y += s.w.y * dt; s.g.rotation.z += s.w.z * dt
          if (s.g.position.y < -6) { s.g.visible = false }
          if (s.g.visible && R.next() < dt * 40) { s.g.getWorldPosition(_p); _p.y += 3; fx.smokeTrail(_p, 3, 2.4, 0.1); fx.fireTrail(_p, 2) }
        }
        void tt
      }
    }
    // hot exhaust glow lamps flicker with hull
    for (const l of this.lamps) l.visible = !((l.userData.key as number) > h / 100 + 0.1)
  }
}
const _c = new THREE.Vector3(), _d = new THREE.Vector3()
const _p = new THREE.Vector3(), _q = new THREE.Vector3(), _a2 = new THREE.Vector3(), _b2 = new THREE.Vector3()
