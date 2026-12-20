import * as THREE from 'three'
import type { SceneRuntime } from './runtime'
import { FIELD_LEN, LANE_W, LANE_Z, WORLD_PER_UNIT } from './util'

const W = 212, H = 108
const HALF_X = FIELD_LEN / 2 + 34, HALF_Z = LANE_Z + LANE_W / 2 + 6

export interface MapEntity { kind: 'unit' | 'bastion' | 'carrier'; side: 'A' | 'B'; x: number; z: number; hullPct: number; fallen: boolean }

/**
 * Corner minimap: both lanes, the structures, one dot per machine by side, and the rectangle the camera sees.
 * The player's side is at the left, whichever side that is (the commander view is mirrored for side B). Click or drag to move the view.
 */
export class Minimap {
  readonly el = document.createElement('div')
  private cv = document.createElement('canvas')
  private g: CanvasRenderingContext2D
  private on = false
  private frame = 0
  private down = false
  private top = 0
  private ents: MapEntity[] = []
  private v = new THREE.Vector3()

  constructor(host: HTMLElement, private rt: SceneRuntime) {
    const s = this.el.style
    s.cssText = `position:absolute;right:12px;top:12px;width:${W}px;height:${H}px;display:none;z-index:6;padding:3px;box-sizing:content-box;background:rgba(8,12,18,.72);border:1px solid rgba(233,228,212,.55);clip-path:polygon(10px 0,100% 0,100% calc(100% - 10px),calc(100% - 10px) 100%,0 100%,0 10px);touch-action:none;cursor:crosshair;user-select:none;transition:opacity .25s`
    this.el.setAttribute('data-testid', 'minimap')
    this.el.setAttribute('aria-label', 'Field map')
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    this.cv.width = W * dpr; this.cv.height = H * dpr
    this.cv.style.cssText = `width:${W}px;height:${H}px;display:block`
    this.g = this.cv.getContext('2d')!
    this.g.scale(dpr, dpr)
    this.el.appendChild(this.cv)
    host.appendChild(this.el)
    const jump = (e: PointerEvent): void => {
      const r = this.cv.getBoundingClientRect()
      const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height
      const d = this.rt.viewState.side === 'A' ? 1 : -1
      const wx = (px * 2 - 1) * HALF_X * d, z = (py * 2 - 1) * HALF_Z * d
      this.rt.panToField(wx / WORLD_PER_UNIT + 50, z)
    }
    this.el.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); this.down = true; this.el.setPointerCapture(e.pointerId); jump(e) })
    this.el.addEventListener('pointermove', (e) => { if (this.down) { e.stopPropagation(); jump(e) } })
    const up = (e: PointerEvent): void => { this.down = false; e.stopPropagation() }
    this.el.addEventListener('pointerup', up); this.el.addEventListener('pointercancel', up)
    for (const t of ['pointerdown', 'wheel', 'contextmenu', 'click', 'dblclick'] as const) this.el.addEventListener(t, (e) => e.stopPropagation())
  }

  /** fade out while a cut-in or a slow-motion beat has the screen */
  setHidden(h: boolean): void { this.el.style.opacity = h ? '0' : '1'; this.el.style.pointerEvents = h ? 'none' : 'auto' }
  setVisible(on: boolean): void { this.on = on; this.el.style.display = on ? 'block' : 'none' }
  /** pixels the map keeps clear of the top of the window (the HUD's top bar) */
  setTop(px: number): void { this.top = px; this.el.style.top = `${px + 10}px` }
  get visible(): boolean { return this.on }
  dispose(): void { this.el.remove() }

  update(): void {
    if (!this.on || (this.frame++ & 1)) return
    const rt = this.rt, g = this.g, side = rt.viewState.side, d = side === 'A' ? 1 : -1
    const X = (wx: number): number => (0.5 + (d * wx) / (2 * HALF_X)) * W
    const Y = (wz: number): number => (0.5 + (d * wz) / (2 * HALF_Z)) * H
    g.clearRect(0, 0, W, H)
    // lanes and the divider
    for (const lane of [0, 1] as const) {
      const z = lane === 0 ? -LANE_Z : LANE_Z, y0 = Y(z - LANE_W / 2), y1 = Y(z + LANE_W / 2)
      g.fillStyle = 'rgba(70,110,140,.22)'
      const xa = X(-FIELD_LEN / 2), xb = X(FIELD_LEN / 2)
      g.fillRect(Math.min(xa, xb), Math.min(y0, y1), Math.abs(xb - xa), Math.abs(y1 - y0))
      g.strokeStyle = 'rgba(233,228,212,.35)'; g.lineWidth = 1; g.strokeRect(Math.min(xa, xb) + 0.5, Math.min(y0, y1) + 0.5, Math.abs(xb - xa) - 1, Math.abs(y1 - y0) - 1)
    }
    // midline
    g.strokeStyle = 'rgba(233,228,212,.28)'; g.setLineDash([3, 4]); g.beginPath(); g.moveTo(X(0), 4); g.lineTo(X(0), H - 4); g.stroke(); g.setLineDash([])
    this.ents.length = 0
    rt.mapEntities(this.ents)
    const col = (s: 'A' | 'B'): string => (s === side ? '#41d6ff' : '#ff6a3a')
    for (const e of this.ents) {
      if (e.kind === 'carrier') {
        g.fillStyle = e.fallen ? '#555' : col(e.side); g.globalAlpha = 0.9
        const x0 = X(e.side === 'A' ? -FIELD_LEN / 2 : FIELD_LEN / 2), ya = Y(-HALF_Z * 0.78), yb = Y(HALF_Z * 0.78)
        g.fillRect(e.side === side ? x0 - 13 : x0, Math.min(ya, yb), 13, Math.abs(yb - ya))
        g.globalAlpha = 1
      } else if (e.kind === 'bastion') {
        g.fillStyle = e.fallen ? '#555' : col(e.side)
        g.fillRect(X(e.x) - 4, Y(e.z) - 4, 8, 8)
        g.strokeStyle = '#0b0e13'; g.lineWidth = 1; g.strokeRect(X(e.x) - 3.5, Y(e.z) - 3.5, 7, 7)
      } else {
        g.fillStyle = col(e.side); g.beginPath(); g.arc(X(e.x), Y(e.z), 2.6, 0, Math.PI * 2); g.fill()
      }
    }
    // what the camera sees: the screen corners on the deck
    const { w, h } = rt.screenSize()
    if (w > 0) {
      const pts: [number, number][] = []
      for (const [cx, cy] of [[0, 0], [w, 0], [w, h], [0, h]] as const) {
        const p = rt.groundAt(cx, cy, this.v)
        if (p) pts.push([X(p.x), Y(p.z)])
        else { const q = rt.groundAt(cx, Math.max(cy, h * 0.3), this.v); if (q) pts.push([X(q.x), Y(q.z)]) }
      }
      if (pts.length >= 3) {
        g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath()
        g.fillStyle = 'rgba(255,255,255,.08)'; g.fill()
        g.strokeStyle = '#f2b81c'; g.lineWidth = 1.5; g.stroke()
      }
    }
  }
}
