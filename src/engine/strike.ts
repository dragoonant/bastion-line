// STRIKE-2..7: targets and damage of a Strike. Pure.
import { attackerDuelBlocks, buffMult, dirOf, mainWeapon, postX, refTargetable, refX, roleMult, sameRef, wardenReach } from './core'
import { enemiesIn } from './effects'
import { tn } from './tuning'
import type { Side, State, TargetRef, Timing } from './types'

export interface StrikeTargets { lock: TargetRef | null; targets: TargetRef[] }

/** The targets a Strike by `slot` would hit right now, or null when it has no legal target (STRIKE-3, STRIKE-4). */
export function strikeTargets(s: State, side: Side, slot: number): StrikeTargets | null {
  const u = s.sides[side].sorties[slot]!
  const st = u.def.strike
  const lock = u.lock
  const m = mainWeapon(u) ?? u.mainOverride ?? u.def.weapons.main
  const reach = tn(s, m.kind === 'melee' ? 'strike.reach.melee' : 'strike.reach.ranged')
  const warden = u.def.doctrine === 'warden'
  const post = warden ? postX(s, side, u.lane) : 0
  const zone = warden ? wardenReach(s, u) : Infinity
  const okX = (x: number): boolean => !warden || Math.abs(x - post) <= zone
  const lockOk = !!lock && lock.side !== side && refTargetable(s, lock) && Math.abs(refX(s, lock) - u.x) <= reach && okX(refX(s, lock)) && !attackerDuelBlocks(s, u, lock)
  const rad = st.radius ?? tn(s, 'strike.radius')
  const d = dirOf(side)
  const inLane = (lo: number, hi: number): TargetRef[] => enemiesIn(s, side, u.lane, lo, hi, u).filter((t) => okX(refX(s, t)))
  // FIELD-4b: an area that reaches a Carrier still covered by its Bastions hits it at carrier.coverMult
  const structLock = (len: number, from: number): TargetRef[] => {
    if (!(lock && (lock.kind === 'bastion' || lock.kind === 'carrier') && lockOk && Math.abs(refX(s, lock) - from) <= len)) return []
    const c: TargetRef = { kind: 'carrier', side: lock.side }
    return lock.kind === 'bastion' && s.sides[lock.side].carrier.hp > 0 && Math.abs(refX(s, c) - from) <= len ? [lock, c] : [lock]
  }
  switch (st.shape) {
    case 'single': return lockOk ? { lock, targets: [lock!] } : null
    case 'areaTarget': {
      if (!lockOk) return null
      const lx = refX(s, lock!)
      const ts = inLane(lx - rad, lx + rad).filter((t) => !sameRef(t, lock))
      return { lock, targets: [lock!, ...ts] }
    }
    case 'areaSelf': {
      const ts = [...inLane(u.x - rad, u.x + rad), ...structLock(rad, u.x)]
      return ts.length ? { lock: lockOk ? lock : ts[0]!, targets: ts } : null
    }
    case 'line': case 'cone': {
      const len = tn(s, st.shape === 'line' ? 'strike.lineLength' : 'strike.coneLength')
      const ts = [...inLane(d > 0 ? u.x : u.x - len, d > 0 ? u.x + len : u.x), ...structLock(len, u.x)]
      return ts.length ? { lock: lockOk ? lock : ts[0]!, targets: ts } : null
    }
  }
}

export function strikeAmount(s: State, side: Side, slot: number, timing: Timing, brace: Timing | null, target: TargetRef, isLock: boolean): number {
  const u = s.sides[side].sorties[slot]!
  const st = u.def.strike
  let p = st.power * tn(s, 'strike.scale')
  const fx = st.effects ?? []
  if (fx.some((e) => e.type === 'aptitudePower')) { const rank = ['C', 'B', 'A', 'S'].indexOf(u.def.apt); p *= 1 + (rank - 1) * tn(s, 'strike.aptRank') }
  if (fx.some((e) => e.type === 'killGrowth')) p *= Math.pow(tn(s, 'tier.small'), Math.min(u.kills, tn(s, 'strike.killGrowthMax')))
  const raw = p * tn(s, `strike.timing.${timing}`) * tn(s, `strike.brace.${brace ?? 'none'}`) * roleMult(s, u.def.doctrine, target) * (target.kind === 'bastion' || target.kind === 'carrier' ? tn(s, 'strike.structureMult') : 1) * buffMult(s, u, 'strikePower') * (isLock ? 1 : tn(s, 'strike.areaShare'))
  return Math.max(tn(s, 'damage.min'), Math.round(raw))
}
