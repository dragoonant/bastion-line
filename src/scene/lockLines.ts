// Lock-on lines: a thin marching dashed ribbon from each machine to what it targets, in the side's colour. The player's own
// lines are brighter, the enemy's dimmer; both fade with length and are capped so a big fight never turns into a web.
// Camera-facing ribbons about two pixels wide (a GL line is one pixel and vanishes on a bright deck).
import * as THREE from 'three'

const SLOTS = 12, MAX_LINES = 24

export class LockLines {
  readonly mesh: THREE.Mesh
  private pos: Float32Array; private col: Float32Array
  private n = 0
  private side = new THREE.Vector3(); private dir = new THREE.Vector3(); private mid = new THREE.Vector3()
  constructor() {
    const g = new THREE.BufferGeometry()
    const verts = MAX_LINES * SLOTS * 4
    this.pos = new Float32Array(verts * 3); this.col = new Float32Array(verts * 3)
    const idx = new Uint16Array(MAX_LINES * SLOTS * 6)
    for (let i = 0; i < MAX_LINES * SLOTS; i++) { const v = i * 4, o = i * 6; idx.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], o) }
    const pa = new THREE.BufferAttribute(this.pos, 3), ca = new THREE.BufferAttribute(this.col, 3)
    pa.setUsage(THREE.DynamicDrawUsage); ca.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('position', pa); g.setAttribute('color', ca); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.setDrawRange(0, 0)
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide }))
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 20; this.mesh.visible = false
  }
  begin(): void { this.n = 0 }
  get full(): boolean { return this.n >= MAX_LINES }
  /** one line a -> b; `k` is its strength 0..1 (fading is darkening under additive blending); `cam` is the camera position */
  add(a: THREE.Vector3, b: THREE.Vector3, r: number, g: number, bl: number, k: number, time: number, cam: THREE.Vector3): void {
    if (this.n >= MAX_LINES || k <= 0.01) return
    this.dir.subVectors(b, a); this.mid.addVectors(a, b).multiplyScalar(0.5).sub(cam)
    this.side.crossVectors(this.dir, this.mid).normalize()
    const w = Math.min(1.2, Math.max(0.18, this.mid.length() * 0.0042)) * 0.5
    const base = this.n * SLOTS * 4, ph = (time * 0.9) % 1
    const sx = this.side.x * w, sy = this.side.y * w, sz = this.side.z * w
    for (let s = 0; s < SLOTS; s++) {
      // each slot draws a dash that marches from the machine to its target and dims toward the target end
      const t0 = (s + ph) / SLOTS, t1 = Math.min(1, (s + ph + 0.55) / SLOTS)
      const c0 = k * (1 - t0 * 0.55), c1 = k * (1 - t1 * 0.55)
      const v = (base + s * 4) * 3
      const ax = a.x + this.dir.x * t0, ay = a.y + this.dir.y * t0, az = a.z + this.dir.z * t0
      const bx = a.x + this.dir.x * t1, by = a.y + this.dir.y * t1, bz = a.z + this.dir.z * t1
      this.pos.set([ax - sx, ay - sy, az - sz, ax + sx, ay + sy, az + sz, bx - sx, by - sy, bz - sz, bx + sx, by + sy, bz + sz], v)
      this.col.set([r * c0, g * c0, bl * c0, r * c0, g * c0, bl * c0, r * c1, g * c1, bl * c1, r * c1, g * c1, bl * c1], v)
    }
    this.n++
  }
  end(): void {
    const g = this.mesh.geometry
    g.setDrawRange(0, this.n * SLOTS * 6)
    ;(g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true; (g.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true
    this.mesh.visible = this.n > 0
  }
  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose() }
}
