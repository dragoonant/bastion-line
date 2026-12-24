import { StrictMode, useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../styles/base.css'
import './fonts/fonts.css'
import { Battlefield, type BattlefieldHandle } from './Battlefield'
import { attachCameraInput } from './camInput'
import type { CameraPreset, Env, QualityTier, SceneCallbacks } from './types'
import type { ModelProvider } from './rigs/modelProvider'
import { structureAssets } from './rigs/structureProvider'
import { DUELS, Showcase } from './demo/showcase'
import tuning from '../data/tuning.json'
import { scaleEvent, scaleFrame } from './fieldscale'
const FIELD_TEST = Number(new URLSearchParams(location.search).get('fieldLength')) || 100
import { DEMO_DURATION, demoPlan, eventsBetween, frameAt, FRAME_DT, match, matchChassis, matchFactions, MATCHES, setMatch, setSides, type Match } from './demo/script'

const params = new URLSearchParams(location.search)
const matchParam = params.get('match') as Match | null
if (matchParam && MATCHES.includes(matchParam)) setMatch(matchParam)
{ const sd = params.get('sides')?.split('-'); const F = ['concord', 'dominion', 'league']; if (sd && sd.length === 2 && sd.every((x) => F.includes(x))) setSides(sd[0] as 'concord', sd[1] as 'concord') }
/** ?sig=<chassis>: the signature showcase (one staged duel, looped) instead of the scripted match */
const sigParam = params.get('sig')
const duel = sigParam ? DUELS[sigParam] ?? null : null
const pick = <T extends string>(v: string | null, ok: readonly T[], d: T): T => (v && (ok as readonly string[]).includes(v) ? (v as T) : d)
const showTiming = pick(params.get('timing'), ['perfect', 'good', 'miss'] as const, 'perfect')
const showBrace = pick(params.get('brace'), ['none', 'good', 'perfect'] as const, 'none')
/** the showcase hit is a 323 base scaled by the same timing and brace multipliers the engine uses (perfect, unbraced: 420) */
const T = tuning as Record<string, number>
const showAmount = Math.round(323 * (T[`strike.timing.${showTiming}`] ?? 1) * (showBrace === 'none' ? 1 : T[`strike.brace.${showBrace}`] ?? 1))
const showOpts = { timing: showTiming, brace: showBrace, kill: params.get('kill') === '1', amount: Number(params.get('amount') ?? showAmount), loop: params.get('loop') !== '0' }
let showcase: Showcase | null = null
const autoplay = params.get('autoplay') !== '0' && !duel
const perf = params.get('perf') === 'hud'

/** Plays the scripted demo against the scene: feeds frames at 10 Hz and the events between them. */
class Player {
  t = 0
  private nextK = 0
  private lastEvT = -1
  playing = autoplay
  speed = 1
  env: Env = 'orbit'
  constructor(public h: BattlefieldHandle) {}
  /** feed frames/events up to script time t */
  private feed(to: number): void {
    const rt = this.h.rt
    while (this.nextK * FRAME_DT <= to + 1e-9) {
      const ft = this.nextK * FRAME_DT
      // ?fieldLength=130 plays the script as if the rules' field were that long (checks the scene's own rescaling)
      const k = FIELD_TEST / 100
      rt.pushFrame(k === 1 ? frameAt(ft, this.env) : { ...scaleFrame(frameAt(ft, this.env), k), fieldLength: FIELD_TEST })
      rt.play(k === 1 ? eventsBetween(this.lastEvT, ft) : eventsBetween(this.lastEvT, ft).map((e) => scaleEvent(e, k)))
      this.lastEvT = ft
      this.nextK++
    }
  }
  tick(dt: number): void {
    if (!this.playing || this.h.rt.killHold) return // a kill-cam stops the match clock
    this.t = Math.min(DEMO_DURATION, this.t + dt * this.speed)
    this.feed(this.t)
    if (this.t >= DEMO_DURATION) this.playing = false
  }
  restart(): void { this.h.rt.reset(); this.t = 0; this.nextK = 0; this.lastEvT = -1; this.feed(0) }
  /** deterministic jump: reset and replay the sim (no rendering) up to t, finest steps near the end */
  seek(to: number): void {
    const rt = this.h.rt
    rt.reset(); this.nextK = 0; this.lastEvT = -1; this.t = 0
    let t = 0
    while (t < to - 1e-9) {
      const step = to - t > 4 ? 0.1 : 1 / 30
      if (!rt.killHold) { t = Math.min(to, t + step); this.t = t } // a kill-cam holds script time, as in live play
      this.feed(t)
      rt.update(step)
    }
    this.t = to
  }
}

/** ?models=glb (default): use public/models/*.glb when the files load, else the box stand-ins; ?models=box forces stand-ins */
let provider: ModelProvider | undefined
async function loadProvider(): Promise<void> {
  if (params.get('models') === 'box') { structureAssets.enabled = false; return }
  // the six structures: preloaded for the match's factions before the scene shows; the box blocks stand in for any that fail
  await structureAssets.ensure(matchFactions(match)).catch(() => undefined)
  try {
    const { createGlbProvider, loadManifest } = await import('./rigs/glbProvider')
    const urls = await loadManifest()
    if (!urls.kestrel) { const r = await fetch('/models/kestrel.glb', { method: 'HEAD' }); if (r.ok) urls.kestrel = '/models/kestrel.glb' }
    if (Object.keys(urls).length) { provider = await createGlbProvider(urls, {}); await provider.ensure?.(duel ? [duel.chassis, duel.target] : matchChassis(match)) }
  } catch { /* stand-ins */ }
}

const placeHits: unknown[] = []
const pageCallbacks: SceneCallbacks = { onSurge: () => { /* music hook: the game wires its Surge track here */ }, onCutIn: () => { /* duck music */ }, onCutAnchors: (a) => { (window as unknown as { __cutAnchors?: unknown }).__cutAnchors = a }, onPlace: (x) => { placeHits.push(x) } }

function App() {
  const hRef = useRef<BattlefieldHandle | null>(null)
  const pRef = useRef<Player | null>(null)
  const [quality, setQuality] = useState<QualityTier>((params.get('quality') as QualityTier) || 'high')
  const [env, setEnv] = useState<Env>((params.get('env') as Env) || 'orbit')
  const [cam, setCam] = useState<CameraPreset>((params.get('cam') as CameraPreset) || 'overview')
  const [map, setMap] = useState(params.get('minimap') === '1')
  const [viewSide, setViewSide] = useState<'A' | 'B'>(params.get('view') === 'b' ? 'B' : 'A')
  const [playing, setPlaying] = useState(autoplay)
  const [t, setT] = useState(0)
  const [hud, setHud] = useState('')
  const [ready, setReady] = useState(false)
  const detachInput = useRef<(() => void) | null>(null)

  const onReady = useCallback((h: BattlefieldHandle) => {
    hRef.current = h
    const p = new Player(h); pRef.current = p
    p.env = ((params.get('env') as Env) || 'orbit')
    h.rt.setEnv(p.env)
    h.rt.setCamera(((params.get('cam') as CameraPreset) || 'overview'))
    detachInput.current?.(); detachInput.current = attachCameraInput(document.body, h.rt, { leftDrag: true, wasd: true, ignore: (t) => t instanceof Element && !!t.closest('.ui, [data-testid=minimap]') })
    p.restart()
    const start = Number(params.get('t') ?? 0)
    if (start > 0) p.seek(start)
    if (duel) { p.playing = false; showcase = new Showcase(h.rt, duel, showOpts, p.env) }
    const w = window as unknown as { __bl: unknown }
    w.__bl = {
      rt: h.rt,
      seek: (s: number) => { h.setPaused(true); p.playing = false; p.seek(s); setT(s); setPlaying(false) },
      renderNow: () => { h.rt.overlay.update(0, h.rt.camera); h.renderNow() },
      setEnv: (e: Env) => { p.env = e; h.rt.setEnv(e); setEnv(e) },
      setCamera: (c: CameraPreset) => { h.rt.setCamera(c); setCam(c) },
      setViewSide: (v: 'A' | 'B') => { h.rt.setViewSide(v); setViewSide(v) },
      setMinimap: (on: boolean) => { h.rt.setMinimap(on); setMap(on) },
      zoomView: (z: number) => h.rt.setZoomView(z),
      panView: (fx: number, z: number) => h.rt.panToField(fx, z),
      resetView: () => h.rt.resetView(),
      viewState: () => h.rt.viewState,
      setPlacement: (z: import('./types').PlacementSpec | null) => h.rt.setPlacement(z, true),
      placeAt: (lane: 0 | 1, pos: number, lat: number, phase: 'move' | 'release' = 'move') => { const r = h.rt.placeAt(lane, pos, lat, phase); h.rt.placementSnap(); return r },
      focusUnit: (id: string, flip = 1, side?: number) => { h.rt.focusUnit(id, flip, side); setCam('unit') },
      setQuality: (q: QualityTier) => { h.rt.setQuality(q); setQuality(q) },
      /** CPU cost of the scene update and of a render call (software GL here, so the render figure is only a ratio) */
      bench: (n: number) => {
        let u = 0, r = 0
        for (let i = 0; i < n; i++) { const a = performance.now(); p.tick(1 / 60); h.rt.update(1 / 60); const b = performance.now(); h.rt.render(); h.rt.post.composer.renderer.getContext().finish(); const c = performance.now(); u += b - a; r += c - b }
        return { updateMs: u / n, renderMs: r / n }
      },
      measure: () => h.rt.measure(),
      setInsets: (i: import('./types').ViewInsets | null) => h.rt.setViewInsets(i),
      setHud: (s: import('./types').HudSwitches) => h.rt.setHud(s),
      setReducedMotion: (on: boolean) => h.rt.setReducedMotion(on),
      /** screen px of a lane point / a Sortie / a structure (client anchors) */
      projectLane: (side: 'A' | 'B', lane: 0 | 1, pos: number, lat = 0, y = 0) => h.rt.projectLane(side, lane, pos, lat, y),
      unprojectScreen: (side: 'A' | 'B', x: number, y: number) => h.rt.unprojectScreen(side, x, y),
      projectEntity: (id: string, part?: 'top' | 'chest' | 'ground', offset?: { x?: number; y?: number; z?: number }) => h.rt.projectEntity(id, part, offset),
      placementInfo: () => h.rt.placementInfo(),
      demoPlan: () => demoPlan(),
      /** signature showcase: stage a duel for a chassis and play its Strike once (or in a loop) */
      signature: (chassis: string, o: Partial<typeof showOpts> = {}) => { const d = DUELS[chassis]; if (!d) return false; p.playing = false; showcase = new Showcase(h.rt, d, { ...showOpts, loop: false, ...o }, p.env); return true },
      get showcase() { return showcase ? { t: showcase.t, done: showcase.done, sig: h.rt.sigInfo() } : null },
      /** step the showcase and the scene together by hand (frame grabs): pause first with `h.setPaused` via `pauseLoop` */
      sigStep: (n: number, dt = 1 / 30) => { for (let i = 0; i < n; i++) { showcase?.tick(dt); h.rt.update(dt) } h.rt.overlay.update(0, h.rt.camera); h.rt.render() },
      pauseLoop: (on: boolean) => h.setPaused(on),
      /** a live attacker of this chassis and its nearest enemy (Strike cut-in checks) */
      cutPair: (chassis: string) => { const us = [...h.rt.unitsDebug()]; const me = us.find((u) => u.chassis === chassis); if (!me) return null; let best: (typeof us)[number] | null = null; for (const o of us) if (o.side !== me.side && (!best || Math.abs(o.pos.x - me.pos.x) < Math.abs(best.pos.x - me.pos.x))) best = o; return best ? { src: me.id, tgt: best.id } : null },
      /** step the runtime by hand (cut-in frames): n steps of dt seconds, then render */
      stepRender: (n: number, dt = 1 / 30) => { for (let i = 0; i < n; i++) h.rt.update(dt); h.rt.render() },
      anchors: () => (window as unknown as { __cutAnchors?: unknown }).__cutAnchors ?? null,
      /** put any unit into a Strike hold now (roster close-ups) */
      strikeNow: (id: string, target: string | null, secs = 1.2) => { const us = [...h.rt.unitsDebug()]; const me = us.find((u) => u.id === id); target = target ?? me?.targetId ?? us.find((u) => me && u.side !== me.side)?.id ?? id; h.rt.play([{ type: 'strikeStart', t: 0, source: id, target, name: 'Halo Lance', shape: 'single', hold: 2 }]); for (let t = 0; t < secs; t += 1 / 30) h.rt.update(1 / 30) },
      /** ten machines spread along one lane, mixed sides, all fighting: a lateral slotting / bar stacking / facing check */
      stress: (n = 10, laneIdx: 0 | 1 = 1) => {
        const chassis = ['kestrel', 'mistral', 'gannet', 'rampart', 'barbican', 'flint', 'auger', 'jackal', 'gimlet', 'kestrel']
        const cls = ['marksman', 'brawler', 'raider', 'brawler', 'marksman', 'marksman', 'brawler', 'raider', 'raider', 'marksman'] as const
        const base = frameAt(26, p.env)
        const ss: import('./types').SceneSortie[] = []
        for (let i = 0; i < n; i++) {
          const side = i % 2 === 0 ? 'A' : 'B'
          ss.push({ id: `S${i}`, side, lane: laneIdx, x: 24 + (i * 52) / Math.max(1, n - 1) + (i % 2 ? 2 : -2), hullPct: 100 - i * 6, shieldPct: i % 3 === 0 ? 50 : 0, gaugePct: 20 + i * 5, class: cls[i % 10]!, doctrine: 'hunter', faction: side === 'A' ? 'concord' : 'dominion', chassis: chassis[i % 10]!, state: 'attacking', targetId: undefined })
        }
        for (const s of ss) { let best: typeof s | null = null; for (const o of ss) if (o.side !== s.side && (!best || Math.abs(o.x - s.x) < Math.abs(best.x - s.x))) best = o; s.targetId = best?.id }
        h.rt.reset(); h.rt.pushFrame({ ...base, sorties: ss, deployables: [] })
        for (let i = 0; i < 40; i++) { h.rt.pushFrame({ ...base, time: 26 + i * 0.1, sorties: ss, deployables: [] }); h.rt.update(0.1) }
        // a fight passes behind: A units lose their target and the enemy sits behind them
        return ss.map((s) => s.id)
      },
      /** flip the targets of every stress unit to the nearest enemy BEHIND it (facing reversal check) */
      stressBehind: () => {
        const base = frameAt(26, p.env)
        const cur = [...h.rt.unitsDebug()]
        const ss = cur.map((u) => ({ id: u.id, side: u.side, lane: u.lane, x: u.fieldX, hullPct: 100, shieldPct: 0, gaugePct: 30, class: u.cls, doctrine: 'hunter' as const, faction: u.faction, chassis: u.chassis, state: 'attacking' as const, targetId: undefined as string | undefined }))
        for (const s of ss) { let best: typeof s | null = null; for (const o of ss) { const behind = s.side === 'A' ? o.x < s.x : o.x > s.x; if (o.side !== s.side && behind && (!best || Math.abs(o.x - s.x) < Math.abs(best.x - s.x))) best = o } s.targetId = best?.id }
        for (let i = 0; i < 40; i++) { h.rt.pushFrame({ ...base, time: 30 + i * 0.1, sorties: ss, deployables: [] }); h.rt.update(0.1) }
        return ss.map((s) => ({ id: s.id, target: s.targetId }))
      },
      drawStats: () => h.rt.drawStats(),
      info: () => ({ ...h.rt.info, ...h.frameMs() }),
      duration: DEMO_DURATION,
      get t() { return p.t },
    }
    ;(w as unknown as { __placeHits: unknown[] }).__placeHits = placeHits
    if (!autoplay) h.setPaused(true)
    setReady(true)
    ;(window as unknown as { __blReady: boolean }).__blReady = true
  }, [])

  const driver = useCallback((dt: number) => { if (showcase) showcase.tick(dt); else pRef.current?.tick(dt) }, [])

  useEffect(() => {
    const id = setInterval(() => {
      const p = pRef.current, h = hRef.current
      if (!p || !h) return
      setT(p.t)
      if (perf) { const f = h.frameMs(); const i = h.rt.info; setHud(`${f.fps.toFixed(0)} fps  ${f.avg.toFixed(1)} ms avg  ${f.max.toFixed(1)} ms max  |  ${i.calls} calls  ${(i.triangles / 1000).toFixed(0)}k tris  ${i.programs} programs  ${h.rt.unitCount()} units`) }
    }, 250)
    return () => clearInterval(id)
  }, [])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.code === 'Space') { e.preventDefault(); toggle() } }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  })

  const toggle = () => {
    const p = pRef.current, h = hRef.current; if (!p || !h) return
    if (p.t >= DEMO_DURATION) p.restart()
    p.playing = !p.playing; h.setPaused(!p.playing); setPlaying(p.playing)
  }
  const restart = () => { const p = pRef.current, h = hRef.current; if (!p || !h) return; p.restart(); p.playing = true; h.setPaused(false); setPlaying(true) }
  const scrub = (v: number) => { const p = pRef.current, h = hRef.current; if (!p || !h) return; h.setPaused(true); p.playing = false; p.seek(v); h.renderNow(); setPlaying(false); setT(v) }
  const chooseEnv = (e: Env) => { setEnv(e); const p = pRef.current; if (p) p.env = e; hRef.current?.rt.setEnv(e) }
  const chooseCam = (c: CameraPreset) => { setCam(c); hRef.current?.rt.setCamera(c) }
  const chooseQ = (q: QualityTier) => { setQuality(q) }

  const Btn = (p: { on?: boolean; label: string; onClick: () => void }) => (
    <button className={'bt' + (p.on ? ' on' : '')} onClick={p.onClick}>{p.label}</button>
  )

  return (
    <>
      <Battlefield minimap={map} viewSide={viewSide} callbacks={pageCallbacks} provider={provider} quality={quality} driver={driver} onReady={onReady} />
      <div className="ui top">
        <div className="grp">
          <Btn label={playing ? 'Pause' : 'Play'} onClick={toggle} />
          <Btn label="Restart" onClick={restart} />
        </div>
        <div className="grp">
          {(['orbit', 'ground', 'storm', 'deep'] as Env[]).map((e) => <Btn key={e} on={env === e} label={e} onClick={() => chooseEnv(e)} />)}
        </div>
        <div className="grp">
          {(['commander', 'overview', 'lane0', 'lane1', 'carrierOwn', 'carrierEnemy', 'follow', 'horizon'] as CameraPreset[]).map((c) => <Btn key={c} on={cam === c} label={c === 'commander' ? 'Commander' : c === 'overview' ? 'Overview' : c === 'follow' ? 'Follow' : c === 'horizon' ? 'Horizon' : c === 'carrierOwn' ? 'Carrier' : c === 'carrierEnemy' ? 'Enemy' : `Lane ${Number(c.slice(4)) + 1}`} onClick={() => chooseCam(c)} />)}
        </div>
        <div className="grp">
          <Btn label={map ? 'Map on' : 'Map off'} on={map} onClick={() => setMap(!map)} />
          <Btn label={viewSide === 'A' ? 'View A' : 'View B'} onClick={() => setViewSide(viewSide === 'A' ? 'B' : 'A')} />
        </div>
        <div className="grp">
          {(['high', 'medium', 'low'] as QualityTier[]).map((q) => <Btn key={q} on={quality === q} label={q} onClick={() => chooseQ(q)} />)}
        </div>
      </div>
      <div className="ui bot">
        <span className="clock">{t.toFixed(1).padStart(4, '0')}</span>
        <input type="range" min={0} max={DEMO_DURATION} step={0.1} value={t} onChange={(e) => scrub(Number(e.target.value))} aria-label="time" />
        <span className="clock">{DEMO_DURATION.toFixed(0)}</span>
      </div>
      {perf && <div className="hud">{hud}</div>}
      {!ready && <div className="load">LOADING DECK</div>}
    </>
  )
}

void loadProvider().then(() => createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>))
