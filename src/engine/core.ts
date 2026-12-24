// Shared geometry, targeting, locks and stat helpers. Pure functions over State.
import type { BuffStat, Doctrine, Tier, Weapon } from './cards'
import { tn } from './tuning'
import type { Depth, Lane, Side, Sortie, State, Summon, TargetRef } from './types'
import { other } from './types'

export const dirOf = (side: Side): 1 | -1 => (side === 'A' ? 1 : -1)
/** Position `d` units from `side`'s own end. */
export const ownX = (s: State, side: Side, d: number): number => (side === 'A' ? d : tn(s, 'field.length') - d)
export const bastionX = (s: State, side: Side): number => ownX(s, side, tn(s, 'field.bastionX'))
export const carrierX = (s: State, side: Side): number => ownX(s, side, 0)
export const lanes: Lane[] = [0, 1]
export const DEPTHS: Depth[] = ['carrier', 'bastion', 'forward']
export const launchX = (s: State, side: Side, depth: Depth = 'carrier'): number => ownX(s, side, tn(s, `launch.${depth}X`))
/** Deprecated aliases of the three launch depths as a `pos` (distance from the own Carrier line); a Warden's alias is its post. */
export function aliasPos(s: State, side: Side, lane: Lane, depth: Depth, warden: boolean): number {
  if (warden) return Math.abs(postX(s, side, lane) - carrierX(s, side))
  return tn(s, `launch.${depth}X`)
}
/** Quantise a position to the launch grid (state stays plain JSON with stable numbers). */
export const snapPos = (s: State, pos: number): number => { const g = tn(s, 'launch.grid'); return Math.round(pos / g) * g }
/** LAUNCH-7: legal landing distances from the own Carrier line in a lane: from `launch.minPos` up to `launch.structureGap` short of the nearest standing enemy structure. */
export function launchRange(s: State, side: Side, lane: Lane): { min: number; max: number } {
  const g = tn(s, 'launch.grid')
  const enemyStruct = s.sides[other(side)].bastions[lane].fallen ? tn(s, 'field.length') : tn(s, 'field.length') - tn(s, 'field.bastionX')
  return { min: Math.ceil(tn(s, 'launch.minPos') / g - 1e-9) * g, max: Math.floor((enemyStruct - tn(s, 'launch.structureGap')) / g + 1e-9) * g }
}
/** The landing position a launch command resolves to (explicit `pos`, else the deprecated `depth` alias clamped into range). */
export function resolveLaunchPos(s: State, side: Side, u: Sortie, lane: Lane, pos: number | undefined, depth: Depth | undefined): number {
  if (pos !== undefined) return snapPos(s, pos)
  const r = launchRange(s, side, lane)
  return Math.max(r.min, Math.min(r.max, snapPos(s, aliasPos(s, side, lane, depth ?? 'carrier', u.def.doctrine === 'warden'))))
}
/** Catapult flight in ticks to land `pos` from the own Carrier line. */
export const flightTicks = (s: State, pos: number): number => Math.max(1, Math.round((tn(s, 'launch.flightBase') + tn(s, 'launch.flightPerUnit') * pos) * tn(s, 'tick.hz')))
/** Cannot act: stunned or still recovering from a landing. */
export const inert = (u: Sortie): boolean => u.stun > 0 || u.recover > 0
export const unit = (s: State): number => tn(s, 'range.unit')
export const tierValue = (s: State, t: Tier): number => tn(s, `tier.${t}`)

export const onField = (u: Sortie): boolean => u.status === 'field' && u.transit === 0
/** Can be chosen as the target of an attack: on the field, not in transit, not stealthed. */
export const targetable = (u: Sortie): boolean => u.status === 'field' && u.transit === 0 && u.hp > 0 && u.stealth === 0

// ---- weapons (WPN-1..3) ----
export const mainWeapon = (u: Sortie): Weapon | null => (u.wbreak > 0 || u.spent ? null : u.mainOverride ?? u.def.weapons.main)
export const subWeapon = (u: Sortie): Weapon | null => (u.def.weapons.sub && u.def.weapons.sub.kind !== 'shield' ? u.def.weapons.sub : null)
export const isShieldCarrier = (u: Sortie): boolean => u.def.weapons.sub?.kind === 'shield'
/** Weapon used against something `dist` away: main when in main range, else sub when in sub range, else null (WPN-2). */
export function weaponFor(s: State, u: Sortie, dist: number): Weapon | null {
  const m = mainWeapon(u), b = subWeapon(u)
  if (m && dist <= m.range * unit(s)) return m
  if (b && dist <= b.range * unit(s)) return b
  return null
}
/** Distance at which the Sortie stops advancing: its best enabled weapon's reach. */
export function holdRange(s: State, u: Sortie): number {
  const m = mainWeapon(u), b = subWeapon(u)
  const w = m ?? b
  return w ? w.range * unit(s) : 0
}

