import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { SceneRuntime } from './runtime'
import type { CameraPreset, Env, QualityTier, SceneCallbacks, SceneEvent, SceneFrame, PlacementSpec, ViewInsets, HudSwitches, ScreenPoint, LanePoint, Side } from './types'
import type { ModelProvider } from './rigs/modelProvider'

export interface BattlefieldHandle {
  rt: SceneRuntime
  /** stop/start the internal real-time loop (the page drives time itself when scrubbing) */
  setPaused(p: boolean): void
  /** draw one frame now (post-processing included) */
  renderNow(): void
  /** lane/pos/lat -> screen px in the scene host (pos from `side`'s Carrier line) */
  projectLane(side: Side, lane: 0 | 1, pos: number, lat?: number, y?: number): ScreenPoint
  /** screen px in the scene host -> lane/pos/lat, or null when the ray misses the deck plane */
  unprojectScreen(side: Side, x: number, y: number): LanePoint | null
  /** screen anchor of a Sortie or structure id */
  /** `offset` is a world-space shift (x along the lane, y up, z across) applied before projecting, e.g. { y: 2 } for a label above the head */
  projectEntity(id: string, part?: 'top' | 'chest' | 'ground', offset?: { x?: number; y?: number; z?: number }): ScreenPoint | null
  /** last real frame durations in ms (rolling) */
  frameMs(): { avg: number; max: number; fps: number }
}

export interface BattlefieldProps {
  /** latest state snapshot (10 Hz is plenty; the scene interpolates) */
  frame?: SceneFrame
  /** events since the previous call; pushed once per array identity */
  events?: SceneEvent[]
  quality?: QualityTier
  env?: Env | null
  camera?: CameraPreset
  provider?: ModelProvider
  /** pixels of the window the field must stay out of (HUD hand, bars): the camera recomposes inside the rest. Default none */
  viewInsets?: ViewInsets
  /** which of the scene's own overlays to draw; each defaults to true */
  hud?: HudSwitches
  /** shorter cut-ins, no screen shake, no speed lines */
  reducedMotion?: boolean
  /** continuous card placement: shades the legal area, shows the ghost, ring and catapult arc; reports via callbacks.onPlace. null/undefined ends it */
  placement?: PlacementSpec | null
  callbacks?: SceneCallbacks
  /** the commander camera stands behind this side's Carrier (the view is mirrored for B). Default 'A' */
  viewSide?: Side
  /** corner minimap (click to jump the view). Default off */
  minimap?: boolean
  /** called every real frame before the scene updates (a host can feed frames and events here) */
  driver?: (dt: number, rt: SceneRuntime) => void
  onReady?: (h: BattlefieldHandle) => void
}

/**
 * The 3D battlefield. One renderer and one canvas for the whole session.
 * Pure function of frames and events: pass `frame` and `events` props, or drive `handle.rt` directly.
 */
export function Battlefield(props: BattlefieldProps) {
  const host = useRef<HTMLDivElement>(null)
  const handle = useRef<BattlefieldHandle | null>(null)
  const latest = useRef(props); latest.current = props

  useEffect(() => {
    const el = host.current!
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'
    el.insertBefore(canvas, el.firstChild)
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true })
    const rt = new SceneRuntime(renderer, el, latest.current.quality ?? 'high', latest.current.provider)
    rt.callbacks = latest.current.callbacks ?? {}
    rt.setHud(latest.current.hud ?? {}); rt.setReducedMotion(!!latest.current.reducedMotion)
    rt.setViewInsets(latest.current.viewInsets ?? null)
    const resize = () => { const r = el.getBoundingClientRect(); rt.resize(Math.max(2, Math.round(r.width)), Math.max(2, Math.round(r.height)), window.devicePixelRatio || 1) }
    resize()
    const ro = new ResizeObserver(resize); ro.observe(el)
    rt.warmUp()
    let paused = false, raf = 0, last = performance.now()
    const ring: number[] = []
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      const dt = (now - last) / 1000; last = now
      if (paused) return
      ring.push(dt * 1000); if (ring.length > 90) ring.shift()
      latest.current.driver?.(dt, rt)
      rt.update(dt); rt.render()
    }
    raf = requestAnimationFrame(loop)
    const h: BattlefieldHandle = {
      rt,
      setPaused: (p) => { paused = p; last = performance.now() },
      renderNow: () => rt.render(),
      projectLane: (s, l, p, lat, y) => rt.projectLane(s, l, p, lat, y),
      unprojectScreen: (s, x, y) => rt.unprojectScreen(s, x, y),
      projectEntity: (id, part, offset) => rt.projectEntity(id, part, offset),
      frameMs: () => { const n = ring.length || 1; const avg = ring.reduce((a, b) => a + b, 0) / n; return { avg, max: Math.max(0, ...ring), fps: 1000 / Math.max(avg, 0.001) } },
    }
    handle.current = h
    latest.current.onReady?.(h)
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); rt.dispose(); renderer.dispose(); renderer.forceContextLoss(); canvas.remove(); handle.current = null
    }
  }, [])

  useEffect(() => { const h = handle.current; if (h && props.quality) h.rt.setQuality(props.quality) }, [props.quality])
  useEffect(() => { handle.current?.rt.setEnv(props.env ?? null) }, [props.env])
  const ins = props.viewInsets
  useEffect(() => { handle.current?.rt.setViewInsets(ins ?? null) }, [ins?.top, ins?.right, ins?.bottom, ins?.left])
  const hud = props.hud
  useEffect(() => { handle.current?.rt.setHud(hud ?? {}) }, [hud?.callouts, hud?.endBanner, hud?.strikeRings, hud?.gauges, hud?.surgeText])
  useEffect(() => { handle.current?.rt.setReducedMotion(!!props.reducedMotion) }, [props.reducedMotion])
  useEffect(() => { handle.current?.rt.setPlacement(props.placement ?? null) }, [props.placement])
  useEffect(() => { handle.current?.rt.setViewSide(props.viewSide ?? 'A') }, [props.viewSide])
  useEffect(() => { handle.current?.rt.setMinimap(!!props.minimap) }, [props.minimap])
  useEffect(() => { if (props.camera) handle.current?.rt.setCamera(props.camera) }, [props.camera])
  useEffect(() => { if (props.frame) handle.current?.rt.pushFrame(props.frame) }, [props.frame])
  useEffect(() => { if (props.events?.length) handle.current?.rt.play(props.events) }, [props.events])
  useEffect(() => { if (handle.current) handle.current.rt.callbacks = props.callbacks ?? {} }, [props.callbacks])

  return <div ref={host} style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: '#000' }} />
}
