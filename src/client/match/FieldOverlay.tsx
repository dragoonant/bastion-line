// Placement and targeting on the 3D field. A launch can land at any point of the legal stretch of either lane:
// the scene shades that stretch and draws the ghost, its reach ring and the catapult arc (`placement` prop);
// this layer turns pointer, touch, drag and keyboard input into one cursor, moves the scene ghost to it and
// shows the engine's landing preview beside it. Abilities and Tactics pick a lane or a point the same way.
import { useEffect, useMemo, useReducer, useRef } from 'react'
import { tn } from '../../engine'
import type { Lane } from '../../engine'
import type { BattlefieldHandle } from '../../scene/Battlefield'
import type { PlacementHit, PlacementSpec, SceneCallbacks } from '../../scene/types'
import { xToPos } from './field'
import { duck, music } from '../audio'
import { db } from '../data'
import { landing, launchRange, placementRanges } from '../launchApi'
import { cap, whyNot } from '../text'
import { ctl } from './controller'
import { bandPolygon, fieldToScreen, screenToField } from './field'
import { useDrag } from './Hand'
import { useMatch } from './store'
import type { InboundMark } from './store'
import { registerTag } from './tagLayout'

const LANES: Lane[] = [0, 1]
/** Touch drags aim above the finger so the ghost is not under it. */
export const TOUCH_LIFT = 64

function useRefresh(on: boolean) {
  const [, bump] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (!on) return
    const id = window.setInterval(bump, 40) // the camera can move (zoom, pan, cut-ins, beats): keep the marks on the lanes
    window.addEventListener('resize', bump)
    return () => { window.clearInterval(id); window.removeEventListener('resize', bump) }
  }, [on])
}

