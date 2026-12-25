import * as THREE from 'three'
import { closeupSide } from './rigs/glbProvider'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { CameraPreset, DeathStyle, Director, Env, QualityTier, SceneCallbacks, SceneEvent, SceneFrame, SceneSortie, Side, StrikeShape, PlacementSpec, ViewInsets, HudSwitches, CutAnchors, ScreenPoint, LanePoint } from './types'
import { QUALITY, type QualitySettings } from './quality'
import { Fx } from './fx'
import { UnitView } from './units'
import { DEATH_STYLES } from './deaths'
import { retreatLine } from './lines'
import { StructureView } from './structures'
import { DeployView } from './deploy'
import { buildEnv, LOOKS, type EnvInstance } from './env'
import { Overlay, type CutLayout } from './overlay'
import { composeSubject, composeTwo, DEFAULT_BOUNDS, type Bounds } from './cutcam'
import { ChargeFx } from './charge'
import { Post } from './post'
import { CameraRig, emptyLaneBox, type LaneBox, keyExtent } from './camera'
import { Minimap, type MapEntity } from './minimap'
import { GLOW_COLORS, proceduralProvider } from './rigs/createRigModel'
import type { ModelProvider } from './rigs/modelProvider'
import { steerLateral } from './lanes'
import { SIGNATURES, type SigCtx, type SignatureDef } from './signature'
import { LAT_REACH, LandingMarkers, PlacementTool, posToX } from './placement'
import { LANE_Z, FIELD_LEN } from './util'
import { scaleEvent, scaleFrame } from './fieldscale'
import { LockLines } from './lockLines'
import { WORLD_PER_UNIT, laneToWorld, worldToLane, BASTION_SCALE, clamp, damp, dirOf, laneZ, lerp, R, smooth, UNIT_SCALE, US, wx } from './util'

const ENV_NAMES: Env[] = ['orbit', 'ground', 'storm', 'deep']
const _pj3 = new THREE.Vector3(), _pj = new THREE.Vector3(), _pj2 = new THREE.Vector3(), _ndc = new THREE.Vector2(), _ray = new THREE.Raycaster(), _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
const _zv = new THREE.Vector3()
const _lpA = new THREE.Vector3(), _lpB = new THREE.Vector3()
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3()
type RGB = [number, number, number]

type CutPhase = 'none' | 'windup' | 'impact' | 'signature' | 'recover'
interface Cut {
  stage: 0 | 1; kind: 'melee' | 'ranged'; operator: string; portrait: string; bA: Bounds; bB: Bounds; zs: number; fs: number
  kill: boolean; killFx: boolean; size: 0 | 1 | 2; sA: number; animOn: boolean; guardOn: boolean; animT: number; animDur: number; guardT: number; guardDur: number
  lay: CutLayout; anchorSig: string; machineFw: number; machineX: number; fill: number; impactLen: number
  phase: CutPhase; t: number; src: string; tgt: string; name: string; badge: string; badgeColor: string; amount: number; w: number
  hold: number; shape: StrikeShape; targets: string[]
  /** JOINT-1: the partner machine, staged beside the attacker for the whole cut-in ('' = a normal Strike) */
  partner: string
  /** defender brace ring: -1 = still converging, else the locked progress */
  brace: number; braceRes: string; braceColor: string
}
type Shooter = UnitView | DeployView
type AbilityEv = Extract<SceneEvent, { type: 'ability' }>
const SURGE_RED = new THREE.Color(0xff3a2a)
const OD_A = new THREE.Color(0x4fd0ff), OD_B = new THREE.Color(0xffa040)
/** damage thresholds between small / medium / large Strike impacts */
const STRIKE_SIZE: [number, number] = [150, 350]
const BAR = 0.09
const LAY0: CutLayout = { machineX: 0.3, strike: { x: 0.62, y: 0.7 }, brace: { x: 0.84, y: 0.7 }, plate: { x: 0.56, y: 0.2 }, panelSide: 'l', lineX: 0.3, bar: BAR }
const NO_CUT = (): Cut => ({ stage: 0, kind: 'ranged', operator: '', portrait: '', bA: DEFAULT_BOUNDS, bB: DEFAULT_BOUNDS, zs: 1, fs: 1, kill: false, killFx: false, size: 1, sA: 1, animOn: false, guardOn: false, animT: 0, animDur: 0.8, guardT: 0, guardDur: 0.5, lay: LAY0, anchorSig: '', machineFw: 0.3, machineX: 0.3, fill: 0.64, impactLen: 1.0, phase: 'none', t: 0, src: '', tgt: '', name: '', badge: '', badgeColor: '#fff', amount: 0, w: 0, hold: 2, shape: 'single', targets: [], partner: '', brace: -1, braceRes: '', braceColor: '#fff' })

/** Kill-cam framings: over the killer's shoulder, close in front of the victim, low side view, slow orbit. */
type KillAngle = 'shooter' | 'front' | 'low' | 'orbit'
interface KillCam { t: number; id: string; by: string; angle: KillAngle; side: number; climaxAt: number; hold: number; pull: number; snapped: boolean; dir: THREE.Vector3; dist: number; melee: boolean }
const KILL_ANGLES: Record<DeathStyle, KillAngle[]> = {
  spiral: ['shooter', 'orbit', 'low'],
  breach: ['front', 'orbit', 'shooter'],
  dismember: ['front', 'shooter', 'low'],
  slam: ['low', 'shooter', 'front'],
}
/** kill-cam slow motion: real seconds held at KILL_SLOW before easing back over KILL_EASE */
const KILL_SLOW = 0.3, KILL_EASE = 0.9, KILL_CAP = 5
const _kLat = new THREE.Vector3(), _kSeg = new THREE.Vector3(), _kA = new THREE.Vector3(), _kBox = new THREE.Box3(), _kSph = new THREE.Sphere()
const hex = (n: number): string => '#' + n.toString(16).padStart(6, '0')

