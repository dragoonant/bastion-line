import { StrictMode, useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../styles/base.css'
import './fonts/fonts.css'
import { Battlefield, type BattlefieldHandle } from './Battlefield'
import type { CameraPreset, Env, QualityTier } from './types'
import type { ModelProvider } from './rigs/modelProvider'
import { DEMO_DURATION, eventsBetween, frameAt, FRAME_DT, setMatch } from './demo/script'

const params = new URLSearchParams(location.search)
if (params.get('match') === 'league') setMatch('league')
const autoplay = params.get('autoplay') !== '0'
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
      rt.pushFrame(frameAt(ft, this.env))
      rt.play(eventsBetween(this.lastEvT, ft))
      this.lastEvT = ft
      this.nextK++
    }
  }
  tick(dt: number): void {
    if (!this.playing) return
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
      t = Math.min(to, t + step); this.t = t
      this.feed(t)
      rt.update(step)
    }
    this.t = to
  }
}

/** ?models=glb (default): use public/models/*.glb when the files load, else the box stand-ins; ?models=box forces stand-ins */
let provider: ModelProvider | undefined
async function loadProvider(): Promise<void> {
  if (params.get('models') === 'box') return
  try {
    const { createGlbProvider, loadManifest } = await import('./rigs/glbProvider')
    const urls = await loadManifest()
    if (!urls.kestrel) { const r = await fetch('/models/kestrel.glb', { method: 'HEAD' }); if (r.ok) urls.kestrel = '/models/kestrel.glb' }
    if (Object.keys(urls).length) provider = await createGlbProvider(urls, {})
  } catch { /* stand-ins */ }
}

function App() {
  const hRef = useRef<BattlefieldHandle | null>(null)
  const pRef = useRef<Player | null>(null)
  const [quality, setQuality] = useState<QualityTier>((params.get('quality') as QualityTier) || 'high')
  const [env, setEnv] = useState<Env>((params.get('env') as Env) || 'orbit')
  const [cam, setCam] = useState<CameraPreset>((params.get('cam') as CameraPreset) || 'overview')
  const [playing, setPlaying] = useState(autoplay)
  const [t, setT] = useState(0)
  const [hud, setHud] = useState('')
  const [ready, setReady] = useState(false)

  const onReady = useCallback((h: BattlefieldHandle) => {
    hRef.current = h
    const p = new Player(h); pRef.current = p
    p.env = ((params.get('env') as Env) || 'orbit')
    h.rt.setEnv(p.env)
    h.rt.setCamera(((params.get('cam') as CameraPreset) || 'overview'))
    p.restart()
    const start = Number(params.get('t') ?? 0)
    if (start > 0) p.seek(start)
    const w = window as unknown as { __bl: unknown }
    w.__bl = {
      rt: h.rt,
      seek: (s: number) => { h.setPaused(true); p.playing = false; p.seek(s); setT(s); setPlaying(false) },
      renderNow: () => { h.rt.overlay.update(0, h.rt.camera); h.renderNow() },
      setEnv: (e: Env) => { p.env = e; h.rt.setEnv(e); setEnv(e) },
      setCamera: (c: CameraPreset) => { h.rt.setCamera(c); setCam(c) },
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
      drawStats: () => h.rt.drawStats(),
      info: () => ({ ...h.rt.info, ...h.frameMs() }),
      duration: DEMO_DURATION,
      get t() { return p.t },
    }
    h.rt.callbacks = { onSurge: () => { /* music hook: the game wires its Surge track here */ }, onCutIn: () => { /* duck music */ } }
    if (!autoplay) h.setPaused(true)
    setReady(true)
    ;(window as unknown as { __blReady: boolean }).__blReady = true
  }, [])

  const driver = useCallback((dt: number) => { pRef.current?.tick(dt) }, [])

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
      <Battlefield provider={provider} quality={quality} driver={driver} onReady={onReady} />
      <div className="ui top">
        <div className="grp">
          <Btn label={playing ? 'Pause' : 'Play'} onClick={toggle} />
          <Btn label="Restart" onClick={restart} />
        </div>
        <div className="grp">
          {(['orbit', 'ground', 'storm', 'deep'] as Env[]).map((e) => <Btn key={e} on={env === e} label={e} onClick={() => chooseEnv(e)} />)}
        </div>
        <div className="grp">
          {(['overview', 'lane0', 'lane1', 'follow', 'horizon'] as CameraPreset[]).map((c) => <Btn key={c} on={cam === c} label={c === 'overview' ? 'Overview' : c === 'follow' ? 'Follow' : c === 'horizon' ? 'Horizon' : `Lane ${Number(c.slice(4)) + 1}`} onClick={() => chooseCam(c)} />)}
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
