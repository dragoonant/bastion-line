// ARCH-3: command validation and the legal-command list.
import { lanes, onField, pickTarget, refTargetable, refX } from './core'
import { tn } from './tuning'
import type { Command, Lane, Side, State, Timing } from './types'
import { other } from './types'

export const TIMINGS: Timing[] = ['miss', 'good', 'perfect']
export const POINTS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n)
const isLane = (n: unknown): n is Lane => n === 0 || n === 1
const isTiming = (t: unknown): t is Timing => t === 'miss' || t === 'good' || t === 'perfect'

/** Whether a Strike by `slot` currently has a legal target (STRIKE-2). */
export function strikeTarget(s: State, side: Side, slot: number) {
  const u = s.sides[side].sorties[slot]!
  const t = pickTarget(s, side, u)
  if (!t) return null
  if (!refTargetable(s, t)) return null
  if (Math.abs(refX(s, t) - u.x) > tn(s, 'strike.reach')) return null
  return t
}

/** Returns a rejection reason, or null when the command would be accepted this tick. */
export function checkCommand(s: State, side: Side, c: Command): string | null {
  if (s.ended) return 'match over'
  if (!c || typeof c !== 'object') return 'malformed'
  const sd = s.sides[side]
  switch (c.type) {
    case 'launch': {
      if (!isInt(c.slot) || c.slot < 0 || c.slot >= sd.sorties.length) return 'bad slot'
      if (!isLane(c.lane)) return 'bad lane'
      const u = sd.sorties[c.slot]!
      if (u.status !== 'ready') return 'sortie not ready'
      if (sd.supply < u.def.cost) return 'not enough supply'
      return null
    }
    case 'ability': {
      if (!isInt(c.slot) || c.slot < 0 || c.slot >= sd.sorties.length) return 'bad slot'
      const u = sd.sorties[c.slot]!
      if (!onField(u)) return 'sortie not on field'
      if (u.abCd > 0) return 'ability cooling down'
      if (sd.supply < u.def.ability.cost) return 'not enough supply'
      if (u.def.ability.target === 'point') {
        if (typeof c.point !== 'number' || !Number.isFinite(c.point) || c.point < 0 || c.point > tn(s, 'field.length')) return 'bad point'
      }
      return null
    }
    case 'strike': {
      if (!isInt(c.slot) || c.slot < 0 || c.slot >= sd.sorties.length) return 'bad slot'
      if (!isTiming(c.timing)) return 'bad timing'
      const u = sd.sorties[c.slot]!
      if (!onField(u) || u.lock) return 'sortie not available'
      if (u.stun > 0) return 'stunned'
      if (u.gauge < 100) return 'gauge not full'
      if (!strikeTarget(s, side, c.slot)) return 'no target'
      return null
    }
    case 'brace': {
      if (!isTiming(c.timing)) return 'bad timing'
      if (!s.strikes.some((k) => k.target.side === side && k.brace === null)) return 'nothing to brace'
      return null
    }
    case 'tactic': {
      if (!isInt(c.index) || c.index < 0 || c.index >= sd.tactics.length) return 'bad index'
      const t = sd.tactics[c.index]!
      if (t.used) return 'tactic used'
      if (t.target === 'lane' && !isLane(c.lane)) return 'bad lane'
      if (t.target === 'point') {
        if (!isLane(c.lane)) return 'bad lane'
        if (typeof c.point !== 'number' || !Number.isFinite(c.point) || c.point < 0 || c.point > tn(s, 'field.length')) return 'bad point'
      }
      return null
    }
    case 'relocate': {
      if (!isInt(c.slot) || c.slot < 0 || c.slot >= sd.sorties.length) return 'bad slot'
      const u = sd.sorties[c.slot]!
      if (!onField(u) || u.def.doctrine !== 'warden') return 'not a warden on the field'
      if (u.lock) return 'locked in a strike'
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
    if (u.status === 'ready') for (const lane of lanes) push({ type: 'launch', slot: u.slot, lane })
    if (u.status === 'field') {
      if (u.def.ability.target === 'point') for (const p of POINTS) push({ type: 'ability', slot: u.slot, point: p })
      else push({ type: 'ability', slot: u.slot })
      for (const timing of TIMINGS) push({ type: 'strike', slot: u.slot, timing })
      push({ type: 'relocate', slot: u.slot })
    }
  }
  for (const timing of TIMINGS) push({ type: 'brace', timing })
  sd.tactics.forEach((t, index) => {
    if (t.target === 'none') push({ type: 'tactic', index })
    else if (t.target === 'lane') for (const lane of lanes) push({ type: 'tactic', index, lane })
    else for (const lane of lanes) for (const point of POINTS) push({ type: 'tactic', index, lane, point })
  })
  void other
  return out
}
