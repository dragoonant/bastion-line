// Shared geometry, targeting and stat helpers. Pure functions over State.
import type { BuffStat, Class } from './cards'
import { tn } from './tuning'
import type { Lane, Side, Sortie, State, TargetRef } from './types'
import { other } from './types'

export const dirOf = (side: Side): 1 | -1 => (side === 'A' ? 1 : -1)
/** Position `d` units from `side`'s own end. */
export const ownX = (s: State, side: Side, d: number): number => (side === 'A' ? d : tn(s, 'field.length') - d)
export const bastionX = (s: State, side: Side): number => ownX(s, side, tn(s, 'field.bastionX'))
export const carrierX = (s: State, side: Side): number => ownX(s, side, 0)
export const launchX = (s: State, side: Side): number => ownX(s, side, tn(s, 'field.launchX'))
export const lanes: Lane[] = [0, 1]

export const onField = (u: Sortie): boolean => u.status === 'field' && u.reloc === 0
/** Can be chosen as the target of an attack: on the field, not moving between lanes, not locked in a Strike. */
export const targetable = (u: Sortie): boolean => u.status === 'field' && u.reloc === 0 && !u.lock && u.hp > 0

export function buffMult(s: State, u: Sortie, stat: BuffStat): number {
  let m = 1
  for (const b of u.buffs) if (b.stat === stat && b.until > s.tick) m *= b.mult
  return Math.min(tn(s, 'buff.max'), Math.max(tn(s, 'buff.min'), m))
}

export const aptMult = (s: State, u: Sortie): number => tn(s, `aptitude.${u.def.apt}`)
export const classRange = (s: State, c: Class): number => tn(s, `class.${c}.range`)
export const reachOf = (s: State, u: Sortie): number => classRange(s, u.def.class)
export const beats = (a: Class, b: Class): boolean =>
  (a === 'brawler' && b === 'raider') || (a === 'raider' && b === 'marksman') || (a === 'marksman' && b === 'brawler')
export const edgeMult = (s: State, a: Class, b: Class): number => (beats(a, b) ? tn(s, 'class.edge') : 1)

export const speedOf = (s: State, u: Sortie): number => u.def.speed * tn(s, 'move.scale') * aptMult(s, u) * buffMult(s, u, 'speed') / tn(s, 'tick.hz')
export const attackTicks = (s: State, u: Sortie): number =>
  Math.max(1, Math.round(tn(s, `class.${u.def.class}.interval`) * tn(s, 'tick.hz') * buffMult(s, u, 'interval')))

export function structureInFront(s: State, side: Side, lane: Lane): TargetRef {
  return s.sides[side].bastions[lane].fallen ? { kind: 'carrier', side } : { kind: 'bastion', side, lane }
}
export function refX(s: State, r: TargetRef): number {
  if (r.kind === 'sortie') return s.sides[r.side].sorties[r.slot]!.x
  if (r.kind === 'bastion') return bastionX(s, r.side)
  return carrierX(s, r.side)
}
export const refLane = (s: State, r: TargetRef): Lane | null => (r.kind === 'sortie' ? s.sides[r.side].sorties[r.slot]!.lane : r.kind === 'bastion' ? r.lane : null)

/** The Carrier can be damaged only once at least one of its Bastions has fallen (FIELD-4). */
export const carrierOpen = (s: State, side: Side): boolean => s.sides[side].bastions[0].fallen || s.sides[side].bastions[1].fallen

export const hasWarden = (s: State, side: Side, lane: Lane): boolean =>
  s.sides[side].sorties.some((u) => u.status === 'field' && u.reloc === 0 && u.lane === lane && u.def.doctrine === 'warden')

export function postX(s: State, side: Side, lane: Lane): number {
  const front = s.sides[side].bastions[lane].fallen ? carrierX(s, side) : bastionX(s, side)
  return front + dirOf(side) * tn(s, 'warden.post')
}

export function nearestEnemySortie(s: State, side: Side, lane: Lane, x: number, within = Infinity, around = x): Sortie | null {
  let best: Sortie | null = null, bd = Infinity
  for (const e of s.sides[other(side)].sorties) {
    if (!targetable(e) || e.lane !== lane) continue
    if (Math.abs(e.x - around) > within) continue
    const d = Math.abs(e.x - x)
    if (d < bd) { bd = d; best = e }
  }
  return best
}

/** DOC-1..3: what this Sortie is currently trying to hit. */
export function pickTarget(s: State, side: Side, u: Sortie): TargetRef | null {
  const enemy = other(side)
  switch (u.def.doctrine) {
    case 'breacher': return structureInFront(s, enemy, u.lane)
    case 'hunter': {
      const e = nearestEnemySortie(s, side, u.lane, u.x)
      return e ? { kind: 'sortie', side: enemy, slot: e.slot } : structureInFront(s, enemy, u.lane)
    }
    case 'warden': {
      const post = postX(s, side, u.lane)
      const e = nearestEnemySortie(s, side, u.lane, u.x, tn(s, 'warden.zone'), post)
      return e ? { kind: 'sortie', side: enemy, slot: e.slot } : null
    }
  }
}

/** True when the referenced target can currently be attacked. */
export function refTargetable(s: State, r: TargetRef): boolean {
  if (r.kind === 'sortie') return targetable(s.sides[r.side].sorties[r.slot]!)
  if (r.kind === 'bastion') { const b = s.sides[r.side].bastions[r.lane]; return !b.fallen && !b.lock }
  return carrierOpen(s, r.side) && !s.sides[r.side].carrier.lock
}

export function gaugePct(s: State, side: Side): number {
  const sd = s.sides[side]
  const cur = sd.bastions[0].hp + sd.bastions[1].hp + sd.carrier.hp
  const max = sd.bastions[0].max + sd.bastions[1].max + sd.carrier.max
  return Math.round((cur / max) * 1000) / 10
}
