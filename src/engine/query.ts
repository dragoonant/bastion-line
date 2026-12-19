// ARCH-4: every number the UI shows is computed here.
import { strikeTarget } from './commands'
import { aptMult, buffMult, edgeMult, gaugePct, reachOf, refX } from './core'
import { strikeDamage } from './advance'
import { tn } from './tuning'
import type { Class } from './cards'
import type { Side, State, Timing, TargetRef } from './types'

export function sortieStats(s: State, side: Side, slot: number) {
  const u = s.sides[side].sorties[slot]!
  return {
    status: u.status, class: u.def.class, doctrine: u.def.doctrine, aptitude: u.def.apt, aptMult: aptMult(s, u),
    hp: u.hp, maxHp: u.def.maxHp, melee: u.def.melee, ranged: u.def.ranged, speed: u.def.speed, reach: reachOf(s, u),
    meleeNow: Math.round(u.def.melee * buffMult(s, u, 'melee')), rangedNow: Math.round(u.def.ranged * buffMult(s, u, 'ranged')),
    speedMult: buffMult(s, u, 'speed'), damageTaken: buffMult(s, u, 'damageTaken'), intervalMult: buffMult(s, u, 'interval'),
    shield: u.shield, gauge: u.gauge, abilityCooldownTicks: u.abCd, repairTicks: u.repairLeft, stunned: u.stun > 0,
    cost: u.def.cost, links: u.def.links.slice(), lane: u.lane, x: u.x,
  }
}
export const launchCost = (s: State, side: Side, slot: number): number => s.sides[side].sorties[slot]!.def.cost
export const supply = (s: State, side: Side): number => s.sides[side].supply
export const gauge = (s: State, side: Side): number => gaugePct(s, side)
export function timeLeft(s: State): number {
  const total = tn(s, 'match.seconds') * tn(s, 'tick.hz')
  return Math.max(0, Math.ceil((total - s.tick) / tn(s, 'tick.hz')))
}
export const surge = (s: State): boolean => s.surge
export const classEdge = (s: State, a: Class, b: Class): number => edgeMult(s, a, b)
export const cardText = (s: State, id: string): string => s.texts[id] ?? ''

/** What a Strike would do right now for a given attack timing, per possible brace. */
export function strikePreview(s: State, side: Side, slot: number, timing: Timing) {
  const target: TargetRef | null = strikeTarget(s, side, slot)
  const u = s.sides[side].sorties[slot]!
  const out = { legal: !!target && u.gauge >= 100, target, targetX: target ? refX(s, target) : null as number | null, damage: { none: 0, miss: 0, good: 0, perfect: 0 } }
  if (!target) return out
  const k = { id: 0, side, slot, target, timing, brace: null as Timing | null, ticksLeft: 0 }
  out.damage.none = strikeDamage(s, k)
  for (const b of ['miss', 'good', 'perfect'] as Timing[]) out.damage[b] = strikeDamage(s, { ...k, brace: b })
  return out
}
