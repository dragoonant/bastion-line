// ARCH-4: every number the UI shows is computed here.
import { jointCost, jointPairs, jointReason, overdriveReason, sharedLinks } from './joint'
import { abilityCostOf, launchCostOf } from './commands'
import type { CardDb, Deck, Doctrine, Tier } from './cards'
import { aptMult, buffMult, DEPTHS, guarded, holdRange, launchX, flightTicks, snapPos, bastionX, carrierX, ownX, postX, aliasPos as coreAlias, launchRange as coreRange, lockedByCount, lanes, oneSided, refX, roleMult, sharedTarget, tierValue as tierVal } from './core'
import { evaluateLinks } from './links'
import { strikeAmount, strikeTargets } from './strike'
import { tn } from './tuning'
import type { Depth, Lane, Side, State, TargetRef, Timing } from './types'
import { other } from './types'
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

/** LAUNCH-7 (deprecated, kept for the old three depths): where each depth alias lands and how long the flight takes. */
export function launchPoints(s: State, side: Side) {
  const out: { lane: Lane; depth: Depth; pos: number; x: number; delaySeconds: number; legal: boolean }[] = []
  for (const lane of lanes) for (const depth of DEPTHS) {
    const pos = coreAlias(s, side, lane, depth, false), r = coreRange(s, side, lane)
    out.push({ lane, depth, pos, x: launchX(s, side, depth), delaySeconds: flightTicks(s, pos) / tn(s, 'tick.hz'), legal: pos >= r.min && pos <= r.max })
  }
  return out
}
/** LAUNCH-7: the legal landing distances from the own Carrier line in a lane. */
export const launchRange = (s: State, side: Side, lane: Lane): { min: number; max: number } => coreRange(s, side, lane)
/** LAUNCH-7: ticks of flight before a Sortie launched to `pos` lands (it then needs `launch.recovery` more before it can act). */
export function launchEta(s: State, _side: Side, _slot: number, _lane: Lane, pos: number): number {
  return flightTicks(s, snapPos(s, pos))
}
/** LAUNCH-7: what a landing at `pos` would meet right now: the landing x, flight and recovery ticks, legality, enemy Sorties and inbound enemy launches within `hunter.engage` of it, and own support there. */
export function launchPreview(s: State, side: Side, lane: Lane, pos: number) {
  const p = snapPos(s, pos), r = coreRange(s, side, lane), x = ownX(s, side, p), en = other(side), eng = tn(s, 'hunter.engage')
  const near: { slot: number; distance: number; inbound: boolean; eta: number }[] = []
  for (const e of s.sides[en].sorties) {
    if (e.status !== 'field' || e.hp <= 0) continue
    const inbound = e.transit > 0 && e.transitKind === 'launch'
    const ex = inbound ? e.dest.x : e.x, el = inbound ? e.dest.lane : e.lane
    if (el === lane && Math.abs(ex - x) <= eng) near.push({ slot: e.slot, distance: Math.round(Math.abs(ex - x) * 10) / 10, inbound, eta: inbound ? e.transit : 0 })
  }
  return {
    pos: p, x, lane, legal: p >= r.min - 1e-9 && p <= r.max + 1e-9, flightTicks: flightTicks(s, p), recoveryTicks: Math.round(tn(s, 'launch.recovery') * tn(s, 'tick.hz')),
    engage: eng, enemiesInRange: near,
    underBastion: !s.sides[side].bastions[lane].fallen && Math.abs(x - bastionX(s, side)) <= tn(s, 'bastion.range'),
    underCarrier: Math.abs(x - carrierX(s, side)) <= tn(s, 'carrier.range'),
  }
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

/** The field geometry in lane units (x runs 0..length from side A's Carrier line to side B's; both lanes share it), so a 3D field can line up with the engine exactly. */
export function fieldLayout(s: State) {
  const length = tn(s, 'field.length')
  const side = (sd: Side) => ({
    carrier: { x: carrierX(s, sd), range: tn(s, 'carrier.range'), hp: s.sides[sd].carrier.hp, max: s.sides[sd].carrier.max },
    bastions: ([0, 1] as Lane[]).map((lane) => ({ lane, x: bastionX(s, sd), range: tn(s, 'bastion.range'), fallen: s.sides[sd].bastions[lane].fallen, hp: s.sides[sd].bastions[lane].hp, max: s.sides[sd].bastions[lane].max })),
    wardenPostX: ([0, 1] as Lane[]).map((lane) => postX(s, sd, lane)),
    launchRange: ([0, 1] as Lane[]).map((lane) => coreRange(s, sd, lane)),
  })
  return { length, lanes: 2, laneCoordinate: 'x = distance from side A Carrier line; side B pos = length - x', A: side('A'), B: side('B') }
}

/** JOINT-1: every legal joint Strike pair now, with cost and the shared link tags. */
export function jointStrikes(s: State, side: Side) {
  return jointPairs(s, side).map(([a, b]) => ({ a, b, cost: jointCost(s, side, a, b), links: sharedLinks(s, side, a, b), lead: s.sides[side].sorties[a]!.def.strike.name }))
}
/** What a joint Strike would do for a timing and brace: the combined damage per target (`joint.mult` x both Strikes). `reason` is why it is illegal now, or null. */
export function jointPreview(s: State, side: Side, a: number, b: number, timing: Timing) {
  const reason = jointReason(s, side, a, b)
  const sd = s.sides[side]
  const ok = Number.isInteger(a) && Number.isInteger(b) && !!sd.sorties[a] && !!sd.sorties[b] && a !== b
  const st = ok ? strikeTargets(s, side, a) : null
  const out = { legal: reason === null, reason, cost: ok ? jointCost(s, side, a, b) : 0, mult: tn(s, 'joint.mult'), shape: ok ? sd.sorties[a]!.def.strike.shape : null, target: st?.lock ?? null, targets: [] as { target: TargetRef; x: number; damage: { none: number; miss: number; good: number; perfect: number } }[] }
  if (!st) return out
  const one = (t: TargetRef, lockT: boolean, brace: Timing | null): number => Math.max(tn(s, 'damage.min'), Math.round((strikeAmount(s, side, a, timing, brace, t, lockT) + strikeAmount(s, side, b, timing, brace, t, lockT)) * tn(s, 'joint.mult')))
  for (const t of st.targets) {
    const lockT = !!st.lock && t.kind === st.lock.kind && refX(s, t) === refX(s, st.lock)
    out.targets.push({ target: t, x: refX(s, t), damage: { none: one(t, lockT, null), miss: one(t, lockT, 'miss'), good: one(t, lockT, 'good'), perfect: one(t, lockT, 'perfect') } })
  }
  return out
}
/** OVERDRIVE-1: the team rush for one side, with every number a button or gauge shows. */
export function overdrive(s: State, side: Side) {
  const sd = s.sides[side]
  const reason = overdriveReason(s, side)
  const left = Math.max(0, (sd.odUntil ?? 0) - s.clock)
  return { available: reason === null, reason, used: !!sd.odUsed, unlocked: s.surge, unlockedBy: 'surge', cost: tn(s, 'overdrive.cost'), seconds: tn(s, 'overdrive.seconds'), speedMult: tn(s, 'overdrive.speed'), rateMult: tn(s, 'overdrive.rate'), active: left > 0, secondsLeft: Math.ceil(left / tn(s, 'tick.hz')) }
}
