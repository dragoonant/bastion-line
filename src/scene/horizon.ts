import * as THREE from 'three'
import { canvasTex, Rng } from './util'

/**
 * Layered horizon silhouettes: open cylinders around the field, each carrying a canvas-drawn skyline.
 * Far layers are hazier (drawn lighter and closer to the horizon colour), near layers are darker and have lit windows,
 * which is what gives the backdrop depth. Fog is off on these meshes (the haze is baked in).
 */
export type LayerKind = 'ridge' | 'ruins' | 'dunes' | 'pylons' | 'towers' | 'wrecks'

export interface LayerOpts {
  kind: LayerKind
  radius: number
  height: number
  /** world y of the layer's bottom edge */
  y0: number
  seed: number
  /** silhouette colour at the top and at the base (base mixes toward the haze) */
  top: string
  base: string
  /** window / light colour (ruins and towers) */
  lit?: string
  litDensity?: number
  /** how tall the tallest feature is, as a fraction of the texture height */
  relief: number
  /** arc of the cylinder in radians, centred behind the field (-z) */
  arc?: number
  /** px width of the texture (height is width / 12) */
  res: number
  renderOrder: number
  /** alpha multiplier */
  opacity?: number
}

export function horizonLayer(o: LayerOpts): THREE.Mesh {
  const W = o.res, H = Math.round(o.res / 9)
  const rng = new Rng(o.seed)
  const tex = canvasTex(W, H, (g) => {
    g.clearRect(0, 0, W, H)
    const grad = g.createLinearGradient(0, H * (1 - o.relief), 0, H)
    grad.addColorStop(0, o.top); grad.addColorStop(1, o.base)
    g.fillStyle = grad
    const floorY = H - 1
    const ridge = (amp: number, rough: number, base: number) => {
      // sum of ridged sines: sharp peaks, long valleys
      const ph = [rng.next() * 6.28, rng.next() * 6.28, rng.next() * 6.28, rng.next() * 6.28, rng.next() * 6.28]
      g.beginPath(); g.moveTo(0, floorY)
      for (let x = 0; x <= W; x += 4) {
        const u = x / W
        let y = 0
        y += (1 - Math.abs(Math.sin(u * 9 + ph[0]!))) * 0.55
        y += (1 - Math.abs(Math.sin(u * 23 + ph[1]!))) * 0.28 * rough
        y += (1 - Math.abs(Math.sin(u * 61 + ph[2]!))) * 0.12 * rough
        y += Math.sin(u * 5 + ph[3]!) * 0.15 + Math.sin(u * 131 + ph[4]!) * 0.025 * rough
        g.lineTo(x, floorY - (base + y * amp) * H)
      }
      g.lineTo(W, floorY); g.closePath(); g.fill()
    }
    const windows = (x: number, y: number, w: number, h: number) => {
      if (!o.lit) return
      const dens = o.litDensity ?? 0.25
      const cw = Math.max(3, W / 520), ch = cw * 1.5
      g.fillStyle = o.lit
      for (let yy = y + ch; yy < y + h - ch; yy += ch * 2.2) for (let xx = x + cw; xx < x + w - cw; xx += cw * 2) {
        if (rng.next() < dens) { g.globalAlpha = 0.55 + rng.next() * 0.45; g.fillRect(xx, yy, cw, ch) }
      }
      g.globalAlpha = 1
      g.fillStyle = grad
    }
    if (o.kind === 'ridge' || o.kind === 'dunes') {
      ridge(o.relief * (o.kind === 'dunes' ? 0.55 : 1), o.kind === 'dunes' ? 0.25 : 1, o.kind === 'dunes' ? 0.12 : 0.1)
    } else if (o.kind === 'ruins' || o.kind === 'towers') {
      // a continuous low rubble base, then buildings with broken tops, spires, leaning masts and gaps
      ridge(0.16, 0.9, 0.04)
      let x = 0
      while (x < W) {
        const gap = rng.next() < 0.14
        const w = (o.kind === 'towers' ? 26 : 18) * (W / 3072) * (0.6 + rng.next() * 2.2)
        if (gap) { x += w * 0.7; continue }
        const tall = Math.pow(rng.next(), o.kind === 'towers' ? 1.4 : 2.1)
        const h = (0.1 + tall * o.relief * 0.9) * H
        const top = floorY - h
        g.beginPath(); g.moveTo(x, floorY)
        const style = rng.next()
        if (style < 0.28) { // broken diagonal top
          g.lineTo(x, top + h * 0.12); g.lineTo(x + w * 0.45, top - h * 0.03); g.lineTo(x + w, top + h * (0.1 + rng.next() * 0.25))
        } else if (style < 0.5) { // stepped
          g.lineTo(x, top + h * 0.2); g.lineTo(x + w * 0.35, top + h * 0.2); g.lineTo(x + w * 0.35, top); g.lineTo(x + w * 0.8, top); g.lineTo(x + w * 0.8, top + h * 0.12); g.lineTo(x + w, top + h * 0.12)
        } else if (style < 0.66) { // spire
          g.lineTo(x, top + h * 0.3); g.lineTo(x + w * 0.42, top + h * 0.3); g.lineTo(x + w * 0.5, top - h * 0.28); g.lineTo(x + w * 0.58, top + h * 0.3); g.lineTo(x + w, top + h * 0.3)
        } else if (style < 0.8) { // lean (collapsing)
          g.lineTo(x - w * 0.1, top + h * 0.15); g.lineTo(x + w * 0.55, top - h * 0.02); g.lineTo(x + w, top + h * 0.38)
        } else { g.lineTo(x, top); g.lineTo(x + w, top) }
        g.lineTo(x + w, floorY); g.closePath(); g.fill()
        windows(x, top + h * 0.15, w, h * 0.85)
        if (rng.next() < 0.25) { g.fillRect(x + w * (0.2 + rng.next() * 0.6), top - h * (0.12 + rng.next() * 0.25), Math.max(1.5, W / 1800), h * 0.35) } // mast
        x += w * (0.55 + rng.next() * 0.6)
      }
    } else if (o.kind === 'pylons') {
      ridge(0.08, 0.6, 0.03)
      for (let i = 0; i < 26; i++) {
        const x = rng.next() * W, w = 5 + rng.next() * 12, h = (0.25 + rng.next() * 0.7) * o.relief * H
        g.fillRect(x, floorY - h, w, h)
        g.fillRect(x - w * 0.7, floorY - h, w * 2.4, Math.max(3, w * 0.45))
        if (rng.next() < 0.5) { g.fillRect(x - w * 3, floorY - h * (0.6 + rng.next() * 0.3), w * 7, Math.max(2, w * 0.28)) }
      }
    } else {
      // wrecks: slabs and tilted hulls
      ridge(0.1, 0.5, 0.04)
      for (let i = 0; i < 18; i++) {
        const x = rng.next() * W, w = 20 + rng.next() * 70, h = (0.2 + rng.next() * 0.8) * o.relief * H
        g.beginPath(); g.moveTo(x, floorY); g.lineTo(x + w * 0.1, floorY - h); g.lineTo(x + w * 0.7, floorY - h * (0.5 + rng.next() * 0.5)); g.lineTo(x + w, floorY); g.closePath(); g.fill()
      }
    }
    // baked haze at the base so the layer melts into the ground
    const hz = g.createLinearGradient(0, H * 0.55, 0, H)
    hz.addColorStop(0, 'rgba(0,0,0,0)'); hz.addColorStop(1, o.base)
    g.globalCompositeOperation = 'source-atop'; g.fillStyle = hz; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over'
  })
  tex.wrapS = THREE.ClampToEdgeWrapping
  const arc = o.arc ?? 4.2
  const geo = new THREE.CylinderGeometry(o.radius, o.radius, o.height, 96, 1, true, Math.PI - arc / 2, arc)
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.BackSide, fog: false, opacity: o.opacity ?? 1 })
  const m = new THREE.Mesh(geo, mat)
  m.position.y = o.y0 + o.height / 2; m.renderOrder = o.renderOrder; m.frustumCulled = false
  return m
}

/** A soft additive glow disc (sun, sodium lamps, horizon bloom) placed on the sky sphere. */
export function glowDisc(dir: THREE.Vector3, dist: number, size: number, color: THREE.Color, renderOrder: number, aspect = 1): THREE.Mesh {
  const tex = canvasTex(256, 256, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2)
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.08, 'rgba(255,255,255,0.85)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.28)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gr; g.fillRect(0, 0, w, h)
  }, false)
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size * aspect, size), new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }))
  m.position.copy(dir).normalize().multiplyScalar(dist); m.lookAt(0, m.position.y, 0); m.renderOrder = renderOrder; m.frustumCulled = false
  return m
}
