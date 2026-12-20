import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import type { Faction } from '../types'

/**
 * Lazy loader for the six structure models in public/models/structures (three Bastions, three Carriers).
 * Conventions (manifest.json): world units, +X toward the field, +Y up, origin at the centre of the footprint on the ground,
 * placed at scale 1. `hull` holds the `piece_*` collapse chunks, `turret_i` are separate meshes with `muzzle_i[_k]` children,
 * `gear` is the hideable undercarriage, `thruster_*` / `nozzle_*` / `launch_start_*` / `launch_end_*` are socket empties.
 * Until a model is loaded the box stand-ins in structures.ts are shown; a failed load keeps them.
 */
export interface StructureEntry {
  file: string; damagedTexture: string; kind: 'bastion' | 'carrier'; faction: Faction
  pieces: { node: string; centre: number[]; size: number[] }[]
  turrets: { node: string; role: string; pivot: number[]; muzzles: string[]; restYawDeg: number; restPitchDeg: number }[]
  sockets: Record<string, number[]>
  size: { x: number; y: number; z: number }
  bounds: { min: number[]; max: number[] }
  gear?: { node: string }
  hullUnderside?: number
}
export interface StructureAsset { key: string; entry: StructureEntry; scene: THREE.Object3D; damaged: THREE.Texture | null }

const keyOf = (f: Faction, k: 'bastion' | 'carrier') => `${f}-${k}`

class StructureAssets {
  /** ?models=box switches the structure models off */
  enabled = true
  /** under the site's base path, so the files load on GitHub Pages (served from /bastion-line/) as well as locally */
  base = `${import.meta.env.BASE_URL}models/structures/`
  private manifest: Promise<Record<string, StructureEntry> | null> | null = null
  private loaded = new Map<string, StructureAsset>()
  private pending = new Map<string, Promise<void>>()
  private listeners: ((key: string) => void)[] = []
  private loader: GLTFLoader | null = null

  private getManifest(): Promise<Record<string, StructureEntry> | null> {
    if (!this.manifest) {
      this.manifest = fetch(`${this.base}manifest.json`).then((r) => (r.ok ? r.json() : null))
        .then((j) => (j && typeof j === 'object' ? ((j as { structures?: Record<string, StructureEntry> }).structures ?? null) : null))
        .catch(() => null)
    }
    return this.manifest
  }
  get(f: Faction, k: 'bastion' | 'carrier'): StructureAsset | null { return this.loaded.get(keyOf(f, k)) ?? null }
  isLoading(f: Faction, k: 'bastion' | 'carrier'): boolean { return this.pending.has(keyOf(f, k)) && !this.loaded.has(keyOf(f, k)) }
  onLoaded(cb: (key: string) => void): void { this.listeners.push(cb) }
  /** fire and forget; resolves when loaded or failed */
  request(f: Faction, k: 'bastion' | 'carrier'): Promise<void> {
    const key = keyOf(f, k)
    if (!this.enabled || this.loaded.has(key)) return Promise.resolve()
    let p = this.pending.get(key)
    if (!p) {
      p = this.getManifest().then(async (m) => {
        const e = m?.[key]
        if (!e) return
        if (!this.loader) { this.loader = new GLTFLoader(); this.loader.setMeshoptDecoder(MeshoptDecoder) }
        const [g, damaged] = await Promise.all([
          this.loader.loadAsync(this.base + e.file),
          new THREE.TextureLoader().loadAsync(this.base + e.damagedTexture).then((t) => { t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 4; return t }).catch(() => null),
        ])
        this.loaded.set(key, { key, entry: e, scene: g.scene, damaged })
        for (const l of this.listeners) l(key)
      }).catch(() => { /* the box stand-in stays */ })
      this.pending.set(key, p)
    }
    return p
  }
  /** preload both structures of each faction (the page awaits this before showing the scene) */
  async ensure(factions: Faction[]): Promise<void> {
    const set = [...new Set(factions)]
    await Promise.all(set.flatMap((f) => [this.request(f, 'bastion'), this.request(f, 'carrier')]))
  }
}
export const structureAssets = new StructureAssets()
