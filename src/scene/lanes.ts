import { LANE_W, LAT_REACH } from './util'
import type { UnitView } from './units'
import type { StructureView } from './structures'

/**
 * Lateral placement. The engine models a lane as one axis (distance along the lane), so where a machine stands across the
 * lane is presentation only. Each unit gets a stable slot (launch order within its side and lane) and a role:
 *  - front: melee chassis, brawlers and Wardens hold the middle of the lane front
 *  - fan: marksmen spread wide behind and to the sides
 *  - flank: raiders hold the edges and, when fighting, swing round the target's flank
 * `steerLateral` turns that into a target offset per unit, then runs a separation pass so no two machines overlap.
 */
export const LANE_HALF = LANE_W / 2
const EDGE = LAT_REACH // keep machines clear of the lane rails
const MIN_SEP = 8.4
const BASTION_CLEAR = 15 // a Bastion is about 15 across: machines pass beside it

/** 0, +1, -1, +2, -2 ... */
export const slotIndex = (slot: number): number => Math.ceil(slot / 2) * (slot % 2 === 1 ? 1 : -1)

export type LatRole = 'front' | 'fan' | 'flank'
export function roleOf(u: UnitView): LatRole {
  if (u.doctrine === 'warden' || u.meleeKit || u.cls === 'brawler') return u.cls === 'raider' ? 'flank' : 'front'
  return u.cls === 'raider' ? 'flank' : 'fan'
}

/** the offset a unit settles at when not engaged */
export function restLat(u: UnitView): number {
  if (u.latHint !== undefined) return clampLat(u.latHint * EDGE)
  const k = slotIndex(u.slot)
  switch (roleOf(u)) {
    case 'front': return clampLat(k * 12)
    case 'fan': return clampLat(k * 17 + (k === 0 ? 10 : 0))
    case 'flank': return clampLat((k >= 0 ? 1 : -1) * 18 + k * 3)
  }
}
const clampLat = (v: number): number => Math.max(-EDGE, Math.min(EDGE, v))

export function steerLateral(units: UnitView[], enemyOf: (u: UnitView) => UnitView | undefined, bastions: StructureView[], dt: number): void {
  for (const u of units) {
    let t = restLat(u)
    const en = u.state === 'attacking' || u.state === 'strikeWindup' ? enemyOf(u) : undefined
    if (en) {
      const dx = Math.abs(en.pos.x - u.pos.x)
      if (u.meleeKit || u.cls === 'brawler') {
        // close in around the target's flank: wide when far, tight when adjacent
        const side = u.slot % 2 === 0 ? 1 : -1
        t = en.latTarget + side * Math.min(15, 5 + dx * 0.22)
      } else if (u.cls === 'raider') {
        const side = u.slot % 2 === 0 ? -1 : 1
        t = en.latTarget + side * Math.min(17, 8 + dx * 0.2)
      } else {
        // marksmen keep their fan but lean a little toward the target so shots cross the field diagonally
        t = t * 0.75 + en.latTarget * 0.25
      }
    }
    u.latTarget = clampLat(t)
  }
  // keep clear of the Bastions standing in the lane
  for (const u of units) for (const b of bastions) {
    if (b.fallen || b.lane !== u.lane || Math.abs(u.pos.x - b.pos.x) > BASTION_CLEAR) continue
    if (Math.abs(u.latTarget) < BASTION_CLEAR - 1) u.latTarget = (u.latTarget === 0 ? (u.slot % 2 ? 1 : -1) : Math.sign(u.latTarget)) * (BASTION_CLEAR - 1)
  }
  // separation: push apart in z (x is driven by the engine); two passes
  const n = units.length
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < n; i++) {
      const a = units[i]!
      for (let j = i + 1; j < n; j++) {
        const b = units[j]!
        if (a.lane !== b.lane) continue
        const dx = a.pos.x - b.pos.x
        if (Math.abs(dx) >= MIN_SEP) continue
        const dz = a.latTarget - b.latTarget
        const need = Math.sqrt(MIN_SEP * MIN_SEP - dx * dx)
        if (Math.abs(dz) >= need) continue
        const dir = dz === 0 ? (a.slot > b.slot ? 1 : -1) : Math.sign(dz)
        const push = (need - Math.abs(dz)) / 2
        a.latTarget = clampLat(a.latTarget + dir * push); b.latTarget = clampLat(b.latTarget - dir * push)
      }
    }
  }
  for (const u of units) {
    const rate = u.meleeKit || u.cls === 'brawler' ? 2.6 : 2.0
    const k = 1 - Math.exp(-rate * dt)
    u.lat += (u.latTarget - u.lat) * k
  }
}
