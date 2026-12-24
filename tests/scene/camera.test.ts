import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { CameraRig, FIXED_SHOTS } from '../../src/scene/camera'
import { WORLD_PER_UNIT } from '../../src/scene/util'

// the commander view's goal is private; the tests read it to check the pan and turn maths
const goal = (r: CameraRig) => (r as unknown as { cmdGoal: { x: number; z: number; zoom: number; yaw: number } }).cmdGoal
const lf: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(0, 0, -20), new THREE.Vector3(0, 0, 20)]
/** one rendered frame: the shot's goal, then the glide */
const frame = (r: CameraRig, t: number, dt = 1 / 60) => { r.desired(t, new THREE.Vector3(), lf); r.step(dt) }
const open = (side: 'A' | 'B' = 'A') => { const r = new CameraRig(); r.setView(side); r.preset = 'commander'; r.setZoom(1); return r }

describe('commander camera: pan and turn', () => {
  it('unturned, a forward pan moves up the field and a right pan moves across it (side A)', () => {
    const r = open(), g = goal(r), x0 = g.x, z0 = g.z
    r.panWorld(0, 2 * WORLD_PER_UNIT); expect(g.x - x0).toBeCloseTo(2, 5); expect(g.z).toBeCloseTo(z0, 5)
    r.panWorld(3, 0); expect(g.z - z0).toBeCloseTo(3, 5)
  })
  it('side B is mirrored: forward is still away from the player', () => {
    const r = open('B'), g = goal(r), x0 = g.x
    r.panWorld(0, 2 * WORLD_PER_UNIT); expect(g.x - x0).toBeCloseTo(2, 5)
  })
  it('turned a quarter, a forward pan runs across the deck instead (the pan stays screen-relative)', () => {
    const r = open(), g = goal(r)
    r.turnBy(Math.PI / 2)
    for (let i = 0; i < 120; i++) frame(r, i / 60) // the screen turns with the eased yaw
    expect(r.cmd.yaw).toBeCloseTo(Math.PI / 2, 3)
    const x0 = g.x, z0 = g.z
    r.panWorld(0, 4); expect(g.x).toBeCloseTo(x0, 2); expect(g.z - z0).toBeCloseTo(4, 2)
  })
  it('turning wraps, keeps the eased yaw on the short way round, and keeps a follow going', () => {
    const r = open(), g = goal(r)
    r.beginFollow()
    for (let i = 0; i < 20; i++) r.turnBy(0.5)
    expect(Math.abs(g.yaw)).toBeLessThanOrEqual(Math.PI)
    expect(Math.abs(g.yaw - r.cmd.yaw)).toBeLessThanOrEqual(Math.PI + 1e-9)
    expect(r.following).toBe(true)
    r.panWorld(1, 0); expect(r.following).toBe(false)
  })
  it('a reset puts the view straight again', () => {
    const r = open(); r.turnBy(1); r.resetView(true); expect(goal(r).yaw).toBe(0); expect(r.cmd.yaw).toBe(0)
  })
})

describe('fixed shots', () => {
  for (const side of ['A', 'B'] as const) for (const p of FIXED_SHOTS) {
    it(`${p} (side ${side}) settles to a finite pose looking down at the deck`, () => {
      const r = new CameraRig(); r.setView(side); r.still = true; r.setPreset(p)
      for (let i = 0; i < 240; i++) frame(r, i / 60)
      for (const v of [r.pos, r.target]) for (const c of [v.x, v.y, v.z]) expect(Number.isFinite(c)).toBe(true)
      expect(r.pos.y).toBeGreaterThan(r.target.y)
      expect(r.fov).toBeGreaterThan(10); expect(r.fov).toBeLessThan(90)
    })
  }
  it('a lane shot widens to keep a long lane box in frame', () => {
    const near = new CameraRig(), far = new CameraRig()
    for (const r of [near, far]) { r.still = true; r.setPreset('lane0') }
    far.laneBox[0].x0 = -200; far.laneBox[0].x1 = 200
    for (let i = 0; i < 240; i++) { frame(near, i / 60); frame(far, i / 60) }
    expect(far.pos.distanceTo(far.target)).toBeGreaterThan(near.pos.distanceTo(near.target))
  })
})
