// One layout pass per frame for everything that rides on the 3D field (unit tags, inbound countdowns): each
// element asks for a screen anchor, and the pass stacks them so no two overlap and none leaves the field area
// (the window minus the HUD insets). Positions are written straight to the elements, never through React state.
export interface Box { left: number; top: number; right: number; bottom: number }
export interface TagItem { w: number; h: number; /** anchor: the tag sits centred above this point */ x: number; y: number; /** higher places first and keeps its spot */ priority: number }
export interface Placed { left: number; top: number }

const hits = (a: Box, b: Box, pad: number): boolean => a.left < b.right + pad && a.right + pad > b.left && a.top < b.bottom + pad && a.bottom + pad > b.top

/** Places tags above their anchors; a tag that would overlap an earlier one takes the nearest free spot beside it (up first). All stay inside `bounds`. Pure. */
export function layoutTags(items: readonly TagItem[], bounds: Box, pad = 3): Placed[] {
  const order = items.map((_, i) => i).sort((a, b) => items[b]!.priority - items[a]!.priority || items[b]!.y - items[a]!.y || a - b)
  const done: Box[] = []
  const out: Placed[] = items.map(() => ({ left: 0, top: 0 }))
  for (const i of order) {
    const it = items[i]!
    const clampX = (v: number): number => Math.max(bounds.left, Math.min(bounds.right - it.w, v))
    const clampY = (v: number): number => Math.max(bounds.top, Math.min(bounds.bottom - it.h, v))
    const at = (left: number, top: number): Box => ({ left, top, right: left + it.w, bottom: top + it.h })
    const free = (left: number, top: number): boolean => { const b = at(left, top); return !done.some((d) => hits(b, d, pad - 0.01)) }
    const wantL = clampX(it.x - it.w / 2), wantT = clampY(it.y - it.h)
    let best: Placed | null = free(wantL, wantT) ? { left: wantL, top: wantT } : null
    if (!best) {
      // spots touching each placed tag: above, below, left and right of it, in line with the wanted spot
      let bd = Infinity
      const tryAt = (l: number, t: number, bias: number): void => {
        const left = clampX(l), top = clampY(t)
        if (!free(left, top)) return
        const d = Math.abs(left - wantL) + Math.abs(top - wantT) * 0.8 + bias
        if (d < bd) { bd = d; best = { left, top } }
      }
      for (const d of done) {
        tryAt(wantL, d.top - pad - it.h, 0); tryAt(wantL, d.bottom + pad, 6)
        tryAt(d.right + pad, wantT, 4); tryAt(d.left - pad - it.w, wantT, 4)
        tryAt(d.right + pad, d.top - pad - it.h, 4); tryAt(d.left - pad - it.w, d.top - pad - it.h, 4)
      }
      // a crowd: scan the field area for the nearest free cell
      if (!best) for (let t = bounds.top; t <= bounds.bottom - it.h; t += 6) for (let l = bounds.left; l <= bounds.right - it.w; l += 6) tryAt(l, t, 0)
    }
    const p: Placed = best ?? { left: wantL, top: wantT }
    done.push(at(p.left, p.top))
    out[i] = p
  }
  return out
}

interface Entry { el: HTMLElement; anchor: () => { x: number; y: number; visible: boolean } | null; priority: number }
const entries = new Map<string, Entry>()
let pointer = { x: -9999, y: -9999 }
/** Register an element to be placed each frame (returns the unregister function). */
export function registerTag(id: string, el: HTMLElement, anchor: Entry['anchor'], priority: number): () => void {
  entries.set(id, { el, anchor, priority })
  return () => { if (entries.get(id)?.el === el) entries.delete(id) }
}
/** How close (px) the pointer must be to a unit for its full tag to open. */
export const NEAR_PX = 96

/** Starts the frame loop for a host element; `bounds()` is the field area in host pixels. Returns the stop function. */
export function runTagLayout(host: HTMLElement, bounds: () => Box): () => void {
  let raf = 0
  const move = (e: PointerEvent): void => { const r = host.getBoundingClientRect(); pointer = e.pointerType === 'touch' ? { x: -9999, y: -9999 } : { x: e.clientX - r.left, y: e.clientY - r.top } }
  window.addEventListener('pointermove', move)
  const frame = (): void => {
    raf = requestAnimationFrame(frame)
    const live: { e: Entry; x: number; y: number }[] = []
    for (const e of entries.values()) {
      const p = e.anchor()
      if (!p || !p.visible) { e.el.style.visibility = 'hidden'; continue }
      // the full tag opens only near the pointer (or when its unit is selected, which the element's own class says)
      e.el.classList.toggle('near', Math.hypot(p.x - pointer.x, p.y - 30 - pointer.y) < NEAR_PX)
      live.push({ e, x: p.x, y: p.y })
    }
    const b = bounds()
    const items: TagItem[] = live.map((l) => ({ w: l.e.el.offsetWidth, h: l.e.el.offsetHeight, x: l.x, y: l.y, priority: l.e.priority + (l.e.el.classList.contains('near') || l.e.el.classList.contains('sel') ? 10 : 0) }))
    const placed = layoutTags(items, b)
    live.forEach((l, i) => {
      const p = placed[i]!
      l.e.el.style.visibility = 'visible'
      l.e.el.style.transform = `translate(${p.left.toFixed(1)}px,${p.top.toFixed(1)}px)`
    })
  }
  raf = requestAnimationFrame(frame)
  return () => { cancelAnimationFrame(raf); window.removeEventListener('pointermove', move) }
}
