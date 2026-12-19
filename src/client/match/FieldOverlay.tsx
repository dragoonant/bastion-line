// Placement and targeting on the 3D field. A launch can land at any point of the legal stretch of either lane:
// the stretch is shaded, a ghost follows the pointer (or the keyboard cursor) with its flight time and reach ring,
// and a click, tap or drop places the unit. Abilities and Tactics pick a lane or a point the same way.
// Units in flight (both sides) are marked where they will land, so the player can answer them.
import { useEffect, useReducer } from 'react'
import { tn } from '../../engine'
import type { Lane } from '../../engine'
import type { SceneRuntime } from '../../scene/runtime'
import { landing, launchRange } from '../launchApi'
import { cap, whyNot } from '../text'
import { ctl } from './controller'
import { bandPolygon, fieldToScreen, screenToField, LANE_HALF } from './field'
import { useDrag } from './Hand'
import { useMatch } from './store'

const LANES: Lane[] = [0, 1]
/** Touch drags aim above the finger so the ghost is not under it. */
export const TOUCH_LIFT = 64

function useRefresh(on: boolean) {
  const [, bump] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (!on) return
    const id = window.setInterval(bump, 120) // the camera can move (cut-ins, beats): keep the marks on the lanes
    window.addEventListener('resize', bump)
    return () => { window.clearInterval(id); window.removeEventListener('resize', bump) }
  }, [on])
}

/** Landing markers for every unit in flight. Always on; never takes input. */
export function InboundMarkers({ rt, host }: { rt: SceneRuntime | null; host: HTMLDivElement | null }) {
  const inbound = useMatch((m) => m.inbound)
  const s = useMatch((m) => m.state)
  useRefresh(inbound.length > 0)
  if (!rt || !host || !s || inbound.length === 0) return null
  const rect = host.getBoundingClientRect()
  const hz = tn(s, 'tick.hz')
  return (
    <svg className="inbound" width={rect.width} height={rect.height} data-testid="inbound">
      {inbound.map((m) => {
        const c = fieldToScreen(rt, rect, m.lane, m.x)
        const a = fieldToScreen(rt, rect, m.lane, m.x - 3), b = fieldToScreen(rt, rect, m.lane, m.x + 3)
        const rx = Math.max(16, Math.abs(b.x - a.x) / 2)
        const left = Math.max(0, (m.landsAtTick - s.tick) / hz)
        return (
          <g key={m.id} className={`inb inb-${m.side}`} data-testid={`inbound-${m.side}`}>
            <ellipse cx={c.x} cy={c.y} rx={rx} ry={rx * 0.42} />
            <path d={`M${c.x - 9},${c.y - 30} L${c.x},${c.y - 16} L${c.x + 9},${c.y - 30}`} />
            <text x={c.x} y={c.y - 36} textAnchor="middle">{m.side === 'A' ? 'Landing' : 'Enemy inbound'} {left.toFixed(1)} s</text>
          </g>
        )
      })}
    </svg>
  )
}

