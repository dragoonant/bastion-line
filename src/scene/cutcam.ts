import * as THREE from 'three'

/** world-space size of a machine (or any subject) used to fit the cut-in camera to it */
export interface Bounds { w: number; d: number; h: number; yMin: number }
export const DEFAULT_BOUNDS: Bounds = { w: 16, d: 16, h: 12, yMin: 0 }

const _up = new THREE.Vector3(0, 1, 0), _r = new THREE.Vector3(), _f = new THREE.Vector3()
const rad = (d: number) => (d * Math.PI) / 180

/**
 * Frame one subject so it fills `fill` of the safe rectangle's height and sits at `screenX` (0..1) across it.
 * The camera is on the flank `zs` (+1 or -1 along Z), turned `yawDeg` towards the way the subject faces (`faceX`, world X sign).
 * Returns the fraction of the safe width the subject covers (for the anchor rectangles).
 */
export function composeSubject(pos: THREE.Vector3, target: THREE.Vector3, c: THREE.Vector3, b: Bounds, zs: number, faceX: number, screenX: number, fill: number, fovDeg: number, aspect: number, yawDeg: number, push = 1): number {
  const th = Math.tan(rad(fovDeg) / 2), yaw = rad(yawDeg)
  const wp = b.w * Math.cos(yaw) + b.d * Math.sin(yaw)
  const dh = b.h / (fill * 2 * th), dw = wp / (0.5 * 2 * th * aspect)
  const dist = Math.max(dh, dw) * push + b.d * 0.5
  const cy = c.y + b.yMin + b.h / 2
  target.set(c.x, cy, c.z)
  pos.set(c.x + faceX * Math.sin(yaw) * dist, cy - b.h * 0.1, c.z + zs * Math.cos(yaw) * dist)
  _f.copy(target).sub(pos).setY(0).normalize()
  _r.crossVectors(_f, _up).normalize()
  const shift = (0.5 - screenX) * 2 * th * aspect * dist
  pos.addScaledVector(_r, shift); target.addScaledVector(_r, shift)
  return wp / (2 * th * aspect * dist)
}

/** Frame two subjects side by side, centred, both inside 0.58 of the safe height and 0.84 of its width; the camera looks across the line between them from the flank `zs`. */
export function composeTwo(pos: THREE.Vector3, target: THREE.Vector3, a: THREE.Vector3, ba: Bounds, b: THREE.Vector3, bb: Bounds, zs: number, fovDeg: number, aspect: number, yawDeg: number, push = 1): void {
  const th = Math.tan(rad(fovDeg) / 2), yaw = rad(yawDeg)
  const hh = Math.max(ba.h, bb.h) * 1.08
  const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz)
  // perpendicular to the line between them, on the camera's flank
  let px = len > 2 ? -dz / len : 0, pz = len > 2 ? dx / len : zs
  if (pz * zs < 0 || (Math.abs(pz) < 1e-3 && px * zs < 0)) { px = -px; pz = -pz }
  const fx = len > 2 ? dx / len : 1, fz = len > 2 ? dz / len : 0
  const span = len + (ba.w + bb.w) / 2
  const dh = hh / (0.58 * 2 * th), dw = (span * Math.cos(yaw) + 6) / (0.84 * 2 * th * aspect)
  const dist = Math.max(dh, dw) * push
  const cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2
  const cy = Math.min(a.y + ba.yMin, b.y + bb.yMin) + hh / 2
  target.set(cx, cy, cz)
  pos.set(cx + (fx * Math.sin(yaw) + px * Math.cos(yaw)) * dist, cy - hh * 0.08, cz + (fz * Math.sin(yaw) + pz * Math.cos(yaw)) * dist)
}
