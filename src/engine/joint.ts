// JOINT-1 (Joint Strike) and OVERDRIVE-1 (team rush): rules helpers shared by commands, advance, query and the AI.
import { onField, inert } from './core'
import { tn } from './tuning'
import { strikeTargets } from './strike'
import type { Side, State } from './types'

/** The link tags two Sorties share (active banner or trait tags only: a tag with no active effect does not link). */
export function sharedLinks(s: State, side: Side, a: number, b: number): string[] {
  const ua = s.sides[side].sorties[a], ub = s.sides[side].sorties[b]
  if (!ua || !ub) return []
  const tb = new Set(ub.def.linkBuffs.map((x) => x.tag))
  return [...new Set(ua.def.linkBuffs.map((x) => x.tag))].filter((t) => tb.has(t))
}
/** Segments a joint Strike costs: the dearer Strike plus `joint.extraCost`. */
export const jointCost = (s: State, side: Side, a: number, b: number): number => {
  const sd = s.sides[side]
  return Math.max(sd.sorties[a]!.def.strike.cost, sd.sorties[b]!.def.strike.cost) + tn(s, 'joint.extraCost')
}
/** null when the pair may fire a joint Strike now, else the reason. Checks the pair, the lane, the link, the gap, the gauge and the lead's target. */
export function jointReason(s: State, side: Side, a: number, b: number): string | null {
  const sd = s.sides[side]
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= sd.sorties.length || b >= sd.sorties.length) return 'bad slot'
  if (a === b) return 'same sortie'
  const ua = sd.sorties[a]!, ub = sd.sorties[b]!
  for (const u of [ua, ub]) {
    if (!onField(u) || u.hp <= 0) return 'sortie not on field'
    if (inert(u)) return u.stun > 0 ? 'stunned' : 'recovering'
    if (s.queue.some((q) => q.side === side && (q.slot === u.slot || q.partner === u.slot)) || (s.hold && s.hold.side === side && (s.hold.slot === u.slot || s.hold.partner === u.slot))) return 'strike already pending'
  }
  if (ua.lane !== ub.lane) return 'different lanes'
  if (!sharedLinks(s, side, a, b).length) return 'not linked'
  if (Math.abs(ua.x - ub.x) > tn(s, 'joint.maxGap')) return 'too far apart'
  if (sd.strike < jointCost(s, side, a, b) * 1000) return 'not enough segments'
  if (!strikeTargets(s, side, a)) return 'no target'
  return null
}
/** Every legal joint pair as [lead, partner] with lead < partner (the lead is the lower slot; the shape and lock are the lead's). */
export function jointPairs(s: State, side: Side): [number, number][] {
  const out: [number, number][] = []
  const n = s.sides[side].sorties.length
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (jointReason(s, side, a, b) === null) out.push([a, b])
  return out
}

/** OVERDRIVE-1: null when the side may call Overdrive now. */
export function overdriveReason(s: State, side: Side): string | null {
  const sd = s.sides[side]
  if (sd.odUsed) return 'already used'
  if (!s.surge) return 'not unlocked'
  if (sd.supply < tn(s, 'overdrive.cost')) return 'not enough supply'
  return null
}
export const overdriveActive = (s: State, side: Side): boolean => (s.sides[side].odUntil ?? 0) > s.clock
