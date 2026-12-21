import * as THREE from 'three'

/** A part cut off a skinned machine: a plain mesh in model space plus its joint and centre (model space). */
export interface SplitPart { mesh: THREE.Mesh; joint: THREE.Vector3; center: THREE.Vector3 }

/** per source geometry: the bone with the largest weight for every vertex */
const dominantCache = new WeakMap<THREE.BufferGeometry, Uint16Array>()
function dominantBones(g: THREE.BufferGeometry): Uint16Array | null {
  const hit = dominantCache.get(g); if (hit) return hit
  const si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight')
  if (!si || !sw) return null
  const out = new Uint16Array(si.count)
  for (let i = 0; i < si.count; i++) {
    let best = 0, bw = -1
    for (let k = 0; k < si.itemSize; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k) } }
    out[i] = best
  }
  dominantCache.set(g, out)
  return out
}

const _m = new THREE.Matrix4(), _rootInv = new THREE.Matrix4(), _toRoot = new THREE.Matrix4(), _nm = new THREE.Matrix3()
const _v = new THREE.Vector3(), _n = new THREE.Vector3()

/**
 * Cuts rigid parts off a GLB machine's skinned mesh (mechs are skinned rigidly: each plate follows one bone).
 * `split(bone)` takes every triangle whose vertices follow that bone or a bone below it (and that no earlier split
 * took), bakes them in the current pose into a plain mesh under `root`, and hides them on the skinned mesh by
 * collapsing the bone. Call `reapply()` after the animation mixer so a clip never brings a cut part back.
 */
export function makeSplitter(inst: THREE.Object3D, root: THREE.Group): { split(bone: string): SplitPart | null; reapply(): void } {
  let skinned: THREE.SkinnedMesh | null = null
  inst.traverse((o) => { if (!skinned && (o as THREE.SkinnedMesh).isSkinnedMesh) skinned = o as THREE.SkinnedMesh })
  const collapsed: THREE.Bone[] = []
  let taken: Uint8Array | null = null

  const reapply = (): void => { for (const b of collapsed) b.scale.setScalar(1e-4) }

  const split = (boneName: string): SplitPart | null => {
    const sm = skinned as THREE.SkinnedMesh | null
    if (!sm) return null
    const bones = sm.skeleton.bones
    const top = bones.find((b) => b.name === boneName)
    if (!top || collapsed.includes(top)) return null
    const geo = sm.geometry
    const dom = dominantBones(geo); if (!dom) return null
    const index = geo.getIndex()
    const triCount = (index ? index.count : geo.getAttribute('position').count) / 3
    taken ??= new Uint8Array(triCount)
    // bones in the subtree
    const inSet = new Uint8Array(bones.length)
    top.traverse((o) => { const i = bones.indexOf(o as THREE.Bone); if (i >= 0) inSet[i] = 1 })
    const vtx = (t: number, k: number) => (index ? index.getX(t * 3 + k) : t * 3 + k)
    const tris: number[] = []
    for (let t = 0; t < triCount; t++) {
      if (taken[t]) continue
      let c = 0
      for (let k = 0; k < 3; k++) if (inSet[dom[vtx(t, k)]!]) c++
      if (c >= 2) { tris.push(t); taken[t] = 1 }
    }
    if (!tris.length) return null
    // groups (multi-material): keep each triangle in its group
    const mats = sm.material
    const groups = Array.isArray(mats) && geo.groups.length ? geo.groups : null
    if (groups) {
      const gOf = (t: number) => { const s = t * 3; return groups.findIndex((g) => s >= g.start && s < g.start + g.count) }
      tris.sort((a, b) => gOf(a) - gOf(b))
    }
    // pose matrices: skinned (mesh space) -> model (root) space
    inst.updateWorldMatrix(true, true) // ancestors, the skinned mesh (its bind matrices) and every bone
    _rootInv.copy(root.matrixWorld).invert()
    _toRoot.multiplyMatrices(_rootInv, sm.matrixWorld)
    const pos = geo.getAttribute('position'), nor = geo.getAttribute('normal'), uv = geo.getAttribute('uv')
    const n = tris.length * 3
    const P = new Float32Array(n * 3), N = nor ? new Float32Array(n * 3) : null, U = uv ? new Float32Array(n * 2) : null
    const out = new THREE.BufferGeometry()
    let gi = -1, gStart = 0
    for (let j = 0; j < tris.length; j++) {
      const t = tris[j]!
      if (groups) {
        const s = t * 3, g = groups.findIndex((x) => s >= x.start && s < x.start + x.count)
        if (g !== gi) { if (gi >= 0) out.addGroup(gStart, j * 3 - gStart, groups[gi]!.materialIndex ?? 0); gi = g; gStart = j * 3 }
      }
      for (let k = 0; k < 3; k++) {
        const vi = vtx(t, k), o = j * 3 + k
        _v.fromBufferAttribute(pos, vi); sm.applyBoneTransform(vi, _v); _v.applyMatrix4(_toRoot)
        P[o * 3] = _v.x; P[o * 3 + 1] = _v.y; P[o * 3 + 2] = _v.z
        if (N && nor) {
          const b = dom[vi]!
          _m.multiplyMatrices(bones[b]!.matrixWorld, sm.skeleton.boneInverses[b]!).premultiply(sm.bindMatrixInverse).multiply(sm.bindMatrix).premultiply(_toRoot)
          _n.fromBufferAttribute(nor, vi).applyMatrix3(_nm.getNormalMatrix(_m)).normalize()
          N[o * 3] = _n.x; N[o * 3 + 1] = _n.y; N[o * 3 + 2] = _n.z
        }
        if (U && uv) { U[o * 2] = uv.getX(vi); U[o * 2 + 1] = uv.getY(vi) }
      }
    }
    if (groups && gi >= 0) out.addGroup(gStart, n - gStart, groups[gi]!.materialIndex ?? 0)
    out.setAttribute('position', new THREE.BufferAttribute(P, 3))
    if (N) out.setAttribute('normal', new THREE.BufferAttribute(N, 3)); else out.computeVertexNormals()
    if (U) out.setAttribute('uv', new THREE.BufferAttribute(U, 2))
    out.computeBoundingBox(); out.computeBoundingSphere()
    const mesh = new THREE.Mesh(out, mats)
    mesh.castShadow = sm.castShadow; mesh.receiveShadow = sm.receiveShadow
    mesh.userData.split = true
    root.add(mesh)
    collapsed.push(top); reapply()
    const joint = top.getWorldPosition(new THREE.Vector3()).applyMatrix4(_rootInv)
    const center = out.boundingBox!.getCenter(new THREE.Vector3())
    return { mesh, joint, center }
  }
  return { split, reapply }
}