export class SceneRuntime implements Director {
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.5, 3000)
  readonly fx: Fx
  readonly overlay: Overlay
  readonly mini: Minimap
  private charge = new ChargeFx()
  readonly rig = new CameraRig()
  private lockLines = new LockLines()
  /** the follow ring: a cyan pulse on the ground under the machine the camera follows */
  private followRing = (() => {
    const mk = (a: number, b: number, o: number) => { const m = new THREE.Mesh(new THREE.RingGeometry(a, b, 64), new THREE.MeshBasicMaterial({ color: 0x7fe6ff, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide })); m.rotation.x = -Math.PI / 2; m.renderOrder = 19; return m }
    const g = new THREE.Group(); g.visible = false
    g.add(mk(0.86, 1, 0.9), mk(0.78, 0.8, 0.5), mk(0.94, 1, 0.0))
    return g
  })()
  /** draw the lock-on lines (the player's setting; off on the Low tier) */
  lockLinesOn = true
  post: Post
  q: QualitySettings
  provider: ModelProvider
  callbacks: SceneCallbacks = {}
  envName: Env = 'orbit'
  envOverride: Env | null = null
  /** scene clock (world time, scaled by slow motion) */
  time = 0
  private envs = {} as Record<Env, EnvInstance>
  private units = new Map<string, UnitView>()
  private deploys = new Map<string, DeployView>()
  private links: { kind: 'taunt'; src: string; tgts: string[]; t: number; acc: number }[] = []
  private guardAcc = 0
  private desatK = 0
  /** undimmed light levels, used when the Strike subjects are drawn over the drained frame */
  private lightN = { hemi: 0.4, key: 1.4, rim: 1, env: 0.4 }
  private lightSave = { hemi: 0, key: 0, rim: 0, env: 0, ck: 0, cr: 0, fog: 0 }
  private structs = new Map<string, StructureView>()
  private bastionCache: StructureView[] | null = null
  private get bastionList(): StructureView[] { return this.bastionCache ?? (this.bastionCache = [...this.structs.values()].filter((s) => s.kind === 'bastion')) }
  private unitRoot = new THREE.Group()
  private insets: ViewInsets = { top: 0, right: 0, bottom: 0, left: 0 }
  private insetK = 0
  reducedMotion = false
  private camDt = 0.016
  private fogK = 1
  /** compose the field inside the window minus these pixel insets (see ViewInsets) */
  setViewInsets(i: ViewInsets | null): void {
    this.insets = i ? { ...i } : { top: 0, right: 0, bottom: 0, left: 0 }
    this.overlay.setInsets(this.insets); this.mini.setTop(this.insets.top)
    const { w, h } = this.lastSize
    if (w > 0) this.rig.setAspect(this.insetAspect(w, h))
  }
  private insetAspect(w: number, h: number): number {
    const i = this.insets
    return Math.max(2, w - i.left - i.right) / Math.max(2, h - i.top - i.bottom)
  }
  setHud(s: HudSwitches): void { this.overlay.setHud(s) }
  setReducedMotion(on: boolean): void { this.reducedMotion = on; this.rig.still = on }
  // ---- commander view (the player's own camera: zoom, pan, reset; the staged cut-ins layer on top and hand back) ----
  /** which side's Carrier the commander camera stands behind (the view is mirrored for side B) */
  setViewSide(side: Side): void { this.rig.setView(side) }
  /** zoom by a factor; with a pixel (px, py in the host) the ground point under it stays put (wheel at the cursor, pinch at its centre) */
  zoomView(factor: number, px?: number, py?: number): void {
    this.toCommander()
    const hit = px !== undefined && py !== undefined && this.rig.preset === 'commander' ? this.groundAt(px, py, _zv) : null
    this.rig.zoomBy(factor, hit ? hit.x : undefined, hit ? hit.z : undefined)
  }
  setZoomView(z: number): void { this.toCommander(); this.rig.setZoom(z) }
  resetView(): void { this.toCommander(); this.rig.resetView() }
  /** turn the commander view around its centre by screen pixels of drag (or radians with `rad`); a follow keeps going */
  turnView(dxPixels: number, rad = false): void { this.toCommander(); this.rig.turnBy(rad ? dxPixels : -dxPixels * 0.006) }
  /** drag the ground by screen pixels (what you grab follows the pointer) */
  panPixels(dx: number, dy: number): void {
    const { h } = this.lastSize; if (!h) return
    this.toCommander()
    const rg = this.rig, dist = rg.viewDist(rg.cmd.zoom), wpp = (2 * dist * Math.tan((this.camera.fov * Math.PI) / 360)) / h
    const pitch = Math.asin(clamp(this.camera.position.y / Math.max(1, this.camera.position.distanceTo(rg.target)), 0.2, 1))
    rg.panWorld(-dx * wpp, (dy * wpp) / Math.sin(pitch))
  }
  /** pan by a fraction of the screen height per second */
  panKeys(right: number, up: number, dt: number): void {
    this.toCommander()
    const rg = this.rig, dist = rg.viewDist(rg.cmd.zoom), span = 2 * dist * Math.tan((rg.fov * Math.PI) / 360) * 0.9 * dt
    rg.panWorld(right * span, up * span / Math.sin((45 * Math.PI) / 180))
  }
  screenSize(): { w: number; h: number } { return this.lastSize }
  /** every machine and structure as a point on the deck, for the minimap */
  mapEntities(out: MapEntity[]): void {
    for (const u of this.units.values()) if (u.root.visible !== false && u.deadT < 0) out.push({ kind: 'unit', side: u.side, x: u.pos.x, z: u.pos.z, hullPct: u.hullPct, fallen: false })
    for (const s of this.structs.values()) out.push({ kind: s.kind, side: s.side, x: s.pos.x, z: s.pos.z, hullPct: s.hullPct, fallen: s.fallen })
  }
  setMinimap(on: boolean): void { this.mini.setVisible(on) }
  panToField(fieldX: number, z: number): void { this.toCommander(); this.rig.panTo(fieldX, z) }
  // ---- follow mode (the player taps a deployed card): the view centres on one machine and tracks it ----
  private followId: string | null = null
  /** told when follow ends without the caller asking (the player panned or zoomed, or the machine is gone) */
  onFollowChange: ((id: string | null) => void) | null = null
  get following(): string | null { return this.followId }
  /** a Strike cut-in or a kill-cam holds the camera: taps on the field are not camera picks then */
  get cinematic(): boolean { return this.cut.phase !== 'none' || this.kill !== null }
  followUnit(id: string | null, restore = true): void {
    if (id === null) { if (this.followId !== null) { this.followId = null; this.rig.endFollow(restore) } return }
    this.toCommander()
    if (this.rig.preset !== 'commander') return
    this.followId = id; this.followT0 = performance.now(); this.rig.beginFollow(); this.updateFollow()
  }
  private updateFollowRing(): void {
    const g = this.followRing, u = this.followId !== null ? this.units.get(this.followId) : undefined
    if (!u || u.deadT >= 0 || !u.root.visible || this.kill !== null || this.rig.cutW > 0.05) { g.visible = false; return }
    const t = this.timeAbs, pulse = 0.5 + 0.5 * Math.sin(t * 3.2), r = 6.4 + pulse * 0.7
    g.visible = true; g.position.set(u.pos.x, 0.35, u.pos.z); g.scale.setScalar(r)
    const m = g.children
    ;(m[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.opacity = 0.65 + 0.3 * pulse
    const ph = (t * 0.8) % 1, o = m[2] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
    o.scale.setScalar(1 + ph * 0.55); o.material.opacity = 0.5 * (1 - ph)
  }
  private updateFollow(): void {
    this.updateFollowRing()
    if (this.followId === null) return
    const u = this.units.get(this.followId)
    if (u && u.deadT < 0) this.rig.followWorld(u.pos.x, u.pos.z)
    else if (u) { this.followId = null; this.rig.endFollow(true); this.onFollowChange?.(null) }
    else if (performance.now() - this.followT0 > 2500) { this.followId = null; this.rig.endFollow(true); this.onFollowChange?.(null) } // never appeared
  }
  private followT0 = 0
  private _followHook = (this.rig.onFollowEnd = () => { this.followId = null; this.onFollowChange?.(null) })
  get viewState(): { side: Side; x: number; z: number; zoom: number } { const c = this.rig.cmd; return { side: c.side, x: c.x, z: c.z, zoom: this.rig.zoom } }
  /** world point under a screen pixel on the deck (null when the ray misses) */
  groundAt(px: number, py: number, out: THREE.Vector3): THREE.Vector3 | null {
    const { w, h } = this.lastSize; if (!w) return null
    this.camera.updateMatrixWorld()
    _ray.setFromCamera(_ndc.set((px / w) * 2 - 1, -(py / h) * 2 + 1), this.camera)
    return _ray.ray.intersectPlane(_plane, out)
  }
  // ---- projection helpers (screen = CSS px inside the host element) ----
  private toScreen(v: THREE.Vector3): ScreenPoint {
    this.camera.updateMatrixWorld(); const p = _pj.copy(v).project(this.camera)
    return { x: (p.x * 0.5 + 0.5) * this.lastSize.w, y: (-p.y * 0.5 + 0.5) * this.lastSize.h, visible: p.z > -1 && p.z < 1 }
  }
  /** lane / pos (0..1 from `side`'s Carrier line) / lat (-1..1) -> screen point (y = height above the deck in world units) */
  projectLane(side: Side, lane: 0 | 1, pos: number, lat = 0, y = 0): ScreenPoint {
    const w = laneToWorld(side, lane, pos, lat); return this.toScreen(_pj2.set(w.x, y, w.z))
  }
  /** screen point (CSS px in the host) -> lane / pos from `side`'s line / lat, on the deck plane; null when the ray misses the ground */
  unprojectScreen(side: Side, px: number, py: number): LanePoint | null {
    const { w, h } = this.lastSize; if (!w) return null
    this.camera.updateMatrixWorld()
    _ray.setFromCamera(_ndc.set((px / w) * 2 - 1, -(py / h) * 2 + 1), this.camera)
    if (!_ray.ray.intersectPlane(_plane, _pj)) return null
    return worldToLane(side, _pj.x, _pj.z)
  }
  /** screen anchor of a Sortie or structure: 'top' is above its head/roof, 'ground' at its feet */
  projectEntity(id: string, part: 'top' | 'chest' | 'ground' = 'top', offset?: { x?: number; y?: number; z?: number }): ScreenPoint | null {
    let p: THREE.Vector3 | null = null
    const u = this.units.get(id)
    if (u) p = part === 'top' ? _pj3.copy(u.top) : part === 'chest' ? _pj3.copy(u.chest) : _pj3.set(u.pos.x, 0, u.pos.z)
    else {
      const s = this.structs.get(id)
      if (s) p = part === 'top' ? _pj3.copy(s.top) : part === 'chest' ? _pj3.set(s.pos.x, 5, s.pos.z) : _pj3.set(s.pos.x, 0, s.pos.z)
    }
    if (!p) return null
    if (offset) p.add(_pj2.set(offset.x ?? 0, offset.y ?? 0, offset.z ?? 0))
    return this.toScreen(p)
  }
  private markers = new LandingMarkers()
  private placement!: PlacementTool
  /** start/stop continuous card placement (see PlacementSpec); null ends it */
  setPlacement(spec: PlacementSpec | null, snap = false): void { this.placement.set(spec && spec.engageRadius !== undefined && this.fieldK !== 1 ? { ...spec, engageRadius: spec.engageRadius * this.fieldK } : spec); if (snap) this.placement.snap() }
  /** debug: the placement ghost's chassis and visibility */
  placementInfo(): { active: boolean; ghost: string | null; ghostVisible: boolean } { return this.placement.info() }
  unitsDebug(): Iterable<UnitView> { return this.units.values() }
  placementSnap(): void { this.placement.snap() }
  /** drive the placement ghost directly instead of by pointer (tests, scripted demos) */
  placeAt(lane: 0 | 1, pos: number, lat: number, phase: 'move' | 'release' = 'move') { return this.placement.pointAt(lane, pos, lat, phase) }
  private hemi = new THREE.HemisphereLight(0xffffff, 0x222233, 0.6)
  private key = new THREE.DirectionalLight(0xffffff, 2)
  private rim = new THREE.DirectionalLight(0xffffff, 1)
  private cutKey = new THREE.PointLight(0xffffff, 0, 70, 1.2)
  private cutRim = new THREE.PointLight(0xa8c4ff, 0, 70, 1.2)
  private fPrev: SceneFrame | null = null
  private fCur: SceneFrame | null = null
  private alpha = 1
  private focus = new THREE.Vector3(0, 0, 0)
  private laneFocus: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(0, 0, -LANE_Z), new THREE.Vector3(0, 0, LANE_Z)]
  private pendingLaunch = new Map<string, { eta: number; x: number; lat: number } | null>()
  private vanished = new Set<string>()
  private cut: Cut = NO_CUT()
  private cutSub = ''
  /** the signature attack playing now (cut phase 'signature') */
  private sig: { def: SignatureDef; ctx: SigCtx; fired: Set<string>; mem: Map<string, THREE.Vector3>; releaseAt: number; released: boolean } | null = null
  /** events held back while a signature plays, until its hit is seen (the target's death, a fallen Bastion, the next Strike) */
  private sigDeferred: SceneEvent[] = []
  /** a Strike that opened while a signature played: it starts when the signature hands back */
  private pendingStart: Extract<SceneEvent, { type: 'strikeStart' }> | null = null
  /** units the field dropped during a signature (a downed target): removed once it is over */
  private sigKeep = new Set<string>()
  private cutRoll = 0
  /** signature attacks play for chassis that have one (a host turns them off where the clock cannot wait, e.g. network play) */
  signatures = true
  /** asked before each automatic close-up (a kill-cam, a Bastion's fall): `false` and the moment plays under the player's own camera */
  closeUpGate: ((kind: 'kill' | 'bastion') => boolean) | null = null
  private surge = false
  private slowT = 0
  private worldScale = 1
  private dimK = 0
  private endShown = false
  private endT = -1
  private endWinner: 'A' | 'B' | 'draw' = 'draw'
  private surgeLight = 0
  /** OVERDRIVE-1: seconds of rush left per side (from events and frames) and the smoothed 0..1 strength the machines and the field tint follow */
  private odLeft: Record<Side, number> = { A: 0, B: 0 }
  private odK: Record<Side, number> = { A: 0, B: 0 }
  private interest = new THREE.Vector3(); private interestT = 0
  private beat: { t: number; dur: number; kind: 'bastion' | 'carrier'; pos: THREE.Vector3; dir: number } | null = null
  private beatPos = new THREE.Vector3(); private beatTarget = new THREE.Vector3(); private beatFov = 40; private beatW = 0
  private lastSize = { w: 0, h: 0, dpr: 1 }
  private timeAbs = 0
  private factionSet = new Set<string>()
  private lastHitBy = new Map<string, string>()
  private lastDeath: DeathStyle | null = null
  private kill: KillCam | null = null; private lastAngle: KillAngle | null = null
  private killW = 0; private killPos = new THREE.Vector3(); private killTarget = new THREE.Vector3(); private killFov = 40
  private killFocus = new THREE.Vector3(); private killFrom = new THREE.Vector3()
  private freezeT = 0; private killSlow = 0
  private pendingKill: { id: string; style: DeathStyle; by: string | undefined } | null = null
  /** kills waiting for their own kill-cam (several machines downed at once): each gets its moment in turn */
  private killQueue: { id: string; style: DeathStyle; by: string | undefined }[] = []
  /** machines and deployables this kill-cam hid; shown again when the hold ends */
  private killHidden = new Set<UnitView | DeployView>()
  private holdOn = false
  /** true while a kill-cam holds the game: the field stops, only the killer and the dying machine are shown */
  get killHold(): boolean { return this.kill !== null }
  private focusTmp = new THREE.Vector3(); private lf0 = new THREE.Vector3(); private lf1 = new THREE.Vector3()
  private laneRaw: [LaneBox, LaneBox] = [emptyLaneBox(0), emptyLaneBox(1)]

  constructor(private renderer: THREE.WebGLRenderer, host: HTMLElement, tier: QualityTier = 'high', provider: ModelProvider = proceduralProvider) {
    this.q = QUALITY[tier]; this.provider = provider
    provider.onLoaded?.((chassis) => { for (const u of this.units.values()) if (u.placeholder && u.deadT < 0 && u.chassis === chassis && provider.has(chassis)) u.swapModel(provider.create(u.chassis, u.faction, u.cls, u.id)) })
    renderer.setClearColor(0x000000, 1)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    this.fx = new Fx(this.q)
    this.fx.setQuality(this.q)
    this.fx.hooks = {
      posOf: (id) => { const u = this.units.get(id); return u ? u.pos : null },
      enemyNear: (id) => this.enemyNearOf(id),
    }
    this.overlay = new Overlay(host)
    this.mini = new Minimap(host, this)
    this.scene.add(this.charge.group)
    // the light rig is fixed so every scene shares one program set
    this.scene.add(this.hemi, this.key, this.rim, this.cutKey, this.cutRim, this.key.target, this.rim.target)
    const pm = new THREE.PMREMGenerator(renderer)
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose()
    this.scene.fog = new THREE.FogExp2(0x000000, 0.001)
    this.scene.add(this.unitRoot)
    this.scene.add(this.lockLines.mesh, this.followRing)
    this.scene.add(this.markers.group)
    this.placement = new PlacementTool(renderer.domElement, host, () => this.camera, () => this.provider, () => this.callbacks)
    this.scene.add(this.placement.group)
    for (const e of ENV_NAMES) { this.envs[e] = buildEnv(e, this.q); this.scene.add(this.envs[e].group); this.envs[e].group.visible = e === this.envName }
    this.scene.add(this.fx.group)
    for (const side of ['A', 'B'] as const) {
      const c = new StructureView(`${side}-carrier`, side, 'carrier'); this.structs.set(c.id, c); this.scene.add(c.group)
      for (const lane of [0, 1] as const) { const b = new StructureView(`${side}-bastion-${lane}`, side, 'bastion', lane); this.structs.set(b.id, b); this.scene.add(b.group) }
    }
    for (const s of this.structs.values()) s.setOrbital(this.envName === 'orbit')
    this.post = new Post(renderer, this.scene, this.camera, this.q)
    this.post.hooks = {
      begin: () => {
        const s = this.lightSave, n = this.lightN
        s.hemi = this.hemi.intensity; s.key = this.key.intensity; s.rim = this.rim.intensity; s.env = this.scene.environmentIntensity; s.ck = this.cutKey.intensity; s.cr = this.cutRim.intensity
        this.hemi.intensity = n.hemi; this.key.intensity = n.key * 0.9; this.rim.intensity = n.rim * 1.1; this.scene.environmentIntensity = n.env
        this.cutKey.intensity = 20; this.cutRim.intensity = 36
        const fog = this.scene.fog as THREE.FogExp2; s.fog = fog.density; fog.density *= 0.15
      },
      end: () => {
        const s = this.lightSave
        this.hemi.intensity = s.hemi; this.key.intensity = s.key; this.rim.intensity = s.rim; this.scene.environmentIntensity = s.env
        this.cutKey.intensity = s.ck; this.cutRim.intensity = s.cr; (this.scene.fog as THREE.FogExp2).density = s.fog
      },
    }
    this.applyLook()
    this.rig.desired(0, this.focus, this.laneFocus); this.rig.snap()
    this.placeCamera()
  }

  // ---- public API -------------------------------------------------------------
  setCamera(p: CameraPreset): void {
    if (p !== 'commander' && this.followId !== null) { this.followId = null; this.rig.endFollow(false); this.onFollowChange?.(null) } // a fixed shot ends a follow
    this.rig.setPreset(p)
    this.callbacks.onCamera?.(p)
  }
  get cameraPreset(): CameraPreset { return this.rig.preset }
  /** player input in a fixed shot hands the camera back to the commander view (the player's own, as they left it) */
  private toCommander(): void { if (this.rig.preset !== 'commander' && this.rig.preset !== 'unit') this.setCamera('commander') }
  private unitFocus = ''
  /** close-up camera on one machine (the 'unit' preset) */
  private unitFlip = 1
  private unitSideOverride: number | undefined
  focusUnit(id: string, flip = 1, side?: number): void {
    this.unitFlip = flip; this.unitSideOverride = side; this.unitFocus = id; this.rig.preset = 'unit'
    const fu = this.units.get(id)
    if (fu) { this.focus.set(fu.pos.x, 0, fu.pos.z); this.rig.unitDir = dirOf(fu.side) * this.unitFlip; this.rig.unitSide = this.unitSideOverride ?? closeupSide(fu.chassis) * dirOf(fu.side) }
    for (const o of this.units.values()) { o.root.visible = o === fu; o.blob.visible = o === fu }
    this.rig.desired(this.timeAbs, this.focus, this.laneFocus); this.rig.snap(); this.placeCamera()
  }
  setEnv(e: Env | null): void { this.envOverride = e; if (e) this.switchEnv(e) }
  setQuality(t: QualityTier): void {
    this.q = QUALITY[t]; this.fx.setQuality(this.q); this.post.setQuality(this.q)
    this.post.setSize(this.lastSize.w, this.lastSize.h, Math.min(this.lastSize.dpr, this.q.maxDpr))
    this.renderer.setPixelRatio(Math.min(this.lastSize.dpr, this.q.maxDpr))
    for (const e of ENV_NAMES) {
      const old = this.envs[e]; this.scene.remove(old.group); disposeTree(old.group)
      const n = buildEnv(e, this.q); n.group.visible = e === this.envName; this.envs[e] = n; this.scene.add(n.group)
    }
  }
  resize(w: number, h: number, dpr: number): void {
    this.lastSize = { w, h, dpr }
    const d = Math.min(dpr, this.q.maxDpr)
    this.renderer.setPixelRatio(d); this.renderer.setSize(w, h, false)
    this.post.setSize(w, h, d); this.overlay.resize(w, h)
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix()
    this.rig.setAspect(this.insetAspect(w, h))
  }

  reset(): void {
    R.reseed(777)
    this.sigSweep()
    for (const u of this.units.values()) { u.detach(); u.dispose() }
    this.units.clear(); this.pendingLaunch.clear(); this.factionSet.clear(); this.markers.clear()
    for (const d of this.deploys.values()) { d.detach(); d.dispose() }
    this.deploys.clear(); this.links.length = 0; this.desatK = 0
    for (const s of this.structs.values()) s.reset()
    this.fx.reset(); this.overlay.reset()
    this.fPrev = null; this.fCur = null; this.alpha = 1; this.time = 0; this.timeAbs = 0
    this.cut = NO_CUT(); this.beat = null; this.beatW = 0
    this.sig = null; this.sigDeferred = []; this.pendingStart = null; this.sigKeep.clear(); this.cutRoll = 0
    this.lastHitBy.clear(); this.lastDeath = null; this.kill = null; this.lastAngle = null; this.killW = 0; this.freezeT = 0; this.killSlow = 0; this.pendingKill = null; this.killQueue = []; this.killHidden.clear(); this.setHold(false)
    this.surge = false; this.slowT = 0; this.worldScale = 1; this.dimK = 0; this.endShown = false; this.endT = -1; this.surgeLight = 0; this.odLeft.A = this.odLeft.B = 0; this.odK.A = this.odK.B = 0
    this.rig.cutW = 0
    this.callbacks.onSurge?.(false); this.callbacks.onCutIn?.(false)
    this.focus.set(0, 0, 0)
    this.rig.desired(0, this.focus, this.laneFocus); this.rig.snap()
  }

  /** Compile every shader program once (all environments visible, all pooled meshes included). */
  warmUp(): void {
    const tmp: UnitView[] = []
    let i = 0
    for (const f of ['concord', 'dominion', 'league'] as const) for (const c of ['brawler', 'marksman', 'raider'] as const) {
      const u = new UnitView({ id: `warm${i++}`, side: 'A', lane: 0, x: 50, hullPct: 100, shieldPct: 50, gaugePct: 0, class: c, doctrine: 'hunter', faction: f, chassis: 'warm' + c, state: 'moving' }, this.provider)
      u.attach(this.unitRoot); tmp.push(u)
    }
    for (const t of tmp) t.warm(true)
    const dtmp: DeployView[] = []
    for (const kind of ['drone', 'turret'] as const) { const d = new DeployView({ id: `wd-${kind}`, owner: 'x', side: 'A', lane: 0, x: 50, kind, hullPct: 100 }, 'concord'); d.attach(this.unitRoot); dtmp.push(d) }
    for (const s of this.structs.values()) s.warmDome(true)
    const fan = this.fx.fans[0]; if (fan) fan.mesh.visible = true
    for (const e of ENV_NAMES) this.envs[e].group.visible = true
    this.renderer.compile(this.scene, this.camera)
    if (fan) fan.mesh.visible = false
    for (const s of this.structs.values()) s.warmDome(false)
    for (const d of dtmp) { d.detach(); d.dispose() }
    for (const t of tmp) { t.warm(false); t.detach(); t.dispose() }
    for (const e of ENV_NAMES) this.envs[e].group.visible = e === this.envName
  }

  // ---- frames and events ----------------------------------------------------------
  /** scene units per rules field unit (the scene's field is always 100 long) */
  fieldK = 1
  pushFrame(frame0: SceneFrame): void {
    this.fieldK = 100 / Math.max(10, frame0.fieldLength ?? 100)
    const frame = scaleFrame(frame0, this.fieldK)
    this.fPrev = this.fCur ?? frame; this.fCur = frame; this.alpha = 0
    if (!this.envOverride && frame.env !== this.envName) this.switchEnv(frame.env)
    if (frame.factions) for (const sd of ['A', 'B'] as const) if (!this.factionSet.has(sd)) { this.factionSet.add(sd); for (const x of this.structs.values()) if (x.side === sd) x.setFaction(frame.factions[sd]) }
    const seen = new Set<string>()
    for (const s of frame.sorties) {
      seen.add(s.id)
      let u = this.units.get(s.id)
      if (!u) {
        u = new UnitView(s, this.provider); u.attach(this.unitRoot)
        { let n = 0; for (const o of this.units.values()) if (o.side === s.side && o.lane === s.lane) n++; u.slot = n % 9 }
        this.units.set(s.id, u)
        if (!this.factionSet.has(s.side)) { this.factionSet.add(s.side); for (const x of this.structs.values()) if (x.side === s.side) x.setFaction(s.faction) }
        if (this.pendingLaunch.has(s.id)) { const p = this.pendingLaunch.get(s.id) ?? null; this.pendingLaunch.delete(s.id); this.launch(u, p) }
      }
    }
    // units that vanish from the frame are removed at the next update, after this tick's `downed` event had its chance
    this.vanished.clear()
    for (const id of this.units.keys()) if (!seen.has(id)) this.vanished.add(id)
    for (const s of frame.structures) { const sv = this.structs.get(s.id); if (sv) { if (s.x !== undefined) sv.setFieldX(s.x); sv.fieldRange = s.range; sv.setHull(s.hullPct); sv.setGuard(!!s.guarded, s.guardedBy) } }
    const dseen = new Set<string>()
    for (const d of frame.deployables ?? []) {
      dseen.add(d.id)
      const have = this.deploys.get(d.id)
      if (have) { have.applyFrame(d); continue }
      const v = new DeployView(d, this.units.get(d.owner)?.faction ?? (d.side === 'A' ? 'concord' : 'dominion'))
      v.attach(this.unitRoot); this.deploys.set(d.id, v)
      const gp = v1.set(v.pos.x, 0.2, v.pos.z)
      this.fx.ring(gp, v.glowColor(), 1, 8, 0.6, 0.9); this.fx.sparks(gp, 16, 0.6, 1.0, 1.4, 9, 0.5, 0.18); this.fx.glow(v.chest, 8, 0.6, 1.0, 1.4, 0.3, 0.8)
    }
    for (const id of [...this.deploys.keys()]) if (!dseen.has(id)) this.removeDeploy(id, true)
    if (!frame.surge && this.surge) { this.surge = false; this.callbacks.onSurge?.(false) }
    if (frame.overdrive) for (const sd of ['A', 'B'] as const) { const v = frame.overdrive[sd]; if (v !== undefined) this.odLeft[sd] = v }
  }
  private startOverdrive(side: Side, seconds: number): void {
    this.odLeft[side] = seconds
    const cr = this.structs.get(`${side}-carrier`), fx = this.fx
    const p = cr ? v1.copy(cr.pos).setY(0.4) : v1.set(wx(side === 'A' ? 0 : 100), 0.4, 0)
    fx.ring(p, side === 'A' ? 0x59d8ff : 0xff9a3a, 4, 150, 1.1, 0.8); fx.ring(p, 0xffffff, 3, 90, 0.7, 0.5)
    fx.flash = Math.max(fx.flash, 0.06)
    for (const u of this.units.values()) if (u.side === side && u.deadT < 0) { fx.ring(v2.set(u.pos.x, 0.3, u.pos.z), u.glowColor(), 2, 14, 0.6, 0.9); fx.glow(u.chest, 10, 1.0, 1.2, 1.4, 0.3, 0.9) }
    this.overlay.callout(side === this.viewSideNow() ? 'Overdrive' : 'Enemy overdrive', side, side !== this.viewSideNow())
  }
  private viewSideNow(): Side { return this.rig.cmd.side }

  private removeDeploy(id: string, boom: boolean): void {
    const v = this.deploys.get(id); if (!v) return
    if (boom) { this.fx.explosion(v.chest, 0.9); this.fx.debrisSpray(v.chest, 10, 0.6); this.fx.sparks(v.chest, 14, 1.4, 0.8, 0.3, 10, 0.5, 0.2) }
    v.detach(); v.dispose(); this.deploys.delete(id)
  }

  play(events: SceneEvent[]): void {
    for (const e0 of events) {
      const e = scaleEvent(e0, this.fieldK)
      // while a signature plays, what follows its Strike waits until the hit is seen
      if (this.sig && !this.sig.released) { this.sigDeferred.push(e); continue }
      this.handle(e)
    }
  }
  /** the signature attack playing now: its length and when its hit is seen (null when none plays) */
  sigInfo(): { chassis: string; duration: number; hitAt: number; t: number } | null {
    const s = this.sig
    return s ? { chassis: s.def.chassis, duration: s.def.duration, hitAt: s.def.hitAt, t: s.ctx.t } : null
  }
  /** the signature a Strike by this unit would play (null when it has none or signatures are off) */
  signatureFor(id: string): SignatureDef | null {
    const u = this.units.get(id)
    return u && this.signatures && !this.reducedMotion ? SIGNATURES[u.chassis] ?? null : null
  }

  /** pull the follow camera toward a notable point for a few seconds */
  setInterest(x: number, z: number, secs: number): void { this.interest.set(x, 0, z); this.interestT = secs }

  private startBeat(kind: 'bastion' | 'carrier', pos: THREE.Vector3, dir: number, dur: number): void {
    this.beat = { t: 0, dur, kind, pos: pos.clone(), dir }
  }
  private updateBeat(dt: number): void {
    const b = this.beat
    if (!b) { this.beatW = Math.max(0, this.beatW - dt * 2); return }
    b.t += dt
    if (b.t >= b.dur) { this.beat = null; return }
    const k = b.t / b.dur
    const ramp = smooth(Math.min(b.t / 0.9, (b.dur - b.t) / 0.9))
    this.beatW = this.cut.phase === 'none' ? ramp : 0
    // slow orbit around the point, always from the field side so the action is in front
    const ang = (k - 0.5) * (b.kind === 'carrier' ? 0.7 : 0.5)
    const r = b.kind === 'carrier' ? 150 : 86, h = b.kind === 'carrier' ? 64 : 38
    // Bastions are filmed from the field side (the Carrier models behind them are tall and deep); the Carrier from beyond its flank
    const base = (b.dir > 0) === (b.kind === 'carrier') ? Math.PI : 0
    const a = base + ang + (b.kind === 'carrier' ? 0.75 * b.dir * -1 : 0.55 * b.dir * -1)
    this.beatPos.set(b.pos.x + Math.cos(a) * r * 0.8, h + k * 3, b.pos.z + Math.sin(a) * r + 6)
    this.beatTarget.set(b.pos.x, b.kind === 'carrier' ? 16 : 8, b.pos.z * 0.7)
    this.beatFov = b.kind === 'carrier' ? 48 : 42
  }

  private switchEnv(e: Env): void {
    this.envName = e; this.fx.deep = e === 'deep'
    for (const s of this.structs.values()) s.setOrbital(e === 'orbit')
    for (const n of ENV_NAMES) this.envs[n].group.visible = n === e
    this.applyLook()
  }

  // ---- lookups ------------------------------------------------------------------
  private structPos(id: string, out: THREE.Vector3): THREE.Vector3 | null {
    const s = this.structs.get(id); if (!s) return null
    if (s.kind === 'bastion') return out.set(s.pos.x, 8, s.pos.z)
    return out.set(s.pos.x + dirOf(s.side) * 14, 7, 0)
  }
  private updateLockLines(hold: boolean): void {
    const L = this.lockLines
    L.begin()
    if (this.lockLinesOn && this.q.tier !== 'low' && !hold && !this.sig && this.rig.cutW < 0.02 && this.dimK < 0.05 && this.beatW < 0.05) {
      const mine = this.rig.cmd.side
      const cam = this.camera.position
      for (const pass of [0, 1]) {
        for (const u of this.units.values()) {
          if (L.full) break
          if ((u.side === mine) !== (pass === 0)) continue
          if (!u.targetId || u.deadT >= 0 || u.state === 'relocating' || !u.root.visible) continue
          const tp = this.targetPoint(u.targetId, v3); if (!tp) continue
          const a = v1.copy(u.chest), b = v2.copy(tp)
          b.y = Math.max(b.y, 3.2)
          const len = a.distanceTo(b)
          const fade = clamp(1.25 - len / 110, 0, 1) * clamp(1.6 - cam.distanceTo(a) / 420, 0.35, 1)
          const own = pass === 0
          const k = (own ? 1.0 : 0.45) * fade
          if (u.side === 'A') L.add(a, b, 0.35, 0.95, 1.2, k, this.timeAbs, cam); else L.add(a, b, 1.2, 0.4, 0.28, k, this.timeAbs, cam)
        }
      }
    }
    L.end()
  }
  private targetPoint(id: string, out: THREE.Vector3): THREE.Vector3 | null {
    const u = this.shooter(id); if (u) return out.copy(u.chest)
    return this.structPos(id, out)
  }
  private enemyNearOf(id: string): THREE.Vector3 | null {
    const me = this.units.get(id); if (!me) return null
    return this.nearestEnemy(me.side, me.lane, me.pos.x)
  }
  private nearestEnemy(side: 'A' | 'B', lane: number, px: number): THREE.Vector3 | null {
    let best: UnitView | null = null, bd = 1e9
    for (const u of this.units.values()) { if (u.side === side || u.deadT >= 0 || u.lane !== lane) continue; const d = Math.abs(u.pos.x - px); if (d < bd) { bd = d; best = u } }
    return best ? best.chest : null
  }
  private shooter(id: string): Shooter | undefined { return this.units.get(id) ?? this.deploys.get(id) }
  private aimFor(s: StructureView, range: number): THREE.Vector3 | null {
    let best: UnitView | null = null, bd = range
    for (const u of this.units.values()) {
      if (u.side === s.side || u.deadT >= 0 || u.state === 'relocating') continue
      if (s.kind === 'bastion' && u.lane !== s.lane) continue
      const d = s.kind === 'bastion' ? Math.abs(u.pos.x - s.pos.x) : Math.hypot(u.pos.x - (s.pos.x + dirOf(s.side) * 10), u.pos.z * 0.35)
      if (d < bd) { bd = d; best = u }
    }
    return best ? best.chest : null
  }
  private col(u: Shooter): RGB { const c = new THREE.Color(u.glowColor()); return [c.r, c.g, c.b] }

  private launch(u: UnitView, p: { eta: number; x: number; lat: number } | null): void {
    const c = this.structs.get(`${u.side}-carrier`)
    const lp = c && c.launchPoints(u.lane, _lpA, _lpB) ? { start: _lpA, end: _lpB } : null
    if (p) u.startFlight(this.fx, p.eta, p.x, p.lat, lp); else u.startLaunch(this.fx, lp)
  }

  // ---- event handling -----------------------------------------------------------
  private handle(e: SceneEvent): void {
    const fx = this.fx
    switch (e.type) {
      case 'launch': {
        const u = this.units.get(e.id)
        const pl = e.eta && e.eta > 0 && e.pos !== undefined ? { eta: e.eta, x: posToX(e.side, e.pos), lat: (e.lat ?? 0) * LAT_REACH } : null
        if (pl) this.markers.add(e.side, e.lane, pl.x, pl.lat, pl.eta)
        if (u) this.launch(u, pl); else this.pendingLaunch.set(e.id, pl)
        this.overlay.callout(`Rail ${e.lane + 1} away`, e.side)
        break
      }
      case 'hit': this.doHit(e.source, e.target, e.amount, e.crit, e.weapon); break
      case 'structureHit': this.doStructureHit(e.source, e.target, e.amount, !!e.crit, e.weapon ?? 'ranged', !!e.deflected); break
      case 'downed': {
        if (this.deploys.has(e.id)) { this.removeDeploy(e.id, true); break }
        const u = this.units.get(e.id); if (!u || u.deadT >= 0) break
        if (this.cut.phase !== 'none' && e.id === this.cut.tgt) this.cut.kill = true
        const style = e.style ?? this.pickDeath(u)
        u.die(fx, style); this.lastDeath = style
        this.overlay.callout(`${u.side === 'A' ? 'Blue' : 'Red'} sortie down`, u.side)
        this.startKillCam(u, style, e.by ?? this.lastHitBy.get(u.id))
        this.overlay.pilotCard(u.side, u.pilot ?? `${u.chassis} pilot`, e.line ?? retreatLine(u.faction, R.next()), hex(u.glowColor()), u.portrait)
        break
      }
      case 'ability': this.doAbility(e); break
      case 'skill': {
        const u = this.units.get(e.source); if (!u) break
        fx.ring(v1.set(u.pos.x, u.pos.y - 1, u.pos.z), u.glowColor(), 3, 10, 0.6, 0.8, u.pos.y + 4)
        this.overlay.callout(e.name, u.side)
        break
      }
      case 'tactic': {
        this.overlay.callout(e.name, e.side)
        const lanes = e.lane === undefined ? [0, 1] : [e.lane]
        for (const l of lanes) {
          const z = laneZ(l)
          const a = new THREE.Vector3(wx(0), 1.2, z), b = new THREE.Vector3(wx(100), 1.2, z)
          const fa = e.side === 'A' ? a : b, fb = e.side === 'A' ? b : a
          for (const oz of [-13, 0, 13]) { const oa = fa.clone(); oa.z += oz; const ob = fb.clone(); ob.z += oz; fx.streaks.add({ a0: oa, b0: oa.clone(), a1: ob, b1: ob.clone().lerp(oa, 0.2), width: 1.0, life: 0.9, r: 1.4, g: 1.1, b: 0.4, fadeEnds: true, hold: 0.3 }) }
          fx.ring(v3.set(wx(e.point ?? 50), 0, z), 0xffd060, 3, 36, 0.8, 0.9)
        }
        fx.flash = Math.max(fx.flash, 0.08)
        break
      }
      case 'strikeStart': this.startStrike(e.source, e.target, e.name, e.shape ?? 'single', e.targets ?? [], e.hold ?? 2, e.operator ?? '', e.portrait ?? '', e.kind, e.partner); break
      case 'brace': this.doBrace(e.timing); break
      case 'strike': this.doStrike(e.source, e.target, e.timing, e.brace, e.amount, !!e.kill, e.partner); break
      case 'overdrive': this.startOverdrive(e.side, e.seconds); break
      case 'bastionFallen': {
        const s = this.structs.get(e.id); if (!s) break
        s.beginCollapse(); this.setInterest(s.pos.x, s.pos.z, 5); if (this.closeUpGate?.('bastion') !== false) this.startBeat('bastion', s.pos, dirOf(s.side), 4.5)
        this.overlay.callout(`Bastion ${(s.lane ?? 0) + 1} breached`, s.side, true)
        break
      }
      case 'carrierExposed': {
        const s = this.structs.get(e.id); s?.setExposed(true, fx)
        this.overlay.callout(`${s?.side === 'A' ? 'Blue' : 'Red'} carrier exposed`, s?.side, true)
        break
      }
      case 'surge':
        this.surge = true; this.overlay.callout('Surge', undefined, true); fx.flash = Math.max(fx.flash, 0.12); this.callbacks.onSurge?.(true); break
      case 'end': {
        this.endT = 0; this.endShown = false; this.endWinner = e.winner
        this.setInterest(e.winner === 'A' ? wx(100) : wx(0), 0, 6)
        if (e.winner !== 'draw') {
          const loser = this.structs.get(`${e.winner === 'A' ? 'B' : 'A'}-carrier`)
          if (loser && loser.hullPct <= 1) { loser.beginDestroy(); this.slowT = 3.0; this.startBeat('carrier', loser.pos, dirOf(loser.side), 8) }
        }
        break
      }
    }
  }

  /** damage numbers grow with camera distance so they still read in the overview */
  private numScale(p: THREE.Vector3): number { return clamp(this.camera.position.distanceTo(p) / 110, 1, 1.35) }

  private impact(tgt: UnitView | DeployView | undefined, pos: THREE.Vector3, amount: number, crit: boolean, src: THREE.Vector3 | null, weapon: 'melee' | 'ranged'): void {
    const fx = this.fx
    fx.smallBurst(pos, crit ? 2 : 1.5, crit ? 1.2 : 0.8, crit ? 0.3 : 0.35, crit ? 1.7 : 1.1)
    if (weapon === 'melee') fx.sparks(pos, 10, 1.8, 1.1, 0.5, 11, 0.45, 0.16)
    if (tgt instanceof UnitView) {
      tgt.flashV = 1
      if (tgt.shieldPct > 0.5 && src) tgt.shieldRipple(src)
      this.overlay.number(tgt.top, crit ? `${amount}!` : String(amount), crit ? 'crit' : 'dmg', this.numScale(tgt.top), tgt.id)
    } else if (tgt) this.overlay.number(tgt.top, String(amount), crit ? 'crit' : 'dmg', this.numScale(tgt.top), tgt.id)
    if (crit) { fx.shake = Math.max(fx.shake, 0.35); fx.chroma = Math.max(fx.chroma, 0.55); fx.glow(pos, 4.5, 1.6, 1.2, 0.5, 0.16, 0.9) }
  }

  private doHit(srcId: string, tgtId: string, amount: number, crit: boolean, weapon: 'melee' | 'ranged'): void {
    const fx = this.fx
    const su = this.shooter(srcId), tu = this.shooter(tgtId)
    if (!tu) return
    this.lastHitBy.set(tgtId, srcId)
    const tp = tu.chest.clone()
    const sp = su ? su.chest.clone() : tp.clone().add(new THREE.Vector3(-dirOf(tu.side) * 14, 0, 0))
    if (su instanceof UnitView) su.kickAttack(weapon); else su?.kickAttack()
    const c: RGB = su ? this.col(su) : [1, 1, 1]
    if (weapon === 'melee') {
      const fw = v2.copy(tp).sub(sp).setY(0).normalize()
      const sc = tp.clone().addScaledVector(fw, -1.2); sc.y = tp.y + 0.3
      fx.slash(sc, fw.x, fw.z, 3.0, c[0], c[1], c[2], 0.6 * (R.next() < 0.5 ? 1 : -1))
      fx.after(0.07, () => this.impact(tu, tp, amount, crit, sp, 'melee'))
      return
    }
    const mz = su ? su.muzzleWorld(v3).clone() : sp
    fx.glow(mz, 2.8, c[0] * 1.3, c[1] * 1.3, c[2] * 1.3, 0.1, 0.9)
    fx.sparks(mz, 3, c[0], c[1], c[2], 6, 0.2, 0.12)
    const dist = mz.distanceTo(tp)
    const style = !su ? 'bolt' : su.cls === 'marksman' ? (su.faction === 'concord' ? 'beam' : su.faction === 'dominion' ? 'tracer' : 'missile') : 'bolt'
    if (style === 'beam') {
      fx.beam(mz, tp, c[0], c[1], c[2], 0.28, 0.16)
      fx.after(0.03, () => this.impact(tu, tp, amount, crit, sp, 'ranged'))
    } else if (style === 'tracer') {
      let last = 0
      for (let i = 0; i < 3; i++) {
        const to = tp.clone(); to.x += R.sym(0.8); to.y += R.sym(0.8); to.z += R.sym(0.6)
        const d = 0.06 * i
        const dur = fx.tracer(mz, to, 1.0, 0.8, 0.35, 170, 3.5, 0.16)
        last = Math.max(last, dur + d)
        fx.after(d, () => fx.glow(mz, 1.6, 1.4, 1.0, 0.4, 0.06))
        fx.after(dur + d, () => fx.smallBurst(to, 1.5, 0.9, 0.35, 0.8))
      }
      fx.after(last, () => this.impact(tu, tp, amount, crit, sp, 'ranged'))
    } else if (style === 'missile') {
      const dur = clamp(dist / 48, 0.22, 0.6)
      for (let i = 0; i < 3; i++) {
        const to = tp.clone(); to.x += R.sym(0.7); to.z += R.sym(0.7)
        const s0 = mz.clone(); s0.y += R.range(-0.4, 0.6); s0.z += R.sym(0.6)
        fx.after(i * 0.08, () => fx.missile(s0, to, dur, R.range(2, 5), true, () => {
          if (i === 0) this.impact(tu, to, amount, crit, sp, 'ranged'); else fx.smallBurst(to, 1.6, 0.8, 0.3, 1.0)
          fx.glow(to, 3, 1.2, 0.7, 0.25, 0.1)
        }))
      }
    } else {
      const dur = fx.tracer(mz, tp, c[0], c[1], c[2], 160, 3.2, 0.15)
      fx.after(dur, () => this.impact(tu, tp, amount, crit, sp, 'ranged'))
    }
  }

  private doStructureHit(srcId: string, tgtId: string, amount: number, crit: boolean, weapon: 'melee' | 'ranged', deflected: boolean): void {
    const fx = this.fx
    const s = this.structs.get(tgtId); if (!s) return
    const su = this.shooter(srcId)
    const from = su ? su.chest.clone() : null
    if (su instanceof UnitView) su.kickAttack(weapon); else su?.kickAttack()
    if (deflected && s.kind === 'bastion') {
      // GUARD-1: the Warden's cover turns the shot aside on the dome
      for (const g of this.units.values()) if (g.doctrine === 'warden' && g.side === s.side && g.guardCd <= 0.2) g.kickGuard()
      const p = s.domePoint(from, new THREE.Vector3()), n = s.domeN.clone()
      const cc: RGB = su ? this.col(su) : [1, 0.8, 0.4]
      const land = () => {
        s.domeHit(n); s.flash = Math.max(s.flash, 0.15)
        fx.ricochet(p, n.x, n.y, n.z, 0.5, 0.95, 1.0); fx.ring(v4.set(p.x, 0.3, p.z), 0x7fe6ff, 1, 5, 0.35, 0.5)
        this.overlay.number(new THREE.Vector3(p.x, p.y + 2.5, p.z), String(amount), 'block', this.numScale(p))
      }
      if (su) {
        const mz = su.muzzleWorld(v3).clone()
        fx.glow(mz, 2.4, cc[0], cc[1], cc[2], 0.1)
        const dur = fx.tracer(mz, p, cc[0], cc[1], cc[2], 150, 3, 0.18); fx.after(dur, land)
      } else land()
      return
    }
    const d = dirOf(s.side)
    const p = new THREE.Vector3(s.kind === 'bastion' ? s.pos.x - d * 3.5 : s.pos.x + d * 17.4, 4 + R.next() * 3, s.kind === 'bastion' ? (from ? clamp(from.z, s.pos.z - 4.5, s.pos.z + 4.5) : s.pos.z) : clamp(from ? from.z : 0, -36, 36))
    const c: RGB = su ? this.col(su) : [1, 0.8, 0.4]
    const fire = () => {
      s.hit(fx, amount, from); fx.smallBurst(p, 1.7, 0.85, 0.3, 1.6)
      this.overlay.number(new THREE.Vector3(p.x, p.y + 2.5, p.z), String(amount), crit ? 'crit' : 'dmg', this.numScale(p), tgtId)
      if (crit) fx.shake = Math.max(fx.shake, 0.25)
      if (s.kind === 'carrier' && !s.exposed) fx.ring(new THREE.Vector3(p.x, p.y, p.z), GLOW_COLORS[s.side === 'A' ? 'concord' : 'dominion'], 1, 6, 0.4, 0.5)
    }
    if (weapon === 'melee') {
      const sc = p.clone(); sc.x += d * -2.5 * -1
      fx.slash(sc, -d, 0, 3.4, c[0], c[1], c[2], 0.5)
      fx.after(0.07, fire)
    } else if (su) {
      const mz = su.muzzleWorld(v3).clone()
      fx.glow(mz, 2.4, c[0], c[1], c[2], 0.1)
      if (su.faction === 'league' && su.cls !== 'brawler') fx.missile(mz, p, clamp(mz.distanceTo(p) / 46, 0.25, 0.7), 4, true, fire)
      else { const dur = fx.tracer(mz, p, c[0], c[1], c[2], 150, 3, 0.18); fx.after(dur, fire) }
    } else fire()
  }

  private doAbility(e: AbilityEv): void {
    const { source: srcId, name, kind, point } = e
    const fx = this.fx
    const tus = (e.targets ?? []).map((id) => this.units.get(id)).filter((x): x is UnitView => !!x)
    const u = this.units.get(srcId); if (!u) return
    const c = this.col(u); const gc = u.glowColor()
    this.overlay.callout(name, u.side)
    const pt = point !== undefined ? new THREE.Vector3(wx(point), 1.4, laneZ(u.lane)) : new THREE.Vector3(u.pos.x + Math.cos(u.heading) * 38, 1.4, u.pos.z - Math.sin(u.heading) * 38)
    const allies: UnitView[] = [], enemies: UnitView[] = []
    for (const o of this.units.values()) {
      if (o.deadT >= 0 || o.lane !== u.lane) continue
      if (o.side === u.side && Math.abs(o.pos.x - u.pos.x) < 40) allies.push(o)
      else if (o.side !== u.side && Math.abs(o.pos.x - pt.x) < 22) enemies.push(o)
    }
    switch (kind) {
      case 'beam': {
        u.kickAttack('ranged'); u.recoil = 1.6
        const mz = u.muzzleWorld(v2).clone()
        fx.glow(mz, 5, c[0] * 1.5, c[1] * 1.5, c[2] * 1.5, 0.45, 0.9)
        fx.sparks(mz, 18, c[0], c[1], c[2], 6, 0.5, 0.14)
        const end = pt.clone(); end.y = 1.8
        fx.after(0.35, () => {
          const a = u.muzzleWorld(new THREE.Vector3()).clone()
          fx.beam(a, end, c[0], c[1], c[2], 0.6, 0.75)
          for (const oz of [-7, 7]) fx.streaks.add({ a0: a.clone(), b0: a.clone().lerp(end, 0.1), a1: a.clone().lerp(end, 0.9).setZ(a.z + (end.z - a.z) * 0.9 + oz * 0.4), b1: end.clone().setZ(end.z + oz), width: 0.35, life: 0.55, r: c[0], g: c[1], b: c[2], fadeEnds: true, alpha: 0.5 })
          fx.streaks.add({ a0: a.clone().setY(0.15), b0: end.clone().setY(0.15), width: 0.8, life: 0.9, r: 1.5, g: 0.6, b: 0.15, hold: 0.4, alpha: 0.5 })
          fx.glow(a, 7, c[0] * 1.5, c[1] * 1.5, c[2] * 1.5, 0.3, 0.9)
          fx.explosion(end, 1.8); fx.scorch(end, 4.5); fx.pulse(end, gc, 40, 0.5); fx.shake = Math.max(fx.shake, 0.5); fx.chroma = 0.6
          for (const e of enemies) { e.flashV = 1; fx.smallBurst(e.chest, c[0] * 1.5, c[1] * 1.5, c[2] * 1.5, 1.4) }
        })
        break
      }
      case 'blast': {
        u.kickAttack('ranged')
        const mz = u.muzzleWorld(v2).clone(); fx.glow(mz, 3.5, c[0], c[1], c[2], 0.2)
        fx.missile(mz, pt, 0.5, 8, true, () => {
          fx.explosion(pt, 3.0); fx.ring(new THREE.Vector3(pt.x, 0, pt.z), gc, 1, 27, 0.8, 0.9); fx.scorch(pt, 10); fx.debrisSpray(pt, 30, 1.2)
          fx.shake = Math.max(fx.shake, 0.7); fx.chroma = 0.8
          for (const e of enemies) { e.flashV = 1; fx.smallBurst(e.chest, 1.8, 0.9, 0.3, 1.4) }
        })
        break
      }
      case 'buff': for (const a of allies) this.aura(a, 0xffd25a); break
      case 'heal':
        for (const a of allies) this.aura(a, 0x6dffa6)
        for (let i = 0; i < 4; i++) fx.after(i * 0.12, () => fx.ring(new THREE.Vector3(u.pos.x, 0, u.pos.z), 0x6dffa6, 2, 11, 0.7, 0.7))
        break
      case 'shield':
        u.kickGuard(); u.setShieldBoost(); u.shieldRipple(v2.set(u.pos.x + 5, 0, u.pos.z)); u.shieldRipple(v2.set(u.pos.x - 5, 0, u.pos.z + 3))
        fx.ring(v2.set(u.pos.x, 0, u.pos.z), gc, 1.5, 9, 0.7, 0.9); fx.glow(u.chest, 9, c[0] * 0.8, c[1] * 0.8, c[2] * 0.8, 0.3, 0.7)
        fx.sparks(u.chest, 24, c[0], c[1], c[2], 9, 0.6, 0.14)
        break
      case 'dash': {
        const d = dirOf(u.side)
        u.lunge = 1
        const a = u.chest.clone(), b = a.clone(); b.x -= d * 14
        fx.streaks.add({ a0: a, b0: b, width: 1.4, life: 0.5, r: c[0] * 1.2, g: c[1] * 1.2, b: c[2] * 1.2, fadeEnds: true })
        fx.ring(v2.set(u.pos.x, 0, u.pos.z), gc, 1, 8, 0.45, 0.8)
        fx.sparks(a, 22, c[0], c[1], c[2], 14, 0.4, 0.15); fx.glow(a, 6, c[0], c[1], c[2], 0.2)
        break
      }
      case 'stun': {
        fx.ring(v2.set(pt.x, 0, pt.z), 0x9ab8ff, 1, 22, 0.7, 0.9)
        for (const e of enemies.slice(0, 3)) {
          const a = u.chest.clone(), b = e.chest.clone()
          for (let i = 0; i < 3; i++) fx.after(i * 0.07, () => fx.lightning(a, b, 0.7, 0.8, 1.6, 7, 1.1, 0.14))
          e.flashV = 0.8
          fx.after(0.18, () => fx.sparks(e.chest, 18, 0.8, 0.9, 1.6, 9, 0.5, 0.15))
        }
        if (!enemies.length) fx.lightning(u.chest.clone(), pt, 0.7, 0.8, 1.6, 9, 1.4, 0.14)
        fx.chroma = 0.5
        break
      }
      case 'drones':
        fx.spawnDrones(srcId, 3, gc, 7)
        fx.ring(v2.set(u.pos.x, 0, u.pos.z), gc, 1, 6, 0.5, 0.7)
        break
      case 'pierce': {
        // EFF-9: one line shot through everything in the lane
        u.kickAttack('ranged'); u.recoil = 1.5
        const mz = u.muzzleWorld(v2).clone()
        fx.glow(mz, 5, c[0] * 1.5, c[1] * 1.5, c[2] * 1.5, 0.35, 0.9); fx.sparks(mz, 16, c[0], c[1], c[2], 6, 0.5, 0.14)
        let far: UnitView | null = null
        for (const t of tus) if (!far || Math.abs(t.pos.x - u.pos.x) > Math.abs(far.pos.x - u.pos.x)) far = t
        const end = (far ? far.chest.clone() : pt.clone())
        const dir = end.clone().sub(mz).setY(0); if (dir.lengthSq() < 0.01) dir.set(dirOf(u.side), 0, 0)
        end.addScaledVector(dir.normalize(), 7)
        fx.after(0.3, () => {
          const a = u.muzzleWorld(new THREE.Vector3()).clone()
          fx.beam(a, end, c[0] * 1.4, c[1] * 1.4, c[2] * 1.4, 0.5, 0.8)
          fx.streaks.add({ a0: a.clone().setY(0.15), b0: end.clone().setY(0.15), width: 1.2, life: 0.9, r: 1.5, g: 0.6, b: 0.15, hold: 0.4, alpha: 0.45 })
          fx.glow(a, 7, c[0] * 1.5, c[1] * 1.5, c[2] * 1.5, 0.28, 0.9)
          fx.shake = Math.max(fx.shake, 0.45); fx.chroma = 0.55
          tus.forEach((t, i) => fx.after(0.05 + i * 0.07, () => {
            t.flashV = 1; fx.smallBurst(t.chest, c[0] * 1.6, c[1] * 1.6, c[2] * 1.6, 1.5); fx.sparks(t.chest, 16, c[0], c[1], c[2], 12, 0.5, 0.16)
            fx.ring(v4.set(t.pos.x, 0.3, t.pos.z), gc, 1, 9, 0.5, 0.9)
          }))
        })
        break
      }
      case 'cone': {
        // EFF-10: a fan of force sweeping out in front of the caster
        u.kickAttack('melee'); u.lunge = 1
        let reach = 26
        for (const t of tus) reach = Math.max(reach, Math.hypot(t.pos.x - u.pos.x, t.pos.z - u.pos.z) + 5)
        fx.fan(v2.set(u.pos.x, 0, u.pos.z), u.heading, reach, gc, 0.95)
        fx.glow(u.chest, 8, c[0], c[1], c[2], 0.3); fx.sparks(u.chest, 24, c[0], c[1], c[2], 13, 0.5, 0.16)
        fx.shake = Math.max(fx.shake, 0.4)
        for (const t of tus) fx.after(clamp(Math.hypot(t.pos.x - u.pos.x, t.pos.z - u.pos.z) / reach, 0, 1) * 0.3, () => {
          t.flashV = 1; fx.smallBurst(t.chest, c[0] * 1.5, c[1] * 1.5, c[2] * 1.5, 1.4); fx.sparks(t.chest, 14, c[0], c[1], c[2], 11, 0.5, 0.16)
        })
        break
      }
      case 'taunt': {
        // LOCK-6: every named enemy is pulled onto this machine
        const tc = 0xff7a3a
        fx.ring(v2.set(u.pos.x, 0.3, u.pos.z), tc, 2, 20, 0.8, 0.9); fx.after(0.15, () => fx.ring(v2.set(u.pos.x, 0.3, u.pos.z), tc, 2, 14, 0.7, 0.8))
        fx.glow(u.chest, 10, 1.6, 0.6, 0.2, 0.35, 0.8)
        for (const t of tus) {
          fx.ring(v4.set(t.pos.x, 0.3, t.pos.z), tc, 5, 2, 0.5, 0.8)
          for (let i = 0; i < 3; i++) fx.after(i * 0.08, () => fx.streaks.add({ a0: t.chest.clone(), b0: u.chest.clone(), a1: t.chest.clone(), b1: u.chest.clone().lerp(t.chest, 0.2), width: 0.5, life: 0.5, r: 1.7, g: 0.55, b: 0.15, fadeEnds: true }))
          t.flashV = 0.6
        }
        this.links.push({ kind: 'taunt', src: srcId, tgts: e.targets ?? [], t: e.seconds ?? 4, acc: 0 })
        break
      }
      case 'mark': {
        // LOCK-7: a targeting beam, then the reticle (drawn by the target while `marked`)
        const mz = u.muzzleWorld(v2).clone()
        for (const t of tus) {
          fx.beam(mz, t.top.clone(), 1.6, 0.35, 0.22, 0.12, 0.35)
          fx.ring(v4.set(t.pos.x, 0.3, t.pos.z), 0xff4a30, 10, 3, 0.6, 0.9); fx.glow(t.chest, 10, 1.6, 0.3, 0.2, 0.3, 0.9); t.flashV = 0.6
        }
        break
      }
      case 'leap': u.startLeap(fx, e.toLane ?? u.lane); break
      case 'deploy':
        fx.ring(v2.set(u.pos.x, 0.3, u.pos.z), gc, 1, 8, 0.6, 0.9); fx.glow(u.chest, 6, c[0], c[1], c[2], 0.25, 0.8); fx.sparks(u.chest, 14, c[0], c[1], c[2], 8, 0.4, 0.14)
        break
      case 'stealth':
        fx.ring(v2.set(u.pos.x, 0.3, u.pos.z), 0x7fe6ff, 6, 1.5, 0.6, 0.8); fx.glow(u.chest, 9, 0.4, 0.9, 1.3, 0.35, 0.8); fx.sparks(u.chest, 24, 0.5, 1.0, 1.4, 6, 0.8, 0.16)
        break
    }
  }

  private aura(a: UnitView, color: number): void {
    const fx = this.fx
    const c = new THREE.Color(color)
    for (let i = 0; i < 3; i++) fx.after(i * 0.14, () => fx.ring(new THREE.Vector3(a.pos.x, 0.3, a.pos.z), color, 3.4, 5.2, 0.7, 0.9, 9))
    const n = fx.n(26)
    for (let i = 0; i < n; i++) {
      const th = R.next() * 6.28
      fx.add.emit({ x: a.pos.x + Math.cos(th) * 3.6, y: a.pos.y - 0.5 + R.next() * 2, z: a.pos.z + Math.sin(th) * 3.6, vy: R.range(2.5, 6), life: R.range(0.7, 1.2), size0: 0.5, size1: 0.15, r0: c.r * 1.6, g0: c.g * 1.6, b0: c.b * 1.6, a0: 0.8 })
    }
    fx.glow(a.chest, 6, c.r, c.g, c.b, 0.4, 0.6)
  }

  // ---- kill-cam ---------------------------------------------------------------------
  /** a different death each time; flying raiders favour the spiral, heavy brawlers the slam */
  private pickDeath(u: UnitView): DeathStyle {
    const opts = DEATH_STYLES.filter((s) => s !== this.lastDeath)
    const w = opts.map((s) => (s === 'spiral' && u.cls === 'raider' ? 2 : s === 'slam' && u.cls === 'brawler' ? 1.6 : 1))
    let r = R.next() * w.reduce((a, b) => a + b, 0)
    for (let i = 0; i < opts.length; i++) { r -= w[i]!; if (r <= 0) return opts[i]! }
    return opts[opts.length - 1]!
  }
  /** where the killer is: a live machine's chest or a structure's gun */
  private shooterPoint(id: string, out: THREE.Vector3): THREE.Vector3 | null {
    const u = this.units.get(id)
    if (u) return u.deadT < 0 ? out.copy(u.chest) : null
    return this.structPos(id, out)
  }
  private startKillCam(u: UnitView, style: DeathStyle, by: string | undefined): void {
    if (this.endT >= 0 || this.beat?.kind === 'carrier') return
    // the game may turn an automatic close-up down (too soon after the last one, a ring is open, the player switched them off)
    if (this.closeUpGate?.('kill') === false) return
    // a Strike cut-in has its own finishing shot: the kill-cam picks up once it hands back
    if (this.cut.phase !== 'none') { this.pendingKill = { id: u.id, style, by }; return }
    // one kill-cam at a time: a machine downed while another dies waits, frozen and out of sight, for its own
    if (this.kill) { if (this.kill.id !== u.id && !this.killQueue.some((q) => q.id === u.id) && this.killQueue.length < 2) this.killQueue.push({ id: u.id, style, by }); return }
    this.killSlow = Math.max(this.killSlow, 1.3 + KILL_EASE)
    const hasShooter = !!by && !!this.shooterPoint(by, this.killFrom)
    let opts = KILL_ANGLES[style].filter((a) => a !== 'shooter' || hasShooter)
    if (opts.length > 1) opts = opts.filter((a) => a !== this.lastAngle)
    const angle = opts[Math.floor(R.next() * opts.length)]!
    this.lastAngle = angle
    // line of fire, fixed for the shot: killer to victim, or the victim's facing when they are locked in melee
    const dir = new THREE.Vector3().copy(u.chest).sub(this.killFrom).setY(0)
    const dist = dir.length()
    if (!hasShooter || dist < 4 * US) dir.set(-Math.cos(u.heading), 0, Math.sin(u.heading)); else dir.divideScalar(dist)
    this.kill = { t: 0, id: u.id, by: by ?? '', angle, side: R.next() < 0.5 ? -1 : 1, climaxAt: -1, hold: style === 'breach' ? 1.2 : 0.9, pull: 0, snapped: false, dir, dist: Math.max(4 * US, dist), melee: hasShooter && dist < 7 * US }
    this.setHold(true) // the match clock stops at once, not on the next drawn frame
  }
  /** the kill-cam framing for this angle and side: camera position into `p`, look-at into `tg`, returns the fov */
  private killShot(k: KillCam, F: THREE.Vector3, fwd: THREE.Vector3, p: THREE.Vector3, tg: THREE.Vector3): number {
    const lat = _kLat.set(-fwd.z, 0, fwd.x).multiplyScalar(k.side)
    const far = (1 + 0.8 * k.pull) * US // the camera backs off to take in the blast once the machine goes up
    let fov = 40
    if (k.angle === 'shooter') {
      if (k.by) this.shooterPoint(k.by, this.killFrom) // keeps the last known point if the killer is gone
      const d = k.dir, dist = k.dist
      // behind and above the killer's shoulder; further back at melee range so the killer is a silhouette, not a wall
      const back = (dist < 12 * US ? 8 : 6) * far
      p.copy(this.killFrom).addScaledVector(d, -back).addScaledVector(lat, 4.8 * US); p.y = this.killFrom.y + (3.2 + 2 * k.pull) * US
      tg.copy(F)
      fov = clamp((2 * Math.atan((9 * US) / dist) * 180) / Math.PI, 22, 42) * (1 - 0.08 * Math.min(1, k.t / 2)) + 10 * k.pull
    } else if (k.angle === 'front') {
      // off the line of fire, and far round to the side when the killer is locked in melee in front of it
      const fo = k.melee ? 3 : 7.5, lo = k.melee ? 7.5 : 5.5, hi = k.melee ? 3.5 : -0.4
      p.copy(F).addScaledVector(fwd, (fo - 0.2 * fo * Math.min(1, k.t / 2.5)) * far).addScaledVector(lat, lo * far); p.y = Math.max(1.4 * US, F.y + hi * US) + 3 * k.pull * US
      tg.copy(F); fov = 40 + 6 * k.pull
    } else if (k.angle === 'low') {
      p.copy(F).addScaledVector(lat, 12 * far).addScaledVector(fwd, (-1.5 + 0.8 * k.t) * US); p.y = (1.0 + 2 * k.pull) * US
      tg.copy(F); tg.y += 0.8 * US; fov = 38 + 6 * k.pull
    } else {
      const a0 = Math.atan2(fwd.z, fwd.x) + k.side * 0.8, a = a0 + k.side * 0.35 * k.t
      p.set(F.x + Math.cos(a) * 14 * far, F.y + 6 * far, F.z + Math.sin(a) * 14 * far)
      tg.copy(F); fov = 42
    }
    p.y = Math.max(0.8 * US, p.y)
    return fov
  }
  /** a structure stands on the line from the camera to the wreck (or the camera is inside one) */
  private shotBlocked(p: THREE.Vector3, tg: THREE.Vector3): boolean {
    for (const s of this.structs.values()) {
      if (!s.group.visible) continue
      const sph = _kBox.setFromObject(s.group).getBoundingSphere(_kSph)
      const r = sph.radius * 0.8
      // closest point of the segment to the structure's centre
      _kSeg.copy(tg).sub(p); const len2 = _kSeg.lengthSq()
      const u = len2 > 0 ? clamp(_kA.copy(sph.center).sub(p).dot(_kSeg) / len2, 0, 0.92) : 0
      if (_kA.copy(p).addScaledVector(_kSeg, u).distanceTo(sph.center) < r) return true
    }
    return false
  }
  private updateKill(dt: number): void {
    const pk = this.pendingKill
    if (pk && this.cut.phase === 'none') {
      this.pendingKill = null
      const pu = this.units.get(pk.id)
      if (pu?.death && !pu.death.done) this.startKillCam(pu, pk.style, pk.by)
    }
    // a Strike cut-in owns the camera: hand the kill over and pick it up again when the cut-in ends
    if (this.kill && this.cut.phase !== 'none') {
      const dk = this.kill, ds = this.units.get(dk.id)?.death
      if (ds && !ds.done) this.pendingKill = { id: dk.id, style: ds.style, by: dk.by || undefined }
      this.kill = null
    }
    const k = this.kill
    if (!k) { this.killW = Math.max(0, this.killW - dt * (this.cut.phase !== 'none' ? 8 : 2.2)); return }
    k.t += dt
    const u = this.units.get(k.id), seq = u?.death
    if (seq) seq.focus(this.killFocus)
    if (seq && seq.climaxT >= 0 && k.climaxAt < 0) k.climaxAt = k.t
    if (k.t >= (k.climaxAt >= 0 ? Math.min(KILL_CAP, k.climaxAt + k.hold) : KILL_CAP) || this.endT >= 0) { this.kill = null; this.nextKill(); return }
    this.killW = Math.min(1, this.killW + dt * 3)
    const F = this.killFocus, fwd = seq ? seq.fwd : v1.set(1, 0, 0)
    k.pull = damp(k.pull, seq?.hidden ? 1 : 0, 2.5, dt)
    const p = v3, tg = v4
    if (!k.snapped) {
      // the first framing whose view of the wreck is not blocked by a Bastion or Carrier: this angle, the other side, then the style's others
      const tries: [KillAngle, number][] = [[k.angle, k.side], [k.angle, -k.side]]
      for (const a of KILL_ANGLES[seq?.style ?? 'spiral']) if (a !== k.angle && (a !== 'shooter' || k.by)) tries.push([a, k.side], [a, -k.side])
      for (const [a, sd] of tries) { k.angle = a; k.side = sd; this.killShot(k, F, fwd, p, tg); if (!this.shotBlocked(p, tg)) break }
      if (this.shotBlocked(p, tg)) { k.angle = tries[0]![0]; k.side = tries[0]![1] }
    }
    const fov = this.killShot(k, F, fwd, p, tg)
    p.y = Math.max(0.8 * US, p.y)
    if (!k.snapped) { k.snapped = true; this.killPos.copy(p); this.killTarget.copy(tg); this.killFov = fov }
    else {
      this.killPos.x = damp(this.killPos.x, p.x, 5, dt); this.killPos.y = damp(this.killPos.y, p.y, 5, dt); this.killPos.z = damp(this.killPos.z, p.z, 5, dt)
      this.killTarget.x = damp(this.killTarget.x, tg.x, 8, dt); this.killTarget.y = damp(this.killTarget.y, tg.y, 8, dt); this.killTarget.z = damp(this.killTarget.z, tg.z, 8, dt)
      this.killFov = damp(this.killFov, fov, 5, dt)
    }
  }

  /** the next queued kill whose machine is still going down takes the camera; with none, the hold ends */
  private nextKill(): void {
    while (!this.kill && this.killQueue.length && this.endT < 0) {
      const q = this.killQueue.shift()!, u = this.units.get(q.id)
      if (u?.death && !u.death.done) this.startKillCam(u, q.style, q.by)
    }
    if (this.endT >= 0) this.killQueue.length = 0
  }
  /** tells the game whether a kill-cam holds the match clock; on release the hidden field comes back */
  private setHold(on: boolean): void {
    if (!on) {
      for (const o of this.killHidden) { o.root.visible = !(o instanceof UnitView && o.death?.hidden); if (o instanceof UnitView) o.blob.visible = o.root.visible }
      this.killHidden.clear()
    }
    if (on === this.holdOn) return
    this.holdOn = on
    this.callbacks.onKillCam?.(on)
  }
  /** the kill-cam's two subjects: the dying machine and its killer */
  private inKill(id: string): boolean { const k = this.kill; return !!k && (id === k.id || id === k.by) }

  // ---- strike cut-in -------------------------------------------------------------
  private startStrike(src: string, tgt: string, name: string, shape: StrikeShape, targets: string[], hold: number, operator = '', portrait = '', kind?: 'melee' | 'ranged', partner?: string): void {
    if (this.sig) { this.pendingStart = { type: 'strikeStart', t: 0, source: src, target: tgt, name, shape, targets, hold, operator, portrait, kind, ...(partner ? { partner, joint: true } : {}) }; return }
    if (this.cut.phase !== 'none') this.endCut(true)
    const u = this.units.get(src), tu = this.units.get(tgt)
    const H = this.reducedMotion ? Math.min(hold, 1.2) : hold
    const pu = partner ? this.units.get(partner) : undefined
    this.cut = { ...NO_CUT(), phase: 'windup', src, tgt, name: pu ? `Joint \u00b7 ${name}` : name, shape, targets, hold: H, operator, portrait, partner: pu ? partner! : '' }
    const c = this.cut
    this.callbacks.onCutIn?.(true)
    this.cutSub = u ? `${u.cls} sortie` : ''
    c.kind = kind ?? (u && (u.meleeKit || u.cls === 'brawler') ? 'melee' : 'ranged')
    c.sA = Math.max(0.7, H * 0.58)
    c.bA = u ? u.measureBounds() : DEFAULT_BOUNDS
    c.bB = tu ? tu.measureBounds() : DEFAULT_BOUNDS
    const tp = this.targetPoint(tgt, v2) ?? v2.set(0, 2, 0)
    const faceX = Math.sign(tp.x - (u ? u.pos.x : tp.x - 1)) || (u ? dirOf(u.side) : 1)
    c.zs = u ? (Math.sign(closeupSide(u.chassis) * dirOf(u.side)) || 1) : 1
    c.fs = faceX * (c.zs > 0 ? 1 : -1)
    c.size = 1
    if (u) { c.animDur = u.model.clipDuration?.(c.kind === 'melee' ? 'melee' : 'shoot') ?? 0.8 }
    if (pu) { this.fx.ring(v1.set(pu.pos.x, 0.3, pu.pos.z), pu.glowColor(), 2, 14, 0.6, 0.9); this.fx.glow(pu.chest, 9, 0.9, 1.2, 1.5, 0.3, 0.9) }
    if (tu) c.guardDur = tu.model.clipDuration?.('guard') ?? 0.5
  }
  /** the defender's brace result lands during the hold: the ring freezes with its verdict */
  private doBrace(timing: 'miss' | 'good' | 'perfect'): void {
    const c = this.cut; if (c.phase !== 'windup') return
    c.brace = this.ringAt(c.t, c.hold, 0.12)
    c.braceRes = timing === 'perfect' ? 'PERFECT' : timing === 'good' ? 'GOOD' : 'MISS'
    c.braceColor = timing === 'miss' ? '#ff6a5a' : timing === 'perfect' ? '#8ff2ff' : '#bfe9ff'
    const tu = this.units.get(c.tgt)
    if (tu && timing !== 'miss') tu.kickGuard()
    if (tu && timing !== 'miss') { tu.setShieldBoost(); tu.shieldRipple(v1.set(tu.pos.x - dirOf(tu.side) * 4, tu.pos.y + 2, tu.pos.z)) }
    this.fx.ring(v2.set(tu?.pos.x ?? 0, 0.3, tu?.pos.z ?? 0), 0x7fe6ff, 2, 11, 0.5, 0.9)
  }
  private ringAt(t: number, hold: number, lag = 0): number { return clamp((t - 0.35) / Math.max(0.5, hold - 0.7 + lag * 2), 0, 1) }
  private subjectsOn: UnitView[] = []
  /** the attacker and defender are drawn again at the end of the frame at normal exposure (render layer 1) */
  private setSubjects(a: string, b: string, on: boolean, p = ''): void {
    const want = on ? [a, b, p].filter(Boolean).map((id) => this.units.get(id)).filter((u): u is UnitView => !!u) : []
    if (on && want.length === this.subjectsOn.length && want.every((u, i) => u === this.subjectsOn[i])) return
    for (const u of this.subjectsOn) u.setSubject(false)
    this.subjectsOn = []
    for (const u of want) { u.setSubject(true); this.subjectsOn.push(u) }
  }
  private endCut(hard = false): void {
    this.setSubjects('', '', false)
    if (hard) { this.cut = NO_CUT(); this.rig.cutW = 0; this.dimK = 0; this.desatK = 0; this.worldScale = 1 }
    else { this.cut.phase = 'recover'; this.cut.t = 0 }
    this.callbacks.onCutIn?.(false)
  }

  private doStrike(srcId: string, tgtId: string, timing: 'miss' | 'good' | 'perfect', brace: 'none' | 'miss' | 'good' | 'perfect', amount: number, kill = false, partner?: string): void {
    const fx = this.fx
    const su = this.units.get(srcId); const tu = this.units.get(tgtId)
    if (tu) this.lastHitBy.set(tgtId, srcId)
    const target = (this.targetPoint(tgtId, new THREE.Vector3()) ?? new THREE.Vector3(0, 3, 0)).clone()
    if (this.cut.phase !== 'windup') {
      this.cut = { ...NO_CUT(), phase: 'windup', t: 0.3, src: srcId, tgt: tgtId }; this.callbacks.onCutIn?.(true)
      this.cut.bA = su ? su.measureBounds() : DEFAULT_BOUNDS; this.cut.bB = tu ? tu.measureBounds() : DEFAULT_BOUNDS
      this.cut.zs = su ? (Math.sign(closeupSide(su.chassis) * dirOf(su.side)) || 1) : 1
      this.cut.fs = (Math.sign(target.x - (su ? su.pos.x : target.x - 1)) || 1) * (this.cut.zs > 0 ? 1 : -1)
    }
    this.cut.size = amount < STRIKE_SIZE[0] ? 0 : amount < STRIKE_SIZE[1] ? 1 : 2
    if (partner && this.units.has(partner)) this.cut.partner = partner
    if (kill) this.cut.kill = true
    this.cut.phase = 'impact'; this.cut.t = 0; this.cut.amount = amount; this.cut.src = srcId; this.cut.tgt = tgtId
    const braced = brace === 'good' || brace === 'perfect'
    this.cut.badge = braced ? (brace === 'perfect' ? 'PERFECT BRACE' : 'BRACED') : timing === 'perfect' ? 'PERFECT' : timing === 'good' ? 'GOOD' : 'STRIKE'
    this.cut.badgeColor = braced ? '#7fe6ff' : timing === 'perfect' ? '#ffd21f' : '#ffffff'
    const pu = this.cut.partner ? this.units.get(this.cut.partner) : undefined
    if (pu) this.cut.badge = `JOINT ${this.cut.badge}`
    // a chassis with a signature attack plays it instead of the standard impact cut
    const sigDef = su ? this.signatureFor(srcId) : null
    if (sigDef && su) { this.beginSignature(sigDef, su, tu ?? null, target, timing, brace, amount, kill); return }
    this.worldScale = 0.004 // hit-stop; updateCut releases it
    const sizeK = [0.8, 1, 1.35][this.cut.size]! * (pu ? 1.2 : 1)
    const c: RGB = su ? this.col(su) : [1, 1, 1]
    const from = su ? su.muzzleWorld(new THREE.Vector3()).clone() : target.clone().add(new THREE.Vector3(-10, 0, 0))
    const strong = (braced ? 0.6 : timing === 'perfect' ? 1.4 : timing === 'good' ? 1.15 : 1) * sizeK
    const cls = su?.cls ?? 'marksman'
    if (su) su.kickAttack(this.cut.kind === 'melee' || su.meleeKit ? 'melee' : cls === 'brawler' ? 'melee' : this.cut.animOn ? this.cut.kind : 'ranged'); if (su) su.burstQ = 1.8
    if (cls === 'marksman') {
      fx.beam(from, target, c[0] * 1.3, c[1] * 1.3, c[2] * 1.3, 1.0 * strong, 0.85)
      fx.streaks.add({ a0: from.clone().setY(0.15), b0: target.clone().setY(0.15), width: 1.6, life: 1.0, r: 1.5, g: 0.6, b: 0.15, hold: 0.4, alpha: 0.5 })
      fx.glow(from, 10, c[0] * 1.5, c[1] * 1.5, c[2] * 1.5, 0.35, 0.9)
    } else {
      const fw = new THREE.Vector3().copy(target).sub(su ? su.pos : from).setY(0).normalize()
      const sc = target.clone().addScaledVector(fw, -1.0)
      fx.slash(sc, fw.x, fw.z, 5.2 * strong, c[0], c[1], c[2], 0.7, 0.4, 0.9)
      fx.after(0.08, () => fx.slash(sc, fw.x, fw.z, 5.0 * strong, c[0], c[1], c[2], -0.7, 0.4, 0.8))
      if (cls === 'raider') fx.streaks.add({ a0: (su?.chest ?? from).clone(), b0: target.clone(), width: 1.6, life: 0.4, r: c[0], g: c[1], b: c[2], fadeEnds: true })
    }
    if (pu) { // the second machine lands the same hit: its own muzzle flash and strike, a little behind the first
      const pf = pu.muzzleWorld(new THREE.Vector3()).clone(), pc = this.col(pu)
      pu.kickAttack(pu.meleeKit || pu.cls === 'brawler' ? 'melee' : 'ranged')
      if (pu.cls === 'marksman' || !(pu.meleeKit || pu.cls === 'brawler')) {
        fx.beam(pf, target, pc[0] * 1.3, pc[1] * 1.3, pc[2] * 1.3, 0.9 * strong, 0.8)
        fx.glow(pf, 9, pc[0] * 1.5, pc[1] * 1.5, pc[2] * 1.5, 0.3, 0.9)
      } else {
        const fw2 = new THREE.Vector3().copy(target).sub(pu.pos).setY(0).normalize()
        const sc2 = target.clone().addScaledVector(fw2, -1.0)
        fx.after(0.05, () => fx.slash(sc2, fw2.x, fw2.z, 5.0 * strong, pc[0], pc[1], pc[2], 0.5, 0.4, 0.9))
      }
      fx.ring(v2.set(target.x, 0.3, target.z), 0xffe9a8, 2, 34 * strong, 0.8, 0.9)
    }
    if (this.cut.shape !== 'single') {
      const others = this.cut.targets.map((id) => this.units.get(id)).filter((x): x is UnitView => !!x && x.id !== tgtId)
      const gcol = su ? su.glowColor() : 0xffffff
      if (this.cut.shape === 'line') {
        let far: UnitView | null = null
        for (const t of others) if (!far || Math.abs(t.pos.x - from.x) > Math.abs(far.pos.x - from.x)) far = t
        if (far) { const e2 = far.chest.clone(); e2.addScaledVector(e2.clone().sub(from).setY(0).normalize(), 8); fx.beam(from, e2, c[0] * 1.3, c[1] * 1.3, c[2] * 1.3, 0.9 * strong, 0.9) }
      } else if (this.cut.shape === 'cone') {
        const yaw = su ? su.heading : 0
        fx.fan(v2.set(su ? su.pos.x : from.x, 0, su ? su.pos.z : from.z), yaw, 42, gcol, 1.0)
      } else if (this.cut.shape === 'areaSelf') fx.ring(v2.set(su ? su.pos.x : from.x, 0.3, su ? su.pos.z : from.z), gcol, 2, 30, 0.9, 0.9)
      else fx.ring(v2.set(target.x, 0.3, target.z), gcol, 2, 30, 0.9, 0.9)
      for (const t of others) fx.after(0.1, () => { t.flashV = 1; fx.explosion(t.chest, 1.4); fx.debrisSpray(t.chest, 10, 0.7) })
    }
    {
      fx.explosion(target, 2.6 * strong); fx.ring(new THREE.Vector3(target.x, 0, target.z), 0xffd8a0, 1, 22 * strong, 0.7, 0.9); fx.scorch(target, 6); fx.debrisSpray(target, 30, 1.2)
      fx.shake = Math.max(fx.shake, (braced ? 0.6 : 1.3) * [0.7, 1, 1.4][this.cut.size]!); fx.flash = Math.max(fx.flash, (braced ? 0.03 : 0.07) * (0.8 + 0.2 * this.cut.size)); fx.chroma = 1
      // anime impact: a hard hit-stop, a speed-line ring burst and a short whiteout the grade can read as an impact frame
      this.freezeT = Math.max(this.freezeT, braced ? 0.06 : 0.14); fx.ring(new THREE.Vector3(target.x, target.y, target.z), 0xffffff, 1, 34 * strong, 0.35, 1)
      if (tu) {
        tu.holdNoFlash = false; tu.flashV = 0.4
        if (braced) { tu.setShieldBoost(); tu.shieldRipple(from); tu.shieldRipple(new THREE.Vector3(tu.pos.x, 0, tu.pos.z + 3)); fx.ring(new THREE.Vector3(tu.pos.x, 0, tu.pos.z), 0x7fe6ff, 1, 12, 0.5, 1); fx.glow(tu.chest, 11, 0.5, 1.0, 1.4, 0.3, 0.9) }
      } else this.structs.get(tgtId)?.hit(fx, amount, from)
      this.overlay.number(new THREE.Vector3(target.x, target.y + 3.5, target.z), String(amount), 'big', 0.8 + 0.25 * this.cut.size)
    }
  }

  // ---- signature attacks (src/scene/signature) -------------------------------------
  private beginSignature(def: SignatureDef, su: UnitView, tu: UnitView | null, hit: THREE.Vector3, timing: 'miss' | 'good' | 'perfect', brace: 'none' | 'miss' | 'good' | 'perfect', amount: number, kill: boolean): void {
    const c = this.cut
    c.phase = 'signature'; c.t = 0
    const home = su.pos.clone()
    const dir = new THREE.Vector3(hit.x - home.x, 0, hit.z - home.z)
    if (dir.lengthSq() < 1e-4) dir.set(dirOf(su.side), 0, 0)
    dir.normalize()
    // the camera keeps the flank the wind-up close-up was shot from
    const side = new THREE.Vector3(-dir.z, 0, dir.x)
    if (side.z * (c.zs || 1) < 0) side.negate()
    const braced = brace === 'good' || brace === 'perfect'
    const size: 0 | 1 | 2 = amount < STRIKE_SIZE[0] ? 0 : amount < STRIKE_SIZE[1] ? 1 : 2
    const power = (braced ? 0.6 : timing === 'perfect' ? 1.35 : timing === 'good' ? 1.12 : 1) * [0.85, 1, 1.25][size]!
    const fired = new Set<string>(), mem = new Map<string, THREE.Vector3>()
    const ctx: SigCtx = {
      t: 0, dt: 0, src: su, tgt: tu, hit: hit.clone(), home, dir, side, yaw: Math.atan2(-dir.z, dir.x), k: clamp(c.bA.h / 8, 1, 2.2), col: new THREE.Color(su.glowColor()), fx: this.fx,
      name: c.name, timing, braced, perfectBrace: brace === 'perfect', amount, kill, killShown: false, size, power,
      cam: { pos: this.rig.cutPos.clone(), target: this.rig.cutTarget.clone(), fov: this.rig.cutFov, roll: 0 },
      look: { world: 1, dim: 0.2, desat: 0, tint: null, letterbox: 1, lines: 0, invert: 0 },
      pose: { on: false, pos: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0 },
      push: new THREE.Vector3(),
      title: { text: '', sub: '', k: 0, a: 1, style: 'sky', color: '#ffffff' }, badge: { k: 0 },
      call: { text: '', k: 0, a: 0, reveal: 0, shout: 0, side: 'l', pos: 'bottom' },
      once: (key, at, fn) => { if (ctx.t >= at && !fired.has(key)) { fired.add(key); fn() } },
      v: (key) => { let x = mem.get(key); if (!x) { x = new THREE.Vector3(); mem.set(key, x) } return x },
      land: (from) => this.sigLand(from),
      play: (clip) => su.model.play?.(clip),
      playTarget: (clip) => tu?.model.play?.(clip),
      node: (name, out) => { const n = su.model.root.getObjectByName(name); return n ? n.getWorldPosition(out) : out.copy(su.chest) },
      sound: (cue) => this.callbacks.onSigSound?.(cue),
    }
    this.sig = { def, ctx, fired, mem, releaseAt: def.hitAt + 0.45, released: false }
    // JOINT-1: the partner lands its half of the hit with the film's own: a bolt from its muzzle to the same point
    const jp = c.partner ? this.units.get(c.partner) : undefined
    if (jp) {
      jp.kickAttack(jp.meleeKit || jp.cls === 'brawler' ? 'melee' : 'ranged')
      this.fx.after(def.hitAt, () => {
        const pf = jp.muzzleWorld(new THREE.Vector3()).clone(), pc = this.col(jp)
        this.fx.beam(pf, hit, pc[0] * 1.4, pc[1] * 1.4, pc[2] * 1.4, 1.0 * power, 0.9)
        this.fx.glow(pf, 10, pc[0] * 1.5, pc[1] * 1.5, pc[2] * 1.5, 0.3, 0.9)
        this.fx.ring(v2.set(hit.x, 0.3, hit.z), 0xffe9a8, 2, 30 * power, 0.8, 0.9)
      })
    }
    // whatever the film adds to the effect group from here on is hidden when it ends or is cut off (sigSweep)
    this.sigBase = new Set(this.fx.group.children)
    this.setSubjects('', '', false)
    this.charge.hide()
    this.callbacks.onSignature?.(true)
  }
  /** the signature's hit is seen: the payload every Strike shows, whatever the sequence draws around it */
  private sigLand(from: THREE.Vector3): void {
    const s = this.sig; if (!s) return
    const c = this.cut, ctx = s.ctx, fx = this.fx, tu = ctx.tgt
    if (tu) {
      tu.holdNoFlash = false; tu.flashV = 1
      if (ctx.braced) { tu.setShieldBoost(); tu.shieldRipple(from.clone()); fx.ring(v1.set(tu.pos.x, 0, tu.pos.z), 0x7fe6ff, 1, 12, 0.5, 1); fx.glow(tu.chest, 11, 0.5, 1.0, 1.4, 0.3, 0.9) }
    } else this.structs.get(c.tgt)?.hit(fx, ctx.amount, from)
    if (c.shape !== 'single') {
      for (const id of c.targets) {
        const t = this.units.get(id); if (!t || t.id === c.tgt) continue
        fx.after(0.1, () => { t.flashV = 1; fx.explosion(t.chest, 1.4); fx.debrisSpray(t.chest, 10, 0.7) })
      }
    }
    fx.scorch(v1.set(ctx.hit.x, 0, ctx.hit.z), 6)
    this.overlay.number(new THREE.Vector3(ctx.hit.x, ctx.hit.y + 3.5, ctx.hit.z), String(ctx.amount), 'big', 0.9 + 0.25 * ctx.size)
  }
  private runSignature(dt: number): void {
    const s = this.sig; if (!s) { this.endCut(); return }
    const ctx = s.ctx
    ctx.dt = dt; ctx.t += dt
    s.def.update(ctx)
    const L = ctx.look
    this.worldScale = L.world; this.dimK = L.dim; this.desatK = L.desat
    this.cut.w = 1; this.rig.cutW = 1
    this.rig.cutPos.copy(ctx.cam.pos); this.rig.cutTarget.copy(ctx.cam.target); this.rig.cutFov = ctx.cam.fov; this.cutRoll = ctx.cam.roll
    this.cutKey.position.copy(ctx.cam.pos); this.cutKey.position.y += 3
    this.cutRim.position.copy(ctx.src.root.position).addScaledVector(ctx.dir, -8).addScaledVector(ctx.side, -6); this.cutRim.position.y += 9
    if (!s.released && ctx.t >= s.releaseAt) this.sigRelease()
    if (ctx.t >= s.def.duration) this.sigFinish()
  }
  /** the held-back events go through now (the hit has been seen) */
  private sigRelease(): void {
    const s = this.sig; if (!s || s.released) return
    s.released = true
    // the hero frame: a hard hit-stop, a white shock ring and a roll jolt on the instant the Strike lands
    if (!this.reducedMotion) { const h = s.ctx.hit; this.freezeT = Math.max(this.freezeT, 0.11); this.fx.ring(v1.set(h.x, h.y, h.z), 0xffffff, 1, 38, 0.35, 1); this.fx.shake = Math.max(this.fx.shake, 0.7); this.fx.chroma = Math.max(this.fx.chroma, 0.9) }
    const ev = this.sigDeferred; this.sigDeferred = []
    this.play(ev)
  }
  /** objects a signature film added to the effect group (holograms, walls, studs) never outlive it */
  private sigBase: Set<THREE.Object3D> | null = null
  private sigSweep(): void {
    const s = this.sig
    if (s?.def.end) { try { s.def.end(s.ctx) } catch { /* a film's cleanup never takes the field down */ } }
    const base = this.sigBase; if (!base) return
    for (const o of this.fx.group.children) if (!base.has(o)) o.visible = false
    this.sigBase = null
  }
  /** the match shows the tap-to-skip hint and takes skips (the showcase and the film recorder leave it off) */
  sigSkip = false
  /** can the signature playing now be skipped? Only once its hit has been seen and the held-back events have gone through */
  sigSkippable(): boolean { const s = this.sig; return !!s && s.ctx.t >= s.releaseAt }
  /** tap-to-skip: jump from after the hit straight to the hand-back. Returns whether it skipped. */
  skipSignature(): boolean {
    if (!this.sigSkippable()) return false
    this.sigFinish()
    return true
  }
  private sigFinish(): void {
    const s = this.sig; if (!s) return
    this.sigRelease()
    const u = s.ctx.src
    u.root.rotation.order = 'XYZ'; u.root.rotation.set(0, u.heading, 0); u.root.position.copy(u.pos)
    u.model.setLocomotion?.(u.state === 'moving')
    this.sigSweep()
    // a film that showed the target's end itself: the machine is gone now, with no kill-cam on an empty spot
    const tk = s.ctx.killShown ? s.ctx.tgt : null
    if (tk && tk.deadT >= 0) { tk.gone = true; if (this.pendingKill?.id === tk.id) this.pendingKill = null; if (this.kill?.id === tk.id) this.kill = null; this.killQueue = this.killQueue.filter((q) => q.id !== tk.id) }
    this.sig = null; this.cutRoll = 0
    for (const id of this.sigKeep) this.vanished.add(id)
    this.sigKeep.clear()
    this.endCut()
    this.callbacks.onSignature?.(false)
    const ps = this.pendingStart; this.pendingStart = null
    if (ps) this.handle(ps)
  }
  /** the sequence moves the attacker by hand (and pushes the target) after the field has placed them */
  private applySigPose(): void {
    const ctx = this.sig!.ctx, u = ctx.src
    if (ctx.pose.on && u.deadT < 0) {
      const p = ctx.pose.pos
      u.root.position.copy(p); u.root.rotation.set(ctx.pose.roll, ctx.pose.yaw, ctx.pose.pitch, 'YZX')
      u.blob.position.set(p.x, 0.1, p.z); u.blob.visible = p.y - ctx.home.y < 8
      if (Math.abs(p.y - u.pos.y) > 0.8 || Math.abs(ctx.pose.pitch) > 0.05 || Math.abs(ctx.pose.roll) > 0.05) u.hideGroundRing()
    }
    const t = ctx.tgt
    if (t && t.deadT < 0 && ctx.push.lengthSq() > 0) {
      t.root.position.add(ctx.push); t.blob.position.x += ctx.push.x; t.blob.position.z += ctx.push.z
      if (Math.abs(ctx.push.y) > 0.8) t.hideGroundRing() // a target thrown into the air leaves its deck ring behind
    }
  }

  private updateCut(dt: number): void {
    const c = this.cut
    if (c.phase === 'none') { this.rig.cutW = damp(this.rig.cutW, 0, 8, dt); this.desatK = damp(this.desatK, 0, 10, dt); this.dimK = damp(this.dimK, 0, 8, dt); this.worldScale = damp(this.worldScale, 1, 8, dt); this.charge.hide(); return }
    c.t += dt
    if (c.phase === 'signature') { this.runSignature(dt); return }
    const su = this.units.get(c.src), tu = this.units.get(c.tgt)
    const tp = this.targetPoint(c.tgt, v2) ?? v2.set(0, 2.5, 0)
    const sb = this.overlay.safeBox
    const aspect = sb.w / sb.h
    const FOV = c.phase === 'impact' ? 22 : 28
    if (c.phase === 'windup') {
      // the hold (STRIKE-4): the whole match stands still and drains of colour while both rings close
      const k = smooth(c.t / 0.35)
      c.w = k; this.worldScale = lerp(1, 0.035, k); this.dimK = 0.3 * k; this.desatK = k
      this.setSubjects(c.src, c.tgt, true, c.partner)
      if (c.t > c.hold + 1.2) this.endCut()
    } else if (c.phase === 'impact') {
      this.setSubjects('', '', false)
      const hs = this.reducedMotion ? 0.04 : 0.075
      this.worldScale = c.t < hs ? 0.004 : c.t < 0.5 ? 0.22 : lerp(0.22, 0.6, smooth((c.t - 0.5) / 0.4))
      this.desatK = Math.max(0, 1 - c.t / 0.18)
      c.w = 1; this.dimK = 0.55
      if (c.kill && !c.killFx && c.t > 0.5) {
        c.killFx = true
        const kp = tu ? tu.chest : tp
        this.fx.explosion(kp, 4.2); this.fx.ring(v1.set(kp.x, 0.3, kp.z), 0xffb060, 2, 30, 0.8, 0.9); this.fx.debrisSpray(kp, 26, 1.2)
        this.fx.shake = Math.max(this.fx.shake, 0.9); this.fx.flash = Math.max(this.fx.flash, 0.12)
      }
      c.impactLen = c.kill ? 1.9 : 1.0
      if (c.t > c.impactLen) this.endCut()
    } else if (c.phase === 'recover') {
      const k = smooth(c.t / 0.55); c.w = 1 - k; this.desatK = 0
      this.worldScale = lerp(0.6, 1, k); this.dimK = 0.55 * (1 - k)
      if (c.t >= 0.55) { c.phase = 'none'; c.w = 0 }
    }
    this.rig.cutW = c.w
    if (c.phase === 'recover') { this.charge.hide(); return } // the camera holds its last shot while it blends back
    const fwdX = Math.sign(tp.x - (su ? su.pos.x : tp.x - 1)) || 1
    const pu = c.partner ? this.units.get(c.partner) : undefined
    let origin = su ? su.pos : v3.set(tp.x - fwdX * 10, 0, tp.z)
    let bA = c.bA
    if (pu && su) { // a joint Strike: frame the pair, the partner staged behind the attacker
      const gap = c.bA.w * 0.95
      origin = this.jointMid.set(su.pos.x - fwdX * gap * 0.5, su.pos.y, su.pos.z)
      bA = { ...c.bA, w: c.bA.w + gap + c.bA.w * 0.25 }
    }
    const FILL = 0.7
    let lay: CutLayout = { ...LAY0, strike: { ...LAY0.strike }, brace: { ...LAY0.brace }, plate: { ...LAY0.plate } }
    let stageName: CutAnchors['stage'] = 'attacker'
    let machineX = 0.5, fw = 0.3, fill = FILL
    const wt = c.phase === 'windup' ? c.t : 9
    // the timing window is one steady shot: no cut to the defender, no wipe, the rings never move, until the
    // inputs are in and the Strike resolves (a cut before the mark took the rings away just as the player aimed)
    const stage: 0 | 1 = c.phase === 'windup' ? 0 : 1
    if (c.phase === 'windup') {
      const kk = clamp(c.t / Math.max(0.5, c.hold), 0, 1)
      const fr = stage === 0 ? c.fs : -c.fs // the clear side (screen +1 right) is the side the machine in frame faces
      machineX = stage === 0 ? (c.fs > 0 ? 0.3 : 0.7) : (c.fs > 0 ? 0.7 : 0.3)
      if (stage === 0) {
        fw = composeSubject(this.rig.cutPos, this.rig.cutTarget, origin, bA, c.zs, fwdX, machineX, FILL, FOV, aspect, 24, 1 - 0.22 * smooth(clamp(c.t / Math.max(0.5, c.hold), 0, 1)))
        stageName = 'attacker'
      } else {
        const bc = tu ? tu.pos : tp
        const gb = tu ? c.bB : DEFAULT_BOUNDS
        fw = composeSubject(this.rig.cutPos, this.rig.cutTarget, v1.copy(bc).setY(tu ? tu.pos.y : 0), gb, c.zs, -fwdX, machineX, FILL, FOV, aspect, 24, 1 - 0.06 * clamp((c.t - c.sA) / Math.max(0.3, c.hold - c.sA), 0, 1))
        stageName = 'defender'
      }
      const nearX = fr > 0 ? 0.62 : 0.38, farX = fr > 0 ? 0.84 : 0.16
      lay = {
        machineX, lineX: machineX, bar: BAR, panelSide: machineX < 0.5 ? 'l' : 'r',
        strike: { x: stage === 0 ? nearX : farX, y: 0.7 }, brace: { x: stage === 0 ? farX : nearX, y: 0.7 },
        plate: { x: fr > 0 ? 0.54 : 0.07, y: 0.2 },
      }
      void kk
    } else {
      // impact: both machines in frame, the hit lands on the first frame; a kill turns to the defender
      stageName = 'impact'
      const sizeP = [1.0, 0.93, 0.86][c.size]!
      const ease = smooth(clamp(c.t / 0.8, 0, 1))
      const push = 1 - (1 - sizeP) * ease
      const turn = c.kill ? smooth(clamp((c.t - 0.5) / 0.35, 0, 1)) : 0
      if (turn > 0.001) {
        const bc = tu ? tu.pos : tp
        const f1 = composeSubject(v1, v2, bc, tu ? c.bB : DEFAULT_BOUNDS, c.zs, -fwdX, 0.5, 0.55, FOV, aspect, 18, 0.96)
        composeTwo(this.rig.cutPos, this.rig.cutTarget, origin, bA, bc, tu ? c.bB : DEFAULT_BOUNDS, c.zs, FOV, aspect, 10, push)
        this.rig.cutPos.lerp(v1, turn); this.rig.cutTarget.lerp(v2, turn); fw = f1
      } else {
        composeTwo(this.rig.cutPos, this.rig.cutTarget, origin, bA, tu ? tu.pos : tp, tu ? c.bB : DEFAULT_BOUNDS, c.zs, FOV, aspect, 10, push)
        fw = 0.6
      }
      lay = { ...LAY0, machineX: 0.5, lineX: 0.5, bar: BAR, panelSide: 'l', plate: { x: 0.04, y: 0.13 } }
      fill = 0.62
    }
    // Strike camera: a punch-in held through the wind-up, a hard zoom on the hit frame that whips back out, a roll jolt
    const punch = c.phase === 'impact' ? Math.exp(-c.t * 7) : 0
    this.rig.cutFov = FOV * (1 - 0.2 * punch + (c.phase === 'impact' ? 0.06 * smooth(clamp((c.t - 0.12) / 0.25, 0, 1)) * Math.exp(-(c.t - 0.12) * 3) : 0))
    this.cutRoll = this.reducedMotion ? 0 : (c.phase === 'impact' ? 0.06 * punch * (c.fs || 1) : 0)
    c.stage = stage; c.lay = lay; c.machineFw = fw; c.machineX = machineX; c.fill = fill
    this.cutWasWindup = c.phase === 'windup'
    const chest = su ? su.chest : tp
    const lat = v4.set(0, 0, c.zs)
    this.cutKey.position.copy(this.rig.cutPos).addScaledVector(lat, 3); this.cutKey.position.y += 3
    this.cutRim.position.copy(chest).addScaledVector(v3.set(fwdX, 0, 0), -6).addScaledVector(lat, -5); this.cutRim.position.y += 4
    // stage side effects
    if (c.phase === 'windup') {
      if (su && !c.animOn) { c.animOn = true; su.model.play?.(c.kind === 'melee' ? 'melee' : 'shoot'); if (pu) pu.model.play?.(pu.meleeKit || pu.cls === 'brawler' ? 'melee' : 'shoot') }
      if (stage === 1 && tu && !c.guardOn) { c.guardOn = true; tu.kickGuard() }
      // charge, in real time: the muzzle gathers energy through the attacker stage, thrusters glow on both machines
      if (su) {
        const kcharge = stage === 0 ? smooth(clamp((c.t - 0.2) / Math.max(0.4, c.sA - 0.2), 0, 1)) : 1
        const col = this.chargeCol.setHex(su.glowColor())
        this.chargeNoz.length = 0
        for (const n of su.model.nozzles) this.chargeNoz.push(n.getWorldPosition(new THREE.Vector3()))
        if (pu) for (const n of pu.model.nozzles) this.chargeNoz.push(n.getWorldPosition(new THREE.Vector3()))
        if (tu && stage === 1) for (const n of tu.model.nozzles) this.chargeNoz.push(n.getWorldPosition(new THREE.Vector3()))
        this.charge.update(this.timeAbs, kcharge, su.model.muzzle.getWorldPosition(this.chargeMuz), col, this.chargeNoz, UNIT_SCALE / 3.3)
      }
    } else this.charge.hide()
  }
  private jointMid = new THREE.Vector3(); private jointAt = new THREE.Vector3()
  /** JOINT-1: during a joint Strike's cut-in the partner hovers beside the attacker, facing the same way (after the units' own update) */
  private stageJoint(): void {
    const c = this.cut
    if (!c.partner || (c.phase !== 'windup' && c.phase !== 'impact' && c.phase !== 'signature')) return
    const pu = this.units.get(c.partner), su = this.units.get(c.src), tu = this.units.get(c.tgt)
    if (!pu || !su || pu.deadT >= 0) return
    const tp = tu ? tu.pos : this.targetPoint(c.tgt, v2) ?? v2.set(su.pos.x + 10, 0, su.pos.z)
    const fwdX = Math.sign(tp.x - su.pos.x) || 1, gap = c.bA.w * 0.95
    this.jointAt.set(su.pos.x - fwdX * gap, su.pos.y + Math.sin(this.timeAbs * 2.1) * 0.15, su.pos.z)
    pu.root.position.copy(this.jointAt); pu.root.rotation.copy(su.root.rotation); pu.root.visible = true
    pu.blob.position.x = this.jointAt.x; pu.blob.position.z = this.jointAt.z; pu.blob.visible = true
  }
  private chargeCol = new THREE.Color(); private chargeMuz = new THREE.Vector3(); private chargeNoz: THREE.Vector3[] = []
  /** wind-up poses: the world is nearly stopped, so the two machines are stepped by hand through the first part of their clips */
  private cutAnim(dt: number): void {
    const c = this.cut
    if (c.phase === 'windup' || c.phase === 'impact' || c.phase === 'signature') {
      // the cut is a close-up on one machine at a time: bystanders (and the other combatant, during its partner's shot) are out of frame
      for (const u of this.units.values()) {
        const show = c.phase !== 'windup' ? u.id === c.src || u.id === c.tgt : c.stage === 0 ? u.id === c.src : u.id === c.tgt
        if (!show && u.deadT < 0) { u.root.visible = false; u.blob.visible = false }
      }
    }
    if (c.phase !== 'windup') return
    const su = this.units.get(c.src), tu = this.units.get(c.tgt)
    if (su && c.animOn && c.stage === 0) {
      const lim = c.animDur * 0.5
      if (c.animT < lim) { const feed = Math.min(lim - c.animT, (lim / Math.max(0.3, c.sA * 0.9)) * dt); c.animT += feed; su.model.update?.(feed); su.model.finish?.() }
    }
    if (tu && c.guardOn) {
      const lim = c.guardDur * 0.85
      if (c.guardT < lim) { const feed = Math.min(lim - c.guardT, (lim / Math.max(0.3, (c.hold - c.sA) * 0.6)) * dt); c.guardT += feed; tu.model.update?.(feed); tu.model.finish?.() }
    }
  }
  private cutWasWindup = false

  // ---- main update --------------------------------------------------------------
  private applyLook(): void {
    const l = LOOKS[this.envName]
    this.hemi.color.setHex(l.hemiSky); this.hemi.groundColor.setHex(l.hemiGround)
    this.key.color.setHex(l.keyColor); this.key.position.set(...l.keyPos)
    this.rim.color.setHex(l.rimColor); this.rim.position.set(...l.rimPos)
    ;(this.scene.fog as THREE.FogExp2).color.setHex(l.fogColor)
  }

  update(dtReal: number): void {
    const dt = Math.min(dtReal, 0.1)
    this.timeAbs += dt
    this.alpha = Math.min(1, this.alpha + dt / 0.1)
    for (const id of this.vanished) {
      const u = this.units.get(id)
      if (!u || u.deadT >= 0) continue
      if (this.sig && (id === this.cut.src || id === this.cut.tgt)) { this.sigKeep.add(id); continue } // its death is shown after the hit
      u.detach(); u.dispose(); this.units.delete(id)
    }
    this.vanished.clear()
    this.updateCut(dt)
    let ws = this.worldScale
    // kill slow motion (held, then eased back) and the brief hit-stop on the big blows
    if (this.killSlow > 0) { this.killSlow -= dt; ws = Math.min(ws, this.killSlow > KILL_EASE ? KILL_SLOW : lerp(1, KILL_SLOW, this.killSlow / KILL_EASE)) }
    if (this.freezeT > 0) { this.freezeT -= dt; ws = Math.min(ws, 0.03) }
    if (this.slowT > 0) { this.slowT -= dt; ws = Math.min(ws, this.slowT > 0.8 ? 0.35 : 0.35 + 0.65 * (1 - this.slowT / 0.8)) }
    const fdt = dt * ws
    this.time += fdt
    const L = LOOKS[this.envName]
    const f = this.fCur, p = this.fPrev
    if (f && p) {
      const prevById = new Map<string, SceneSortie>()
      for (const s of p.sorties) prevById.set(s.id, s)
      for (const s of f.sorties) {
        const u = this.units.get(s.id); if (!u || u.deadT >= 0) continue
        const ps = prevById.get(s.id)
        u.applyFrame(s, ps ? lerp(ps.x, s.x, this.alpha) : s.x)
      }
    }
    // a kill-cam holds the field: everything but the dying machine and its killer stops and leaves the frame
    const hold = this.kill !== null
    if (!hold) {
      const alive: UnitView[] = []
      for (const u of this.units.values()) if (u.deadT < 0 && u.state !== 'relocating' && !u.flying) alive.push(u)
      steerLateral(alive, (u) => (u.targetId ? this.units.get(u.targetId) : undefined), this.bastionList, fdt)
    }
    for (const sd of ['A', 'B'] as const) { if (this.odLeft[sd] > 0) this.odLeft[sd] = Math.max(0, this.odLeft[sd] - fdt); this.odK[sd] = damp(this.odK[sd], Math.min(1, this.odLeft[sd]), 4, dt) }
    let fightN = 0; this.focusTmp.set(0, 0, 0)
    let l0 = 0, l1 = 0; this.lf0.set(0, 0, 0); this.lf1.set(0, 0, 0)
    for (const b of this.laneRaw) { b.x0 = Infinity; b.x1 = -Infinity; b.z0 = Infinity; b.z1 = -Infinity }
    for (const [id, u] of this.units) {
      if (hold && !this.inKill(id)) {
        // a machine already going down (and not waiting for its own kill-cam) finishes out of sight; the rest stand still
        const finishing = u.deadT >= 0 && !this.killQueue.some((q) => q.id === id)
        if (finishing) u.update(fdt, this.time, this.fx, null, this.camera)
        u.root.visible = false; u.blob.visible = false; this.killHidden.add(u)
        if (u.gone && u.deadT >= 0) { this.killHidden.delete(u); u.detach(); u.dispose(); this.units.delete(id); continue }
        if (u.deadT >= 0) continue
        // still counted for the field view the camera returns to
        this.focusTmp.x += u.pos.x; this.focusTmp.z += u.pos.z; fightN++
        if (u.lane === 0) { this.lf0.x += u.pos.x; l0++ } else { this.lf1.x += u.pos.x; l1++ }
        continue
      }
      // a queued kill's turn: its machine comes back into view (a dying machine's update never shows it again)
      if (this.killHidden.delete(u)) { u.root.visible = !u.death?.hidden; u.blob.visible = u.root.visible }
      const tpos = u.targetId ? this.targetPoint(u.targetId, v3) : null
      u.boost = this.odK[u.side]
      u.update(fdt, this.time, this.fx, tpos, this.camera)
      const cue = u.death?.cue
      if (cue) {
        if (cue.freeze > 0) { this.freezeT = Math.max(this.freezeT, cue.freeze); cue.freeze = 0 }
        if (cue.big) { cue.big = false; if (this.kill?.id === id) this.killSlow = Math.max(this.killSlow, 0.35 + KILL_EASE) }
      }
      if (u.gone && u.deadT >= 0) { this.killHidden.delete(u); u.detach(); u.dispose(); this.units.delete(id); continue }
      if (u.deadT >= 0) continue
      const w = u.state === 'attacking' || u.state === 'strikeWindup' ? 3 : 1
      this.focusTmp.x += u.pos.x * w; this.focusTmp.z += u.pos.z * w; fightN += w
      if (u.lane === 0) { this.lf0.x += u.pos.x; l0++ } else { this.lf1.x += u.pos.x; l1++ }
      if (!u.flying) { const b = this.laneRaw[u.lane === 0 ? 0 : 1]; b.x0 = Math.min(b.x0, u.pos.x); b.x1 = Math.max(b.x1, u.pos.x); b.z0 = Math.min(b.z0, u.pos.z); b.z1 = Math.max(b.z1, u.pos.z) }
    }
    this.cutAnim(dt)
    this.stageJoint()
    this.updateLockLines(hold)
    if (this.sig) this.applySigPose()
    for (const [id, d] of this.deploys) {
      if (hold && !this.inKill(id)) { d.root.visible = false; this.killHidden.add(d); continue }
      d.update(fdt, this.time, this.fx, this.nearestEnemy(d.side, d.lane, d.pos.x))
      if (d.hullPct <= 0 && !this.vanished.has(id)) { /* the frame removes it */ }
    }
    for (let i = this.links.length - 1; i >= 0 && !hold; i--) {
      const l = this.links[i]!
      l.t -= fdt; l.acc -= fdt
      const src = this.units.get(l.src)
      if (l.t <= 0 || !src || src.deadT >= 0) { this.links.splice(i, 1); continue }
      if (l.acc <= 0) {
        l.acc = 0.12
        for (const tid of l.tgts) {
          const t = this.units.get(tid); if (!t || t.deadT >= 0) continue
          const a = v1.copy(t.top), b = v2.copy(src.chest); a.lerp(b, 0.0)
          this.fx.streaks.add({ a0: a, b0: v3.copy(a).lerp(b, 0.14), a1: v4.copy(a).lerp(b, 0.86), b1: b, width: 0.45, life: 0.2, r: 2.2, g: 0.6, b: 0.15, fadeEnds: true })
          this.fx.glow(t.top, 2.6, 1.8, 0.45, 0.12, 0.14, 0.8)
        }
      }
    }
    if (!hold) this.guardAcc -= fdt
    if (this.guardAcc <= 0) {
      this.guardAcc = 0.06
      for (const s of this.structs.values()) {
        if (!s.guarded || !s.guardBy || s.fallen || s.collapsing) continue
        const w = this.units.get(s.guardBy); if (!w || w.deadT >= 0) continue
        const a = v1.copy(w.chest), b = v2.set(s.pos.x, 6 * BASTION_SCALE, s.pos.z)
        const ph = (this.timeAbs * 0.9) % 1
        const col = new THREE.Color(w.glowColor())
        for (let k = 0; k < 3; k++) {
          const s0 = (ph + k / 3) % 1, s1 = Math.min(1, s0 + 0.14)
          this.fx.streaks.add({ a0: v3.copy(a).lerp(b, s0), b0: v4.copy(a).lerp(b, s1), width: 0.22, life: 0.09, r: col.r * 1.4, g: col.g * 1.4, b: col.b * 1.4, fadeEnds: true })
        }
      }
    }
    if (fightN > 0) { this.focusTmp.multiplyScalar(1 / fightN); this.focus.x = damp(this.focus.x, this.focusTmp.x, 2, dt); this.focus.z = damp(this.focus.z, this.focusTmp.z, 2, dt) }
    else { this.focus.x = damp(this.focus.x, 0, 1, dt); this.focus.z = damp(this.focus.z, 0, 1, dt) }
    if (this.interestT > 0) { this.interestT -= dt; const k = clamp(this.interestT / 1.2, 0, 1) * 0.9; this.focus.x = lerp(this.focus.x, this.interest.x, k); this.focus.z = lerp(this.focus.z, this.interest.z, k) }
    this.laneFocus[0].x = damp(this.laneFocus[0].x, l0 ? this.lf0.x / l0 : 0, 2, dt)
    this.laneFocus[1].x = damp(this.laneFocus[1].x, l1 ? this.lf1.x / l1 : 0, 2, dt)
    for (const lane of [0, 1] as const) { // the lane shots fit the box around each lane's machines, Bastion to Bastion when it is empty
      const raw = this.laneRaw[lane], box = this.rig.laneBox[lane], t = raw.x0 <= raw.x1 ? raw : emptyLaneBox(lane)
      box.x0 = damp(box.x0, t.x0, 1.6, dt); box.x1 = damp(box.x1, t.x1, 1.6, dt); box.z0 = damp(box.z0, t.z0, 1.6, dt); box.z1 = damp(box.z1, t.z1, 1.6, dt)
    }
    const aim = (s: StructureView, range: number) => this.aimFor(s, range)
    for (const [id, s] of this.structs) s.update(hold && !this.inKill(id) ? 0 : fdt, this.time, this.fx, aim)
    const env = this.envs[this.envName]
    env.update({ time: this.time, dt: fdt, billboards: this.fx.add, smoke: this.fx.smoke, streaks: this.fx.streaks, q: this.q, camera: this.camera, fogK: this.fogK })
    this.fx.update(fdt)
    if (this.placement.active) {
      const rl: { x: number; z: number; r: number; side: Side }[] = []
      for (const s of this.structs.values()) {
        if (s.fallen || s.destroyed) continue
        const rr = (s.fieldRange ?? (s.kind === 'bastion' ? 22 : 32)) * WORLD_PER_UNIT
        if (s.kind === 'bastion') rl.push({ x: s.pos.x, z: s.pos.z, r: rr, side: s.side })
        else for (const lane of [0, 1] as const) rl.push({ x: wx(s.side === 'A' ? 0 : 100), z: laneZ(lane), r: rr, side: s.side })
      }
      this.placement.setRanges(rl)
    }
    this.markers.update(fdt); this.placement.update(dt)
    let surgeP = 0
    if (this.surge) { surgeP = 0.5 + 0.5 * Math.sin(this.timeAbs * 4.5); this.surgeLight = damp(this.surgeLight, 1, 3, dt) } else this.surgeLight = damp(this.surgeLight, 0, 3, dt)
    const dim = 1 - 0.78 * this.dimK
    const fl = env.flash
    this.lightN.hemi = L.hemiI; this.lightN.key = L.keyI; this.lightN.rim = L.rimI; this.lightN.env = L.envI
    this.hemi.intensity = (L.hemiI + fl * 2.2 + surgeP * this.surgeLight * 0.25) * dim
    this.key.intensity = (L.keyI + fl * 2.5) * dim
    this.rim.intensity = (L.rimI + fl * 3 + surgeP * this.surgeLight * 1.2) * dim
    this.rim.color.setHex(L.rimColor).lerp(SURGE_RED, this.surgeLight * (0.4 + 0.4 * surgeP))
    const odA = this.odK.A, odB = this.odK.B
    if (odA + odB > 0.01) { this.rim.color.lerp(OD_A, odA * 0.55).lerp(OD_B, odB * 0.55); this.rim.intensity += (odA + odB) * 0.8 * dim }
    this.scene.environmentIntensity = (L.envI + fl * 0.6) * dim
    this.cutKey.intensity = 28 * this.dimK; this.cutRim.intensity = 42 * this.dimK
    const fog = this.scene.fog as THREE.FogExp2
    // fog was tuned for a camera about 130 units from what it looks at: thin it as the view pulls back
    const vd = this.rig.pos.distanceTo(this.rig.target)
    if (this.rig.preset === 'commander') { // the far end of the field must stay clear: scale by the distance to the enemy end, not to the view centre
      const fx = this.rig.cmd.side === 'A' ? FIELD_LEN / 2 : -FIELD_LEN / 2, p = this.rig.pos
      this.fogK = clamp(150 / Math.max(1, Math.hypot(p.x - fx, p.y, p.z)), 0.12, 1)
    } else this.fogK = clamp(130 / Math.max(1, vd), 0.12, 1)
    fog.density = L.fogDensity * this.fogK * (1 - this.dimK * 0.3)
    if (this.surgeLight > 0.01) fog.color.setRGB(((L.fogColor >> 16) & 255) / 255 + 0.06 * surgeP * this.surgeLight, ((L.fogColor >> 8) & 255) / 255, (L.fogColor & 255) / 255)
    else fog.color.setHex(L.fogColor)
    if (this.rig.preset === 'unit') {
      const fu = this.units.get(this.unitFocus)
      if (fu) { this.focus.set(fu.pos.x, 0, fu.pos.z); this.rig.unitDir = dirOf(fu.side) * this.unitFlip; this.rig.unitSide = this.unitSideOverride ?? closeupSide(fu.chassis) * dirOf(fu.side) }
      if (fu) for (const o of this.units.values()) if (o !== fu) { o.root.visible = false; o.blob.visible = false }
      this.cutKey.position.copy(this.camera.position).add(v3.set(0, 4, 0)); this.cutKey.intensity = 22
      this.cutRim.position.set(this.focus.x - this.rig.unitDir * 12, 12, this.focus.z - 12); this.cutRim.intensity = 26
    }
    this.updateFollow(); this.rig.desired(this.timeAbs, this.focus, this.laneFocus); this.rig.step(dt); this.camDt = dt
    this.updateBeat(dt)
    this.updateKill(dt)
    this.setHold(this.kill !== null)
    this.placeCamera()
    this.updateOverlay(dt)
    this.mini.update()
  }

  private placeCamera(): void {
    const w = this.rig.cutW
    const e = w * w * (3 - 2 * w)
    v1.lerpVectors(this.rig.pos, this.rig.cutPos, e)
    v2.lerpVectors(this.rig.target, this.rig.cutTarget, e)
    let fov = lerp(this.rig.fov, this.rig.cutFov, e)
    if (this.beatW > 0.001) {
      const bw = this.beatW * this.beatW * (3 - 2 * this.beatW)
      v1.lerp(this.beatPos, bw); v2.lerp(this.beatTarget, bw); fov = lerp(fov, this.beatFov, bw)
    }
    const kw = smooth(this.killW)
    if (kw > 0.001) { v1.lerp(this.killPos, kw); v2.lerp(this.killTarget, kw); fov = lerp(fov, this.killFov, kw) }
    const sh = this.fx.shake * this.fx.shake
    if (sh > 0.001 && !this.reducedMotion) { v1.x += R.sym(1) * sh * 1.1; v1.y += R.sym(1) * sh * 0.9; v1.z += R.sym(1) * sh * 1.1; v2.x += R.sym(1) * sh * 0.6; v2.y += R.sym(1) * sh * 0.6 }
    this.camera.position.copy(v1); this.camera.lookAt(v2)
    if (e > 0.001) this.camera.rotateZ((Math.sin(this.timeAbs * 0.9) * 0.015 + this.cutRoll) * e)
    if (kw > 0.001 && !this.reducedMotion) this.camera.rotateZ((this.kill?.side ?? 1) * 0.06 * kw) // a slight dutch angle on the kill
    const ins = this.insets, { w: cw, h: ch } = this.lastSize
    const has = cw > 0 && (ins.top || ins.right || ins.bottom || ins.left)
    if (has || this.camera.view?.enabled) {
      // compose the preset inside the inset rectangle: widen the vertical fov so that rectangle holds the preset's fov, and slide the picture
      const target = has ? 1 : 0
      this.insetK += (target - this.insetK) * (1 - Math.exp(-8 * this.camDt))
      if (Math.abs(target - this.insetK) < 0.002) this.insetK = target
      const k = this.insetK
      const iw = Math.max(2, cw - ins.left - ins.right), ih = Math.max(2, ch - ins.top - ins.bottom)
      const fk = 1 + (ch / ih - 1) * k
      this.camera.fov = (2 * Math.atan(Math.tan((fov * Math.PI) / 360) * fk) * 180) / Math.PI
      if (k > 0) this.camera.setViewOffset(cw, ch, k * (cw / 2 - (ins.left + iw / 2)), k * (ch / 2 - (ins.top + ih / 2)), cw, ch)
      else this.camera.clearViewOffset()
      this.camera.updateProjectionMatrix()
    } else if (Math.abs(this.camera.fov - fov) > 1e-3) { this.camera.fov = fov; this.camera.updateProjectionMatrix() }
  }

  private updateOverlay(dt: number): void {
    const ov = this.overlay
    const c = this.cut
    this.mini.setHidden(!(c.phase === 'none' && this.rig.cutW < 0.02 && this.beatW < 0.02 && this.killW < 0.02))
    ov.barsVisible = c.phase === 'none' && this.rig.cutW < 0.02 && this.killW < 0.02
    ov.beginBars()
    if (ov.barsVisible) {
      for (const u of this.units.values()) {
        if (u.deadT >= 0 || !u.root.visible) continue
        const d = u.pos.distanceTo(this.camera.position)
        ov.setBar(u.id, u.top, u.hullPct, u.shieldPct, u.gaugePct, u.side, this.camera, clamp(80 / d, 0.55, 1.1))
      }
      for (const s of this.structs.values()) {
        if (s.destroyed || s.fallen) continue
        const d = s.pos.distanceTo(this.camera.position)
        ov.setBar(s.id, s.top, s.hullPct, 0, 0, s.side, this.camera, clamp(120 / d, 0.7, 1.4))
      }
    }
    ov.endBars()
    ov.update(dt, this.camera)
    const wt = c.phase === 'windup' ? c.t : 9
    const sg = this.sig?.ctx
    ov.setCutin({
      active: c.phase !== 'none',
      letterbox: sg ? sg.look.letterbox : Math.max(smooth(this.rig.cutW), 0.7 * smooth(this.killW)),
      lines: sg ? sg.look.lines : this.reducedMotion ? 0 : c.phase === 'windup' ? smooth((wt - 0.15) / 0.4) * (0.5 + 0.25 * Math.sin(this.timeAbs * 40)) : c.phase === 'impact' ? 0.9 * (1 - smooth(c.t / 0.9)) : 0,
      name: c.name, sub: this.cutSub,
      nameK: sg ? 0 : c.phase === 'windup' ? smooth((wt - 0.1) / 0.3) : c.phase === 'impact' ? 1 - smooth(c.t / 0.2) : 0,
      ring: c.phase === 'windup' ? this.ringAt(wt, c.hold) : -1,
      braceRing: c.phase === 'windup' && wt > 0.3 ? (c.brace >= 0 ? c.brace : this.ringAt(wt, c.hold, 0.12)) : -1,
      braceResult: c.braceRes, braceColor: c.braceColor, hold: c.phase === 'windup' && wt > 0.35,
      wipe: c.phase === 'windup' && wt < 0.4 ? wt / 0.4 : -1,
      badge: c.badge, badgeColor: c.badgeColor,
      badgeK: sg ? sg.badge.k : c.phase === 'impact' ? smooth(c.t / 0.12) * (1 - smooth((c.t - 0.7) / 0.3)) : 0,
      lay: c.lay,
      operator: c.operator, portrait: c.portrait, opColor: this.units.get(c.src) ? `#${new THREE.Color(this.units.get(c.src)!.glowColor()).getHexString()}` : '#41d6ff',
      opK: c.phase === 'windup' && c.stage === 0 ? smooth((wt - 0.25) / 0.35) : 0,
      sig: sg ? { text: sg.title.text, sub: sg.title.sub, k: sg.title.k, a: sg.title.a, style: sg.title.style, color: sg.title.color } : null,
      comm: sg && sg.call.text ? { ...sg.call, color: sg.title.color, tag: sg.title.sub } : null,
      skip: this.sigSkip && this.sig ? Math.max(0, Math.min(1, (this.sig.ctx.t - this.sig.releaseAt) / 0.3)) : 0,
    })
    this.emitAnchors()
    ov.setGauges(this.fCur?.gauges ?? null, c.phase === 'none' && this.rig.cutW < 0.02)
    ov.setSurge(this.surge, this.timeAbs)
    if (this.endT >= 0) {
      this.endT += dt
      const big = this.structs.get('A-carrier')?.destroyed || this.structs.get('B-carrier')?.destroyed
      if (this.endT > (big ? 5.2 : 0.6) && !this.endShown) { this.endShown = true; ov.setEnd(this.endWinner === 'draw' ? 'DRAW' : `SIDE ${this.endWinner} WINS`) }
    }
  }

  private anchorsOn = false
  /** tell the client where the cut-in's elements are (for its own rings) whenever they move */
  private emitAnchors(): void {
    const cb = this.callbacks.onCutAnchors; if (!cb) return
    const c = this.cut
    if (c.phase === 'none' || c.phase === 'recover') { if (this.anchorsOn) { this.anchorsOn = false; cb(null) } return }
    const sb = this.overlay.safeBox, L = c.lay
    const rs = Math.max(96, Math.min(150, sb.h * 0.19)) / 2
    const px = (fx: number) => sb.x + fx * sb.w, py = (fy: number) => sb.y + fy * sb.h
    const mw = c.machineFw * sb.w, mh = c.fill * sb.h
    const a: CutAnchors = {
      stage: c.phase === 'impact' || c.phase === 'signature' ? 'impact' : c.stage === 0 ? 'attacker' : 'defender',
      safe: { ...sb },
      strike: { x: px(L.strike.x), y: py(L.strike.y), r: rs }, brace: { x: px(L.brace.x), y: py(L.brace.y), r: rs },
      plate: { x: px(L.plate.x), y: py(L.plate.y), w: sb.w * 0.4, h: sb.h * 0.2 },
      machine: { x: px(c.machineX) - mw / 2, y: sb.y + (sb.h - mh) / 2, w: mw, h: mh },
      holdLeft: Math.max(0, c.hold - c.t),
    }
    const sig = `${a.stage}|${Math.round(a.strike.x)}|${Math.round(a.strike.y)}|${Math.round(a.brace.x)}|${Math.round(sb.w)}|${Math.round(sb.h)}|${Math.round(a.machine.x)}`
    this.anchorsOn = true
    if (sig !== c.anchorSig) { c.anchorSig = sig; cb(a) }
  }

  /** draw one frame (no sim step) */
  render(): void {
    this.post.set({
      bloomThreshold: LOOKS[this.envName].bloomThreshold, bloomStrength: Math.min(0.5, LOOKS[this.envName].bloomStrength * (1 + this.dimK * 0.3 - this.desatK * 0.4)),
      chroma: this.fx.chroma, flash: this.fx.flash, time: this.timeAbs, cut: smooth(this.rig.cutW), sat: 1 - 0.9 * this.desatK, dark: this.desatK, subject: this.cut.phase === 'windup' && this.subjectsOn.length > 0,
      vig: 0.36 + this.surgeLight * 0.12,
      invert: this.sig?.ctx.look.invert ?? 0,
      tint: this.sig?.ctx.look.tint ? this.sig.ctx.look.tint : this.odK.A + this.odK.B > 0.02 && this.surgeLight < 0.02 ? [1 + 0.05 * (this.odK.B - this.odK.A), 1 + 0.02 * this.odK.A, 1 + 0.07 * this.odK.A - 0.03 * this.odK.B] : this.surgeLight > 0.02 ? [1 + 0.08 * this.surgeLight, 1 - 0.04 * this.surgeLight, 1 - 0.06 * this.surgeLight] : undefined,
    })
    this.renderer.info.autoReset = false; this.renderer.info.reset()
    this.post.render(0)
  }

  get info(): { programs: number; geometries: number; textures: number; calls: number; triangles: number } {
    const i = this.renderer.info
    return { programs: i.programs?.length ?? 0, geometries: i.memory.geometries, textures: i.memory.textures, calls: i.render.calls, triangles: i.render.triangles }
  }
  unitCount(): number { return this.units.size }
  /** visible renderable objects by owner (units, structures, environment, effects), for draw-call budgeting */
  drawStats(): Record<string, number> {
    const out: Record<string, number> = {}
    const count = (o: THREE.Object3D, key: string) => o.traverseVisible((x) => { const m = x as THREE.Mesh; if (m.isMesh || (x as THREE.Points).isPoints || (x as THREE.Line).isLine) out[key] = (out[key] ?? 0) + (Array.isArray(m.material) ? m.material.length : 1) })
    for (const u of this.units.values()) if (u.root.visible) count(u.root, 'units')
    for (const s of this.structs.values()) count(s.group, 'S-' + s.id)
    for (const c of this.scene.children) {
      if (c === this.envs[this.envName]?.group) count(c, 'env')
      else if (![...this.units.values()].some((u) => u.root === c || u.blob === c) && ![...this.structs.values()].some((s) => s.group === c)) count(c, 'other')
    }
    return out
  }

  /** screen-space numbers for tests: how tall machines are (fraction of the screen height), whether the key structures are in frame */
  measure(): { machinePct: { id: string; pct: number }[]; key: { minX: number; maxX: number; minY: number; maxY: number }; units?: { id: string; x: number; y: number; z: number; stealth: boolean; marked: boolean; flash: number }[] } {
    this.camera.updateMatrixWorld(); this.camera.updateProjectionMatrix()
    const out: { id: string; pct: number }[] = []
    const a = new THREE.Vector3(), b = new THREE.Vector3()
    for (const u of this.units.values()) {
      if (u.deadT >= 0) continue
      a.set(u.pos.x, u.pos.y, u.pos.z).project(this.camera); b.set(u.pos.x, u.pos.y + 4 * UNIT_SCALE, u.pos.z).project(this.camera)
      out.push({ id: u.id, pct: Math.abs(b.y - a.y) / 2 * 100 })
    }
    return { machinePct: out, key: keyExtent(this.camera), units: [...this.units.values()].map((u) => ({ id: u.id, x: +u.pos.x.toFixed(1), y: +u.pos.y.toFixed(1), z: +u.pos.z.toFixed(1), stealth: u.stealth, marked: u.marked, flash: +u.flashV.toFixed(2) })) } as ReturnType<SceneRuntime['measure']>
  }

  dispose(): void {
    this.overlay.dispose(); this.mini.dispose(); this.post.dispose()
    for (const u of this.units.values()) u.dispose()
    disposeTree(this.scene)
  }
}

function disposeTree(o: THREE.Object3D): void {
  o.traverse((n) => {
    const m = n as THREE.Mesh
    if (m.geometry) m.geometry.dispose()
    const mat = m.material as THREE.Material | THREE.Material[] | undefined
    if (mat) {
      for (const x of Array.isArray(mat) ? mat : [mat]) {
        for (const v of Object.values(x as unknown as Record<string, unknown>)) if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose()
        x.dispose()
      }
    }
  })
}
