import { captureRest, enforceLimits } from './limits'
import { AnimeLayer } from './anime'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { Faction, RigClass } from '../types'
import { hashStr } from '../util'
import { createRigModel } from './createRigModel'
import type { ModelProvider, RigModel } from './modelProvider'
import { makeSplitter } from './splitPart'

/**
 * GLB provider for finished, animated machines (art pipeline output).
 *   const p = await createGlbProvider({ kestrel: '/models/kestrel.glb' }, { concordFallback: 'kestrel' })
 * Conventions: +X forward, +Y up, origin between the feet, helmet top at about 4.0, sockets named `muzzle`,
 * `nozzle_L`, `nozzle_R`, clips idle / walk / jump / fly / melee / shoot / hit / destroyed. Skinned meshes are cloned
 * with SkeletonUtils, one AnimationMixer per instance. Chassis with no GLB (or a failed load) use the box stand-in.
 * The meshopt decoder is set so optimised files do not silently fall back.
 */
export interface GlbOptions {
  /** use this loaded chassis for every unit of the faction whose own chassis has no GLB (demo stand-in) */
  factionFallback?: Partial<Record<Faction, string>>
}
interface Loaded { scene: THREE.Object3D; clips: THREE.AnimationClip[]; height: number }

/** reads public/models/manifest.json when present: { chassisName: { file, height, ... } } or { models: { ... } } */
const MANIFEST_HEIGHT = new Map<string, number>()
/** which flank of the machine its weapon is on: +1 = its right hand side, -1 = left (manifest `closeupSide`, else this table) */
const CLOSEUP_SIDE = new Map<string, number>()
/** the three legend machines read about 10% taller on the field */
const LEGEND_SCALE = new Map<string, number>([['kestrel-zero', 1.1], ['tarn-wall', 1.1], ['deepbore', 1.1]])
export const closeupSide = (chassis: string): number => CLOSEUP_SIDE.get(chassis) ?? 1
export async function loadManifest(base = '/models/'): Promise<Record<string, string>> {
  try {
    const r = await fetch(`${base}manifest.json`)
    if (!r.ok) return {}
    const j = await r.json() as Record<string, unknown>
    const m = (j.models ?? j.chassis ?? j) as Record<string, { file?: string } | string>
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(m)) {
      const f = typeof v === 'string' ? v : v && typeof v === 'object' ? v.file : undefined
      if (v && typeof v === 'object' && ((v as { closeupSide?: unknown }).closeupSide === 'left' || (v as { closeupSide?: unknown }).closeupSide === 'right')) CLOSEUP_SIDE.set(k.replace(/\.glb$/i, ''), (v as { closeupSide: string }).closeupSide === 'left' ? -1 : 1)
      if (v && typeof v === 'object' && typeof (v as { height?: number }).height === 'number') MANIFEST_HEIGHT.set(k.replace(/\.glb$/i, ''), (v as { height: number }).height)
      if (f && /\.glb$/i.test(f)) out[k.replace(/\.glb$/i, '')] = f.startsWith('/') || f.startsWith('http') ? f : `${base}${f}`
    }
    return out
  } catch { return {} }
}

export async function createGlbProvider(urls: Record<string, string>, opt: GlbOptions = {}): Promise<ModelProvider> {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const loaded = new Map<string, Loaded>()
  const pending = new Map<string, Promise<void>>()
  const listeners: ((chassis: string) => void)[] = []
  /** load one chassis (once); resolves when it is usable or has failed (the box model stays) */
  const load = (chassis: string): Promise<void> => {
    if (loaded.has(chassis)) return Promise.resolve()
    const url = urls[chassis]
    if (!url) return Promise.resolve()
    let p = pending.get(chassis)
    if (!p) {
      p = loader.loadAsync(url).then((g) => {
        const box = new THREE.Box3().setFromObject(g.scene)
        loaded.set(chassis, { scene: g.scene, clips: g.animations, height: MANIFEST_HEIGHT.get(chassis) ?? Math.max(0.5, box.max.y) })
        for (const l of listeners) l(chassis)
      }).catch(() => { /* keep the stand-in */ })
      pending.set(chassis, p)
    }
    return p
  }
  const pick = (chassis: string, faction: Faction): string | null =>
    loaded.has(chassis) ? chassis : (opt.factionFallback?.[faction] && loaded.has(opt.factionFallback[faction]!) ? opt.factionFallback[faction]! : null)
  return {
    has: (c) => loaded.has(c),
    ensure: async (list) => { await Promise.all(list.map(load)) },
    isLoading: (c) => !loaded.has(c) && pending.has(c),
    onLoaded: (cb) => { listeners.push(cb) },
    create(chassis: string, faction: Faction, cls: RigClass, seed?: string): RigModel {
      const key = pick(chassis, faction)
      const src = key ? loaded.get(key) : undefined
      if (!src) { void load(chassis); return createRigModel(chassis, faction, cls) }
      return buildGlbModel(src, chassis, faction, seed)
    },
  }
}