// ---- stats ----
export function buffMult(s: State, u: Sortie, stat: BuffStat): number {
  let m = 1
  for (const b of u.buffs) if (b.stat === stat && (b.until < 0 || b.until > s.clock)) m *= b.mult
  return m
}
export const aptMult = (s: State, u: Sortie): number => tn(s, `aptitude.${u.def.apt}`)
export function slowMult(s: State, u: Sortie): number {
  let m = 1
  for (const f of s.sides[other(sideOf(s, u))].fields) if (f.lane === u.lane && f.until > s.clock && Math.abs(f.x - u.x) <= f.radius) m *= f.mult
  return m
}
export function sideOf(s: State, u: Sortie): Side { return s.sides.A.sorties[u.slot] === u ? 'A' : 'B' }
/** Field units per tick. */
/** OVERDRIVE-1: the boost factor while the side's Overdrive window is open, else 1. */
export const odMult = (s: State, u: Sortie, key: string): number => {
  const sd = s.sides.A.sorties[u.slot] === u ? s.sides.A : s.sides.B
  return (sd.odUntil ?? 0) > s.clock ? tn(s, key) : 1
}
export function speedOf(s: State, u: Sortie, mult = 1): number {
  return u.def.speed * tn(s, 'move.scale') * aptMult(s, u) * buffMult(s, u, 'speed') * slowMult(s, u) * mult * odMult(s, u, 'overdrive.speed') / tn(s, 'tick.hz')
}
export const speedStat = (s: State, u: Sortie): number => u.def.speed * buffMult(s, u, 'speed')
export const attackTicks = (s: State, u: Sortie, w: Weapon): number =>
  Math.max(1, Math.round(tn(s, `interval.${w.kind}`) * tn(s, 'tick.hz') * buffMult(s, u, 'rate') / odMult(s, u, 'overdrive.rate')))

// ---- structures and targets ----
export function structureInFront(s: State, side: Side, lane: Lane): TargetRef {
  return s.sides[side].bastions[lane].fallen ? { kind: 'carrier', side } : { kind: 'bastion', side, lane }
}
export const summonById = (s: State, side: Side, id: number): Summon | null => s.sides[side].summons.find((m) => m.id === id) ?? null
export function refX(s: State, r: TargetRef): number {
  if (r.kind === 'sortie') return s.sides[r.side].sorties[r.slot]!.x
  if (r.kind === 'summon') return summonById(s, r.side, r.id)?.x ?? 0
  if (r.kind === 'bastion') return bastionX(s, r.side)
  return carrierX(s, r.side)
}
export function refLane(s: State, r: TargetRef): Lane | null {
  if (r.kind === 'sortie') return s.sides[r.side].sorties[r.slot]!.lane
  if (r.kind === 'summon') return summonById(s, r.side, r.id)?.lane ?? null
  return r.kind === 'bastion' ? r.lane : null
}
export const sameRef = (a: TargetRef | null, b: TargetRef | null): boolean => {
  if (!a || !b) return a === b
  if (a.kind !== b.kind || a.side !== b.side) return false
  if (a.kind === 'sortie') return a.slot === (b as typeof a).slot
  if (a.kind === 'summon') return a.id === (b as typeof a).id
  if (a.kind === 'bastion') return a.lane === (b as typeof a).lane
  return true
}
/** The Carrier can be damaged only once at least one of its Bastions has fallen (FIELD-4). */
export const carrierOpen = (s: State, side: Side): boolean => s.sides[side].bastions[0].fallen || s.sides[side].bastions[1].fallen

/** LOCK-9: under a duel only the two duellists can affect each other. */
export function duelBlocks(s: State, attacker: { side: Side; slot: number } | null, target: Sortie): boolean {
  const t = target
  if (t.duel && t.duelUntil > s.clock) return !attacker || attacker.side !== t.duel.side || attacker.slot !== t.duel.slot
  return false
}
export function attackerDuelBlocks(s: State, a: Sortie, t: TargetRef): boolean {
  if (!a.duel || a.duelUntil <= s.clock) return false
  return !(t.kind === 'sortie' && t.side === a.duel.side && t.slot === a.duel.slot)
}

