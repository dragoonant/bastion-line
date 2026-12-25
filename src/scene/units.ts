import * as THREE from 'three'
import type { RigModel, ModelProvider } from './rigs/modelProvider'
import { GLOW_COLORS } from './rigs/createRigModel'
import type { Fx } from './fx'
import { DeathSeq } from './deaths'
import type { SceneSortie, Side, Lane, SortieState, RigClass, Faction, DeathStyle } from './types'
import { LAT_REACH, canvasTex, clamp, damp, dirOf, easeOut, hashStr, laneZ, lerp, R, UNIT_SCALE, US, wx } from './util'

export const shieldVert = `varying vec3 vN; varying vec3 vL; varying vec3 vWP; void main(){ vL = normalize(position); vN = normalize(normalMatrix*normal); vec4 w = modelMatrix*vec4(position,1.0); vWP = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`
export const shieldFrag = `uniform vec3 uColor; uniform float uA; uniform vec4 uRip[4]; uniform float uT; varying vec3 vN; varying vec3 vL; varying vec3 vWP;
float hexd(vec2 p){ p=abs(p); return max(dot(p,normalize(vec2(1.0,1.732))), p.x); }
void main(){
  vec3 V = normalize(cameraPosition - vWP);
  float fres = pow(1.0-abs(dot(normalize(vN),V)), 2.2);
  vec2 sp = vec2(atan(vL.z,vL.x), vL.y)*vec2(3.2,5.0);
  vec2 r = vec2(1.0,1.732); vec2 h = r*0.5;
  vec2 a = mod(sp,r)-h, b = mod(sp-h,r)-h; vec2 g = dot(a,a)<dot(b,b)?a:b;
  float line = smoothstep(0.07,0.0,0.5-hexd(g));
  float rip = 0.0;
  for(int i=0;i<4;i++){ float t = uRip[i].w; if(t>=0.0 && t<1.0){ float d = acos(clamp(dot(normalize(vL), uRip[i].xyz),-1.0,1.0)); float w = smoothstep(0.35,0.0,abs(d - t*2.2)); rip += w*(1.0-t); } }
  float a2 = (0.05 + fres*0.45 + line*(0.12+rip*1.4) + rip*0.5) * uA;
  gl_FragColor = vec4(uColor*a2*1.5, a2);
}`

let blobTex: THREE.CanvasTexture | null = null
const blobTexture = () => blobTex ??= canvasTex(64, 64, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2)
  gr.addColorStop(0, 'rgba(0,0,0,0.7)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h)
})
const shieldGeo = new THREE.SphereGeometry(3.4, 24, 16)
export const LEAP_SECONDS = 1.0
const MELEE_KIT = new Set(['gannet', 'auger', 'gimlet', 'deepbore', 'basalt', 'granite', 'mattock', 'rivet', 'tarn-wall'])
const ringGeo = new THREE.RingGeometry(2.7 * US, 3.0 * US, 48)
let reticle: THREE.CanvasTexture | null = null
/** the mark reticle: broken rings, corner brackets and a cross-hair, drawn once and tinted per use */
const reticleTexture = () => reticle ??= canvasTex(256, 256, (g, w, h) => {
  g.clearRect(0, 0, w, h); g.translate(w / 2, h / 2); g.strokeStyle = '#fff'; g.fillStyle = '#fff'; g.lineCap = 'round'
  g.lineWidth = 7; g.beginPath(); g.arc(0, 0, 104, 0.2, 1.3); g.stroke(); g.beginPath(); g.arc(0, 0, 104, 1.77, 2.87); g.stroke()
  g.beginPath(); g.arc(0, 0, 104, 3.34, 4.44); g.stroke(); g.beginPath(); g.arc(0, 0, 104, 4.91, 6.01); g.stroke()
  g.lineWidth = 4; g.beginPath(); g.arc(0, 0, 76, 0, 6.3); g.stroke()
  g.lineWidth = 8
  for (let i = 0; i < 4; i++) { g.save(); g.rotate((i * Math.PI) / 2 + Math.PI / 4); g.beginPath(); g.moveTo(112, -22); g.lineTo(112, 0); g.lineTo(126, 0); g.stroke(); g.restore() }
  g.lineWidth = 5; g.beginPath(); g.moveTo(-34, 0); g.lineTo(-14, 0); g.moveTo(14, 0); g.lineTo(34, 0); g.moveTo(0, -34); g.lineTo(0, -14); g.moveTo(0, 14); g.lineTo(0, 34); g.stroke()
  g.beginPath(); g.arc(0, 0, 5, 0, 6.3); g.fill()
}, false)
const blobGeo = (() => { const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); return g })()

