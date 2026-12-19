// EFF-1..9: effect application, plus the damage pipeline shared by attacks, structures, Strikes and effects.
import type { Effect } from './cards'
import { aptMult, bastionX, buffMult, carrierOpen, edgeMult, hasWarden, launchX, lanes, onField, ownX, structureInFront } from './core'
import { tn } from './tuning'
import type { GameEvent, Lane, Side, Sortie, State, TargetRef } from './types'
import { other } from './types'

export interface Ctx {
  side: Side
  slot: number | null
  lane: Lane | null
  point: number | null
  target: TargetRef | null
  tag: string
}

export type DamageSource = { side: Side; slot: number } | null

/** Applies already-final damage to a target (shield, damageTaken, warden guard, locks, Carrier cover). Returns hull actually lost. */
export function dealDamage(s: State, ev: GameEvent[], ref: TargetRef, amount: number, src: DamageSource): number {
  if (amount <= 0) return 0
  if (ref.kind === 'sortie') {
    const u = s.sides[ref.side].sorties[ref.slot]!
    if (u.status !== 'field' || u.lock || u.hp <= 0) return 0
    let dmg = Math.round(amount * buffMult(s, u, 'damageTaken'))
    if (dmg <= 0) return 0
    if (u.shield > 0) { const ab = Math.min(u.shield, dmg); u.shield -= ab; dmg -= ab }
    const lost = Math.min(u.hp, dmg)
    u.hp -= lost
    if (lost > 0 && src) u.lastHit = { side: src.side, slot: src.slot }
    return lost
  }
  if (ref.kind === 'bastion') {
    const b = s.sides[ref.side].bastions[ref.lane]
    if (b.fallen || b.lock || b.hp <= 0) return 0
    let dmg = amount
    if (hasWarden(s, ref.side, ref.lane)) dmg = Math.round(amount * tn(s, 'warden.guard'))
    const lost = Math.min(b.hp, Math.max(0, dmg))
    b.hp -= lost; b.taken += lost
    if (lost > 0) ev.push({ type: 'structureHit', tick: s.tick, source: src, target: ref, amount: lost, hp: b.hp })
    return lost
  }
  const c = s.sides[ref.side].carrier
  if (c.lock || c.hp <= 0 || !carrierOpen(s, ref.side)) return 0
  const lost = Math.min(c.hp, amount)
  c.hp -= lost; c.taken += lost
  if (lost > 0) ev.push({ type: 'structureHit', tick: s.tick, source: src, target: ref, amount: lost, hp: c.hp })
  return lost
}

const sortieOf = (s: State, r: TargetRef): Sortie | null => (r.kind === 'sortie' ? s.sides[r.side].sorties[r.slot]! : null)

export function selectTargets(s: State, eff: Effect, ctx: Ctx): TargetRef[] {
  const out: TargetRef[] = []
  const area = eff.area ?? (ctx.target ? 'target' : 'self')
  const laneList: Lane[] = ctx.lane === null ? lanes : [ctx.lane]
  const src = ctx.slot !== null ? s.sides[ctx.side].sorties[ctx.slot]! : null
  const sortiesOf = (side: Side, ls: Lane[]): void => {
    for (const u of s.sides[side].sorties) if (onField(u) && ls.includes(u.lane)) out.push({ kind: 'sortie', side, slot: u.slot })
  }
  switch (area) {
    case 'self': if (src && onField(src)) out.push({ kind: 'sortie', side: ctx.side, slot: src.slot }); break
    case 'target': if (ctx.target) out.push(ctx.target); break
    case 'laneAllies': sortiesOf(ctx.side, laneList); break
    case 'laneEnemies': sortiesOf(other(ctx.side), laneList); break
    case 'allAllies': sortiesOf(ctx.side, lanes); break
    case 'allEnemies': sortiesOf(other(ctx.side), lanes); break
    case 'radius': {
      const team: Side = eff.team === 'ally' ? ctx.side : other(ctx.side)
      const cx = ctx.point ?? src?.x ?? null
      const ln = ctx.lane ?? src?.lane ?? null
      if (cx === null) break
      const r = eff.radius ?? 0
      for (const u of s.sides[team].sorties) if (onField(u) && (ln === null || u.lane === ln) && Math.abs(u.x - cx) <= r) out.push({ kind: 'sortie', side: team, slot: u.slot })
      break
    }
    case 'enemyStructure': for (const l of laneList) out.push(structureInFront(s, other(ctx.side), l)); break
    case 'ownBastion': for (const l of laneList) if (!s.sides[ctx.side].bastions[l].fallen) out.push({ kind: 'bastion', side: ctx.side, lane: l }); break
  }
  return out
}

