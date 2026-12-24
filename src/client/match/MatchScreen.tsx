// The match screen: the 3D battlefield fills the window and the HUD lies over it.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { tn } from '../../engine'
import type { Lane } from '../../engine'
import { Battlefield, type BattlefieldHandle } from '../../scene/Battlefield'
import { attachCameraInput } from '../../scene/camInput'
import type { ModelProvider } from '../../scene/rigs/modelProvider'
import { useInspect } from '../components/Inspect'
import { SettingsPanel } from '../screens/Settings'
import { HowToPanel } from '../screens/HowTo'
import { TutorialSim } from '../tutorial/sim'
import { TutorMarks, TutorPanel } from '../tutorial/Tutor'
import { useApp } from '../store'
import { launchRange } from '../launchApi'
import { ctl, MatchController } from './controller'
import { FieldOverlay, InboundMarkers, sceneCallbacks, TOUCH_LIFT, usePlacementSpec } from './FieldOverlay'
import { screenToField } from './field'
import { sortieId } from '../sceneAdapter'
import { UnitTags } from './UnitTags'
import { runTagLayout } from './tagLayout'
import { DragGhost, Hand } from './Hand'
import { JointPanel } from './Orders'
import { Coach, HintStrip, EndBanner, Feed, PauseMenu, StrikeGauge, SupplyGauge, Tactics, TimingRing, Toasts, TopBar, VIEWS } from './Hud'
import { loadModels, loadStructures } from './models'
import { useMatch } from './store'
import { onlineDriver, useOnline } from '../online/store'
import { NetBanners } from './NetBanners'

/** the strip that says the camera follows a machine (and how to leave) */
function FollowBar() {
  const slot = useMatch((m) => m.following)
  const side = useMatch((m) => m.followSide)
  const s = useMatch((m) => m.state)
  if (slot === null || !s) return null
  const u = s.sides[side].sorties[slot]
  return <div className={`followbar fb-${side}`} data-testid="follow-bar"><b>{side === 'A' ? 'Following' : 'Following enemy'}</b><span>{u?.def.rigName}</span><small>tap anywhere to return</small></div>
}