export class UnitView {
  readonly id: string
  readonly side: Side
  readonly cls: RigClass
  readonly faction: Faction
  readonly chassis: string
  lane: Lane
  readonly root = new THREE.Group()
  readonly lean = new THREE.Group()
  model: RigModel
  /** wearing the box stand-in while the real model loads */
  placeholder = false
  readonly pos = new THREE.Vector3()
  readonly prev = new THREE.Vector3()
  vel = 0
  heading: number
  fieldX = 0
  hullPct = 100; shieldPct = 0; gaugePct = 0
  state: SortieState = 'moving'
  doctrine = 'hunter'
  targetId: string | undefined
  flashV = 0; recoil = 0; lunge = 0; raise = 0
  /** lateral placement across the lane (presentation only, see lanes.ts): slot, current offset from the lane centre, goal, sideways speed */
  slot = 0; lat = 0; latTarget = 0; latVel = 0
  /** free roaming (lanes.ts): wander goal and its timer, per-unit random seed and counter */
  roam = Number.NaN; roamT = 0; roamSeed = 0; roamN = 0
  /** the machine target the lateral goal is built around, the side it approaches from, and a marksman's firing spot */
  engaged: string | undefined = undefined; flankSide: 1 | -1 = 1; spot = 0; spotT = 0
  launchT = -1; launchFrom = 0
  /** deck height of the launch (the Carrier model's launch_start socket when it has one) */
  launchY = LAUNCH_Y
  /** optional lateral hint from the frame (-1..1 across the lane; +1 = the +z rail); undefined = own slotting */
  latHint: number | undefined = undefined
  /** catapult flight to a placed landing point (seconds); -1 = not flying */
  flightT = -1; flightEta = 0; recoverT = -1
  private flightFrom = new THREE.Vector3(); private flightTo = new THREE.Vector3()
  get flying(): boolean { return this.flightT >= 0 }
  deadT = -1
  death: DeathSeq | null = null
  /** pilot shown on the retreat card when this machine goes down */
  pilot: string | undefined
  portrait: string | undefined
  gone = false
  stunT = 0
  private phase: number
  private time = 0
  readonly shield: THREE.Mesh; private shieldMat: THREE.ShaderMaterial; private rip: THREE.Vector4[] = []; private ripI = 0
  readonly blob: THREE.Mesh
  private trailT = 0
  private strafeAmp: number
  private shieldBlend = 0
  private windGlow = 0
  /** OVERDRIVE-1 team rush, 0..1 (smoothed by the runtime): thrusters flare, the machine trails light */
  boost = 0
  /** pending thruster burst size (launch exit, dash start, jump, Strike wind-up); consumed by update */
  burstQ = 0
  private prevMuz = new THREE.Vector3(); private prevChest = new THREE.Vector3(); private havePrevM = false
  private boostT = 0
  private relocFade = 1
  private aimYaw = 0
  private prevState: SortieState = 'moving'
  private prevFlash = 0
  /** LOCK-8: untargetable and ghosted. LOCK-7: marked. */
  stealth = false; marked = false
  private stealthK = 0; private ghostMats: (THREE.MeshStandardMaterial | THREE.MeshBasicMaterial)[] = []
  private wasStealth = false; private glintT = 0
  private markSprite: THREE.Sprite; private markK = 0
  private ring: THREE.Mesh
  /** leap (EFF-17): flight progress and lanes */
  leapT = -1; private leapFrom: Lane = 0; private leapTo: Lane = 0; private leapStart = new THREE.Vector3()

