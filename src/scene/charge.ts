import * as THREE from 'three'

function softTex(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 64
  const g = c.getContext('2d')!
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  return t
}

const N_SPARK = 28
const _d = new THREE.Vector3()

/**
 * Wind-up effects drawn in real time (the world is nearly stopped during a Strike hold, so the pooled
 * particle systems cannot carry them): a charging core at the weapon socket, sparks converging on it, thruster glow at the nozzles.
 * Additive points on render layers 0 and 1 (layer 1 is the full-exposure subject pass), fog off.
 */
export class ChargeFx {
  readonly group = new THREE.Group()
  private core: THREE.Points; private sparks: THREE.Points; private noz: THREE.Points
  private dirs: THREE.Vector3[] = []; private off: number[] = []
  private tex = softTex()
  constructor() {
    const mk = (n: number, size: number) => {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
      const m = new THREE.PointsMaterial({ map: this.tex, size, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, color: 0xffffff })
      const p = new THREE.Points(geo, m); p.frustumCulled = false; p.layers.enable(1); p.renderOrder = 40; p.visible = false
      this.group.add(p); return p
    }
    this.core = mk(1, 5); this.sparks = mk(N_SPARK, 0.9); this.noz = mk(4, 2.6)
    for (let i = 0; i < N_SPARK; i++) { this.dirs.push(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize()); this.off.push(Math.random()) }
  }
  hide(): void { this.core.visible = this.sparks.visible = this.noz.visible = false }
  /** k 0..1 charge; muzzle may be null (defender); nozzles are world positions */
  update(time: number, k: number, muzzle: THREE.Vector3 | null, color: THREE.Color, nozzles: THREE.Vector3[], scale: number): void {
    if (muzzle && k > 0.01) {
      this.core.visible = this.sparks.visible = true
      const cp = this.core.geometry.getAttribute('position') as THREE.BufferAttribute; cp.setXYZ(0, muzzle.x, muzzle.y, muzzle.z); cp.needsUpdate = true
      const m = this.core.material as THREE.PointsMaterial
      m.size = (2 + 12 * k * (0.85 + 0.15 * Math.sin(time * 38))) * scale; m.color.copy(color).multiplyScalar(0.8 + 0.8 * k); m.opacity = 0.35 + 0.65 * k
      const sp = this.sparks.geometry.getAttribute('position') as THREE.BufferAttribute
      const sm = this.sparks.material as THREE.PointsMaterial; sm.size = 0.7 * scale; sm.color.copy(color).multiplyScalar(1.5); sm.opacity = Math.min(1, k * 2)
      for (let i = 0; i < N_SPARK; i++) {
        const f = (time * (1.1 + 0.9 * k) + this.off[i]!) % 1
        const r = (9 - 8 * f * f) * scale * (1.1 - 0.4 * k)
        _d.copy(this.dirs[i]!).multiplyScalar(r).add(muzzle); sp.setXYZ(i, _d.x, _d.y, _d.z)
      }
      sp.needsUpdate = true
    } else { this.core.visible = this.sparks.visible = false }
    const np = this.noz.geometry.getAttribute('position') as THREE.BufferAttribute
    const n = Math.min(4, nozzles.length)
    this.noz.visible = n > 0
    for (let i = 0; i < 4; i++) { const p = nozzles[Math.min(i, n - 1)]; if (p) np.setXYZ(i, p.x, p.y, p.z) }
    np.needsUpdate = true
    const nm = this.noz.material as THREE.PointsMaterial; nm.size = (2.2 + 1.6 * Math.sin(time * 31) * 0.3 + 1.4 * k) * scale; nm.color.copy(color).lerp(_white, 0.35).multiplyScalar(1.2); nm.opacity = 0.7
  }
}
const _white = new THREE.Color(1, 1, 1)
