// The match screen: the 3D battlefield fills the window and the HUD lies over it.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { tn } from '../../engine'
import type { Lane } from '../../engine'
import { Battlefield, type BattlefieldHandle } from '../../scene/Battlefield'
import type { ModelProvider } from '../../scene/rigs/modelProvider'
import { useInspect } from '../components/Inspect'
import { SettingsPanel } from '../screens/Settings'
import { useApp } from '../store'
import { launchRange } from '../launchApi'
import { ctl, MatchController } from './controller'
import { FieldOverlay, InboundMarkers, sceneCallbacks, TOUCH_LIFT, usePlacementSpec } from './FieldOverlay'
import { screenToField } from './field'
import { sortieId } from '../sceneAdapter'
import { UnitTags } from './UnitTags'
import { runTagLayout } from './tagLayout'
import { DragGhost, Hand } from './Hand'
import { Coach, EndBanner, Feed, PauseMenu, StrikeGauge, SupplyGauge, Tactics, TimingRing, Toasts, TopBar, VIEWS } from './Hud'
import { loadModels } from './models'
import { useMatch } from './store'
import { onlineDriver, useOnline } from '../online/store'
import { NetBanners } from './NetBanners'

export function MatchScreen() {
  const meta = useApp((a) => a.meta)
  const matchKey = useApp((a) => a.matchKey)
  const settings = useApp((a) => a.save.settings)
  const [provider, setProvider] = useState<ModelProvider | undefined | null>(null)
  const [handle, setHandle] = useState<BattlefieldHandle | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const hostRef = useRef<HTMLDivElement>(null)
  const ready = useMatch((m) => m.ready)
  const held = useMatch((m) => m.held)
  const aim = useMatch((m) => m.aim)
  const cut = useMatch((m) => m.anchors !== null)
  const paused = useMatch((m) => m.paused)

  useEffect(() => { let live = true; void loadModels().then((p) => { if (live) setProvider(p) }); return () => { live = false } }, [])
  // one controller per match; the scene handle may arrive before or after it
  useEffect(() => {
    if (!meta) return
    // a network match brings its own driver (the server runs the clock) and its own result flow
    const od = meta.online ? onlineDriver() : null
    if (meta.online && !od) { useApp.getState().go('online'); return }
    const c = od ? new MatchController(meta, null, od, { onFinish: () => useOnline.getState().finishMatch() }) : new MatchController(meta, useApp.getState().resume)
    if (od && new URLSearchParams(location.search).get('autoplay') === '1') od.autopilot = true
    return () => c.dispose()
  }, [meta, matchKey])
  useEffect(() => { const c = ctl(); if (c && handle && c.handle !== handle) c.attach(handle) }, [handle, meta, matchKey])
  const onReady = useCallback((h: BattlefieldHandle) => setHandle(h), [])
  // The HUD's real insets: the scene composes the field inside the window minus the top bar and the card rails.
  const [insets, setInsets] = useState({ top: 0, right: 0, bottom: 0, left: 0 })
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let raf = 0
    const measure = () => {
      const h = host.getBoundingClientRect()
      const top = host.querySelector('.topbar')?.getBoundingClientRect()
      const rails = host.querySelector('.deckrow')?.getBoundingClientRect()
      const next = { top: top ? Math.round(top.bottom - h.top) : 0, right: 0, bottom: rails ? Math.round(h.bottom - rails.top) : 0, left: 0 }
      setInsets((cur) => (cur.top === next.top && cur.bottom === next.bottom ? cur : next))
    }
    const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(measure) }
    later()
    const ro = new ResizeObserver(later)
    ro.observe(host)
    for (const el of host.querySelectorAll('.topbar, .deckrow')) ro.observe(el)
    window.addEventListener('resize', later)
    return () => { ro.disconnect(); cancelAnimationFrame(raf); window.removeEventListener('resize', later) }
  }, [ready])
  // tags on the field are stacked each frame inside the field area (the window minus the HUD)
  const insetsRef = useRef(insets)
  insetsRef.current = insets
  useEffect(() => {
    const host = hostRef.current
    if (!host || !handle) return
    return runTagLayout(host, () => ({ left: 6, top: insetsRef.current.top + 4, right: host.clientWidth - 6, bottom: host.clientHeight - insetsRef.current.bottom - 4 }))
  }, [handle])
  const placement = usePlacementSpec()
  // the client HUD draws the feed, the end banner, the rings, the gauges and the Surge call: the scene's copies are off
  const sceneHud = useMemo(() => ({ callouts: false, endBanner: false, strikeRings: false, gauges: false, surgeText: false }), [])

  // a card dropped from the hand: over a lane it launches, anywhere else it stays armed
  const onDrop = useCallback((slot: number, x: number, y0: number, touch: boolean) => {
    const y = y0 - (touch ? TOUCH_LIFT : 0)
    const c = ctl(), host = hostRef.current
    if (!c || !handle || !host) return
    if (document.elementFromPoint(x, y0)?.closest('.deckrow')) { c.cancel(); return } // dragged back to the rails
    const f = screenToField(handle, host.getBoundingClientRect(), x, y)
    if (f?.inLane && useMatch.getState().targeting?.kind === 'launch') c.launch(slot, f.lane, f.x, f.lat)
  }, [handle])

  // right-click or hold on the field inspects the nearest unit
  const unitAt = useCallback((x: number, y: number): { side: 'A' | 'B'; slot: number } | null => {
    const s = useMatch.getState().state, host = hostRef.current
    if (!s || !handle || !host) return null
    const rect = host.getBoundingClientRect()
    let best: { side: 'A' | 'B'; slot: number } | null = null, bd = 80
    for (const side of ['A', 'B'] as const) for (const u of s.sides[side].sorties) {
      if (u.status !== 'field') continue
      const p = handle.projectEntity(sortieId(side, u.slot), 'chest')
      if (!p || !p.visible) continue
      const d = Math.hypot(p.x - (x - rect.left), p.y - (y - rect.top))
      if (d < bd) { bd = d; best = { side, slot: u.slot } }
    }
    return best
  }, [handle])
  // ---- the field under the pointer: drag moves the camera, a tap tracks a unit, hold or right-click inspects one ----
  // Mouse: left-drag pans, right- or middle-drag (or Shift+drag) turns, the wheel zooms. Touch: one finger pans, two pinch
  // to zoom, twist to turn and move together to pan. Nothing here while a card or Tactic is being aimed (the field takes
  // the pick), while a ring or cut-in has the screen, or once the match is over.
  const holdT = useRef(0)
  const ptrs = useRef(new Map<number, { x: number; y: number; x0: number; y0: number; button: number; shift: boolean; t0: number }>())
  const gesture = useRef<{ drag: boolean; dist: number; ang: number; mx: number; my: number } | null>(null)
  const camLocked = (): boolean => { const m = useMatch.getState(); return !!m.aim || m.held || m.over || m.paused || m.anchors !== null }
  const pair = () => {
    const [a, b] = [...ptrs.current.values()]
    return { dist: Math.hypot(b!.x - a!.x, b!.y - a!.y), ang: Math.atan2(b!.y - a!.y, b!.x - a!.x), mx: (a!.x + b!.x) / 2, my: (a!.y + b!.y) / 2 }
  }
  const fieldDown = (e: React.PointerEvent) => {
    window.clearTimeout(holdT.current)
    if (camLocked() || useMatch.getState().targeting) return
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1 && e.button !== 2) return
    if (e.button === 1) e.preventDefault() // no middle-click autoscroll
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, button: e.button, shift: e.shiftKey, t0: performance.now() })
    if (ptrs.current.size === 2) { gesture.current = { drag: true, ...pair() }; return }
    gesture.current = { drag: false, dist: 0, ang: 0, mx: 0, my: 0 }
    if (e.button !== 0) return
    const x = e.clientX, y = e.clientY
    holdT.current = window.setTimeout(() => { if (gesture.current?.drag) return; const u = unitAt(x, y); if (u) useInspect.getState().open({ kind: 'sortie', ...u }, { x, y }, false) }, 450)
  }
  const fieldMove = (e: React.PointerEvent) => {
    const p = ptrs.current.get(e.pointerId), g = gesture.current, rt = handle?.rt
    if (!p || !g || !rt) return
    const dx = e.clientX - p.x, dy = e.clientY - p.y
    p.x = e.clientX; p.y = e.clientY
    if (camLocked()) return
    if (!g.drag) {
      if (Math.hypot(p.x - p.x0, p.y - p.y0) < 7) return
      g.drag = true
      window.clearTimeout(holdT.current)
      const i = useInspect.getState(); if (i.target && !i.sticky) i.close()
      ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
      return
    }
    if (ptrs.current.size >= 2) {
      const n = pair()
      if (n.dist > 1 && g.dist > 1) rt.cameraZoom(g.dist / n.dist)
      let da = n.ang - g.ang; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI
      rt.cameraRotate(-da / 0.0065, 0)
      rt.cameraPan(n.mx - g.mx, n.my - g.my)
      Object.assign(g, n)
      return
    }
    if (p.button === 0 && !p.shift) rt.cameraPan(dx, dy)
    else rt.cameraRotate(dx, dy)
  }
  const fieldUp = (e: React.PointerEvent) => {
    window.clearTimeout(holdT.current)
    const p = ptrs.current.get(e.pointerId), g = gesture.current
    ptrs.current.delete(e.pointerId)
    if (ptrs.current.size === 0) gesture.current = null
    else if (ptrs.current.size === 1 && g) { const [q] = [...ptrs.current.values()]; q!.x0 = q!.x; q!.y0 = q!.y } // a lifted finger of a pinch does not tap
    const i = useInspect.getState(); if (i.target && !i.sticky) i.close()
    if (!p || !g || g.drag || camLocked()) return
    if (p.button === 2) { const u = unitAt(e.clientX, e.clientY); if (u) useInspect.getState().open({ kind: 'sortie', ...u }, { x: e.clientX, y: e.clientY }, true); return }
    if (p.button !== 0 || performance.now() - p.t0 > 450) return
    const u = unitAt(e.clientX, e.clientY)
    if (u) ctl()?.track(u.side, u.slot)
  }
  const fieldCancel = (e: React.PointerEvent) => { window.clearTimeout(holdT.current); ptrs.current.delete(e.pointerId); if (ptrs.current.size === 0) gesture.current = null }
  // the context menu never shows over the field: a right-click inspects on release (above) unless it turned the camera
  const fieldMenu = (e: React.MouseEvent) => e.preventDefault()
  // the wheel zooms (a native listener: React's wheel handler cannot stop the page zooming on Ctrl+wheel)
  useEffect(() => {
    const host = hostRef.current
    if (!host || !handle) return
    const wheel = (e: WheelEvent) => {
      if (e.target instanceof Element && e.target.closest('.hud > *, .veil, .clipboard, .insp-veil')) return
      e.preventDefault()
      if (camLocked()) return
      const d = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1)
      handle.rt.cameraZoom(Math.exp(Math.max(-240, Math.min(240, d)) * 0.0011))
    }
    host.addEventListener('wheel', wheel, { passive: false })
    return () => host.removeEventListener('wheel', wheel)
  }, [handle])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const c = ctl()
      if (!c || e.repeat && e.code === 'Space') return
      if (e.target instanceof HTMLElement && e.target.matches('input, textarea, select')) return
      const ui = useMatch.getState()
      const k = e.key.toLowerCase()
      if (e.key === 'Escape') {
        if (showSettings) { setShowSettings(false); return }
        if (ui.aim?.kind === 'strike' && !ui.aim.result) c.cancelAim()
        else if (ui.targeting) c.cancel()
        else if (ui.selected !== null) useMatch.setState({ selected: null })
        else c.setPaused(!ui.paused)
        return
      }
      if (ui.paused || ui.over) return
      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault()
        if (c.press()) return
        if (ui.targeting) c.pick(ui.cursor.lane, ui.cursor.x, ui.cursor.live ? ui.cursor.lat : 0)
        return
      }
      if (k >= '1' && k <= '5') { c.arm(Number(k) - 1); return }
      // aiming: Q/E (or up/down) pick the lane, left/right move the point along it
      if (ui.targeting && (k === 'q' || k === 'e' || e.key.startsWith('Arrow'))) {
        e.preventDefault()
        const st = c.driver.state
        const isLaunch = ui.targeting.kind === 'launch'
        let lane = ui.cursor.lane, x = ui.cursor.x
        if (k === 'q' || e.key === 'ArrowUp') lane = 0
        else if (k === 'e' || e.key === 'ArrowDown') lane = 1
        else x += (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 1 : isLaunch ? 2 : 5)
        const r = isLaunch ? launchRange(st, 'A', lane) : { lo: 0, hi: tn(st, 'field.length') }
        if (!r) return
        useMatch.setState({ cursor: { lane, x: Math.max(r.lo, Math.min(r.hi, x)), lat: 0, live: false } })
        return
      }
      // the camera: arrows move it (when nothing is being aimed), [ ] turn it, - = zoom, V steps through the fixed views
      const rt = c.handle?.rt
      if (rt && !ui.anchors && !ui.aim) {
        const step = e.shiftKey ? 140 : 60
        if (e.key.startsWith('Arrow')) {
          e.preventDefault()
          if (e.key === 'ArrowLeft') rt.cameraPan(step, 0); else if (e.key === 'ArrowRight') rt.cameraPan(-step, 0)
          else if (e.key === 'ArrowUp') rt.cameraPan(0, step); else rt.cameraPan(0, -step)
          return
        }
        if (e.key === '[' || e.key === ']') { rt.cameraRotate(e.key === '[' ? -60 : 60, 0); return }
        if (e.key === '-' || e.key === '_') { rt.cameraZoom(1.15); return }
        if (e.key === '=' || e.key === '+') { rt.cameraZoom(1 / 1.15); return }
        if (k === 'v') {
          const i = VIEWS.findIndex((v) => v.preset === ui.cam.preset)
          const n = VIEWS.length
          c.camera(VIEWS[i < 0 ? 0 : (i + (e.shiftKey ? n - 1 : 1)) % n]!.preset)
          return
        }
      }
      if (k === 's') { c.strikeKey(); return }
      if (k === 'a' && ui.selected !== null) { c.ability(ui.selected); return }
      if (k === 'r' && ui.selected !== null) { c.relocate(ui.selected); return }
      if (k === 'z') { c.tactic('main'); return }
      if (k === 'x') { c.tactic('sub'); return }
      if (k === 'p') c.setPaused(true)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [showSettings])

  // (a Strike cut-in is on screen: the scene reports its anchors while it plays)
  if (!meta) return null
  return (
    <div className={'match' + (held ? ' held' : '') + (cut ? ' cut' : '') + (aim ? ' aiming' : '') + (settings.reducedMotion ? ' rm' : '') + (settings.colourSafe ? ' cs' : '')} data-testid="match" ref={hostRef}
      onPointerDown={fieldDown} onPointerUp={fieldUp} onPointerMove={fieldMove} onPointerCancel={fieldCancel} onContextMenu={fieldMenu}>
      {provider !== null && <Battlefield provider={provider} quality={settings.quality} env={meta.env} onReady={onReady} callbacks={sceneCallbacks} placement={placement} viewInsets={insets} hud={sceneHud} reducedMotion={settings.reducedMotion} />}
      {aim && !aim.result && <div className="presscatch" onPointerDown={(e) => { e.stopPropagation(); ctl()?.press() }} />}
      <InboundMarkers handle={handle} />
      <UnitTags handle={handle} />
      <FieldOverlay handle={handle} host={hostRef.current} placement={placement} />
      <div className="hud" onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
        <TopBar />
        <Tactics />
        <Feed />
        <Coach />
        <Toasts />
        <div className="deckrow">
          <SupplyGauge />
          <Hand onDrop={onDrop} />
          <StrikeGauge />
        </div>
      </div>
      <TimingRing />
      <DragGhost />
      <EndBanner />
      <NetBanners />
      {!ready && <div className="loadveil" data-testid="match-loading"><b>Loading deck</b><span>{provider === null ? 'Rolling the machines out of the hangar' : 'Clearing the rails'}</span></div>}
      {paused && !showSettings && <PauseMenu onSettings={() => setShowSettings(true)} />}
      {paused && showSettings && <div className="veil"><div className="clipboard wide"><span className="clip" /><SettingsPanel /><button className="btn" onClick={() => setShowSettings(false)}>Back</button></div></div>}
    </div>
  )
}
