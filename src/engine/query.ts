// ARCH-4: every number the UI shows is computed here.
import { abilityCostOf, launchCostOf } from './commands'
import type { CardDb, Deck, Doctrine, Tier } from './cards'
import { aptMult, buffMult, DEPTHS, guarded, holdRange, launchDelay, launchX, lockedByCount, lanes, oneSided, refX, roleMult, sharedTarget, tierValue as tierVal } from './core'
import { evaluateLinks } from './links'
import { strikeAmount, strikeTargets } from './strike'
import { tn } from './tuning'
import type { Depth, Lane, Side, State, TargetRef, Timing } from './types'
import { gaugePct } from './core'

export function sortieStats(s: State, side: Side, slot: number) {
  const u = s.sides[side].sorties[slot]!
  const sd = s.sides[side]
  return {
    status: u.status, class: u.def.class, doctrine: u.def.doctrine, aptitude: u.def.apt, aptMult: aptMult(s, u),
    hp: u.hp, maxHp: u.def.maxHp, melee: u.def.melee, ranged: u.def.ranged, speed: u.def.speed, reach: holdRange(s, u),
    weapons: u.def.weapons, mainOverride: u.mainOverride, weaponBroken: u.wbreak > 0, weaponSpent: u.spent,
    meleeNow: Math.round(u.def.melee * buffMult(s, u, 'melee')), rangedNow: Math.round(u.def.ranged * buffMult(s, u, 'ranged')),
    speedMult: buffMult(s, u, 'speed'), damageTaken: buffMult(s, u, 'damageTaken'), rateMult: buffMult(s, u, 'rate'), strikePowerMult: buffMult(s, u, 'strikePower'),
    barrier: u.barrier, abilityCooldownTicks: u.abCd, repairTicks: u.repairLeft, stunned: u.stun > 0, stealthed: u.stealth > 0, berserk: u.berserk,
    cost: launchCostOf(sd, u), abilityCost: abilityCostOf(sd, u), links: u.def.links.slice(), signature: u.def.signature, lane: u.lane, x: u.x, lock: u.lock,
    buffs: u.buffs.map((b) => ({ stat: b.stat, kind: b.kind, mult: b.mult, tag: b.tag })),
  }
}
export const launchCost = (s: State, side: Side, slot: number): number => launchCostOf(s.sides[side], s.sides[side].sorties[slot]!)
export const supply = (s: State, side: Side): number => s.sides[side].supply
export const gauge = (s: State, side: Side): number => gaugePct(s, side)
export function timeLeft(s: State): number {
  const total = tn(s, 'match.seconds') * tn(s, 'tick.hz')
  return Math.max(0, Math.ceil((total - s.clock) / tn(s, 'tick.hz')))
}
export const surge = (s: State): boolean => s.surge
export const cardText = (s: State, id: string): string => s.texts[id] ?? ''
export const tierValue = (s: State, t: Tier): number => tierVal(s, t)

/** ROLE-1: the damage multiplier of one doctrine against another doctrine or a structure. */
export const roleEdge = (s: State, attacker: Doctrine, target: Doctrine | 'structure'): number => roleMult(s, attacker, target)

/** STRIKE-1: the side's shared Strike gauge. */
export function strikeGauge(s: State, side: Side) {
  const m = s.sides[side].strike
  return { segments: m / 1000, whole: Math.floor(m / 1000), max: tn(s, 'strike.maxSegments'), milli: m, next: ((m % 1000) / 1000) }
}

/** LOCK-4: who locks whom right now. */
export function locks(s: State) {
  const out: { side: Side; slot: number; lock: TargetRef | null; lockedBy: number; sharedTarget: boolean; oneSided: boolean }[] = []
  for (const side of ['A', 'B'] as Side[]) {
    for (const u of s.sides[side].sorties) {
      if (u.status !== 'field') continue
      out.push({ side, slot: u.slot, lock: u.lock, lockedBy: lockedByCount(s, side, u.slot), sharedTarget: sharedTarget(s, side, u), oneSided: oneSided(s, side, u) })
    }
  }
  return out
}

/** GUARD-1: which structures are guarded by a Warden at its post right now. */
export function guard(s: State) {
  const g = (side: Side) => ({
    bastions: [guarded(s, side, { kind: 'bastion', side, lane: 0 }), guarded(s, side, { kind: 'bastion', side, lane: 1 })] as [boolean, boolean],
    carrier: guarded(s, side, { kind: 'carrier', side }),
  })
  return { A: g('A'), B: g('B'), multiplier: tn(s, 'warden.guard') }
}

/** LAUNCH-7: where a launch would land and how long the flight takes, per lane and depth. */
export function launchPoints(s: State, side: Side) {
  const out: { lane: Lane; depth: Depth; x: number; delaySeconds: number; legal: boolean }[] = []
  for (const lane of lanes) for (const depth of DEPTHS) {
    out.push({ lane, depth, x: launchX(s, side, depth), delaySeconds: launchDelay(s, depth) / tn(s, 'tick.hz'), legal: depth !== 'forward' || !s.sides[side].bastions[lane].fallen })
  }
  return out
}

/** LINK-8: the links a deck would have, usable by a deck builder before a match. */
export function links(db: CardDb, deck: Deck) {
  const r = evaluateLinks(db, deck)
  return { tags: r.tags, counts: r.counts, active: [...r.activeIds].sort(), sorties: r.sorties, gunTiers: r.gunTiers, repairBonus: r.repairBonus }
}

/** What a Strike would do right now for a given attack timing, per possible brace. */
export function strikePreview(s: State, side: Side, slot: number, timing: Timing) {
  const u = s.sides[side].sorties[slot]!
  const st = u.status === 'field' && u.transit === 0 ? strikeTargets(s, side, slot) : null
  const cost = u.def.strike.cost
  const out = {
    legal: !!st && u.stun === 0 && s.sides[side].strike >= cost * 1000, cost, shape: u.def.strike.shape, target: st?.lock ?? null, targets: [] as { target: TargetRef; x: number; damage: { none: number; miss: number; good: number; perfect: number } }[],
  }
  if (!st) return out
  for (const t of st.targets) {
    const lockT = !!st.lock && t.kind === st.lock.kind && refX(s, t) === refX(s, st.lock)
    const d = { none: strikeAmount(s, side, slot, timing, null, t, lockT), miss: 0, good: 0, perfect: 0 }
    for (const b of ['miss', 'good', 'perfect'] as Timing[]) d[b] = strikeAmount(s, side, slot, timing, b, t, lockT)
    out.targets.push({ target: t, x: refX(s, t), damage: d })
  }
  return out
}