/** True when the referenced target can currently be attacked (by anything). */
export function refTargetable(s: State, r: TargetRef): boolean {
  if (r.kind === 'sortie') return targetable(s.sides[r.side].sorties[r.slot]!)
  if (r.kind === 'summon') { const m = summonById(s, r.side, r.id); return !!m && m.hp > 0 }
  if (r.kind === 'bastion') { const b = s.sides[r.side].bastions[r.lane]; return !b.fallen && b.hp > 0 }
  return carrierOpen(s, r.side) && s.sides[r.side].carrier.hp > 0
}

// ---- Wardens and guard (LOCK-3, GUARD-1) ----
export function postX(s: State, side: Side, lane: Lane): number {
  const front = s.sides[side].bastions[lane].fallen ? carrierX(s, side) : bastionX(s, side)
  return front + dirOf(side) * tn(s, 'warden.post')
}
export function atPost(s: State, side: Side, u: Sortie): boolean {
  return u.status === 'field' && u.transit === 0 && u.hp > 0 && !inert(u) && u.def.doctrine === 'warden' && Math.abs(u.x - postX(s, side, u.lane)) <= tn(s, 'warden.zone')
}
/** GUARD-1: is this structure currently guarded by a Warden at its post? */
export function guarded(s: State, side: Side, r: TargetRef): boolean {
  if (r.kind === 'bastion') return s.sides[side].sorties.some((u) => u.lane === r.lane && atPost(s, side, u))
  if (r.kind === 'carrier') return s.sides[side].sorties.some((u) => s.sides[side].bastions[u.lane].fallen && atPost(s, side, u))
  return false
}
/** LOCK-3a: a Warden on a foray may keep a lock (and fight) up to `warden.leash` from its post; while breaking off, only inside its circle. */
export function wardenReach(s: State, u: Sortie): number {
  return (u.foray ?? 0) < 0 ? tn(s, 'warden.zone') : tn(s, 'warden.leash')
}
/** LOCK-3a: radius around the post inside which a Warden picks up a NEW lock: `warden.alert`, or its circle while breaking off. */
export function wardenAlert(s: State, u: Sortie): number {
  return (u.foray ?? 0) < 0 ? tn(s, 'warden.zone') : tn(s, 'warden.alert')
}
export const hasWarden = (s: State, side: Side, lane: Lane): boolean => s.sides[side].sorties.some((u) => u.lane === lane && atPost(s, side, u))

// ---- doctrine multipliers (ROLE-1) ----
export function roleMult(s: State, att: Doctrine, target: TargetRef | Doctrine | 'structure' | 'summon'): number {
  const td: Doctrine | 'structure' | 'summon' =
    typeof target === 'string' ? target : target.kind === 'sortie' ? s.sides[target.side].sorties[target.slot]!.def.doctrine : target.kind === 'summon' ? 'summon' : 'structure'
  if (att === 'hunter' && td === 'warden') return tn(s, 'role.hunterVsWarden')
  if (att === 'warden' && td === 'breacher') return tn(s, 'role.wardenVsBreacher')
  if (att === 'warden' && td === 'hunter') return tn(s, 'role.wardenVsHunter')
  if (att === 'breacher' && td === 'warden') return tn(s, 'role.breacherVsWarden')
  if (att === 'breacher' && td === 'structure') return tn(s, 'role.breacherVsStructure')
  if (att === 'hunter' && td === 'breacher') return tn(s, 'role.hunterVsBreacher')
  if (att === 'hunter' && td === 'structure') return tn(s, 'role.hunterVsStructure')
  if (att === 'breacher' && td === 'hunter') return tn(s, 'role.breacherVsHunter')
  return 1
}

// ---- locks (LOCK-1..9) ----
/** Nearest enemy Sortie or summon that `u` may target, optionally restricted to a circle. */
export function nearestEnemy(s: State, side: Side, lane: Lane, x: number, from: Sortie | null, within = Infinity, around = x): TargetRef | null {
  let best: TargetRef | null = null, bd = Infinity
  const en = other(side)
  for (const e of s.sides[en].sorties) {
    if (!targetable(e) || e.lane !== lane || Math.abs(e.x - around) > within) continue
    if (duelBlocks(s, from ? { side, slot: from.slot } : null, e)) continue
    const d = Math.abs(e.x - x)
    if (d < bd) { bd = d; best = { kind: 'sortie', side: en, slot: e.slot } }
  }
  for (const m of s.sides[en].summons) {
    if (m.hp <= 0 || m.lane !== lane || Math.abs(m.x - around) > within) continue
    const d = Math.abs(m.x - x)
    if (d < bd) { bd = d; best = { kind: 'summon', side: en, id: m.id } }
  }
  return best
}