// ---- scene callbacks (one stable object for the whole match) -----------------------------------------------------
let readout: HTMLDivElement | null = null
let lastHit: PlacementHit | null = null
/** The scene's last placement report (the clamped point its ghost stands on). */
export const placementHit = (): PlacementHit | null => lastHit
export const sceneCallbacks: SceneCallbacks = {
  // sound follows engine events (matchAudio.ts), not the scene's animations
  onSurge: () => {},
  onCutIn: () => {},
  // a kill-cam stops the match clock until the machine is down
  onKillCam: (on) => ctl()?.setDeathHold(on),
  // a signature attack holds the local clock until it hands back
  onSignature: (on) => ctl()?.onSignature(on),
  onSigSound: (name) => ctl()?.onSigSound(name),
  // the staged cut-in says where its clear space is: the timing rings are drawn there
  onCutAnchors: (a) => {
    const cur = useMatch.getState().anchors
    if (!a) { if (cur) { useMatch.setState({ anchors: null }); ctl()?.shotOver() } return }
    const near = (p: { x: number; y: number; r: number }, q: { x: number; y: number; r: number }): boolean => Math.abs(p.x - q.x) < 2 && Math.abs(p.y - q.y) < 2 && Math.abs(p.r - q.r) < 2
    if (!cur || cur.stage !== a.stage || !near(cur.strike, a.strike) || !near(cur.brace, a.brace)) useMatch.setState({ anchors: { stage: a.stage, strike: { ...a.strike }, brace: { ...a.brace } } })
  },
  onCamera: (p) => { if (useMatch.getState().cam !== p) useMatch.setState({ cam: p }) },
  onPlace: (hit) => { lastHit = hit; readout?.classList.toggle('edge', !hit.valid) },
  onPlaceAnchor: (p) => {
    if (!readout) return
    readout.style.visibility = p.visible ? 'visible' : 'hidden'
    readout.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-100%)`
  },
}

/** The scene `placement` prop for the armed launch (null when no launch is being placed). Legal stretch and reach come from the engine. */
export function usePlacementSpec(): PlacementSpec | null {
  const targeting = useMatch((m) => m.targeting)
  const s = useMatch((m) => m.state)
  const slot = targeting?.kind === 'launch' ? targeting.slot : -1
  const u = s && slot >= 0 ? s.sides.A.sorties[slot] : undefined
  const pr = s && u ? placementRanges(s, 'A') : null
  const key = pr && u ? `${slot}|${u.def.chassis}|${pr.engage}|${pr.ranges.map((r) => `${r.min}-${r.max}`).join('|')}` : ''
  return useMemo(() => {
    if (!pr || !u) return null
    return { side: 'A', ranges: pr.ranges, engageRadius: pr.engage, ghost: { chassis: u.def.chassis, faction: db.rigs[u.def.rigId]?.faction ?? 'concord', class: u.def.class } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
}

function InboundTag({ m, handle, text }: { m: InboundMark; handle: BattlefieldHandle; text: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  // above the landing ring; enemy countdowns keep their place before anything else (priority)
  useEffect(() => { const el = ref.current; if (!el) return; return registerTag(`inbound:${m.id}`, el, () => { const p = fieldToScreen(handle, m.lane, m.x); return { x: p.x, y: p.y - 30, visible: true } }, m.side === 'B' ? 5 : 3) }, [m.id, m.lane, m.x, m.side, handle])
  return <span ref={ref} className={`inb inb-${m.side}`} data-testid={`inbound-${m.side}`} style={{ visibility: 'hidden' }}>{text}</span>
}

/** Countdown callouts for every unit in flight; the scene draws the landing rings themselves. Never takes input. */
export function InboundMarkers({ handle }: { handle: BattlefieldHandle | null }) {
  const inbound = useMatch((m) => m.inbound)
  const s = useMatch((m) => m.state)
  // hidden while a Strike ring or the end sequence has the screen: the camera is not on the field then
  const busy = useMatch((m) => m.aim !== null || m.held || m.over || m.killCam)
  useRefresh(inbound.length > 0)
  if (!handle || !s || inbound.length === 0 || busy) return null
  const hz = tn(s, 'tick.hz')
  return (
    <div className="inbound" data-testid="inbound">
      {inbound.map((m) => {
        const left = Math.max(0, (m.landsAtTick - s.tick) / hz)
        return <InboundTag key={m.id} m={m} handle={handle} text={`${m.side === 'A' ? 'Landing' : 'Enemy inbound'} ${left.toFixed(1)} s`} />
      })}
    </div>
  )
}

export function FieldOverlay({ handle, host, placement }: { handle: BattlefieldHandle | null; host: HTMLDivElement | null; placement: PlacementSpec | null }) {
  const targeting = useMatch((m) => m.targeting)
  const cursor = useMatch((m) => m.cursor)
  const s = useMatch((m) => m.state)
  const drag = useDrag((d) => d.drag)
  const readoutRef = useRef<HTMLDivElement>(null)
  useRefresh(!!targeting)
  // a card dragged over the field moves the same cursor the keyboard and the pointer move
  useEffect(() => {
    if (!drag || !handle || !host) return
    const f = screenToField(handle, host.getBoundingClientRect(), drag.x, drag.y - (drag.touch ? TOUCH_LIFT : 0))
    if (f?.inLane) useMatch.setState({ cursor: { lane: f.lane, x: f.x, lat: f.lat, live: true } })
    else if (useMatch.getState().cursor.live) useMatch.setState({ cursor: { ...useMatch.getState().cursor, live: false } })
  }, [drag, handle, host])

  const isLaunch = targeting?.kind === 'launch'
  const c = ctl()
  const ranges = s && isLaunch ? LANES.map((lane) => launchRange(s, 'A', lane)) : []
  const lane: Lane = ranges[cursor.lane] ? cursor.lane : ranges[0] ? 0 : 1
  const land = s && c && targeting?.kind === 'launch' ? landing(s, 'A', targeting.slot, lane, cursor.x, (cmd) => c.driver.check(cmd)) : null
  const landX = land?.x ?? null
  const lat = cursor.live ? cursor.lat : 0
  // the scene ghost stands on the engine's landing point for the cursor
  useEffect(() => {
    readout = readoutRef.current
    if (!handle || !placement || landX === null) return
    handle.rt.placeAt(lane, xToPos('A', landX), lat, 'move')
  }, [handle, placement, lane, landX, lat])
  useEffect(() => () => { readout = null; lastHit = null }, [])

  if (!targeting || !handle || !host || !s || !c) return null
  const rect = host.getBoundingClientRect()
  const len = tn(s, 'field.length')
  const onMove = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') return
    const f = screenToField(handle, rect, e.clientX, e.clientY)
    if (f?.inLane) useMatch.setState({ cursor: { lane: f.lane, x: f.x, lat: f.lat, live: true } })
  }
  const onClick = (e: React.MouseEvent) => {
    const f = screenToField(handle, rect, e.clientX, e.clientY)
    if (!f || !f.inLane) { c.cancel(); return }
    c.pick(f.lane, f.x, f.lat)
  }
  const onMenu = (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); c.cancel() }
  let body: React.ReactNode = null
  let note: React.ReactNode = null
  let title = ''
  let hint = ''
  if (targeting.kind === 'launch') {
    const u = s.sides.A.sorties[targeting.slot]
    title = `Place ${u?.def.rigName ?? ''}`
    hint = 'anywhere on the lit stretch of either lane'
    // outlines only: the scene shades the legal stretch; these keep the edges crisp and name a closed lane
    body = LANES.map((l) => {
      const r = ranges[l]
      if (!r) {
        const t = fieldToScreen(handle, l, len * 0.25)
        return <g key={l} className="zone no" data-testid={`zone-${l}`}><polygon points={bandPolygon(handle, l, 0, len * 0.5)} /><text x={t.x} y={t.y} textAnchor="middle" className="sub">No launch on lane {l + 1}</text></g>
      }
      return <g key={l} className={`zone edge${l === lane ? ' hot' : ''}`} data-testid={`zone-${l}`}><polygon points={bandPolygon(handle, l, r.lo, r.hi)} /></g>
    })
    if (land) {
      const ok = land.why === null
      const sub = land.meets.length ? `Meets ${land.meets.slice(0, 2).join(', ')}${land.meets.length > 2 ? ` +${land.meets.length - 2}` : ''}` : land.underBastion ? 'Under your Bastion\'s guns' : land.underCarrier ? 'Under your Carrier\'s guns' : `Lane ${lane + 1}, no enemy near`
      note = (
        <div ref={readoutRef} className={'placeread' + (ok ? '' : ' bad')} data-testid="placement-ghost">
          <b>{ok ? `Lands in ${land.eta.toFixed(1)} s` : cap(whyNot(land.why ?? ''))}</b>
          <span>{sub}</span>
        </div>
      )
    }
  } else {
    const lanes: Lane[] = targeting.kind === 'ability' && targeting.mode === 'point' ? [s.sides.A.sorties[targeting.slot]?.lane ?? 0] : LANES
    const wantsPoint = targeting.mode !== 'lane'
    const what = targeting.kind === 'ability' ? s.sides.A.sorties[targeting.slot]?.def.ability?.name ?? 'Ability' : s.texts[s.sides.A.tactics.find((t) => t.slot === targeting.slot)?.id ?? '']?.split(' (')[0] ?? 'Tactic'
    title = what
    hint = `pick a ${wantsPoint ? 'point on a lane' : 'lane'}`
    const tl = lanes.includes(cursor.lane) ? cursor.lane : lanes[0]!
    const m = fieldToScreen(handle, tl, Math.max(0, Math.min(len, cursor.x)))
    body = (
      <>
        {lanes.map((l) => <g key={l} className={`zone${tl === l ? ' hot' : ''}`} data-testid={`lane-${l}`}><polygon points={bandPolygon(handle, l, 0, len)} /></g>)}
        {wantsPoint && <g className="marker"><ellipse cx={m.x} cy={m.y} rx="34" ry="13" /><text x={m.x} y={m.y - 20} textAnchor="middle">Lane {tl + 1}</text></g>}
      </>
    )
  }
  return (
    <div className={'fieldov' + (drag ? ' dragging' : '')} data-testid="field-overlay" onPointerMove={onMove} onClick={onClick} onContextMenu={onMenu}>
      <svg width={rect.width} height={rect.height}>{body}</svg>
      {note}
      <div className="aimbar"><b>{cap(title)}</b><span>{hint} · <kbd>Q</kbd>/<kbd>E</kbd> lane · <kbd>←</kbd>/<kbd>→</kbd> point · <kbd>Space</kbd> confirm · <kbd>Esc</kbd> or right-click cancels</span></div>
    </div>
  )
}
