// The battlefield camera rig: fixed shots, and the player's free and tracking orbit (pan, turn, zoom, limits).
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { CameraRig, FREE, isPlayerCam } from '../../src/scene/camera'

const settle = (rig: CameraRig, secs = 6): void => {
  const focus = new THREE.Vector3(), lanes: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(0, 0, -22), new THREE.Vector3(0, 0, 22)]
  for (let t = 0; t < secs; t += 1 / 60) { rig.desired(t, focus, lanes); rig.step(1 / 60) }
}

describe('camera rig', () => {
  it('hands a fixed shot to the player without a jump', () => {
    const rig = new CameraRig()
    rig.setPreset('carrierB'); settle(rig)
    const pos = rig.pos.clone(), target = rig.target.clone()
    rig.beginFree()
    expect(rig.preset).toBe('free')
    settle(rig, 1)
    expect(rig.pos.distanceTo(pos)).toBeLessThan(0.5)
    expect(rig.target.distanceTo(target)).toBeLessThan(0.5)
  })

  it('drags, turns and zooms the free camera inside its limits', () => {
    const rig = new CameraRig()
    settle(rig); rig.beginFree()
    const o = rig.orbit.clone(), d = rig.dist, yaw = rig.yaw
    rig.pan(-120, 0, 720)
    expect(rig.orbit.distanceTo(o)).toBeGreaterThan(5) // the field moved under the pointer
    rig.rotate(100, 0); expect(rig.yaw).not.toBeCloseTo(yaw)
    rig.zoom(0.5); expect(rig.dist).toBeCloseTo(d * 0.5)
    for (let i = 0; i < 50; i++) { rig.zoom(0.5); rig.rotate(0, 400); rig.pan(4000, 4000, 720) }
    expect(rig.dist).toBe(FREE.minDist)
    expect(rig.pitch).toBe(FREE.maxPitch)
    expect(Math.abs(rig.orbit.x)).toBeLessThanOrEqual(FREE.maxX)
    expect(Math.abs(rig.orbit.z)).toBeLessThanOrEqual(FREE.maxZ)
    for (let i = 0; i < 50; i++) { rig.zoom(3); rig.rotate(0, -400) }
    expect(rig.dist).toBe(FREE.maxDist)
    expect(rig.pitch).toBe(FREE.minPitch)
  })

  it('a panned free camera settles where the orbit puts it, looking at the orbit point', () => {
    const rig = new CameraRig()
    settle(rig); rig.beginFree(); rig.pan(200, 80, 720); settle(rig, 3)
    expect(rig.target.distanceTo(rig.orbit)).toBeLessThan(0.01)
    expect(rig.pos.distanceTo(rig.orbit)).toBeCloseTo(rig.dist, 1)
  })

  it('every fixed shot leaves the player camera', () => {
    for (const p of ['overview', 'lane0', 'lane1', 'carrierA', 'carrierB', 'follow'] as const) {
      const rig = new CameraRig(); rig.beginFree(); rig.setPreset(p); settle(rig, 1)
      expect(isPlayerCam(rig.preset)).toBe(false)
      expect(Number.isFinite(rig.pos.x + rig.pos.y + rig.pos.z)).toBe(true)
      expect(rig.pos.y).toBeGreaterThan(rig.target.y) // every shot looks down at the field
    }
  })
})
