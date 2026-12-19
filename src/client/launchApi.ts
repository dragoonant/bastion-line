// Free placement launch, behind one seam: the client above this file only speaks "lane and field x".
// The engine speaks `launch { slot, lane, pos, lat }` where `pos` is the distance from the launching side's own
// Carrier line; `query.launchRange`, `query.launchPreview` and the public `launchInbound` event give every number.
// No rules maths here: positions are converted with the engine's own preview, never recomputed.
import { query, tn } from '../engine'
import type { Command, GameEvent, Lane, Side, State } from '../engine'

/** The stretch of a lane a side may land on, in field x (lo < hi) with the engine positions of its two ends. */
export interface LaunchRange { lo: number; hi: number; posAtLo: number; posAtHi: number }
export interface Landing {
  lane: Lane
  /** Field x where the unit will land (the asked point snapped and clamped by the engine's range). */
  x: number
  /** Engine position of that point. */
  pos: number
  /** Flight time in seconds, then the seconds on the ground before it can act. */
  eta: number
  recovery: number
  /** Engine's reason this launch is refused now, null when it is legal. */
  why: string | null
  /** Enemy units the landing would meet: names, with the ones still in flight marked. */
  meets: string[]
  /** How far the engine looks for those, in field units (drawn as the ring). */
  engage: number
  underBastion: boolean
  underCarrier: boolean
}
export interface Inbound { side: Side; lane: Lane; x: number; landsAtTick: number }
type Check = (c: Command) => string | null
const other = (side: Side): Side => (side === 'A' ? 'B' : 'A')

/** The legal stretch of a lane right now, or null when the side has none. */
export function launchRange(s: State, side: Side, lane: Lane): LaunchRange | null {
  const r = query.launchRange(s, side, lane)
  if (!(r.max >= r.min)) return null
  const a = query.launchPreview(s, side, lane, r.min).x, b = query.launchPreview(s, side, lane, r.max).x
  return a <= b ? { lo: a, hi: b, posAtLo: r.min, posAtHi: r.max } : { lo: b, hi: a, posAtLo: r.max, posAtHi: r.min }
}
/** The legal stretch of both lanes as fractions of the lane from the side's own Carrier line (what the scene shades), and the engage radius the engine reports. */
export function placementRanges(s: State, side: Side): { ranges: [{ min: number; max: number }, { min: number; max: number }]; engage: number } {
  const len = tn(s, 'field.length')
  let engage = 0
  const one = (lane: Lane): { min: number; max: number } => {
    const r = query.launchRange(s, side, lane)
    if (!(r.max >= r.min)) return { min: 0, max: 0 }
    engage = query.launchPreview(s, side, lane, r.min).engage
    return { min: r.min / len, max: r.max / len }
  }
  return { ranges: [one(0), one(1)], engage }
}
/** Field x to the engine's position, by reading along the engine's own range ends. */
function posAt(r: LaunchRange, x: number): number {
  if (r.hi === r.lo) return r.posAtLo
  const t = (Math.max(r.lo, Math.min(r.hi, x)) - r.lo) / (r.hi - r.lo)
  return r.posAtLo + (r.posAtHi - r.posAtLo) * t
}

/** The command for "launch this slot at this point" (`lat` is -1..1 across the lane, for the picture only). */
export function launchCommand(s: State, side: Side, slot: number, lane: Lane, x: number, lat = 0): Command | null {
  const r = launchRange(s, side, lane)
  if (!r) return null
  const pos = query.launchPreview(s, side, lane, posAt(r, x)).pos
  return { type: 'launch', slot, lane, pos, lat: Math.max(-1, Math.min(1, Math.round(lat * 100) / 100)) }
}

/** Where a launch at field x lands, how long it flies, what it meets and whether the engine accepts it now. */
export function landing(s: State, side: Side, slot: number, lane: Lane, x: number, check: Check): Landing | null {
  const r = launchRange(s, side, lane)
  if (!r) return null
  const pv = query.launchPreview(s, side, lane, posAt(r, x))
  const hz = tn(s, 'tick.hz')
  const foes = s.sides[other(side)].sorties
  return {
    lane, x: pv.x, pos: pv.pos, eta: pv.flightTicks / hz, recovery: pv.recoveryTicks / hz,
    why: check({ type: 'launch', slot, lane, pos: pv.pos }),
    meets: pv.enemiesInRange.map((e) => `${foes[e.slot]?.def.rigName ?? 'Enemy'}${e.inbound ? ' (inbound)' : ''}`),
    engage: pv.engage, underBastion: pv.underBastion, underCarrier: pv.underCarrier,
  }
}

/** Why this slot cannot be launched anywhere right now (null when some point is legal). */
export function launchBlock(s: State, side: Side, slot: number, check: Check): string | null {
  let first: string | null = null
  for (const lane of [0, 1] as Lane[]) {
    const r = launchRange(s, side, lane)
    if (!r) continue
    for (const x of [r.lo, (r.lo + r.hi) / 2, r.hi]) {
      const c = launchCommand(s, side, slot, lane, x)
      const why = c ? check(c) : 'no launch point'
      if (why === null) return null
      first ??= why
    }
  }
  return first ?? 'no launch point'
}

/** A unit in flight, from the engine's public `launchInbound` event: where and when it lands. */
export function inboundOf(s: State, e: GameEvent): Inbound | null {
  if (e.type !== 'launchInbound') return null
  const side = e.side === 'A' || e.side === 'B' ? e.side : null
  const lane = e.lane === 0 || e.lane === 1 ? e.lane : null
  const x = typeof e.x === 'number' ? e.x : null, eta = typeof e.eta === 'number' ? e.eta : null
  if (!side || lane === null || x === null || eta === null) return null
  return { side, lane, x, landsAtTick: s.tick + eta }
}
