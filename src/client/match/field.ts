// Screen <-> field mapping for lane and point targeting. Lanes and points are the pick targets, never unit models.
// Uses the scene's camera (read-only) and its field-to-world constants; display geometry only, no rules.
import * as THREE from 'three'
import { LANE_Z, WORLD_PER_UNIT, laneZ, wx } from '../../scene/util'
import type { SceneRuntime } from '../../scene/runtime'
import type { Lane } from '../../engine'

export const LANE_HALF = LANE_Z * 0.78
const v = new THREE.Vector3()
const ray = new THREE.Raycaster()
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
const ndc = new THREE.Vector2()

export interface Pt { x: number; y: number }
/** Field (lane, x, sideways offset in world units) to pixels inside `rect`. */
export function fieldToScreen(rt: SceneRuntime, rect: DOMRect, lane: Lane, x: number, dz = 0, y = 0): Pt {
  rt.camera.updateMatrixWorld()
  v.set(wx(x), y, laneZ(lane) + dz).project(rt.camera)
  return { x: (v.x * 0.5 + 0.5) * rect.width, y: (-v.y * 0.5 + 0.5) * rect.height }
}
/** Pixels (client coordinates) to the field: which lane band the point is in (or the nearer one) and the x along it. */
export function screenToField(rt: SceneRuntime, rect: DOMRect, clientX: number, clientY: number): { lane: Lane; x: number; lat: number; inLane: boolean } | null {
  ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -(((clientY - rect.top) / rect.height) * 2 - 1))
  rt.camera.updateMatrixWorld()
  ray.setFromCamera(ndc, rt.camera)
  const hit = ray.ray.intersectPlane(ground, v)
  if (!hit) return null
  const lane: Lane = hit.z < 0 ? 0 : 1
  return { lane, x: hit.x / WORLD_PER_UNIT + 50, lat: hit.z - laneZ(lane), inLane: Math.abs(hit.z - laneZ(lane)) <= LANE_HALF * 1.25 }
}
/** The four screen corners of a lane band between two field x values. */
export function bandPolygon(rt: SceneRuntime, rect: DOMRect, lane: Lane, x0: number, x1: number): string {
  const p = [fieldToScreen(rt, rect, lane, x0, -LANE_HALF), fieldToScreen(rt, rect, lane, x1, -LANE_HALF), fieldToScreen(rt, rect, lane, x1, LANE_HALF), fieldToScreen(rt, rect, lane, x0, LANE_HALF)]
  return p.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' ')
}
