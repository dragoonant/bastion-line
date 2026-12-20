import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { steerLateral } from '../../src/scene/lanes'
import type { UnitView } from '../../src/scene/units'
import { LAT_REACH } from '../../src/scene/util'

// Plain stand-ins with just the fields lanes.ts reads and writes (the real UnitView needs a model provider and a renderer).
let nextSeed = 1
function unit(o: { id: string; side?: 'A' | 'B'; cls?: 'brawler' | 'marksman' | 'raider'; x?: number; lat?: number; state?: string; meleeKit?: boolean }): UnitView {
  return {
    id: o.id, side: o.side ?? 'A', lane: 0, cls: o.cls ?? 'brawler', meleeKit: !!o.meleeKit, doctrine: 'hunter', state: o.state ?? 'moving',
    pos: new THREE.Vector3(o.x ?? 0, 0, 0), slot: 0, lat: o.lat ?? 0, latTarget: o.lat ?? 0, latVel: 0, latHint: undefined,
    roam: Number.NaN, roamT: 0, roamSeed: nextSeed++ * 7919, roamN: 0, engaged: undefined, flankSide: 1, spot: 0, spotT: 0,
  } as unknown as UnitView
}
const DT = 1 / 60
function step(units: UnitView[], enemy: Map<string, UnitView>, seconds: number, each?: () => void): void {
  for (let t = 0; t < seconds; t += DT) { steerLateral(units, (u) => enemy.get(u.id), [], DT); each?.() }
}

describe('scene lateral roaming (presentation only)', () => {
  it('a machine with no machine target roams across most of the lane width', () => {
    const u = unit({ id: 'A-0', cls: 'raider' })
    let lo = 0, hi = 0
    step([u], new Map(), 90, () => { lo = Math.min(lo, u.lat); hi = Math.max(hi, u.lat) })
    expect(hi - lo).toBeGreaterThan(LAT_REACH * 1.4)
    expect(Math.abs(u.lat)).toBeLessThanOrEqual(LAT_REACH)
  })
  it('sideways speed is capped: no zooming to the target line and back', () => {
    const a = unit({ id: 'A-0', cls: 'brawler', x: 0, lat: -LAT_REACH, state: 'attacking' })
    const b = unit({ id: 'B-0', side: 'B', cls: 'marksman', x: 10, lat: LAT_REACH, state: 'attacking' })
    let prev = a.lat, maxV = 0
    step([a, b], new Map([['A-0', b], ['B-0', a]]), 6, () => { maxV = Math.max(maxV, Math.abs(a.lat - prev) / DT); prev = a.lat })
    expect(maxV).toBeLessThanOrEqual(6.5 * 1.5 + 1e-6)
    // a melee machine does cross the lane toward a target on the far side
    expect(a.lat).toBeGreaterThan(0)
  })
  it('after the fight a machine stays where it ended up instead of springing back to a home slot', () => {
    const a = unit({ id: 'A-0', cls: 'brawler', x: 0, lat: -20, state: 'attacking' })
    const b = unit({ id: 'B-0', side: 'B', cls: 'brawler', x: 6, lat: 15, state: 'attacking' })
    step([a, b], new Map([['A-0', b], ['B-0', a]]), 8)
    const end = a.lat
    a.state = 'moving'
    let v = a.latVel, maxA = 0
    step([a], new Map(), 0.5, () => { maxA = Math.max(maxA, Math.abs(a.latVel - v) / DT); v = a.latVel })
    // it eases into a roam from where it stands (sideways acceleration capped, no snap) and has not gone back to -20
    expect(maxA).toBeLessThanOrEqual(9 + 1e-6)
    expect(Math.abs(a.lat - end)).toBeLessThan(5)
    expect(a.lat).toBeGreaterThan(-10)
  })
})
