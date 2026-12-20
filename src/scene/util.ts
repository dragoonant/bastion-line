import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Lane, Side } from './types'

/** The 100-unit field maps to FIELD_LEN world units along X; lanes sit at +-LANE_Z. */
export const WORLD_PER_UNIT = 2.0
/** each lane is a broad field: LANE_W wide (about 2.5:1 against the 100-unit length), lane centres at +-LANE_Z, a slim divider between */
export const LANE_W = 60
export const DIVIDER_W = 6
export const LANE_Z = LANE_W / 2 + DIVIDER_W / 2
/** world length of the field (x from -FIELD_LEN/2 to +FIELD_LEN/2) */
export const FIELD_LEN = 100 * WORLD_PER_UNIT
/** carriers are scaled to span both lanes */
export const CARRIER_XS = 2.03, CARRIER_YS = 2.03, CARRIER_ZS = 3.43
export const CARRIER_HALF_X = 11.5 * CARRIER_XS
export const UNIT_SCALE = 2.6 // a machine is ~4 world units tall before this scale (about 9.2 after: >= 6% of screen height in the overview at 16:9 and 4:3)
/** every hand-tuned machine-relative size below was authored at 1.4: multiply by this */
export const US = UNIT_SCALE / 1.4
/** a Bastion is about a third of the lane width across */
export const BASTION_SCALE = 1.7
/** the structure models (public/models/structures, 1:1 art units) are drawn this much bigger (world scale) so they still dwarf the machines */
export const BASTION_K = 1.5
export const CARRIER_K = 1.45
/**
 * THE lane coordinate mapping. Everything along the lane (placement, markers, units, structures) goes through these.
 *   field x   0..100 along the lane, 0 = side A's Carrier line, 100 = side B's (what frames and the engine use)
 *   pos       0..1 from the OWNER's Carrier line (A: x = 100*pos, B: x = 100 - 100*pos)
 *   world x   (x - 50) * WORLD_PER_UNIT
 * Lengthwise proportions (field x): Carrier apron 0-10, Bastion zone 10-25 (Bastion centred at BASTION_X), open midfield 25-75,
 * then the mirror image. Structure positions come from the frame (`SceneStructure.x`) and default to BASTION_X.
 */
export const BASTION_X = 22 // the rules' field.bastionX; the frame's SceneStructure.x overrides it
export const wx = (x: number): number => (x - 50) * WORLD_PER_UNIT
export const posToX = (side: Side, pos: number): number => (side === 'A' ? pos * 100 : 100 - pos * 100)
export const xToPos = (side: Side, x: number): number => (side === 'A' ? x / 100 : 1 - x / 100)
/** lane half-width in world units; lat -1..1 spans +-LAT_REACH (the rails are kept clear) */
export const LANE_HALF_W = LANE_W / 2
export const LAT_REACH = LANE_HALF_W * 0.8
/** (side, lane, pos 0..1 from that side's Carrier line, lat -1..1) -> world x/z */
export const laneToWorld = (side: Side, lane: Lane | number, pos: number, lat = 0, out: { x: number; z: number } = { x: 0, z: 0 }): { x: number; z: number } => {
  out.x = wx(posToX(side, pos)); out.z = laneZ(lane) + lat * LAT_REACH; return out
}
/** world x/z -> the nearest lane, pos from `side`'s Carrier line (unclamped), lat -1..1 (unclamped); inside = within the lane rails */
export const worldToLane = (side: Side, x: number, z: number): { lane: Lane; pos: number; lat: number; inside: boolean } => {
  const lane: Lane = Math.abs(z - laneZ(0)) <= Math.abs(z - laneZ(1)) ? 0 : 1
  const dz = z - laneZ(lane)
  const pos = xToPos(side, x / WORLD_PER_UNIT + 50)
  return { lane, pos, lat: dz / LAT_REACH, inside: Math.abs(dz) <= LANE_HALF_W && pos >= 0 && pos <= 1 }
}
/** the Bastion's default field x for a side */
export const bastionX = (side: Side): number => (side === 'A' ? BASTION_X : 100 - BASTION_X)
export const laneZ = (l: Lane | number): number => (l === 0 ? -LANE_Z : LANE_Z)
export const dirOf = (s: Side): number => (s === 'A' ? 1 : -1)

export const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v))
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
export const smooth = (t: number): number => { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c) }
export const easeOut = (t: number): number => 1 - Math.pow(1 - clamp(t, 0, 1), 3)
export const damp = (cur: number, target: number, rate: number, dt: number): number =>
  lerp(cur, target, 1 - Math.exp(-rate * dt))

/** Small deterministic PRNG so the scene is reproducible for screenshots. */
export class Rng {
  private s: number
  constructor(seed = 12345) { this.s = seed >>> 0 || 1 }
  next(): number {
    let t = (this.s += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  range(a: number, b: number): number { return a + (b - a) * this.next() }
  sym(a: number): number { return (this.next() * 2 - 1) * a }
  reseed(seed: number): void { this.s = seed >>> 0 || 1 }
}
export const R = new Rng(777) // shared effect rng (seeded again on reset)

export function hashStr(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

export const tmpV = new THREE.Vector3()
export const tmpV2 = new THREE.Vector3()
export const tmpC = new THREE.Color()

export function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  draw(c.getContext('2d')!, w, h)
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

/**
 * Draw-call budget: merge the static meshes that are direct children of `group` into one mesh per material.
 * Meshes in `keep`, hidden meshes and meshes with children stay as they are (animated parts, breach plates, lamps).
 * Geometries are cloned, so the shared geometry caches are untouched; materials are shared, so palette changes still work.
 */
export function mergeStaticChildren(group: THREE.Object3D, keep: ReadonlySet<THREE.Object3D> = new Set()): number {
  const byMat = new Map<THREE.Material, THREE.Mesh[]>()
  for (const c of group.children) {
    const m = c as THREE.Mesh
    if (!m.isMesh || keep.has(m) || !m.visible || m.children.length || Array.isArray(m.material) || (m as unknown as THREE.InstancedMesh).isInstancedMesh) continue
    let a = byMat.get(m.material); if (!a) byMat.set(m.material, a = []); a.push(m)
  }
  let saved = 0
  for (const [mat, list] of byMat) {
    if (list.length < 2) continue
    const geos = list.map((m) => { m.updateMatrix(); const g = m.geometry.clone(); g.applyMatrix4(m.matrix); return g })
    const merged = mergeGeometries(geos, false)
    for (const g of geos) g.dispose()
    if (!merged) continue
    const out = new THREE.Mesh(merged, mat); out.renderOrder = list[0]!.renderOrder; out.frustumCulled = false
    for (const m of list) m.removeFromParent()
    group.add(out); saved += list.length - 1
  }
  return saved
}