export function MatchScreen() {
  const meta = useApp((a) => a.meta)
  const matchKey = useApp((a) => a.matchKey)
  const settings = useApp((a) => a.save.settings)
  const [provider, setProvider] = useState<ModelProvider | undefined | null>(null)
  const [handle, setHandle] = useState<BattlefieldHandle | null>(null)
  const [showSettings, setShowSettings] = useState(false)
  const [showHow, setShowHow] = useState(false)
  // `?view=b` looks from side B's Carrier (a mirror-view check; the engine's own side stays A)
  const viewSide = useMemo(() => (new URLSearchParams(location.search).get('view') === 'b' ? 'B' : 'A') as 'A' | 'B', [])
  const hostRef = useRef<HTMLDivElement>(null)
  const ready = useMatch((m) => m.ready)
  const held = useMatch((m) => m.held)
  const aim = useMatch((m) => m.aim)
  const cut = useMatch((m) => m.anchors !== null)
  const placing = useMatch((m) => m.targeting !== null)
  const paused = useMatch((m) => m.paused)

  // one controller per match; the scene handle may arrive before or after it
  useEffect(() => {
    if (!meta) return
    // a network match brings its own driver (the server runs the clock) and its own result flow
    const od = meta.online ? onlineDriver() : null
    if (meta.online && !od) { useApp.getState().go('online'); return }
    if (meta.tutorial) {
      // the guided first match: a local match run by the lesson's script (it waits for the Commander at each step)
      const sim = new TutorialSim()
      const c = new MatchController(meta, null, sim, { onFinish: () => useApp.getState().finishTutorial(false) })
      sim.onLesson = (v) => { const cur = useMatch.getState().tutor; if (!cur || cur.phase !== v.phase || cur.waiting !== v.waiting || cur.ask !== v.ask || cur.body !== v.body || cur.target.strike !== v.target.strike || cur.target.cards.join() !== v.target.cards.join()) useMatch.setState({ tutor: v }) }
      useMatch.setState({ tutor: sim.lesson })
      return () => c.dispose()
    }
    const c = od ? new MatchController(meta, null, od, { onFinish: () => useOnline.getState().finishMatch() }) : new MatchController(meta, useApp.getState().resume)
    if (od && new URLSearchParams(location.search).get('autoplay') === '1') od.autopilot = true
    return () => c.dispose()
  }, [meta, matchKey])
  // the loading veil stays until the machines and both sides' Carrier and Bastion models are in memory: the field is
  // never shown with block stand-ins that pop into models a second later
  useEffect(() => {
    let live = true
    const c = ctl()
    const f = c?.adapter.frame(c.driver.state).factions
    void Promise.all([loadModels(), loadStructures(f ? [f.A, f.B] : [])]).then(([p]) => { if (live) setProvider(p) })
    return () => { live = false }
  }, [meta, matchKey])
  useEffect(() => { const c = ctl(); if (c && handle && c.handle !== handle) c.attach(handle) }, [handle, meta, matchKey])
  // the player's camera: wheel / pinch zoom, left- or right-drag / two-finger / arrow-key pan, middle- or Shift+drag, a twist
  // or [ ] to turn, C to reset; the HUD never pans. Left-drag pans only while nothing is being aimed (the field takes that pick).
  useEffect(() => {
    const host = hostRef.current
    if (!host || !handle) return
    return attachCameraInput(host, handle.rt, {
      ignore: (t) => t instanceof Element && !!t.closest('.hud, .veil, .loadveil, .presscatch, [data-testid=minimap]'),
      arrows: () => { const ui = useMatch.getState(); return !ui.targeting && !ui.aim },
      leftDrag: () => { const ui = useMatch.getState(); return !ui.targeting && !ui.aim && !ui.held && ui.anchors === null },
    })
  }, [handle])
  // Tap-to-skip: once a signature attack's hit has landed, a tap anywhere (but the pause button and menus) ends the film;
  // that tap does nothing else, and the click it makes is swallowed.
  useEffect(() => {
    let swallow = 0
    const down = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('.pausebtn, .veil')) return
      if (useMatch.getState().paused || !ctl()?.skipSignature()) return
      e.stopImmediatePropagation(); e.preventDefault(); swallow = performance.now() + 600
    }
    const click = (e: MouseEvent) => { if (performance.now() < swallow) { swallow = 0; e.stopImmediatePropagation(); e.preventDefault() } }
    window.addEventListener('pointerdown', down, true); window.addEventListener('click', click, true)
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('click', click, true) }
  }, [])
  // Camera follow. A tap on a machine on the field (either side) follows it; while following, a tap on another machine switches
  // to it and any other tap outside the followed card only returns the view. A touch waits for its release so a pinch or pan
  // (which ends follow by itself, keeping the new view) is not mistaken for a tap; the click that follows the tap is swallowed.
  // Nothing here while a card or Tactic is aimed: the field takes that pick.
  const unitAtRef = useRef<((x: number, y: number) => { side: 'A' | 'B'; slot: number } | null) | null>(null)
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let pend: { id: number; x: number; y: number; t: number; onHud: boolean } | null = null
    let swallow = 0
    const outside = (t: EventTarget | null) => !(t instanceof Element && t.closest('.hc, [data-testid=minimap], .presscatch, .veil, .loadveil, .followbar, .cambar'))
    const down = (e: PointerEvent) => {
      const c = ctl(), ui = useMatch.getState()
      if (!c || e.button !== 0 || !outside(e.target) || !(e.target instanceof Node && host.contains(e.target))) return
      if (ui.aim || ui.targeting || ui.paused || ui.over || ui.anchors || ui.killCam || c.cinematic) return
      if (pend) { pend = null; return } // a second finger: a pinch, not a tap
      pend = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), onHud: e.target instanceof Element && !!e.target.closest('.hud') }
    }
    const up = (e: PointerEvent) => {
      if (!pend || pend.id !== e.pointerId) return
      const p = pend; pend = null
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10 || performance.now() - p.t > 450) return // a drag, or a hold (inspect)
      const ui = useMatch.getState(), c = ctl()
      if (!c || ui.targeting || ui.aim || ui.anchors || ui.killCam || c.cinematic) return
      const u = p.onHud ? null : unitAtRef.current?.(e.clientX, e.clientY) ?? null
      if (u && !(ui.following === u.slot && ui.followSide === u.side)) { if (c.follow(u.slot, u.side)) swallow = performance.now() + 500; return }
      if (ui.following === null) return
      c.unfollow(true)
      swallow = performance.now() + 500
    }
    const click = (e: MouseEvent) => { if (performance.now() < swallow) { swallow = 0; e.stopPropagation(); e.preventDefault() } }
    window.addEventListener('pointerdown', down, true); window.addEventListener('pointerup', up, true); window.addEventListener('click', click, true)
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('click', click, true) }
  }, [])
  const onReady = useCallback((h: BattlefieldHandle) => setHandle(h), [])
  // The HUD's real insets: the scene composes the field inside the window minus the top bar and the card rails.
  const [insets, setInsets] = useState({ top: 0, right: 0, bottom: 0, left: 0 })
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let raf = 0
    const measure = () => {
      const h = host.getBoundingClientRect()
      const top = host.querySelector('.top')?.getBoundingClientRect()
      const rails = host.querySelector('.deckrow')?.getBoundingClientRect()
      const next = { top: top ? Math.round(top.bottom - h.top) : 0, right: 0, bottom: rails ? Math.round(h.bottom - rails.top) : 0, left: 0 }
      setInsets((cur) => (cur.top === next.top && cur.bottom === next.bottom ? cur : next))
    }
    const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(measure) }
    later()
    const ro = new ResizeObserver(later)
    ro.observe(host)
    for (const el of host.querySelectorAll('.top, .deckrow')) ro.observe(el)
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
  unitAtRef.current = unitAt
  const holdT = useRef(0)
  const fieldDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    const x = e.clientX, y = e.clientY
    window.clearTimeout(holdT.current)
    holdT.current = window.setTimeout(() => { const u = unitAt(x, y); if (u) useInspect.getState().open({ kind: 'sortie', ...u }, { x, y }, false) }, 450)
  }
  const fieldUp = () => { window.clearTimeout(holdT.current); const i = useInspect.getState(); if (i.target && !i.sticky) i.close() }
  const fieldMenu = (e: React.MouseEvent) => { e.preventDefault(); const u = unitAt(e.clientX, e.clientY); if (u) useInspect.getState().open({ kind: 'sortie', ...u }, { x: e.clientX, y: e.clientY }, true) }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const c = ctl()
      if (!c || e.repeat && e.code === 'Space') return
      // a focused slider keeps its own keys, but Esc still closes the sheet it is on
      if (e.target instanceof HTMLElement && e.target.matches('input, textarea, select') && e.key !== 'Escape') return
      const ui = useMatch.getState()
      const k = e.key.toLowerCase()
      if (e.key === 'Escape') {
        // Esc takes back one thing at a time: the settings sheet, the menu, an armed card or order, a followed machine,
        // a selected card. Only with nothing armed does it open the menu, and never while a timing ring is open (a
        // slip there would cover the ring; the Menu button still works).
        if (showSettings) { setShowSettings(false); return }
        if (showHow) { setShowHow(false); return }
        if (ui.paused) { c.setPaused(false); return }
        if (ui.targeting) { c.cancel(); return }
        if (ui.following !== null) { c.unfollow(true); return }
        if (ui.selected !== null) { useMatch.setState({ selected: null }); return }
        if (ui.aim && !ui.aim.result) return
        c.setPaused(true)
        return
      }
      if (showSettings || showHow) return
      // a network match runs on behind its menu: a play key closes the menu and does its job
      const playKey = (k >= '1' && k <= '5') || e.code === 'Space' || 'sazxjoqe'.includes(k) && k.length === 1
      let paused = ui.paused
      if (paused && c.driver.remote && playKey && !ui.over) { c.setPaused(false); paused = false }
      // an open ring takes the press first: a brace must never be spent on skipping a film
      if (!paused && !ui.over && (e.code === 'Space' || e.key === 'Enter') && c.press()) { e.preventDefault(); return }
      if (!paused && (e.code === 'Space' || e.key === 'Enter') && c.skipSignature()) { e.preventDefault(); return }
      if (paused || ui.over) return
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
      if (k === 'v') { // step through the View buttons' shots (Shift: back)
        const i = VIEWS.findIndex((v) => v.preset === ui.cam), n = VIEWS.length
        c.camera(VIEWS[i < 0 ? 0 : (i + (e.shiftKey ? n - 1 : 1)) % n]!.preset)
        return
      }
      if (k === 's') { c.strikeKey(); return }
      if (k === 'j') { c.jointKey(); return }
      if (k === 'o') { c.overdrive(); return }
      if (k === 'a' && ui.selected !== null) { c.ability(ui.selected); return }
      if (k === 'r' && ui.selected !== null) { c.relocate(ui.selected); return }
      if (k === 'z') { c.tactic('main'); return }
      if (k === 'x') { c.tactic('sub'); return }
      if (k === 'p') c.setPaused(true)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [showSettings, showHow])

  // (a Strike cut-in is on screen: the scene reports its anchors while it plays)
  if (!meta) return null
  return (
    <div className={'match' + (held ? ' held' : '') + (cut ? ' cut' : '') + (aim ? ' aiming' : '') + (placing ? ' placing' : '') + (settings.reducedMotion ? ' rm' : '') + (settings.colourSafe ? ' cs' : '')} data-testid="match" ref={hostRef}
      onPointerDown={fieldDown} onPointerUp={fieldUp} onPointerMove={() => window.clearTimeout(holdT.current)} onContextMenu={fieldMenu}>
      {provider !== null && <Battlefield camera="commander" viewSide={viewSide} minimap provider={provider} quality={settings.quality} env={meta.env} onReady={onReady} callbacks={sceneCallbacks} placement={placement} viewInsets={insets} hud={sceneHud} reducedMotion={settings.reducedMotion} />}
      {aim && !aim.result && <div className="presscatch" onPointerDown={(e) => { e.stopPropagation(); ctl()?.press() }} />}
      <InboundMarkers handle={handle} />
      <TutorMarks handle={handle} />
      <UnitTags handle={handle} />
      <FieldOverlay handle={handle} host={hostRef.current} placement={placement} />
      <div className="hud" onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
        <TopBar />
        <Tactics />
        <Feed />
        <Coach />
        <TutorPanel />
        <HintStrip />
        <Toasts />
        <JointPanel />
        <div className="deckrow">
          <SupplyGauge />
          <Hand onDrop={onDrop} />
          <StrikeGauge />
        </div>
      </div>
      <FollowBar />
      <TimingRing />
      <DragGhost />
      <EndBanner />
      <NetBanners />
      {!ready && <div className="loadveil" data-testid="match-loading"><b>Loading deck</b><span>{provider === null ? 'Rolling the machines out of the hangar' : 'Clearing the rails'}</span></div>}
      {paused && !showSettings && !showHow && <PauseMenu onSettings={() => setShowSettings(true)} onHowTo={() => setShowHow(true)} />}
      {paused && showHow && <div className="veil"><div className="clipboard howsheet"><span className="clip" /><HowToPanel /><button className="btn" data-testid="how-back" onClick={() => setShowHow(false)}>Back</button></div></div>}
      {paused && showSettings && <div className="veil"><div className="clipboard wide"><span className="clip" /><SettingsPanel /><button className="btn" onClick={() => setShowSettings(false)}>Back</button></div></div>}
    </div>
  )
}
