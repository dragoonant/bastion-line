import type { SceneRuntime } from './runtime'

export interface CamInputOptions {
  /** targets whose events never move the camera (the HUD, the minimap): return true to ignore */
  ignore?: (t: EventTarget | null) => boolean
  /** left-button drag pans too (the demo page has no placement); default false: right/middle button, two fingers, keys */
  leftDrag?: boolean
  /** WASD pans (the game keeps those letters for abilities); arrows always pan unless `arrows()` says no */
  wasd?: boolean
  /** arrow keys pan only while this returns true (the game uses them to move a placement cursor) */
  arrows?: () => boolean
}

/**
 * Player camera input for the commander view: wheel and pinch zoom, right/middle-button or two-finger pan, WASD / arrow keys,
 * C or Home to reset. Everything is clamped to the field by the rig. Returns a detach function. A drag that moved
 * swallows the context menu that follows it, so a right-drag never cancels a placement.
 */
export function attachCameraInput(el: HTMLElement, rt: SceneRuntime, o: CamInputOptions = {}): () => void {
  const ignore = (t: EventTarget | null): boolean => !!o.ignore && o.ignore(t)
  const ptrs = new Map<number, { x: number; y: number }>()
  let drag: { id: number; x: number; y: number; moved: number } | null = null
  let pinch: { d: number; cx: number; cy: number } | null = null
  let swallowUntil = 0
  const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }

  const onWheel = (e: WheelEvent): void => {
    if (ignore(e.target)) return
    e.preventDefault()
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
    const p = local(e); rt.zoomView(Math.exp(-dy * 0.0014), p.x, p.y)
  }
  const onDown = (e: PointerEvent): void => {
    if (ignore(e.target)) return
    const p = local(e)
    ptrs.set(e.pointerId, p)
    if (e.pointerType === 'touch') {
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()] as [{ x: number; y: number }, { x: number; y: number }]
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 }
        swallowUntil = performance.now() + 600
      }
      return
    }
    const pan = e.button === 1 || e.button === 2 || (o.leftDrag && e.button === 0)
    if (!pan) return
    drag = { id: e.pointerId, x: p.x, y: p.y, moved: 0 }
    if (e.button === 1) e.preventDefault()
  }
  const onMove = (e: PointerEvent): void => {
    const prev = ptrs.get(e.pointerId)
    if (!prev && !(drag && drag.id === e.pointerId)) return
    const p = local(e)
    if (e.pointerType === 'touch') {
      ptrs.set(e.pointerId, p)
      if (ptrs.size === 2 && pinch) {
        const [a, b] = [...ptrs.values()] as [{ x: number; y: number }, { x: number; y: number }]
        const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2
        if (pinch.d > 8 && d > 8) rt.zoomView(d / pinch.d, cx, cy)
        rt.panPixels(cx - pinch.cx, cy - pinch.cy)
        pinch = { d, cx, cy }
        swallowUntil = performance.now() + 600
      }
      return
    }
    if (drag && drag.id === e.pointerId) {
      const dx = p.x - drag.x, dy = p.y - drag.y
      drag.moved += Math.abs(dx) + Math.abs(dy)
      drag.x = p.x; drag.y = p.y
      if (drag.moved > 4) { rt.panPixels(dx, dy); swallowUntil = performance.now() + 400 }
    }
  }
  const onUp = (e: PointerEvent): void => {
    ptrs.delete(e.pointerId)
    if (ptrs.size < 2) pinch = null
    if (drag && drag.id === e.pointerId) { if (drag.moved > 4) swallowUntil = performance.now() + 250; drag = null }
  }
  const onMenu = (e: Event): void => { if (performance.now() < swallowUntil) { e.preventDefault(); e.stopPropagation() } }

  const keys = new Set<string>()
  let raf = 0, last = 0
  const tick = (t: number): void => {
    raf = 0
    const dt = Math.min(0.05, (t - last) / 1000); last = t
    const r = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0)
    const u = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0)
    if (r || u) { rt.panKeys(r, u, dt); raf = requestAnimationFrame(tick) }
  }
  const isPanKey = (k: string): boolean => {
    if (k === 'w' || k === 'a' || k === 's' || k === 'd') return !!o.wasd
    return k.startsWith('arrow') && (o.arrows ? o.arrows() : true)
  }
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (e.target instanceof HTMLElement && e.target.matches('input, textarea, select')) return
    const k = e.key.toLowerCase()
    if (k === 'c' || k === 'home') { rt.resetView(); return }
    if (k === '+' || k === '=') { rt.zoomView(1.15); return }
    if (k === '-' || k === '_') { rt.zoomView(1 / 1.15); return }
    if (!isPanKey(k)) return
    if (k.startsWith('arrow')) e.preventDefault()
    keys.add(k)
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick) }
  }
  const onKeyUp = (e: KeyboardEvent): void => { keys.delete(e.key.toLowerCase()) }
  const onBlur = (): void => { keys.clear(); ptrs.clear(); drag = null; pinch = null }

  el.addEventListener('wheel', onWheel, { passive: false })
  el.addEventListener('pointerdown', onDown)
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onUp)
  el.addEventListener('contextmenu', onMenu, true)
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  return () => {
    el.removeEventListener('wheel', onWheel)
    el.removeEventListener('pointerdown', onDown)
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onUp)
    el.removeEventListener('contextmenu', onMenu, true)
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
    window.removeEventListener('blur', onBlur)
    if (raf) cancelAnimationFrame(raf)
  }
}
