// ARCH-3: command validation and the legal-command list.
import { carrierX, inert, lanes, launchRange, onField, refTargetable, refX, resolveLaunchPos } from './core'
import { strikeTargets } from './strike'
import { jointPairs, jointReason, overdriveReason } from './joint'
import { tn } from './tuning'
import type { Command, Depth, Lane, Side, SideState, Sortie, State, Timing } from './types'

export const TIMINGS: Timing[] = ['miss', 'good', 'perfect']
/** Target points sampled for legalCommands: every 10 units from 0 to field.length (the last sample is the far end). */
export const pointsOf = (s: State): number[] => { const len = tn(s, 'field.length'), out: number[] = []; for (let x = 0; x < len; x += 10) out.push(x); out.push(len); return out }

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n)
const isLane = (n: unknown): n is Lane => n === 0 || n === 1
const isTiming = (t: unknown): t is Timing => t === 'miss' || t === 'good' || t === 'perfect'
const isDepth = (d: unknown): d is Depth => d === 'carrier' || d === 'bastion' || d === 'forward'
const isPoint = (s: State, p: unknown): p is number => typeof p === 'number' && Number.isFinite(p) && p >= 0 && p <= tn(s, 'field.length')

export function discountFor(sd: SideState, what: 'ability' | 'launch'): number {
  let a = 0
  for (const d of sd.discounts) if (d.what === what && d.uses > 0) { a = d.amount; break }
  return a
}
export const launchCostOf = (sd: SideState, u: Sortie): number => Math.max(0, u.def.cost - discountFor(sd, 'launch'))
export const abilityCostOf = (sd: SideState, u: Sortie): number => Math.max(0, (u.def.ability?.cost ?? 0) - discountFor(sd, 'ability'))
export const abilityCooldown = (s: State, u: Sortie): number => u.def.ability?.cooldown ?? tn(s, 'ability.reuse')

/** Whether a Strike by `slot` is currently legal for its target, segments aside. */
export function strikeLegal(s: State, side: Side, slot: number): boolean {
  const u = s.sides[side].sorties[slot]!
  return onField(u) && u.hp > 0 && !inert(u) && strikeTargets(s, side, slot) !== null
}
export const strikeCost = (s: State, side: Side, slot: number): number => s.sides[side].sorties[slot]!.def.strike.cost

