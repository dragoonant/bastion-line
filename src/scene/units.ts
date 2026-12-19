import * as THREE from 'three'
import type { RigModel, ModelProvider } from './rigs/modelProvider'
import { GLOW_COLORS } from './rigs/createRigModel'
import type { Fx } from './fx'
import type { SceneSortie, Side, Lane, SortieState, RigClass, Faction } from './types'
import { canvasTex, clamp, damp, dirOf, easeOut, hashStr, laneZ, R, UNIT_SCALE, wx } from './util'

const shieldVert = `varying vec3 vN; varying vec3 vL; varying vec3 vWP; void main(){ vL = normalize(position); vN = normalize(normalMatrix*normal); vec4 w = modelMatrix*vec4(position,1.0); vWP = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`
const shieldFrag = `uniform vec3 uColor; uniform float uA; uniform vec4 uRip[4]; uniform float uT; varying vec3 vN; varying vec3 vL; varying vec3 vWP;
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
const blobGeo = (() => { const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); return g })()

export class UnitView {
  readonly id: string
  readonly side: Side
  readonly cls: RigClass
  readonly faction: Faction
  readonly chassis: string
  lane: Lane
  readonly root = new THREE.Group()
  private lean = new THREE.Group()
  readonly model: RigModel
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
  launchT = -1; launchFrom = 0
  deadT = -1; deadSpin = new THREE.Vector3(); deadVel = new THREE.Vector3()
  gone = false
  stunT = 0
  private phase: number
  private time = 0
  private shield: THREE.Mesh; private shieldMat: THREE.ShaderMaterial; private rip: THREE.Vector4[] = []; private ripI = 0
  private blob: THREE.Mesh
  private trailT = 0
  private strafeAmp: number
  private shieldBlend = 0
  private windGlow = 0
  private relocFade = 1
  private aimYaw = 0
  private prevState: SortieState = 'moving'

  constructor(s: SceneSortie, provider: ModelProvider) {
    this.id = s.id; this.side = s.side; this.cls = s.class; this.faction = s.faction; this.chassis = s.chassis; this.lane = s.lane
    this.model = provider.create(s.chassis, s.faction, s.class)
    this.phase = (hashStr(s.id) % 628) / 100
    this.strafeAmp = this.cls === 'brawler' ? 0 : this.cls === 'marksman' ? 1.4 : 2.0
    this.model.root.scale.setScalar(UNIT_SCALE)
    this.lean.add(this.model.root)
    this.root.add(this.lean)
    this.heading = this.side === 'A' ? 0 : Math.PI
    this.fieldX = s.x
    // blob shadow
    this.blob = new THREE.Mesh(blobGeo, new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))
    this.blob.scale.set(5.6, 1, 5.6); this.blob.renderOrder = 3
    // shield bubble
    for (let i = 0; i < 4; i++) this.rip.push(new THREE.Vector4(0, 1, 0, -1))
    this.shieldMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(GLOW_COLORS[s.faction]) }, uA: { value: 0 }, uRip: { value: this.rip }, uT: { value: 0 } },
      vertexShader: shieldVert, fragmentShader: shieldFrag, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
    })
    this.shield = new THREE.Mesh(shieldGeo, this.shieldMat); this.shield.position.y = 2.7; this.shield.visible = false; this.shield.renderOrder = 19
    this.root.add(this.shield)
    this.snapTo(s.x)
  }

  attach(parent: THREE.Object3D): void { parent.add(this.root); parent.add(this.blob) }
  detach(): void { this.root.removeFromParent(); this.blob.removeFromParent() }

  glowColor(): number { return GLOW_COLORS[this.faction] }
  get chest(): THREE.Vector3 { return _chest.set(this.pos.x, this.pos.y + 2.8, this.pos.z) }
  get top(): THREE.Vector3 { return _top.set(this.pos.x, this.pos.y + 5.9, this.pos.z) }
  muzzleWorld(out: THREE.Vector3): THREE.Vector3 { this.model.muzzle.getWorldPosition(out); return out }

  snapTo(x: number): void {
    this.fieldX = x
    this.pos.set(wx(x), 1.3, laneZ(this.lane)); this.prev.copy(this.pos); this.root.position.copy(this.pos)
  }

  startLaunch(fx: Fx): void {
    // appears on the carrier deck, thrown out along the rail
    this.launchT = 0
    const front = this.side === 'A' ? wx(0) : wx(100)
    this.launchFrom = front - dirOf(this.side) * 11.5
    this.pos.x = this.launchFrom; this.pos.y = 5.8
    this.root.position.copy(this.pos); this.root.visible = true
    const a = this.pos.clone(); const b = a.clone(); b.x += dirOf(this.side) * 16; a.y += 1.5; b.y += 1.5
    fx.streaks.add({ a0: a, b0: b, width: 0.9, life: 0.5, r: 0.7, g: 1.1, b: 1.8, fadeEnds: true, alpha: 0.9 })
    fx.glow(this.pos, 6, 0.6, 1.0, 1.6, 0.25)
  }

  die(fx: Fx): void {
    if (this.deadT >= 0) return
    this.deadT = 0
    this.deadVel.set(dirOf(this.side) * R.range(2, 6), R.range(5, 9), R.sym(4))
    this.deadSpin.set(R.sym(5), R.sym(3), R.sym(6))
    fx.explosion(this.chest, 1.0); fx.chroma = Math.max(fx.chroma, 0.4)
  }

  shieldRipple(from: THREE.Vector3): void {
    const d = from.clone().sub(this.pos).setY(0).normalize()
    // convert to local sphere dir (shield not rotated)
    this.rip[this.ripI]!.set(d.x, 0.15, d.z, 0); this.ripI = (this.ripI + 1) % 4
  }
  setShieldBoost(): void { this.shieldBlend = 1 }

  kickAttack(weapon: 'melee' | 'ranged'): void {
    if (weapon === 'melee') this.lunge = 1; else this.recoil = 1
    this.raise = 1
  }

  /** frame-driven values (already interpolated) */
  applyFrame(s: SceneSortie, x: number): void {
    this.fieldX = x; this.hullPct = s.hullPct; this.shieldPct = s.shieldPct; this.gaugePct = s.gaugePct
    this.prevState = this.state; this.state = s.state; this.targetId = s.targetId; this.doctrine = s.doctrine; this.lane = s.lane
  }

  update(dt: number, time: number, fx: Fx, targetPos: THREE.Vector3 | null, camera: THREE.Camera): void {
    this.time = time
    const dir = dirOf(this.side)
    // dying: tumble out
    if (this.deadT >= 0) {
      this.deadT += dt
      this.deadVel.y -= 16 * dt
      this.pos.addScaledVector(this.deadVel, dt)
      this.deadVel.x *= 0.99
      this.root.rotation.x += this.deadSpin.x * dt; this.root.rotation.y += this.deadSpin.y * dt; this.root.rotation.z += this.deadSpin.z * dt
      this.root.position.copy(this.pos)
      this.trailT += dt
      if (this.trailT > 0.03) { this.trailT = 0; fx.smokeTrail(this.chest, 1.5, 1.6, 0.08); fx.fireTrail(this.chest, 1.1) }
      if (this.pos.y <= 0.8 && !this.gone) {
        this.pos.y = 0.8; this.gone = true
        fx.explosion(this.pos, 2.0); fx.debrisSpray(this.pos, 22, 1.0); fx.scorch(this.pos, 3.2)
        this.root.visible = false; this.blob.visible = false; this.shield.visible = false
        fx.shake = Math.max(fx.shake, 0.35)
      }
      if (this.deadT > 2.5) this.gone = true
      return
    }
    // launch from catapult
    let hoverY = 1.3 + Math.sin(time * 2.1 + this.phase) * 0.14
    let xw = wx(this.fieldX)
    let launchBoost = 0
    if (this.launchT >= 0) {
      this.launchT += dt
      const k = clamp(this.launchT / 0.75, 0, 1)
      const e = easeOut(k)
      xw = this.launchFrom + (wx(this.fieldX) - this.launchFrom) * Math.min(1, e + 0.0)
      hoverY = 5.8 + (hoverY - 5.8) * smoothS(k)
      launchBoost = 1 - k
      if (this.launchT > 0.75) this.launchT = -1
      if (R.next() < 0.5) fx.glow(this.pos, 3.6 * launchBoost + 1, 0.5, 0.9, 1.5, 0.12, 0.5)
    }
    // strafe while in a ranged duel
    const dueling = this.state === 'attacking' && this.strafeAmp > 0
    const strafe = dueling ? Math.sin(time * 1.3 + this.phase) * this.strafeAmp : 0
    this.strafeCur = damp(this.strafeCur, strafe, 3, dt)
    this.relocFade = damp(this.relocFade, this.state === 'relocating' ? 0 : 1, 12, dt)
    const z = laneZ(this.lane) + this.strafeCur
    // lunge: forward step
    this.lunge = Math.max(0, this.lunge - dt * 3.5)
    this.recoil = Math.max(0, this.recoil - dt * 5)
    this.raise = Math.max(0, this.raise - dt * 2.4)
    const lungeOff = Math.sin(this.lunge * Math.PI) * 1.8 * dir
    this.prev.copy(this.pos)
    const wobble = this.state === 'stunned' ? Math.sin(time * 40) * 0.12 : 0
    this.pos.set(xw + lungeOff - dir * this.recoil * 0.35, hoverY + wobble, z + (this.state === 'stunned' ? Math.sin(time * 33) * 0.1 : 0))
    this.vel = damp(this.vel, dt > 0 ? ((this.pos.x - this.prev.x) / dt) * dir : 0, 10, dt)
    // facing: toward target or forward
    let want = this.side === 'A' ? 0 : Math.PI
    if (targetPos && this.state !== 'moving') want = Math.atan2(-(targetPos.z - this.pos.z), targetPos.x - this.pos.x)
    else if (targetPos) want = Math.atan2(-(targetPos.z - this.pos.z) * 0.35, targetPos.x - this.pos.x)
    let d = want - this.heading; d = Math.atan2(Math.sin(d), Math.cos(d))
    this.heading += d * clamp(dt * 7, 0, 1)
    this.root.position.copy(this.pos)
    this.root.rotation.set(0, this.heading, 0)
    // lean into acceleration and speed
    const speedN = clamp(Math.abs(this.vel) / 7, 0, 1.2)
    const targetLean = -0.22 * speedN - launchBoost * 0.3 + (this.state === 'stunned' ? Math.sin(time * 25) * 0.1 : 0)
    this.lean.rotation.z = damp(this.lean.rotation.z, targetLean, 8, dt)
    this.lean.rotation.x = damp(this.lean.rotation.x, this.strafeCur * 0.02 + (this.state === 'stunned' ? Math.sin(time * 19) * 0.1 : 0), 6, dt)
    // arms
    const aim = this.cls === 'marksman' ? 1.0 : 0.6
    this.model.armR.rotation.z = damp(this.model.armR.rotation.z, (this.state === 'attacking' || this.state === 'strikeWindup' ? aim : 0.1) + this.raise * (this.cls === 'brawler' ? 0.3 : 0.2) - this.recoil * 0.2, 14, dt)
    this.model.armR.rotation.x = this.cls === 'brawler' ? Math.sin(this.lunge * Math.PI) * 0.8 : 0
    this.model.armL.rotation.z = damp(this.model.armL.rotation.z, this.state === 'attacking' ? 0.55 : 0.1, 8, dt)
    this.model.head.rotation.y = damp(this.model.head.rotation.y, clamp(d * 0.6, -0.5, 0.5), 8, dt)
    // flash, thrust, glow
    this.flashV = Math.max(0, this.flashV - dt * 5)
    this.model.setFlash(this.flashV)
    const thrust = clamp(speedN + launchBoost + 0.15 + (this.state === 'attacking' ? 0.1 : 0), 0, 1.4)
    this.model.setThrust(thrust, time)
    this.windGlow = damp(this.windGlow, this.state === 'strikeWindup' ? 1 : 0, 6, dt)
    this.model.setGlow(this.windGlow * 1.5 + (this.state === 'attacking' ? 0.3 : 0))
    this.root.visible = this.relocFade > 0.1 && this.launchT !== -2
    // exhaust particles
    if (thrust > 0.45 && R.next() < dt * 55 * fx.q.particleScale) {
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
      const th = R.next() * 6.28, rr = 4
      const gc = GLOW_COLORS[this.faction]; const c = new THREE.Color(gc)
      fx.add.emit({ x: this.pos.x + Math.cos(th) * rr, y: this.pos.y + 2.5 + R.sym(2), z: this.pos.z + Math.sin(th) * rr, vx: -Math.cos(th) * 7, vz: -Math.sin(th) * 7, vy: R.sym(1), life: 0.55, size0: 0.4, size1: 0.1, r0: c.r * 2, g0: c.g * 2, b0: c.b * 2, a0: 0.8 })
    }
    // shield bubble
    const wantShield = this.shieldPct > 0.5 ? 1 : 0
    this.shieldBlend = damp(this.shieldBlend, wantShield, 6, dt)
    this.shield.visible = this.shieldBlend > 0.03
    this.shieldMat.uniforms.uA!.value = this.shieldBlend * (0.5 + 0.5 * clamp(this.shieldPct / 100, 0, 1))
    for (const r of this.rip) if (r.w >= 0) { r.w += dt * 1.8; if (r.w >= 1) r.w = -1 }
    this.shield.scale.setScalar(1 + 0.02 * Math.sin(time * 6))
    // shadow
    this.blob.visible = this.relocFade > 0.1
    this.blob.position.set(this.pos.x, 0.1, this.pos.z)
    const hh = clamp(1 - (this.pos.y - 1.3) / 8, 0.3, 1)
    this.blob.scale.set(6 * hh, 1, 6 * hh)
    void camera
  }
  strafeCur = 0

  dispose(): void { this.model.dispose(); (this.blob.material as THREE.Material).dispose(); this.shieldMat.dispose() }
}
const smoothS = (t: number) => t * t * (3 - 2 * t)
const _chest = new THREE.Vector3(), _top = new THREE.Vector3(), _np = new THREE.Vector3(), _v = new THREE.Vector3()
