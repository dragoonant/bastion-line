import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import type { Faction, RigClass } from '../types'
import { createRigModel } from './createRigModel'
import type { ModelProvider, RigModel } from './modelProvider'

/**
 * GLB provider for finished machines (art pipeline output). Usage, before the scene is shown:
 *   const p = await createGlbProvider({ 'kestrel': '/assets/models/kestrel.glb' })
 *   <Battlefield provider={p} />
 * Chassis without a GLB (or whose load failed) fall back to the procedural stand-in.
 * Conventions expected of a GLB: +X forward, +Y up, origin between the feet, about 4 units tall,
 * optional empty nodes named `muzzle`, `nozzle_*`. The decoder is set (meshopt) or optimised files
 * would silently fall back to the stand-in.
 */
export async function createGlbProvider(urls: Record<string, string>): Promise<ModelProvider> {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const loaded = new Map<string, THREE.Object3D>()
  await Promise.all(Object.entries(urls).map(async ([chassis, url]) => {
    try { loaded.set(chassis, (await loader.loadAsync(url)).scene) } catch { /* keep stand-in */ }
  }))
  return {
    has: (c) => loaded.has(c),
    create(chassis: string, faction: Faction, cls: RigClass): RigModel {
      const src = loaded.get(chassis)
      if (!src) return createRigModel(chassis, faction, cls)
      const root = new THREE.Group()
      const inst = src.clone(true)
      root.add(inst)
      const muzzle = inst.getObjectByName('muzzle') ?? new THREE.Object3D()
      if (!muzzle.parent) { muzzle.position.set(2, 2, 0); inst.add(muzzle) }
      const nozzles: THREE.Object3D[] = []
      inst.traverse((o) => { if (o.name.startsWith('nozzle')) nozzles.push(o) })
      if (!nozzles.length) { const n = new THREE.Object3D(); n.position.set(-1, 2, 0); inst.add(n); nozzles.push(n) }
      return {
        root, height: 4, muzzle, armR: new THREE.Group(), armL: new THREE.Group(), head: new THREE.Group(), nozzles,
        setFlash() { /* GLB flash handled by emissive override in a later pass */ }, setThrust() {}, setGlow() {}, dispose() {},
      }
    },
  }
}