const findClip = (clips: THREE.AnimationClip[], name: string) => clips.find((c) => c.name.toLowerCase() === name) ?? clips.find((c) => c.name.toLowerCase().includes(name))

function buildGlbModel(src: Loaded, chassis: string, faction: Faction, seed?: string): RigModel {
  const root = new THREE.Group()
  const inst = SkeletonUtils.clone(src.scene)
  const scale = (4 / src.height) * (LEGEND_SCALE.get(chassis) ?? 1)
  inst.scale.setScalar(scale)
  root.add(inst)
  // own materials per instance (flash, tint) with a hue/lightness step per chassis name so a shared GLB still reads as different machines
  const h = hashStr(chassis)
  const hs = seed ? hashStr(seed) : 0
  const dh = ((h % 13) - 6) / 6 * 0.05 + (((hs % 7) - 3) / 3) * 0.012, dl = (((h >> 5) % 9) - 4) / 4 * 0.06 + (((hs >> 4) % 5) - 2) / 2 * 0.02
  const mats: THREE.MeshStandardMaterial[] = []
  inst.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    m.frustumCulled = false
    const own = (Array.isArray(m.material) ? m.material : [m.material]).map((x) => {
      const c = x.clone() as THREE.MeshStandardMaterial
      if (c.color && c.isMeshStandardMaterial && !(c.emissiveIntensity > 0 && c.emissive.getHex() !== 0)) {
        const o2 = { h: 0, s: 0, l: 0 }; c.color.getHSL(o2); c.color.setHSL((o2.h + dh + 1) % 1, o2.s, Math.min(0.92, Math.max(0.05, o2.l + dl)))
      }
      if (c.isMeshStandardMaterial) mats.push(c)
      return c
    })
    m.material = Array.isArray(m.material) ? own : own[0]!
  })
  const muzzle = inst.getObjectByName('muzzle') ?? new THREE.Object3D()
  if (!muzzle.parent) { muzzle.position.set(2, 2, 0); inst.add(muzzle) }
  const nozzles: THREE.Object3D[] = []
  inst.traverse((o) => { if (o.name.startsWith('nozzle')) nozzles.push(o) })
  if (!nozzles.length) { const n = new THREE.Object3D(); n.position.set(-1, 2, 0); inst.add(n); nozzles.push(n) }
  // exhaust comes from the particle emitters at the nozzle sockets (UnitView); no geometry cones, which read as haze at this scale

  // animation: base loop (idle / fly) plus one-shots that return to it
  const mixer = new THREE.AnimationMixer(inst)
  const splitter = makeSplitter(inst, root)
  const act = (name: string) => { const c = findClip(src.clips, name); return c ? mixer.clipAction(c) : null }
  const A = { idle: act('idle'), fly: act('fly') ?? act('walk'), jump: act('jump'), melee: act('melee'), shoot: act('shoot'), hit: act('hit'), guard: act('guard'), destroyed: act('destroyed') }
  // auger: the drill is one rigid node lying along the drill axis; spin it about its own length after the mixer has posed it
  const drill = inst.getObjectByName('drill')
  let spin = 0, spinV = 5, spinBoost = 0
  const spinQ = new THREE.Quaternion(), spinAxis = new THREE.Vector3(0, 1, 0)
  // the mixer's own pose: every node's local transform as it stood when the mixer last wrote it
  const poseNodes: THREE.Object3D[] = []
  inst.traverse((o) => { if (o !== inst && !(o as THREE.Mesh).isMesh) poseNodes.push(o) })
  const poseQ = poseNodes.map((o) => o.quaternion.clone()), poseP = poseNodes.map((o) => o.position.clone())
  let poseOk = false
  const capturePose = (): void => { for (let i = 0; i < poseNodes.length; i++) { poseQ[i]!.copy(poseNodes[i]!.quaternion); poseP[i]!.copy(poseNodes[i]!.position) } poseOk = true }
  const restorePose = (): void => { if (!poseOk) return; for (let i = 0; i < poseNodes.length; i++) { poseNodes[i]!.quaternion.copy(poseQ[i]!); poseNodes[i]!.position.copy(poseP[i]!) } }
  const rest = captureRest(inst)
  const anime = new AnimeLayer(root, inst)
  let cur: THREE.AnimationAction | null = null
  let base: THREE.AnimationAction | null = A.idle
  let moving = false, dead = false
  const fadeTo = (a: THREE.AnimationAction | null, t = 0.18) => {
    if (!a || a === cur) return
    a.reset().fadeIn(t).play()
    cur?.fadeOut(t)
    cur = a
  }
  for (const k of ['melee', 'shoot', 'hit', 'jump', 'guard', 'destroyed'] as const) { const a = A[k]; if (a) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true } }
  mixer.addEventListener('finished', () => { if (!dead) fadeTo(base, 0.15) })
  fadeTo(base, 0)
  mixer.update(Math.random() * 0.8)
  return {
    root, height: 4, muzzle, armR: new THREE.Group(), armL: new THREE.Group(), head: new THREE.Group(), nozzles,
    update(dt: number) {
      // A finished one-shot (clampWhenFinished) is paused, and a paused action no longer writes the bones. Anything layered on
      // top of the mixer's pose (the signature films' hand-posed legs, the drill spin) would then pile up frame after frame:
      // the legs of the Shield Bash run reached 150+ degrees of hip swing and knees of -300. So every frame starts from the
      // pose the mixer itself left, not from what the layers did to it.
      restorePose()
      mixer.update(dt)
      if (drill) { spinBoost = Math.max(0, spinBoost - dt); spinV = (cur === A.melee || cur === A.shoot ? 34 : moving ? 14 : 7) + spinBoost * 10; spin += spinV * dt; spinQ.setFromAxisAngle(spinAxis, spin); drill.quaternion.multiply(spinQ) }
      splitter.reapply()
      capturePose(); anime.update(dt)
    },
    get smear() { return anime.smear },
    setAnime(k: number) { anime.k = k; if (k <= 0) anime.clear() },
    setDash(on: boolean) { anime.dash = on },
    setHero(shape, w, h) { anime.setHero(shape, w, h) },
    heroOver(k) { anime.heroOver(k) },
    finish() { enforceLimits(inst, rest) },
    split: splitter.split,
    clipDuration(clip) { return A[clip]?.getClip().duration ?? 0.8 },
    setLocomotion(m: boolean) {
      if (m === moving) return
      moving = m; anime.moving = m; base = m ? (A.fly ?? A.idle) : A.idle
      // only change the loop when no one-shot is playing
      if (cur === A.idle || cur === A.fly || !cur) fadeTo(base, 0.25)
    },
    play(clip) {
      if (dead) return
      anime.trigger(clip === 'destroyed' ? 'down' : clip)
      if (clip === 'land' || clip === 'launch') return
      const a = A[clip]; if (!a) return
      if (clip === 'destroyed') dead = true
      if (drill && (clip === 'melee' || clip === 'shoot')) spinBoost = 0.9
      fadeTo(a, clip === 'hit' ? 0.05 : 0.08)
    },
    setFlash(v: number) { for (const m of mats) { const f = Math.min(v, 1) * 0.3; m.emissive.setRGB(f, f * 0.7, f * 0.45); m.emissiveIntensity = v > 0.01 ? 0.6 : (m.userData.baseEI ?? 0) } },
    setThrust(v: number, time: number) {
      void v
      void time
    },
    setGlow() {},
    dispose() { mixer.stopAllAction(); for (const m of mats) m.dispose(); },
  }
}