export function applyEffect(s: State, ev: GameEvent[], eff: Effect, ctx: Ctx): void {
  const hz = tn(s, 'tick.hz')
  const src = ctx.slot !== null ? s.sides[ctx.side].sorties[ctx.slot]! : null
  switch (eff.type) {
    case 'supply': {
      const sd = s.sides[ctx.side]
      const before = sd.supply
      sd.supply = Math.min(tn(s, 'supply.max'), sd.supply + (eff.amount ?? 0))
      if (sd.supply !== before) ev.push({ type: 'supply', tick: s.tick, side: ctx.side, amount: sd.supply - before })
      return
    }
    case 'repairTime': {
      const secs = (eff.seconds ?? eff.amount ?? 0) * hz
      const floor = hz
      for (const u of s.sides[ctx.side].sorties) {
        if (u.status === 'repair') u.repairLeft = Math.max(Math.min(u.repairLeft, floor), u.repairLeft - secs)
      }
      return
    }
  }
  for (const t of selectTargets(s, eff, ctx)) {
    const u = sortieOf(s, t)
    switch (eff.type) {
      case 'damage': {
        let amt = eff.amount ?? 0
        let edge = 1, apt = 1
        if (src) {
          apt = aptMult(s, src)
          if (u) edge = edgeMult(s, src.def.class, u.def.class)
        }
        amt = Math.max(1, Math.round(amt * edge * apt))
        const lost = dealDamage(s, ev, t, amt, { side: ctx.side, slot: ctx.slot ?? -1 })
        if (t.kind === 'sortie' && lost > 0) ev.push({ type: 'hit', tick: s.tick, source: ctx.tag || 'effect', side: ctx.side, target: t, amount: lost, crit: false, roll: null, edge, aptitude: apt })
        break
      }
      case 'heal': {
        const amt = eff.amount ?? 0
        if (u) { if (u.hp > 0) u.hp = Math.min(u.def.maxHp, u.hp + amt) }
        else if (t.kind === 'bastion') { const b = s.sides[t.side].bastions[t.lane]; if (!b.fallen && b.hp > 0) b.hp = Math.min(b.max, b.hp + amt) }
        break
      }
      case 'shield': {
        if (!u) break
        const amt = eff.amount ?? 0
        if (amt > u.shield) { u.shield = amt; u.shieldUntil = s.tick + Math.round((eff.seconds ?? 0) * hz) }
        break
      }
      case 'buff': {
        if (!u || !eff.stat) break
        const until = s.tick + Math.max(1, Math.round((eff.seconds ?? 0) * hz))
        const tag = ctx.tag
        const i = tag ? u.buffs.findIndex((b) => b.tag === tag && b.stat === eff.stat) : -1
        const nb = { stat: eff.stat, mult: eff.mult ?? 1, until, tag }
        if (i >= 0) u.buffs[i] = nb; else u.buffs.push(nb)
        break
      }
      case 'stun': {
        if (!u || u.stun > 0 || u.stunImm > 0) break
        u.stun = Math.max(1, Math.round(Math.min(eff.seconds ?? 0, tn(s, 'stun.max')) * hz))
        break
      }
      case 'gauge': if (u) u.gauge = Math.min(100, u.gauge + (eff.amount ?? 0)); break
      case 'push': {
        if (!u || u.lock) break
        const d = eff.distance ?? eff.amount ?? 0
        const home = launchX(s, t.side)
        u.x = t.side === 'A' ? Math.max(home, u.x - d) : Math.min(home, u.x + d)
        break
      }
    }
  }
}

export function applyEffects(s: State, ev: GameEvent[], effects: Effect[], ctx: Ctx): void {
  for (const e of effects) applyEffect(s, ev, e, ctx)
}

export { ownX, bastionX }