  constructor(s: SceneSortie, provider: ModelProvider) {
    this.id = s.id; this.pilot = s.pilot; this.portrait = s.portrait; this.side = s.side; this.cls = s.class; this.faction = s.faction; this.chassis = s.chassis; this.lane = s.lane
    this.model = provider.create(s.chassis, s.faction, s.class, s.id)
    this.placeholder = !provider.has(s.chassis)
    this.phase = (hashStr(s.id) % 628) / 100
    this.roamSeed = hashStr(s.id)
    this.strafeAmp = this.cls === 'brawler' ? 2.4 : this.cls === 'marksman' ? 4.8 : 5.4
    this.model.root.scale.setScalar(UNIT_SCALE)
    this.lean.add(this.model.root)
    this.root.add(this.lean)
    this.heading = this.side === 'A' ? 0 : Math.PI
    this.fieldX = s.x
    // blob shadow
    this.blob = new THREE.Mesh(blobGeo, new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))
    this.blob.scale.set(5.6 * US, 1, 5.6 * US); this.blob.renderOrder = 3
    // shield bubble
    for (let i = 0; i < 4; i++) this.rip.push(new THREE.Vector4(0, 1, 0, -1))
    this.shieldMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(GLOW_COLORS[s.faction]) }, uA: { value: 0 }, uRip: { value: this.rip }, uT: { value: 0 } },
      vertexShader: shieldVert, fragmentShader: shieldFrag, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
    })
    this.shield = new THREE.Mesh(shieldGeo, this.shieldMat); this.shield.position.y = 2.7 * US; this.shield.scale.setScalar(US); this.shield.visible = false; this.shield.renderOrder = 19
    this.root.add(this.shield)
    // ghost-able materials (stealth) and the mark reticle
    const seen = new Set<THREE.Material>()
    this.model.root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined
      if (m && !seen.has(m) && ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial || (m as THREE.MeshBasicMaterial).isMeshBasicMaterial)) { seen.add(m); this.ghostMats.push(m as THREE.MeshStandardMaterial) }
    })
    this.markSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: reticleTexture(), color: new THREE.Color(1.7, 0.32, 0.22), transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
    this.markSprite.visible = false; this.markSprite.renderOrder = 30
    if (this.placeholder && provider.isLoading?.(s.chassis)) this.setGhost(0.5) // loading state: the stand-in is faint until the real model swaps in
    this.root.add(this.markSprite)
    // thin faction-coloured ground ring: separates a machine from bright ground and effects
    const rc = new THREE.Color(GLOW_COLORS[s.faction]).multiplyScalar(1.5)
    this.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: rc, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }))
    this.ring.rotation.x = -Math.PI / 2; this.ring.renderOrder = 3
    this.root.add(this.ring)
    this.snapTo(s.x)
  }

  /** compile-time helper: show the optional parts once so their shader programs exist before the first real use */
  warm(on: boolean): void {
    this.markSprite.visible = on
    this.setGhost(on ? 0.6 : 0)
  }
  /** translucent preview (placement ghost): 0 solid .. 1 faint */
  setTranslucent(k: number, tint?: number): void {
    this.setGhost(k)
    if (tint !== undefined) for (const m of this.ghostMats) { const s = m as THREE.MeshStandardMaterial; if (s.emissive) { s.emissive.setHex(tint); s.emissiveIntensity = 0.9 } }
  }
  private setGhost(k: number): void {
    const op = 1 - 0.74 * k
    const t = k > 0.01
    for (const m of this.ghostMats) {
      if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true }
      m.opacity = op; m.depthWrite = k < 0.45
    }
  }
  startLeap(fx: Fx, toLane: Lane): void {
    this.model.play?.('jump')
    this.burstQ = 1.8; this.model.play?.('jump'); this.leapT = 0; this.leapFrom = this.lane; this.leapTo = toLane; this.leapStart.copy(this.pos)
    fx.ring(_v.set(this.pos.x, 0.2, this.pos.z), this.glowColor(), 2 * US, 9 * US, 0.5, 0.9)
    fx.sparks(_v.set(this.pos.x, 0.8, this.pos.z), 22, 1.0, 0.9, 0.7, 12, 0.6, 0.3)
    for (let i = 0; i < fx.n(10); i++) fx.smoke.emit({ x: this.pos.x + R.sym(3), y: 0.6, z: this.pos.z + R.sym(3), vx: R.sym(5), vy: R.range(1, 3), vz: R.sym(5), life: R.range(0.8, 1.4), size0: 2, size1: 6, r0: 0.5, g0: 0.45, b0: 0.4, a0: 0.4, drag: 1.5 })
  }

  /** render layer 1 = the Strike subjects (see Post) */
  focused = false
  /** during a Strike hold the machine stays at full colour: hit flashes wait for the impact frame */
  holdNoFlash = false
  setSubject(on: boolean): void { this.focused = on; this.holdNoFlash = on; if (on) this.flashV = 0; this.setSubjectLayers(on) }
  private setSubjectLayers(on: boolean): void { this.root.traverse((o) => { if (on && !(o as THREE.Sprite).isSprite) o.layers.enable(1); else o.layers.disable(1) }) }

  /** world-space size of the machine in its current pose (wings, shield, weapons included), for fitting cameras */
  measureBounds(): { w: number; d: number; h: number; yMin: number } {
    this.root.updateMatrixWorld(true)
    this.model.root.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh) m.computeBoundingBox() })
    _bb.makeEmpty(); _bb.expandByObject(this.model.root, false)
    if (_bb.isEmpty()) return { w: 14, d: 10, h: 13, yMin: 0 }
    return { w: _bb.max.x - _bb.min.x, d: _bb.max.z - _bb.min.z, h: _bb.max.y - _bb.min.y, yMin: _bb.min.y - this.pos.y }
  }
  attach(parent: THREE.Object3D): void { parent.add(this.root); parent.add(this.blob) }
  detach(): void { this.death?.debris.clear(); this.root.removeFromParent(); this.blob.removeFromParent() }

  /** the rush's trail: bright streams off every nozzle and sparks climbing around the chest */
  /** thruster bursts on big moves and the afterimage ribbons: a streak behind the chest on dashes, one behind the weapon on cuts */
  private motionFx(dt: number, fx: Fx): void {
    void dt
    if (this.burstQ > 0.01) {
      const k = this.burstQ; this.burstQ = 0
      const c = new THREE.Color(this.glowColor()), back = -dirOf(this.side)
      for (const n of this.model.nozzles) {
        n.getWorldPosition(_v)
        fx.glow(_v, 3.2 * k, 0.5 + c.r * 0.5, 0.8 + c.g * 0.2, 1.2 + c.b * 0.3, 0.22, 0.9)
        fx.sparks(_v, fx.n(10), 0.9, 0.85, 0.5, 14 * k, 0.45, 0.2)
        fx.beam(_v.clone(), _v.clone().add(new THREE.Vector3(back * 5 * k, 0.3, 0)), c.r, c.g, c.b, 0.9 * k, 0.28)
      }
    }
    const sm = this.model.smear ?? 0
    const dashing = this.leapT >= 0 || this.boost > 0.3 || this.launchT >= 0 || this.flightT >= 0
    this.model.muzzle.getWorldPosition(_w)
    const ch = _w2.copy(this.pos); ch.y += 2
    if (this.havePrevM) {
      const col = new THREE.Color(this.glowColor())
      if (sm > 0.3 && _w.distanceToSquared(this.prevMuz) > 0.04) fx.beam(this.prevMuz.clone(), _w.clone(), 1 + col.r * 0.3, 1, 1, 0.55, 0.22)
      if (dashing && ch.distanceToSquared(this.prevChest) > 0.01) fx.beam(this.prevChest.clone(), ch.clone(), col.r, col.g, col.b, 1.1, 0.3)
    }
    this.prevMuz.copy(_w); this.prevChest.copy(ch); this.havePrevM = true
  }

  private boostFx(dt: number, fx: Fx): void {
    this.boostT += dt
    if (Math.floor(this.boostT * 2.2) !== Math.floor((this.boostT - dt) * 2.2)) fx.ring(_v.set(this.pos.x, 0.25, this.pos.z), this.glowColor(), 2 * US, 8 * US, 0.55, 0.8 * this.boost)
    const n = fx.q.particleScale * this.boost, col = new THREE.Color(this.glowColor())
    if (R.next() < dt * 120 * n) {
      this.model.nozzles[(R.next() * this.model.nozzles.length) | 0]!.getWorldPosition(_np)
      fx.add.emit({ x: _np.x, y: _np.y, z: _np.z, vx: -this.dirX() * R.range(5, 11), vy: R.sym(0.6), vz: R.sym(0.6), life: 0.45, size0: 1.3, size1: 0.1, r0: 0.6 + col.r * 1.0, g0: 0.7 + col.g * 0.9, b0: 0.6 + col.b * 0.9, a0: 0.7 })
    }
    if (R.next() < dt * 26 * n) {
      const a = R.next() * Math.PI * 2, r = 1.1 * US
      fx.add.emit({ x: this.pos.x + Math.cos(a) * r, y: this.pos.y + 0.3 * US, z: this.pos.z + Math.sin(a) * r, vx: 0, vy: R.range(4, 8), vz: 0, life: 0.7, size0: 0.35, size1: 0.05, r0: 0.5 + col.r * 1.2, g0: 0.7 + col.g * 1.0, b0: 0.7 + col.b * 1.0, a0: 0.8 })
    }
  }
  private dirX(): number { return this.side === 'A' ? 1 : -1 }
  glowColor(): number { return GLOW_COLORS[this.faction] }
  /** hide the thin ground ring for this frame (a signature attack lifts or tilts the machine off its spot) */
  hideGroundRing(): void { this.ring.visible = false }
  get chest(): THREE.Vector3 { return _chest.set(this.pos.x, this.pos.y + 2.8 * US, this.pos.z) }
  get top(): THREE.Vector3 { return _top.set(this.pos.x, this.pos.y + 5.9 * US, this.pos.z) }
  muzzleWorld(out: THREE.Vector3): THREE.Vector3 { this.model.muzzle.getWorldPosition(out); return out }

  snapTo(x: number): void {
    this.fieldX = x
    this.pos.set(wx(x), HOVER, laneZ(this.lane) + this.lat); this.prev.copy(this.pos); this.root.position.copy(this.pos)
  }

  startLaunch(fx: Fx, lp?: { start: THREE.Vector3; end: THREE.Vector3 } | null): void {
    // appears on the carrier deck, thrown out along the rail
    this.launchT = 0; this.burstQ = 2.2; this.model.play?.('launch')
    const front = this.side === 'A' ? wx(0) : wx(100)
    if (lp) { this.launchFrom = lp.start.x; this.launchY = lp.start.y + 2.4 } else { this.launchFrom = front - dirOf(this.side) * 16; this.launchY = LAUNCH_Y }
    this.pos.x = this.launchFrom; this.pos.y = this.launchY
    this.root.position.copy(this.pos); this.root.visible = true
    const a = this.pos.clone(); const b = a.clone(); b.x += dirOf(this.side) * 18; a.y += 2.2; b.y += 2.2
    if (lp) {
      // the catapult: a streak from launch_start to launch_end and on, with its lamps chasing along the rail
      a.copy(lp.start); b.copy(lp.end); b.addScaledVector(_cat.copy(lp.end).sub(lp.start).normalize(), 12); a.y += 2.2; b.y += 2.2
      for (let i = 0; i < 5; i++) { const k = i / 4, p = new THREE.Vector3().copy(lp.start).lerp(lp.end, k); p.y += 0.6; fx.after(i * 0.07, () => fx.glow(p, 4.2, 0.6, 1.1, 1.8, 0.16)) }
    }
    fx.streaks.add({ a0: a, b0: b, width: 0.9, life: 0.5, r: 0.7, g: 1.1, b: 1.8, fadeEnds: true, alpha: 0.9 })
    fx.glow(this.pos, 8, 0.6, 1.0, 1.6, 0.25)
  }

  /** launch along a catapult arc to a placed landing point: field x, lateral offset in world units */
  startFlight(fx: Fx, eta: number, toX: number, toLat: number, lp?: { start: THREE.Vector3; end: THREE.Vector3 } | null): void {
    this.startLaunch(fx, lp)
    this.launchT = -1
    this.burstQ = 1.4; this.model.play?.('jump'); this.flightT = 0; this.flightEta = Math.max(0.3, eta); this.recoverT = -1
    this.flightFrom.set(this.launchFrom, this.launchY, laneZ(this.lane))
    this.flightTo.set(wx(toX), HOVER, laneZ(this.lane) + toLat)
    this.lat = toLat; this.latTarget = toLat; this.latHint = toLat / LAT_REACH
    this.pos.copy(this.flightFrom); this.root.position.copy(this.pos)
  }
  /** shared arc shape (also drawn by the placement tool) */
  static arcPoint(from: THREE.Vector3, to: THREE.Vector3, k: number, out: THREE.Vector3): THREE.Vector3 {
    const dist = Math.hypot(to.x - from.x, to.z - from.z)
    out.set(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k + 4 * (6 + dist * 0.22) * k * (1 - k), from.z + (to.z - from.z) * k)
    return out
  }

  die(fx: Fx, style: DeathStyle = 'spiral'): void {
    if (this.deadT >= 0) return
    this.deadT = 0
    this.launchT = -1; this.flightT = -1; this.leapT = -1
    this.death = new DeathSeq(this, style, fx)
  }

  shieldRipple(from: THREE.Vector3): void {
    const d = from.clone().sub(this.pos).setY(0).normalize()
    // convert to local sphere dir (shield not rotated)
    this.rip[this.ripI]!.set(d.x, 0.15, d.z, 0); this.ripI = (this.ripI + 1) % 4
  }
  setShieldBoost(): void { this.shieldBlend = 1 }

  /** melee-kit chassis (blades, drill, lance) always close in and use the melee clip */
  get meleeKit(): boolean { return MELEE_KIT.has(this.chassis) }
  kickGuard(): void { this.model.play?.('guard'); this.guardCd = 2.6 }
  guardCd = 0
  kickAttack(weapon: 'melee' | 'ranged'): void {
    if (this.meleeKit) weapon = 'melee'
    this.model.play?.(weapon === 'melee' ? 'melee' : 'shoot')
    if (weapon === 'melee') this.lunge = 1; else this.recoil = 1
    this.raise = 1
  }

  /** frame-driven values (already interpolated) */
  applyFrame(s: SceneSortie, x: number): void {
    if (s.pilot) this.pilot = s.pilot
    if (s.portrait) this.portrait = s.portrait
    this.fieldX = x; this.hullPct = s.hullPct; this.shieldPct = s.shieldPct; this.gaugePct = s.gaugePct
    this.prevState = this.state; this.state = s.state; this.targetId = s.targetId; this.doctrine = s.doctrine; this.lane = s.lane
    this.stealth = !!s.stealth; this.marked = !!s.marked; if (s.lat !== undefined) this.latHint = s.lat
  }

  update(dt: number, time: number, fx: Fx, targetPos: THREE.Vector3 | null, camera: THREE.Camera): void {
    this.time = time
    const dir = dirOf(this.side)
    // dying: the death sequence owns the machine until it is gone
    if (this.deadT >= 0 && this.death) {
      this.model.update?.(dt); this.model.finish?.()
      this.deadT += dt
      this.death.update(dt, time, fx)
      if (this.death.done) this.gone = true
      return
    }
    // launch from catapult
    let hoverY = HOVER + Math.sin(time * 2.1 + this.phase) * 0.2
    let xw = wx(this.fieldX)
    let launchBoost = 0
    if (this.launchT >= 0) {
      this.launchT += dt
      const k = clamp(this.launchT / 0.75, 0, 1)
      const e = easeOut(k)
      xw = this.launchFrom + (wx(this.fieldX) - this.launchFrom) * Math.min(1, e + 0.0)
      hoverY = this.launchY + (hoverY - this.launchY) * smoothS(k)
      launchBoost = 1 - k
      if (this.launchT > 0.75) this.launchT = -1
      if (R.next() < 0.5) fx.glow(this.pos, 3.6 * launchBoost + 1, 0.5, 0.9, 1.5, 0.12, 0.5)
    }
    let zOver: number | null = null
    if (this.flightT >= 0) {
      this.flightT += dt
      const k = clamp(this.flightT / this.flightEta, 0, 1)
      UnitView.arcPoint(this.flightFrom, this.flightTo, k, _v)
      xw = _v.x; hoverY = _v.y; zOver = _v.z; launchBoost = 0.55 * (1 - k)
      if (R.next() < 0.6) fx.glow(this.pos, 3, 0.5, 0.9, 1.5, 0.1, 0.5)
      if (k >= 1) {
        this.flightT = -1; this.recoverT = 0; this.model.play?.('land')
        const gx = this.flightTo.x, gz = this.flightTo.z
        fx.ring(_v.set(gx, 0.25, gz), this.glowColor(), 2, 14, 0.55, 0.9); fx.ring(_v.set(gx, 0.25, gz), 0xffe0b0, 1, 8, 0.4, 0.7)
        fx.sparks(_v.set(gx, 0.8, gz), 20, 1.0, 0.85, 0.6, 12, 0.5, 0.2); fx.scorch(_v.set(gx, 0.1, gz), 3.5)
        for (let i = 0; i < fx.n(10); i++) fx.smoke.emit({ x: gx + R.sym(3), y: 0.6, z: gz + R.sym(3), vx: R.sym(6), vy: R.range(0.5, 2), vz: R.sym(6), life: R.range(0.6, 1.1), size0: 1.5, size1: 4, r0: 0.5, g0: 0.45, b0: 0.4, a0: 0.4 })
        fx.shake = Math.max(fx.shake, 0.3)
      }
    }
    // landing recovery: a short crouch
    let crouch = 0
    if (this.recoverT >= 0) { this.recoverT += dt; crouch = Math.sin(clamp(this.recoverT / 0.6, 0, 1) * Math.PI); if (this.recoverT > 0.6) this.recoverT = -1 }
    this.root.scale.y = 1 - 0.09 * crouch
    // strafe while in a ranged duel
    const dueling = this.state === 'attacking' && this.strafeAmp > 0
    const strafe = dueling ? Math.sin(time * 1.3 + this.phase) * this.strafeAmp + (this.meleeKit ? Math.sin(time * 2.9 + this.phase * 2) * 1.2 : 0) : 0
    this.strafeCur = damp(this.strafeCur, strafe, 3, dt)
    this.relocFade = damp(this.relocFade, this.state === 'relocating' ? 0 : 1, 12, dt)
    let zBase = laneZ(this.lane)
    let leapY = 0
    if (this.leapT >= 0) {
      this.leapT += dt
      const k = clamp(this.leapT / LEAP_SECONDS, 0, 1)
      zBase = lerp(laneZ(this.leapFrom), laneZ(this.leapTo), smoothS(k))
      leapY = Math.sin(k * Math.PI) * 9 * US
      if (R.next() < 0.7) fx.glow(this.chest, 3.5, 0.9, 0.8, 0.5, 0.18, 0.55)
      fx.smokeTrail(this.chest, 1.4, 0.9, 0.3)
      if (this.leapT >= LEAP_SECONDS) {
        this.leapT = -1; this.model.play?.('land')
        const gx = this.pos.x, gz = laneZ(this.leapTo)
        fx.explosion(_v.set(gx, 1.2, gz), 1.5); fx.ring(_v.set(gx, 0.2, gz), 0xffd8a0, 2, 20 * US * 0.7, 0.6, 0.9); fx.scorch(_v.set(gx, 0.1, gz), 6 * US * 0.7); fx.shake = Math.max(fx.shake, 0.55)
        fx.debrisSpray(_v.set(gx, 0.6, gz), 20, 1.0)
      }
    }
    const z = zOver ?? (zBase + this.lat + this.strafeCur)
    // lunge: forward step
    this.lunge = Math.max(0, this.lunge - dt * 3.5)
    this.recoil = Math.max(0, this.recoil - dt * 5)
    this.raise = Math.max(0, this.raise - dt * 2.4)
    const lungeOff = Math.sin(this.lunge * Math.PI) * 1.8 * dir
    this.prev.copy(this.pos)
    const wobble = this.state === 'stunned' ? Math.sin(time * 40) * 0.12 : 0
    this.pos.set(xw + lungeOff - dir * this.recoil * 0.35, hoverY + wobble + leapY - crouch * 0.5, z + (this.state === 'stunned' ? Math.sin(time * 33) * 0.1 : 0))
    this.vel = damp(this.vel, dt > 0 ? ((this.pos.x - this.prev.x) / dt) * dir : 0, 10, dt)
    // facing: toward target or forward
    let want = this.side === 'A' ? 0 : Math.PI
    if (targetPos && this.state !== 'moving') want = Math.atan2(-(targetPos.z - this.pos.z), targetPos.x - this.pos.x)
    else if (targetPos) want = Math.atan2(-(targetPos.z - this.pos.z) * 0.35, targetPos.x - this.pos.x)
    else if (this.state === 'moving' && Math.abs(this.latVel) > 0.6) want = Math.atan2(-this.latVel * 0.8, dir * Math.max(3, Math.abs(this.vel))) // turn into a sideways drift
    let d = want - this.heading; d = Math.atan2(Math.sin(d), Math.cos(d))
    this.heading += d * clamp(dt * 7, 0, 1)
    this.root.position.copy(this.pos)
    this.root.rotation.set(0, this.heading, 0)
    // lean into acceleration and speed
    const speedN = clamp(Math.abs(this.vel) / 7, 0, 1.2)
    const targetLean = -0.22 * speedN - launchBoost * 0.3 + (this.state === 'stunned' ? Math.sin(time * 25) * 0.1 : 0)
    this.lean.rotation.z = damp(this.lean.rotation.z, targetLean, 8, dt)
    this.lean.rotation.x = damp(this.lean.rotation.x, this.strafeCur * 0.02 + this.latVel * 0.012 * dir + (this.state === 'stunned' ? Math.sin(time * 19) * 0.1 : 0), 6, dt)
    // arms
    const aim = this.cls === 'marksman' ? 1.0 : 0.6
    this.model.armR.rotation.z = damp(this.model.armR.rotation.z, (this.state === 'attacking' || this.state === 'strikeWindup' ? aim : 0.1) + this.raise * (this.cls === 'brawler' ? 0.3 : 0.2) - this.recoil * 0.2, 14, dt)
    this.model.armR.rotation.x = this.cls === 'brawler' ? Math.sin(this.lunge * Math.PI) * 0.8 : 0
    this.model.armL.rotation.z = damp(this.model.armL.rotation.z, this.state === 'attacking' ? 0.55 : 0.1, 8, dt)
    this.model.head.rotation.y = damp(this.model.head.rotation.y, clamp(d * 0.6, -0.5, 0.5), 8, dt)
    // flash, thrust, glow
    this.flashV = this.holdNoFlash ? 0 : Math.max(0, this.flashV - dt * 7)
    this.model.setFlash(this.flashV * (1 - 0.65 * this.stealthK))
    if (this.flashV > this.prevFlash + 0.4) this.model.play?.('hit')
    this.prevFlash = this.flashV
    this.model.setLocomotion?.(speedN > 0.12 || this.state === 'moving')
    this.model.setDash?.(this.leapT >= 0 || this.boost > 0.3 || this.launchT >= 0 || this.flightT >= 0)
    this.model.update?.(dt); this.model.finish?.()
    this.motionFx(dt, fx)
    const thrust = clamp(speedN + launchBoost + 0.15 + (this.state === 'attacking' ? 0.1 : 0) + this.boost * 0.55, 0, 1.6)
    this.model.setThrust(thrust, time)
    this.windGlow = damp(this.windGlow, this.state === 'strikeWindup' ? 1 : 0, 6, dt)
    this.model.setGlow(this.windGlow * 1.5 + (this.state === 'attacking' ? 0.3 : 0) + this.boost * 0.9)
    if (this.boost > 0.05) this.boostFx(dt, fx)
    this.root.visible = this.relocFade > 0.1 && this.launchT !== -2
    // exhaust particles
    if (fx.deep && thrust > 0.3 && R.next() < dt * 40 * fx.q.particleScale) {
      // undersea the thrusters shed bubbles that climb out of the wake
      this.model.nozzles[(R.next() * this.model.nozzles.length) | 0]!.getWorldPosition(_np)
      fx.add.emit({ x: _np.x + R.sym(0.3), y: _np.y + R.sym(0.3), z: _np.z + R.sym(0.3), vx: -dir * R.range(0.5, 2) * thrust, vy: R.range(2.4, 4.8), vz: R.sym(0.4), life: R.range(1.0, 1.9), size0: R.range(0.22, 0.55), size1: R.range(0.3, 0.6), r0: 0.7, g0: 1.0, b0: 0.97, a0: 0.55, drag: 0.5 })
    }
    if (!fx.deep && thrust > 0.45 && R.next() < dt * 55 * fx.q.particleScale) {
      this.model.nozzles[0]!.getWorldPosition(_np)
      fx.add.emit({ x: _np.x, y: _np.y, z: _np.z, vx: -dir * R.range(2, 6) * thrust, vy: R.sym(0.4), vz: R.sym(0.4), life: 0.3, size0: 0.5, size1: 0.1, r0: 0.4, g0: 0.7, b0: 1.2, a0: 0.4 })
      if (fx.q.smoke && R.next() < 0.3) fx.smokeTrail(_np, 0.5, 0.9, 0.35)
    }
    // stun arcs
    if (this.state === 'stunned' && R.next() < dt * 14) {
      const a = this.top.clone().add(_v.set(R.sym(1), -0.5, R.sym(1))); const b = this.chest.clone().add(_v.set(R.sym(2), R.sym(1.5), R.sym(2)))
      fx.lightning(a, b, 0.8, 0.9, 1.6, 4, 0.5, 0.08)
    }
    // windup charge particles
    if (this.state === 'strikeWindup' && R.next() < dt * 70 * fx.q.particleScale) {
      const th = R.next() * 6.28, rr = 4 * US
      const gc = GLOW_COLORS[this.faction]; const c = new THREE.Color(gc)
      fx.add.emit({ x: this.pos.x + Math.cos(th) * rr, y: this.pos.y + 2.5 + R.sym(2), z: this.pos.z + Math.sin(th) * rr, vx: -Math.cos(th) * 7, vz: -Math.sin(th) * 7, vy: R.sym(1), life: 0.55, size0: 0.4, size1: 0.1, r0: c.r * 2, g0: c.g * 2, b0: c.b * 2, a0: 0.8 })
    }
    // stealth ghosting and the reveal burst; mark reticle
    this.stealthK = damp(this.stealthK, this.stealth ? 1 : 0, this.stealth ? 5 : 9, dt)
    if (this.stealthK > 0.005 || this.wasStealth) {
      this.setGhost(this.stealthK * (0.58 + 0.07 * Math.sin(time * 31 + this.phase)))
      if (this.stealth) {
        this.glintT -= dt
        if (this.glintT <= 0) {
          this.glintT = 0.07 + R.next() * 0.1
          fx.sparks(_v.set(this.pos.x + R.sym(1.5 * US), this.pos.y + R.range(0.5, 5.5) * US, this.pos.z + R.sym(1.6 * US)), 2, 0.5, 1.2, 1.6, 2, 0.35, 0.22)
        }
      }
    }
    if (this.wasStealth && !this.stealth) {
      fx.ring(_v.set(this.pos.x, 0.2, this.pos.z), 0x7fe6ff, 2 * US, 9 * US, 0.5, 0.9); fx.glow(this.chest, 12, 0.5, 1.0, 1.4, 0.3, 0.9); fx.sparks(this.chest, 26, 0.5, 1.1, 1.6, 12, 0.7, 0.24); this.flashV = 1
    }
    this.wasStealth = this.stealth
    // rings sit at 40% unless the unit is locked on (strike subject, marked, taunted, stunned)
    const ringTarget = this.focused || this.marked || this.state === 'stunned' || this.state === 'strikeWindup' ? 0.95 : 0.4
    const rm = this.ring.material as THREE.MeshBasicMaterial; rm.opacity = damp(rm.opacity, ringTarget, 8, dt)
    // a Warden holding a line raises its guard now and then
    this.guardCd -= dt
    if (this.doctrine === 'warden' && this.state !== 'moving' && this.guardCd <= 0) this.kickGuard()
    this.ring.position.y = -this.pos.y + 0.14; this.ring.visible = this.relocFade > 0.2 && this.stealthK < 0.6
    this.markK = damp(this.markK, this.marked ? 1 : 0, 10, dt)
    this.markSprite.visible = this.markK > 0.02
    if (this.markSprite.visible) {
      const pulse = 1 + 0.1 * Math.sin(time * 9)
      const sc = (9.2 + (1 - this.markK) * 8) * US * pulse
      this.markSprite.scale.set(sc, sc, 1); this.markSprite.position.set(0, 2.9 * US, 0)
      ;(this.markSprite.material as THREE.SpriteMaterial).rotation = time * 1.4; (this.markSprite.material as THREE.SpriteMaterial).opacity = this.markK
    }
    // shield bubble
    const wantShield = this.shieldPct > 0.5 ? 1 : 0
    this.shieldBlend = damp(this.shieldBlend, wantShield, 6, dt)
    this.shield.visible = this.shieldBlend > 0.03
    this.shieldMat.uniforms.uA!.value = this.shieldBlend * (0.5 + 0.5 * clamp(this.shieldPct / 100, 0, 1))
    for (const r of this.rip) if (r.w >= 0) { r.w += dt * 1.8; if (r.w >= 1) r.w = -1 }
    this.shield.scale.setScalar(US * (1 + 0.02 * Math.sin(time * 6)))
    // shadow
    this.blob.visible = this.relocFade > 0.1
    this.blob.position.set(this.pos.x, 0.1, this.pos.z)
    const hh = clamp(1 - (this.pos.y - HOVER) / 8, 0.3, 1)
    this.blob.scale.set(6 * US * hh, 1, 6 * US * hh)
    void camera
  }
  strafeCur = 0

  /** the real model arrived: replace the stand-in in place */
  swapModel(m: RigModel): void {
    const old = this.model
    this.lean.remove(old.root); old.dispose()
    this.model = m; this.placeholder = false
    m.root.scale.setScalar(UNIT_SCALE); this.lean.add(m.root)
    this.ghostMats = []
    const seen = new Set<THREE.Material>()
    m.root.traverse((o) => {
      const mm = (o as THREE.Mesh).material as THREE.Material | undefined
      if (mm && !seen.has(mm) && ((mm as THREE.MeshStandardMaterial).isMeshStandardMaterial || (mm as THREE.MeshBasicMaterial).isMeshBasicMaterial)) { seen.add(mm); this.ghostMats.push(mm as THREE.MeshStandardMaterial) }
    })
    this.setGhost(0)
  }
  dispose(): void { this.model.dispose(); (this.blob.material as THREE.Material).dispose(); this.shieldMat.dispose(); (this.markSprite.material as THREE.Material).dispose() }
}
const _bb = new THREE.Box3()
const smoothS = (t: number) => t * t * (3 - 2 * t)
const _cat = new THREE.Vector3()
const HOVER = 1.3 * US, LAUNCH_Y = 7.5 * US
const _w = new THREE.Vector3(), _w2 = new THREE.Vector3(), _chest = new THREE.Vector3(), _top = new THREE.Vector3(), _np = new THREE.Vector3(), _v = new THREE.Vector3()
