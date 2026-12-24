// Screen <-> field mapping for lane and point targeting, through the scene's own projection (handle methods and
// `src/scene/util.ts`). Lanes and points are the pick targets, never unit models. Display geometry only, no rules.
import type { BattlefieldHandle } from '../../scene/Battlefield'
import { LANE_HALF_W, LAT_REACH } from '../../scene/util'
import type { Lane } from '../../engine'

/** The rules' field length (set by the match controller); the scene itself always draws 100. */
let FIELD_LENGTH = 100
export const setFieldLength = (n: number): void => { FIELD_LENGTH = n > 0 ? n : 100 }
/** a field x of the player's side to the 0..1 lane share from its Carrier line, and back */
export const xToPos = (_side: 'A' | 'B', x: number): number => x / FIELD_LENGTH
export const posToX = (_side: 'A' | 'B', pos: number): number => pos * FIELD_LENGTH
/** `lat` at a lane's rail (lat is -1..1 across the reachable width). */
export const RAIL = LANE_HALF_W / LAT_REACH
export interface Pt { x: number; y: number }
/** Field (lane, x, lat -1..1) to pixels inside the scene host. */
export function fieldToScreen(h: BattlefieldHandle, lane: Lane, x: number, lat = 0): Pt {
  const p = h.projectLane('A', lane, xToPos('A', x), lat)
  return { x: p.x, y: p.y }
}
/** Pixels (client coordinates) to the field: the lane, the x along it, lat -1..1 and whether the point is between its rails. */
export function screenToField(h: BattlefieldHandle, rect: DOMRect, clientX: number, clientY: number): { lane: Lane; x: number; lat: number; inLane: boolean } | null {
  const p = h.unprojectScreen('A', clientX - rect.left, clientY - rect.top)
  if (!p) return null
  return { lane: p.lane, x: posToX('A', p.pos), lat: Math.max(-1, Math.min(1, p.lat)), inLane: Math.abs(p.lat) <= RAIL * 1.05 && p.pos > -0.08 && p.pos < 1.08 }
}
/** The four screen corners of a lane band between two field x values. */
export function bandPolygon(h: BattlefieldHandle, lane: Lane, x0: number, x1: number): string {
  const p = [fieldToScreen(h, lane, x0, -RAIL), fieldToScreen(h, lane, x1, -RAIL), fieldToScreen(h, lane, x1, RAIL), fieldToScreen(h, lane, x0, RAIL)]
  return p.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' ')
}
