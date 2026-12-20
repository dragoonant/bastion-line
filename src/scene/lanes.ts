import { LANE_W, LAT_REACH } from './util'
import type { UnitView } from './units'
import type { StructureView } from './structures'

/**
 * Lateral placement. The engine models a lane as one axis (distance along the lane), so where a machine stands across the
 * lane is presentation only. Every machine keeps its own sideways position (there is no home slot it springs back to) and
 * moves sideways like it moves forward: at a capped speed with acceleration, never snapping.
 *  - no machine target (advancing, shelling a structure, a Warden at its post): roam toward a wander point anywhere across
 *    the lane, picked again every few seconds, so machines drift and cross the whole width
 *  - melee (brawlers, blade/drill/lance kits): cross the lane toward the target, ending on the side they came from
 *  - raiders: swing round the target to a flank and hold it
 *  - marksmen: pick a firing spot near where they stand, lean a little toward the target, and shift it every few seconds
 * `steerLateral` turns that into a goal per unit, keeps machines beside standing Bastions, separates neighbours, then moves.
 */
export const LANE_HALF = LANE_W / 2
const EDGE = LAT_REACH // keep machines clear of the lane rails
const MIN_SEP = 8.4
const BASTION_CLEAR = 15 // a Bastion is about 15 across: machines pass beside it
/** sideways top speed (world units per second) and acceleration */
const LAT_SPEED = { brawler: 6.5, raider: 8, marksman: 4.5 } as const
const LAT_ACCEL = 9
/** extra sideways speed for a melee machine closing on its target */
const MELEE_CLOSE = 1.5

const clampLat = (v: number): number => Math.max(-EDGE, Math.min(EDGE, v))
const isMelee = (u: UnitView): boolean => u.meleeKit || u.cls === 'brawler'

/** deterministic per-unit random in [0, 1): the unit's id hash and a counter (no shared rng, so seeks replay the same) */
export function unitRand(u: UnitView): number {
  u.roamN++
  const v = Math.sin(u.roamSeed * 0.001 + u.roamN * 12.9898) * 43758.5453
  return v - Math.floor(v)
}

function pickRoam(u: UnitView): void {
  // anywhere across the lane, but at least a third of the width away so the drift reads
  let g = (unitRand(u) * 2 - 1) * EDGE
  if (Math.abs(g - u.lat) < EDGE * 0.66) g = clampLat(u.lat + (g >= u.lat ? 1 : -1) * EDGE * (0.66 + unitRand(u) * 0.5))
  if (Math.abs(g - u.lat) < EDGE * 0.3) g = -Math.sign(u.lat || 1) * EDGE * (0.4 + unitRand(u) * 0.5)
  u.roam = clampLat(g); u.roamT = 4 + unitRand(u) * 5
}

/** the sideways position a unit is heading for this frame, before Bastion clearance and separation */
export function lateralGoal(u: UnitView, en: UnitView | undefined, dt: number): number {
  if (u.state === 'stunned' || u.state === 'strikeWindup') return u.lat
  if (en && en.lane === u.lane) {
    const dx = Math.abs(en.pos.x - u.pos.x)
    if (u.engaged !== en.id) {
      // a new target: remember which side we approach from, and a firing spot for marksmen
      u.engaged = en.id
      u.flankSide = u.lat === en.lat ? (unitRand(u) < 0.5 ? -1 : 1) : u.lat > en.lat ? 1 : -1
      u.spot = clampLat(u.lat + (en.lat - u.lat) * 0.3 + (unitRand(u) * 2 - 1) * 6); u.spotT = 5 + unitRand(u) * 4
    }
    if (isMelee(u)) return en.lat + u.flankSide * Math.min(10, 3 + dx * 0.15)
    if (u.cls === 'raider') {
      // flip to the open flank when the chosen one is against a rail
      if (Math.abs(en.lat + u.flankSide * 12) > EDGE) u.flankSide = -u.flankSide as 1 | -1
      return en.lat + u.flankSide * Math.min(16, 8 + dx * 0.1)
    }
    u.spotT -= dt
    if (u.spotT <= 0) { u.spot = clampLat(u.spot + (unitRand(u) * 2 - 1) * 16 + (en.lat - u.spot) * 0.15); u.spotT = 5 + unitRand(u) * 4 }
    return u.spot
  }
  u.engaged = undefined
  u.roamT -= dt
  if (!Number.isFinite(u.roam) || u.roamT <= 0 || Math.abs(u.roam - u.lat) < 1.5) pickRoam(u)
  return u.roam
}

export function steerLateral(units: UnitView[], enemyOf: (u: UnitView) => UnitView | undefined, bastions: StructureView[], dt: number): void {
  for (const u of units) u.latTarget = clampLat(lateralGoal(u, enemyOf(u), dt))
  // keep clear of the Bastions standing in the lane: pass on the side the machine is already on
  for (const u of units) for (const b of bastions) {
    if (b.fallen || b.lane !== u.lane || Math.abs(u.pos.x - b.pos.x) > BASTION_CLEAR) continue
    if (Math.abs(u.latTarget) < BASTION_CLEAR - 1) {
      const side = Math.abs(u.lat) > 0.5 ? Math.sign(u.lat) : u.latTarget !== 0 ? Math.sign(u.latTarget) : u.slot % 2 ? 1 : -1
      u.latTarget = side * (BASTION_CLEAR - 1)
    }
  }
  // separation: push goals apart in z (x is driven by the engine)
  const n = units.length
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < n; i++) {
      const a = units[i]!
      for (let j = i + 1; j < n; j++) {
        const b = units[j]!
        if (a.lane !== b.lane) continue
        const dx = a.pos.x - b.pos.x
        if (Math.abs(dx) >= MIN_SEP) continue
        const dz = a.lat - b.lat
        const need = Math.sqrt(MIN_SEP * MIN_SEP - dx * dx)
        if (Math.abs(dz) >= need) continue
        const dir = dz === 0 ? (a.slot > b.slot ? 1 : -1) : Math.sign(dz)
        const push = (need - Math.abs(dz)) / 2 + 1
        a.latTarget = clampLat(a.latTarget + dir * push); b.latTarget = clampLat(b.latTarget - dir * push)
      }
    }
  }
  // move: speed-capped with acceleration, slowing into the goal
  for (const u of units) {
    let vmax: number = LAT_SPEED[u.cls]
    if (isMelee(u) && u.engaged !== undefined) vmax *= MELEE_CLOSE
    const err = u.latTarget - u.lat
    const want = Math.max(-vmax, Math.min(vmax, err * 1.4))
    const dv = want - u.latVel, step = LAT_ACCEL * dt
    u.latVel += Math.max(-step, Math.min(step, dv))
    u.lat = clampLat(u.lat + u.latVel * dt)
    if (Math.abs(u.lat) >= EDGE && Math.sign(u.latVel) === Math.sign(u.lat)) u.latVel = 0
  }
}