export function FieldOverlay({ rt, host }: { rt: SceneRuntime | null; host: HTMLDivElement | null }) {
  const targeting = useMatch((m) => m.targeting)
  const cursor = useMatch((m) => m.cursor)
  const s = useMatch((m) => m.state)
  const drag = useDrag((d) => d.drag)
  useRefresh(!!targeting)
  // a card dragged over the field moves the same cursor the keyboard and the pointer move
  useEffect(() => {
    if (!drag || !rt || !host) return
    const f = screenToField(rt, host.getBoundingClientRect(), drag.x, drag.y - (drag.touch ? TOUCH_LIFT : 0))
    if (f?.inLane) useMatch.setState({ cursor: { lane: f.lane, x: f.x, lat: f.lat, live: true } })
    else if (useMatch.getState().cursor.live) useMatch.setState({ cursor: { ...useMatch.getState().cursor, live: false } })
  }, [drag, rt, host])
  if (!targeting || !rt || !host || !s) return null
  const c = ctl()
  if (!c) return null
  const rect = host.getBoundingClientRect()
  const len = tn(s, 'field.length')
  const onMove = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') return
    const f = screenToField(rt, rect, e.clientX, e.clientY)
    if (f?.inLane) useMatch.setState({ cursor: { lane: f.lane, x: f.x, lat: f.lat, live: true } })
  }
  const onClick = (e: React.MouseEvent) => {
    const f = screenToField(rt, rect, e.clientX, e.clientY)
    if (!f || !f.inLane) { c.cancel(); return }
    c.pick(f.lane, f.x, f.lat)
  }
  const onMenu = (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); c.cancel() }
  let body: React.ReactNode = null
  let title = ''
  let hint = ''
  if (targeting.kind === 'launch') {
    const u = s.sides.A.sorties[targeting.slot]
    const ranges = LANES.map((lane) => launchRange(s, 'A', lane))
    const lane: Lane = ranges[cursor.lane] ? cursor.lane : ranges[0] ? 0 : 1
    const land = landing(s, 'A', targeting.slot, lane, cursor.x, (cmd) => c.sim.check(cmd))
    title = `Place ${u?.def.rigName ?? ''}`
    hint = 'anywhere on the lit stretch of either lane'
    const zones = LANES.map((l) => {
      const r = ranges[l]
      if (!r) {
        const t = fieldToScreen(rt, rect, l, len * 0.25)
        return <g key={l} className="zone no" data-testid={`zone-${l}`}><polygon points={bandPolygon(rt, rect, l, 0, len * 0.5)} /><text x={t.x} y={t.y} textAnchor="middle" className="sub">No launch on lane {l + 1}</text></g>
      }
      return <g key={l} className={`zone${l === lane ? ' hot' : ''}`} data-testid={`zone-${l}`}><polygon points={bandPolygon(rt, rect, l, Math.max(0, r.lo - 1), Math.min(len, r.hi + 1))} /></g>
    })
    let ghost: React.ReactNode = null
    if (land) {
      const g = fieldToScreen(rt, rect, lane, land.x, cursor.live ? Math.max(-LANE_HALF, Math.min(LANE_HALF, cursor.lat)) : 0)
      const mid = fieldToScreen(rt, rect, lane, land.x)
      const r0 = fieldToScreen(rt, rect, lane, land.x - land.engage), r1 = fieldToScreen(rt, rect, lane, land.x + land.engage)
      const rx = Math.max(24, Math.abs(r1.x - r0.x) / 2)
      const from = fieldToScreen(rt, rect, lane, ranges[lane]?.posAtLo === Math.min(ranges[lane]?.posAtLo ?? 0, ranges[lane]?.posAtHi ?? 0) ? 0 : len)
      const ok = land.why === null
      const sub = land.meets.length ? `Meets ${land.meets.slice(0, 2).join(', ')}${land.meets.length > 2 ? ` +${land.meets.length - 2}` : ''}` : land.underBastion ? 'Under your Bastion\'s guns' : land.underCarrier ? 'Under your Carrier\'s guns' : `Lane ${lane + 1}, no enemy near`
      ghost = (
        <g className={'ghostmark' + (ok ? '' : ' bad')} data-testid="placement-ghost">
          <path className="arc" d={`M${from.x},${from.y} Q${(from.x + g.x) / 2},${Math.min(from.y, g.y) - 90} ${g.x},${g.y}`} />
          <ellipse className="reach" cx={mid.x} cy={mid.y} rx={rx} ry={rx * 0.42} />
          <ellipse className="pad" cx={g.x} cy={g.y} rx="30" ry="12" />
          <text x={g.x} y={g.y - 40} textAnchor="middle">{ok ? `Lands in ${land.eta.toFixed(1)} s` : cap(whyNot(land.why ?? ''))}</text>
          <text x={g.x} y={g.y - 22} textAnchor="middle" className="sub">{sub}</text>
        </g>
      )
    }
    body = <>{zones}{ghost}</>
  } else {
    const lanes: Lane[] = targeting.kind === 'ability' && targeting.mode === 'point' ? [s.sides.A.sorties[targeting.slot]?.lane ?? 0] : LANES
    const wantsPoint = targeting.mode !== 'lane'
    const what = targeting.kind === 'ability' ? s.sides.A.sorties[targeting.slot]?.def.ability?.name ?? 'Ability' : s.texts[s.sides.A.tactics.find((t) => t.slot === targeting.slot)?.id ?? '']?.split(' (')[0] ?? 'Tactic'
    title = what
    hint = `pick a ${wantsPoint ? 'point on a lane' : 'lane'}`
    const lane = lanes.includes(cursor.lane) ? cursor.lane : lanes[0]!
    const m = fieldToScreen(rt, rect, lane, Math.max(0, Math.min(len, cursor.x)))
    body = (
      <>
        {lanes.map((l) => <g key={l} className={`zone${lane === l ? ' hot' : ''}`} data-testid={`lane-${l}`}><polygon points={bandPolygon(rt, rect, l, 0, len)} /></g>)}
        {wantsPoint && <g className="marker"><ellipse cx={m.x} cy={m.y} rx="34" ry="13" /><text x={m.x} y={m.y - 20} textAnchor="middle">Lane {lane + 1}</text></g>}
      </>
    )
  }
  return (
    <div className={'fieldov' + (drag ? ' dragging' : '')} data-testid="field-overlay" onPointerMove={onMove} onClick={onClick} onContextMenu={onMenu}>
      <svg width={rect.width} height={rect.height}>{body}</svg>
      <div className="aimbar"><b>{cap(title)}</b><span>{hint} · <kbd>Q</kbd>/<kbd>E</kbd> lane · <kbd>←</kbd>/<kbd>→</kbd> point · <kbd>Space</kbd> confirm · <kbd>Esc</kbd> or right-click cancels</span></div>
    </div>
  )
}