export function validLock(s: State, side: Side, u: Sortie, r: TargetRef | null): boolean {
  if (!r || r.side === side) return false
  if (attackerDuelBlocks(s, u, r)) return false
  if (r.kind === 'sortie') { const e = s.sides[r.side].sorties[r.slot]!; return targetable(e) && e.lane === u.lane && !duelBlocks(s, { side, slot: u.slot }, e) }
  if (r.kind === 'summon') { const m = summonById(s, r.side, r.id); return !!m && m.hp > 0 && m.lane === u.lane }
  return refTargetable(s, r)
}

/** What this Sortie is locked on, from start-of-tick positions. Pure; the caller stores it. */
export function computeLock(s: State, side: Side, u: Sortie): TargetRef | null {
  const enemy = other(side)
  const warden = u.def.doctrine === 'warden'
  const post = warden ? postX(s, side, u.lane) : 0
  const reach = warden ? wardenReach(s, u) : Infinity
  const inZone = (r: TargetRef): boolean => !warden || Math.abs(refX(s, r) - post) <= reach
  // duel (LOCK-9)
  if (u.duel && u.duelUntil > s.clock) {
    const d: TargetRef = { kind: 'sortie', side: u.duel.side, slot: u.duel.slot }
    const e = s.sides[d.side].sorties[d.slot]!
    return targetable(e) && e.lane === u.lane ? d : null
  }
  // taunt (LOCK-6)
  if (u.forced && u.forcedUntil > s.clock && validLock(s, side, u, u.forced) && inZone(u.forced)) return u.forced
  // mark (LOCK-7): the nearest marked enemy in the lane
  let marked: TargetRef | null = null, md = Infinity
  for (const e of s.sides[enemy].sorties) {
    if (e.markUntil > s.clock && targetable(e) && e.lane === u.lane && Math.abs(e.x - u.x) < md && inZone({ kind: 'sortie', side: enemy, slot: e.slot })) { md = Math.abs(e.x - u.x); marked = { kind: 'sortie', side: enemy, slot: e.slot } }
  }
  if (marked && validLock(s, side, u, marked)) return marked
  switch (u.def.doctrine) {
    case 'breacher': return structureInFront(s, enemy, u.lane)
    case 'hunter': {
      if (u.lock && u.lock.kind !== 'bastion' && u.lock.kind !== 'carrier' && validLock(s, side, u, u.lock)) return u.lock
      // LAUNCH-7: a Hunter holds at its landing point and engages what comes within `hunter.engage`; after `hunter.holdSeconds` it advances as before
      const near = nearestEnemy(s, side, u.lane, u.x, u, tn(s, 'hunter.engage'))
      if (near) return near
      if (s.clock - u.landed < Math.round(tn(s, 'hunter.holdSeconds') * tn(s, 'tick.hz'))) return null
      return nearestEnemy(s, side, u.lane, u.x, u) ?? structureInFront(s, enemy, u.lane)
    }
    case 'warden': {
      if (u.lock && (u.lock.kind === 'sortie' || u.lock.kind === 'summon') && validLock(s, side, u, u.lock) && inZone(u.lock)) return u.lock
      return nearestEnemy(s, side, u.lane, u.x, u, wardenAlert(s, u), post)
    }
  }
}

/** Who locks whom right now (LOCK-4): per Sortie `lockedBy` counts enemies whose lock is it. */
export function lockedByCount(s: State, side: Side, slot: number): number {
  let n = 0
  for (const e of s.sides[other(side)].sorties) if (e.status === 'field' && e.lock && e.lock.kind === 'sortie' && e.lock.side === side && e.lock.slot === slot) n++
  return n
}
export function sharedTarget(s: State, side: Side, u: Sortie): boolean {
  if (!u.lock) return false
  return s.sides[side].sorties.some((a) => a !== u && a.status === 'field' && sameRef(a.lock, u.lock))
}
export function oneSided(s: State, side: Side, u: Sortie): boolean {
  if (!u.lock || u.lock.kind !== 'sortie') return false
  const e = s.sides[u.lock.side].sorties[u.lock.slot]!
  return !(e.lock && e.lock.kind === 'sortie' && e.lock.side === side && e.lock.slot === u.slot)
}

export function gaugePct(s: State, side: Side): number {
  // GAUGE-1: Bastions and Carrier weigh gauge.bastion / gauge.bastion / gauge.carrier of the whole
  const sd = s.sides[side], wb = tn(s, 'gauge.bastion'), wc = tn(s, 'gauge.carrier')
  const cur = wb * (sd.bastions[0].hp / sd.bastions[0].max + sd.bastions[1].hp / sd.bastions[1].max) + wc * (sd.carrier.hp / sd.carrier.max)
  return Math.round((cur / (2 * wb + wc)) * 1000) / 10
}