/** Returns a rejection reason, or null when the command would be accepted this tick. */
export function checkCommand(s: State, side: Side, c: Command): string | null {
  if (s.ended) return 'match over'
  if (!c || typeof c !== 'object') return 'malformed'
  const sd = s.sides[side]
  if (c.type === 'concede') return null
  if (s.hold && c.type !== 'brace' && c.type !== 'strike' && c.type !== 'jointStrike' && c.type !== 'strikeTiming') return 'match held'
  switch (c.type) {
    case 'launch': {
      if (!isInt(c.slot) || c.slot < 0 || c.slot >= sd.sorties.length) return 'bad slot'
      if (!isLane(c.lane)) return 'bad lane'
      if (c.depth !== undefined && !isDepth(c.depth)) return 'bad depth'
      if (c.pos === undefined && c.depth === undefined) return 'bad pos'
      if (c.pos !== undefined && (typeof c.pos !== 'number' || !Number.isFinite(c.pos))) return 'bad pos'
      if (c.lat !== undefined && (typeof c.lat !== 'number' || !Number.isFinite(c.lat) || Math.abs(c.lat) > 1)) return 'bad lat'
      const u = sd.sorties[c.slot]!
      if (u.status !== 'ready') return 'sortie not ready'
      if (c.pos !== undefined) { const r = launchRange(s, side, c.lane); const p = resolveLaunchPos(s, side, u, c.lane, c.pos, undefined); if (p < r.min - 1e-9 || p > r.max + 1e-9) return 'pos out of range' }
      if (sd.supply < launchCostOf(sd, u)) return 'not enough supply'
      return null
    }
    case 'ability': {
      if (!isInt(c.slot) || c.slot < 0 || c.slot >= sd.sorties.length) return 'bad slot'
      const u = sd.sorties[c.slot]!
      const ab = u.def.ability
      if (!onField(u) || u.hp <= 0) return 'sortie not on field'
      if (!ab) return 'no ability'
      if (ab.mode !== 'manual') return 'ability fires on launch'
      if (inert(u)) return u.stun > 0 ? 'stunned' : 'recovering'
      if (u.abCd > 0) return 'ability cooling down'
      if (sd.supply < abilityCostOf(sd, u)) return 'not enough supply'
      const range = (ab.range ?? 0) * tn(s, 'range.unit')
      switch (ab.targeting) {
        case 'self': break
        case 'lock': {
          if (!u.lock || !refTargetable(s, u.lock)) return 'no lock'
          if (Math.abs(refX(s, u.lock) - u.x) > range) return 'lock out of range'
          break
        }
        case 'point': if (!isPoint(s, c.point)) return 'bad point'; else if (Math.abs(c.point - u.x) > range) return 'point out of range'; break
        case 'anywhere': if (!isPoint(s, c.point)) return 'bad point'; if (!isLane(c.lane)) return 'bad lane'; break
      }
      return null
    }
    case 'strike': {
      if (!isInt(c.slot) || c.slot < 0 || c.slot >= sd.sorties.length) return 'bad slot'
      if (c.timing !== undefined && !isTiming(c.timing)) return 'bad timing'
      const u = sd.sorties[c.slot]!
      if (!onField(u) || u.hp <= 0) return 'sortie not on field'
      if (inert(u)) return u.stun > 0 ? 'stunned' : 'recovering'
      if (sd.strike < strikeCost(s, side, c.slot) * 1000) return 'not enough segments'
      if (s.queue.some((q) => q.side === side && (q.slot === c.slot || q.partner === c.slot)) || (s.hold && s.hold.side === side && (s.hold.slot === c.slot || s.hold.partner === c.slot))) return 'strike already pending'
      if (!strikeTargets(s, side, c.slot)) return 'no target'
      return null
    }
    case 'jointStrike': {
      if (c.timing !== undefined && !isTiming(c.timing)) return 'bad timing'
      return jointReason(s, side, c.a, c.b)
    }
    case 'overdrive': return overdriveReason(s, side)
    case 'strikeTiming': {
      if (!isTiming(c.timing)) return 'bad timing'
      if (!s.hold || s.hold.side !== side || s.hold.timing !== null) return 'no timing awaited'
      return null
    }
    case 'brace': {
      if (!isTiming(c.timing)) return 'bad timing'
      if (!s.hold || s.hold.side === side || s.hold.brace !== null) return 'nothing to brace'
      return null
    }
    case 'tactic': {
      if (c.slot !== 'main' && c.slot !== 'sub') return 'bad slot'
      const t = sd.tactics.find((x) => x.slot === c.slot)
      if (!t) return 'no tactic in that slot'
      if (t.used) return 'tactic used'
      if (t.target === 'lane' && !isLane(c.lane)) return 'bad lane'
      if (t.target === 'point') {
        if (!isLane(c.lane)) return 'bad lane'
        if (!isPoint(s, c.point)) return 'bad point'
      }
      return null
    }
    case 'relocate': {
      if (!isInt(c.slot) || c.slot < 0 || c.slot >= sd.sorties.length) return 'bad slot'
      const u = sd.sorties[c.slot]!
      if (!onField(u) || u.def.doctrine !== 'warden') return 'not a warden on the field'
      if (inert(u)) return u.stun > 0 ? 'stunned' : 'recovering'
      if (sd.supply < tn(s, 'warden.relocateCost')) return 'not enough supply'
      return null
    }
    default: return 'unknown command'
  }
}
export function legalCommands(s: State, side: Side): Command[] {
  const out: Command[] = []
  if (s.ended) return out
  const sd = s.sides[side]
  const push = (c: Command): void => { if (checkCommand(s, side, c) === null) out.push(c) }
  for (const u of sd.sorties) {
    if (u.status === 'ready') for (const lane of lanes) { const r = launchRange(s, side, lane); for (let i = 0; i <= 6; i++) push({ type: 'launch', slot: u.slot, lane, pos: Math.round(r.min + ((r.max - r.min) * i) / 6) }) }
    if (u.status === 'field') {
      const ab = u.def.ability
      if (ab && ab.mode === 'manual') {
        if (ab.targeting === 'point') for (const p of pointsOf(s)) push({ type: 'ability', slot: u.slot, point: p })
        else if (ab.targeting === 'anywhere') for (const lane of lanes) for (const p of pointsOf(s)) push({ type: 'ability', slot: u.slot, point: p, lane })
        else push({ type: 'ability', slot: u.slot })
      }
      push({ type: 'strike', slot: u.slot })
      for (const timing of TIMINGS) push({ type: 'strike', slot: u.slot, timing })
      push({ type: 'relocate', slot: u.slot })
    }
  }
  for (const [a, b] of jointPairs(s, side)) { push({ type: 'jointStrike', a, b }); for (const timing of TIMINGS) push({ type: 'jointStrike', a, b, timing }) }
  push({ type: 'overdrive' })
  for (const timing of TIMINGS) { push({ type: 'brace', timing }); push({ type: 'strikeTiming', timing }) } // `concede` is always accepted but never listed
  for (const t of sd.tactics) {
    if (t.target === 'none') push({ type: 'tactic', slot: t.slot })
    else if (t.target === 'lane') for (const lane of lanes) push({ type: 'tactic', slot: t.slot, lane })
    else for (const lane of lanes) for (const point of pointsOf(s)) push({ type: 'tactic', slot: t.slot, lane, point })
  }
  return out
}
