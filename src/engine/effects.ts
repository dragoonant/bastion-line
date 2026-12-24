// EFF-1..39: effect application, plus the damage pipeline shared by attacks, structures, Strikes and effects (CMB, BUFF, STATUS, HEAL).
import type { Effect, Weapon } from './cards'
import {
  aptMult, attackerDuelBlocks, bastionX, buffMult, carrierOpen, dirOf, duelBlocks, guarded, isShieldCarrier, lanes, launchX, onField, refLane, refTargetable, refX,
  roleMult, speedStat, structureInFront, summonById, targetable, tierValue, unit,
} from './core'
import { sfc32Next } from './rng'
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
const hz = (s: State): number => tn(s, 'tick.hz')
const ticks = (s: State, sec: number): number => Math.max(1, Math.round(sec * hz(s)))
const sortieAt = (s: State, side: Side, slot: number): Sortie => s.sides[side].sorties[slot]!
const sortieOf = (s: State, r: TargetRef): Sortie | null => (r.kind === 'sortie' ? s.sides[r.side].sorties[r.slot]! : null)
const hexBlocked = (u: Sortie): boolean => u.barrier > 0

// ---------------------------------------------------------------- damage pipeline

/** Applies already-final damage to a target. Returns hull actually lost. Handles barrier, damageTaken, GUARD-1, structure shield, undying, duel, stealth. */
export function dealDamage(s: State, ev: GameEvent[], ref: TargetRef, amount: number, src: DamageSource): number {
  if (amount <= 0) return 0
  if (ref.kind === 'sortie') {
    const u = sortieAt(s, ref.side, ref.slot)
    if (u.status !== 'field' || u.transit > 0 || u.hp <= 0) return 0
    if (duelBlocks(s, src, u)) return 0
    let dmg = Math.round(amount * buffMult(s, u, 'damageTaken'))
    if (dmg <= 0) return 0
    if (u.barrier > 0) { const ab = Math.min(u.barrier, dmg); u.barrier -= ab; dmg -= ab; if (u.barrier <= 0) { u.barrier = 0; ev.push({ type: 'barrierEnd', tick: s.tick, side: ref.side, slot: ref.slot, reason: 'broken' }) } }
    let lost = Math.min(u.hp, dmg)
    if (u.undying > 0 && lost >= u.hp) lost = u.hp - 1
    u.hp -= lost
    if (lost > 0) { if (src) u.lastHit = { side: src.side, slot: src.slot }; u.stealth = 0 }
    return lost
  }
  if (ref.kind === 'summon') {
    const m = summonById(s, ref.side, ref.id)
    if (!m || m.hp <= 0) return 0
    const lost = Math.min(m.hp, amount)
    m.hp -= lost
    return lost
  }
  const sd = s.sides[ref.side]
  let dmg = amount
  const isG = guarded(s, ref.side, ref)
  if (isG) dmg *= tn(s, 'warden.guard')
  if (sd.structUntil > s.clock) dmg *= sd.structMult
  if (ref.kind === 'bastion' && s.clock < ticks(s, tn(s, 'bastion.shieldSeconds'))) dmg *= tn(s, 'bastion.shieldMult')
  dmg = Math.round(dmg)
  if (ref.kind === 'bastion') {
    const b = sd.bastions[ref.lane]
    if (b.fallen || b.hp <= 0) return 0
    const lost = Math.min(b.hp, Math.max(0, dmg))
    b.hp -= lost; b.taken += lost
    if (lost > 0) ev.push({ type: 'structureHit', tick: s.tick, source: src, target: ref, amount: lost, hp: b.hp, raw: amount, guarded: isG })
    return lost
  }
  const c = sd.carrier
  if (c.hp <= 0) return 0
  if (!carrierOpen(s, ref.side)) dmg = Math.round(dmg * tn(s, 'carrier.coverMult'))
  const lost = Math.min(c.hp, Math.max(0, dmg))
  c.hp -= lost; c.taken += lost
  if (lost > 0) ev.push({ type: 'structureHit', tick: s.tick, source: src, target: ref, amount: lost, hp: c.hp, raw: amount, guarded: isG })
  return lost
}

export interface Hit {
  amount: number; dodged: boolean; guard: boolean; crit: boolean; roll: number | null
  role: number; apt: number; kind: 'melee' | 'ranged'; area: boolean; point: number
}

/** CMB-1..5: rolls (dodge, guard, crit) and the final pre-`damageTaken` amount of one weapon or area hit. Consumes RNG in that order. */
export function computeHit(s: State, ev: GameEvent[], side: Side, u: Sortie, t: TargetRef, kind: 'melee' | 'ranged', mult: number, area: boolean, alwaysCrit = false): Hit {
  const tu = sortieOf(s, t)
  const x = refX(s, t)
  const hit: Hit = { amount: 0, dodged: false, guard: false, crit: false, roll: null, role: 1, apt: aptMult(s, u), kind, area, point: x }
  const src = { side, slot: u.slot }
  const noDefence = !tu || tu.stun > 0 || tu.berserk
  if (tu && (kind === 'ranged' || area) && !noDefence) {
    const p = Math.min(tn(s, 'dodge.max'), speedStat(s, tu) * tn(s, 'dodge.perSpeed') + (tu.def.class === 'raider' ? tn(s, 'dodge.raider') : 0))
    if (sfc32Next(s.rng) < p) { hit.dodged = true; ev.push({ type: 'dodge', tick: s.tick, source: src, target: t, weapon: kind, point: x }); return hit }
  }
  let guard = 1
  if (tu && !noDefence) {
    const sh = isShieldCarrier(tu)
    if (sfc32Next(s.rng) < (sh ? tn(s, 'guard.shieldChance') : tn(s, 'guard.chance'))) { hit.guard = true; guard = sh ? tn(s, 'guard.shieldMult') : tn(s, 'guard.mult'); ev.push({ type: 'guard', tick: s.tick, source: src, target: t, point: x }) }
  }
  const roll = sfc32Next(s.rng)
  hit.roll = roll
  hit.crit = alwaysCrit || roll < tn(s, 'crit.chance')
  let role = roleMult(s, u.def.doctrine, t)
  if (hit.crit && role < 1) role = 1
  hit.role = role
  let stat = (kind === 'melee' ? u.def.melee * buffMult(s, u, 'melee') : u.def.ranged * buffMult(s, u, 'ranged'))
  if (u.berserk) stat *= tierValue(s, 'large')
  if (u.revenge && u.revenge.until > s.clock) stat *= 1 + (u.revenge.mult - 1) * (1 - Math.max(0, u.hp) / u.def.maxHp)
  if (t.kind === 'bastion' || t.kind === 'carrier') stat *= buffMult(s, u, 'structureDamage')
  if ((t.kind === 'bastion' || t.kind === 'carrier') && kind === 'ranged') stat *= tn(s, 'struct.rangedMult') // long guns outrange the Bastion's, so their fire on structures is trimmed
  hit.amount = Math.max(tn(s, 'damage.min'), Math.round(stat * mult * role * hit.apt * guard * (hit.crit ? tn(s, 'crit.mult') : 1)))
  return hit
}

/** Applies a rolled hit: damage, event, flinch (CMB-4). Returns hull lost. */
export function landHit(s: State, ev: GameEvent[], side: Side, u: Sortie | null, t: TargetRef, hit: Hit, srcSlot: number | null = null): number {
  if (hit.dodged) return 0
  const slot = u ? u.slot : srcSlot ?? -1
  const src: DamageSource = { side, slot }
  const lost = dealDamage(s, ev, t, hit.amount, src)
  const wp = u ? [u.def.weapons.main, u.def.weapons.sub].find((w) => w && w.kind === hit.kind) : undefined
  ev.push({ type: 'hit', tick: s.tick, source: src, target: t, weapon: hit.kind, sourceKind: u ? 'sortie' : 'structure', rigClass: u ? u.def.class : null, weaponRange: wp ? wp.range : null, weaponSlot: wp ? (wp === u!.def.weapons.main ? 'main' : 'sub') : null, amount: lost, crit: hit.crit, roll: hit.roll, guard: hit.guard, role: hit.role, aptitude: hit.apt, point: hit.point })
  const tu = sortieOf(s, t)
  if (tu && lost > 0 && tu.hp > 0 && tu.poise === 0 && !hit.area) {
    const want = Math.round(tn(s, `flinch.${hit.kind}`) * hz(s))
    const cap = Math.round(tn(s, 'flinch.cap') * hz(s))
    const add = Math.max(0, Math.min(want, cap - tu.flinchAcc))
    if (add > 0) { tu.atkCd += add; tu.flinchAcc += add; ev.push({ type: 'flinch', tick: s.tick, target: t, ticks: add }) }
  }
  return lost
}

// ---------------------------------------------------------------- target selection

/** Enemy Sorties and summons of `side` in a lane with x between lo and hi (inclusive). */
export function enemiesIn(s: State, side: Side, lane: Lane, lo: number, hi: number, from: Sortie | null = null): TargetRef[] {
  const out: TargetRef[] = []
  const en = other(side)
  for (const e of s.sides[en].sorties) if (targetable(e) && e.lane === lane && e.x >= lo && e.x <= hi && !(from && duelBlocks(s, { side, slot: from.slot }, e))) out.push({ kind: 'sortie', side: en, slot: e.slot })
  for (const m of s.sides[en].summons) if (m.hp > 0 && m.lane === lane && m.x >= lo && m.x <= hi) out.push({ kind: 'summon', side: en, id: m.id })
  return out
}

export function selectTargets(s: State, eff: Effect, ctx: Ctx): TargetRef[] {
  const out: TargetRef[] = []
  const area = eff.area ?? (ctx.target ? 'target' : 'self')
  const laneList: Lane[] = ctx.lane === null ? lanes : [ctx.lane]
  const src = ctx.slot !== null ? sortieAt(s, ctx.side, ctx.slot) : null
  const sortiesOf = (side: Side, ls: Lane[]): void => {
    for (const u of s.sides[side].sorties) if (onField(u) && ls.includes(u.lane) && (side === ctx.side || u.stealth === 0 || true)) out.push({ kind: 'sortie', side, slot: u.slot })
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
      if (eff.type === 'damage') for (const m of s.sides[team].summons) if (m.hp > 0 && (ln === null || m.lane === ln) && Math.abs(m.x - cx) <= r) out.push({ kind: 'summon', side: team, id: m.id })
      break
    }
    case 'enemyStructure': for (const l of laneList) out.push(structureInFront(s, other(ctx.side), l)); break
    case 'ownBastion': for (const l of laneList) if (!s.sides[ctx.side].bastions[l].fallen) out.push({ kind: 'bastion', side: ctx.side, lane: l }); break
  }
  return out
}

// ---------------------------------------------------------------- effects

/** ABL / ability boost: scales amounts, multipliers and durations of an effect list. */
export function scaleEffects(es: Effect[], f: number): Effect[] {
  if (f === 1) return es
  return es.map((e) => {
    const o: Effect = { ...e }
    if (o.amount !== undefined && o.type !== 'supply' && o.type !== 'strikeGauge') o.amount = Math.round(o.amount * f)
    if (o.mult !== undefined && ['strikeHit', 'blast', 'cone', 'line', 'shell', 'leap', 'salvo', 'revenge'].includes(o.type)) o.mult = o.mult * f
    if (o.seconds !== undefined) o.seconds = o.seconds * f
    return o
  })
}

function addBuff(s: State, u: Sortie, stat: NonNullable<Effect['stat']>, tier: NonNullable<Effect['tier']>, kind: NonNullable<Effect['kind']>, down: boolean, seconds: number | undefined, tag: string): void {
  if (kind === 'hex' && hexBlocked(u)) return
  const v = tierValue(s, tier)
  // BUFF-1: attack-type stats multiply for a boon; damageTaken and rate (the attack interval) divide for a boon
  const goodIsUp = stat !== 'damageTaken' && stat !== 'rate'
  const beneficial = kind === 'hex' ? false : !(kind === 'fixed' && down)
  const up = goodIsUp ? beneficial : !beneficial
  const mult = up ? v : 1 / v
  const until = kind === 'fixed' || seconds === undefined ? -1 : s.clock + ticks(s, seconds)
  const i = tag ? u.buffs.findIndex((b) => b.tag === tag && b.stat === stat) : -1
  const nb = { stat, mult, until, tag, kind }
  if (i >= 0) u.buffs[i] = nb; else u.buffs.push(nb)
}
export { addBuff }

export function landLeap(s: State, ev: GameEvent[], side: Side, u: Sortie): void {
  const fx = u.leapFx
  u.leapFx = null
  if (!fx) return
  const cx = u.x
  for (const t of enemiesIn(s, side, u.lane, cx - fx.radius, cx + fx.radius, u)) {
    const hit = computeHit(s, ev, side, u, t, u.def.melee >= u.def.ranged ? 'melee' : 'ranged', fx.mult, true)
    landHit(s, ev, side, u, t, hit)
  }
}

function aimPoint(s: State, ctx: Ctx, src: Sortie | null): number {
  if (ctx.point !== null) return ctx.point
  if (ctx.target) return refX(s, ctx.target)
  return src ? src.x : tn(s, 'field.length') / 2
}

function attackKind(u: Sortie): 'melee' | 'ranged' {
  const m = u.mainOverride ?? u.def.weapons.main
  return m.kind === 'melee' ? 'melee' : 'ranged'
}

export function applyEffect(s: State, ev: GameEvent[], eff: Effect, ctx: Ctx): void {
  const src = ctx.slot !== null ? sortieAt(s, ctx.side, ctx.slot) : null
  const sd = s.sides[ctx.side]
  const lane: Lane = ctx.lane ?? src?.lane ?? 0
  switch (eff.type) {
    // ---- side-level effects
    case 'supply': {
      const before = sd.supply
      sd.supply = Math.min(tn(s, 'supply.max'), sd.supply + (eff.amount ?? 0))
      if (sd.supply !== before) ev.push({ type: 'supply', tick: s.tick, side: ctx.side, amount: sd.supply - before })
      return
    }
    case 'repairTime': {
      const secs = ticks(s, eff.seconds ?? eff.amount ?? 0)
      for (const u of sd.sorties) if (u.status === 'repair') u.repairLeft = Math.max(Math.min(u.repairLeft, tn(s, 'repair.min') * hz(s)), u.repairLeft - secs)
      return
    }
    case 'strikeGauge': {
      const max = Math.round(tn(s, 'strike.maxSegments') * 1000)
      sd.strike = Math.max(0, Math.min(max, sd.strike + Math.round((eff.amount ?? 0) * 1000)))
      ev.push({ type: 'strikeGauge', tick: s.tick, side: ctx.side, segments: sd.strike / 1000 })
      return
    }
    case 'discount': { sd.discounts.push({ what: eff.what ?? 'launch', amount: eff.amount ?? 0, uses: eff.uses ?? 1 }); return }
    case 'structureShield': {
      const m = eff.mult ?? 1
      const until = s.clock + ticks(s, eff.seconds ?? 0)
      if (sd.structUntil <= s.clock || m <= sd.structMult) sd.structMult = m
      sd.structUntil = Math.max(sd.structUntil, until)
      ev.push({ type: 'status', tick: s.tick, side: ctx.side, status: 'structureShield', seconds: eff.seconds ?? 0 })
      return
    }
    case 'slowField': {
      const cx = ctx.point ?? src?.x ?? aimPoint(s, ctx, src)
      if (sd.fields.length >= tn(s, 'slowField.cap')) sd.fields.shift()
      sd.fields.push({ id: s.nextId++, lane, x: cx, radius: eff.radius ?? 0, until: s.clock + ticks(s, eff.seconds ?? 0), mult: 1 / tierValue(s, eff.tier ?? 'small'), owner: ctx.slot ?? -1 })
      ev.push({ type: 'status', tick: s.tick, side: ctx.side, status: 'slowField', lane, point: cx, radius: eff.radius ?? 0 })
      return
    }
    case 'barrage': {
      const cx = ctx.point ?? aimPoint(s, ctx, src)
      const r = eff.radius ?? 0
      ev.push({ type: 'barrage', tick: s.tick, side: ctx.side, lane, point: cx, radius: r })
      for (const t of enemiesIn(s, ctx.side, lane, cx - r, cx + r)) {
        const lost = dealDamage(s, ev, t, eff.amount ?? 0, { side: ctx.side, slot: ctx.slot ?? -1 })
        if (lost > 0) ev.push({ type: 'hit', tick: s.tick, source: { side: ctx.side, slot: ctx.slot ?? -1 }, target: t, weapon: 'ranged', amount: lost, crit: false, roll: null, guard: false, role: 1, aptitude: 1, point: refX(s, t) })
      }
      return
    }
    case 'shell': {
      if (!src) return
      const cx = ctx.point ?? aimPoint(s, ctx, src)
      const base = attackKind(src) === 'melee' ? src.def.melee * buffMult(s, src, 'melee') : src.def.ranged * buffMult(s, src, 'ranged')
      s.shells.push({ id: s.nextId++, side: ctx.side, slot: src.slot, lane, x: cx, radius: eff.radius ?? 0, amount: Math.round(base * (eff.mult ?? 1) * aptMult(s, src)), due: s.clock + ticks(s, eff.delay ?? 1) })
      ev.push({ type: 'shell', tick: s.tick, side: ctx.side, slot: src.slot, lane, point: cx, radius: eff.radius ?? 0, delay: eff.delay ?? 1 })
      return
    }
    case 'escalate': {
      if (!src) return
      const lv = eff.levels ?? []
      if (!lv.length) return
      const level = lv[Math.min(src.escalation, lv.length - 1)]!
      src.escalation++
      for (const e of level) applyEffect(s, ev, e, ctx)
      return
    }
    case 'summon': {
      if (!src) return
      const cap = tn(s, 'summon.cap')
      const mine = sd.summons.filter((m) => m.owner === src.slot)
      for (let i = 0; i < (eff.count ?? 1); i++) {
        if (mine.length >= cap) { const old = mine.shift()!; sd.summons.splice(sd.summons.indexOf(old), 1) }
        const m = { id: s.nextId++, owner: src.slot, unit: eff.unit ?? 'drone', lane: src.lane, x: Math.max(0, Math.min(tn(s, 'field.length'), src.x - dirOf(ctx.side) * 2 * (i + 1))), hp: eff.hull ?? 1, maxHp: eff.hull ?? 1, attack: eff.attack ?? 0, range: eff.range ?? 2, until: s.clock + ticks(s, eff.seconds ?? 20), cd: 0 }
        sd.summons.push(m); mine.push(m)
        ev.push({ type: 'summon', tick: s.tick, side: ctx.side, slot: src.slot, id: m.id, unit: m.unit, lane: m.lane, point: m.x })
      }
      return
    }
    case 'leap': {
      if (!src || !onField(src)) return
      const dl: Lane = ctx.lane ?? src.lane
      const dx = Math.max(0, Math.min(tn(s, 'field.length'), ctx.point ?? aimPoint(s, ctx, src)))
      src.transit = ticks(s, tn(s, 'leap.seconds')); src.transitKind = 'leap'; src.dest = { lane: dl, x: dx }
      src.leapFx = { radius: eff.radius ?? 0, mult: eff.mult ?? 1 }; src.lock = null
      ev.push({ type: 'leap', tick: s.tick, side: ctx.side, slot: src.slot, from: { lane: src.lane, x: src.x }, to: { lane: dl, x: dx } })
      return
    }
    case 'cone': case 'line': case 'salvo': {
      if (!src || !onField(src)) return
      const len = eff.length ?? tn(s, 'salvo.length')
      const mult = eff.mult ?? tn(s, 'salvo.mult')
      const d = dirOf(ctx.side)
      const lo = d > 0 ? src.x : src.x - len, hi = d > 0 ? src.x + len : src.x
      const ts = enemiesIn(s, ctx.side, src.lane, lo, hi, src)
      if (src.lock && (src.lock.kind === 'bastion' || src.lock.kind === 'carrier') && refTargetable(s, src.lock) && Math.abs(refX(s, src.lock) - src.x) <= len) ts.push(src.lock)
      ev.push({ type: 'volley', tick: s.tick, side: ctx.side, slot: src.slot, shape: eff.type, length: len, lane: src.lane })
      for (const t of ts) landHit(s, ev, ctx.side, src, t, computeHit(s, ev, ctx.side, src, t, attackKind(src), mult, true))
      if (eff.type === 'salvo') src.spent = true
      return
    }
    case 'blast': {
      if (!src || !onField(src)) return
      const cx = ctx.point ?? aimPoint(s, ctx, src)
      const r = eff.radius ?? 0
      const ts = enemiesIn(s, ctx.side, ctx.lane ?? src.lane, cx - r, cx + r, src)
      if (src.lock && (src.lock.kind === 'bastion' || src.lock.kind === 'carrier') && refTargetable(s, src.lock) && Math.abs(refX(s, src.lock) - cx) <= r) ts.push(src.lock)
      ev.push({ type: 'blast', tick: s.tick, side: ctx.side, slot: src.slot, lane: ctx.lane ?? src.lane, point: cx, radius: r })
      for (const t of ts) landHit(s, ev, ctx.side, src, t, computeHit(s, ev, ctx.side, src, t, attackKind(src), eff.mult ?? 1, true))
      return
    }
    case 'taunt': {
      if (!src || !onField(src)) return
      const exp = s.clock + ticks(s, eff.seconds ?? tn(s, 'taunt.seconds'))
      const me: TargetRef = { kind: 'sortie', side: ctx.side, slot: src.slot }
      for (const e of s.sides[other(ctx.side)].sorties) {
        if (!onField(e) || e.lane !== src.lane || Math.abs(e.x - src.x) > (eff.radius ?? 0) || hexBlocked(e)) continue
        e.forced = me; e.forcedUntil = exp
        ev.push({ type: 'status', tick: s.tick, side: other(ctx.side), slot: e.slot, status: 'taunt', by: src.slot })
      }
      return
    }
    case 'stealth': {
      if (!src || !onField(src)) return
      src.stealth = ticks(s, eff.seconds ?? tn(s, 'stealth.seconds'))
      ev.push({ type: 'status', tick: s.tick, side: ctx.side, slot: src.slot, status: 'stealth', seconds: eff.seconds })
      return
    }
    case 'duel': {
      if (!src || !onField(src) || !src.lock || src.lock.kind !== 'sortie') return
      const e = sortieAt(s, src.lock.side, src.lock.slot)
      if (!targetable(e) || hexBlocked(e)) return
      const exp = s.clock + ticks(s, eff.seconds ?? 0)
      src.duel = { side: src.lock.side, slot: e.slot }; src.duelUntil = exp
      e.duel = { side: ctx.side, slot: src.slot }; e.duelUntil = exp
      ev.push({ type: 'status', tick: s.tick, side: ctx.side, slot: src.slot, status: 'duel', with: src.lock })
      return
    }
    case 'revenge': {
      if (src) src.revenge = { mult: eff.mult ?? 1, until: s.clock + ticks(s, eff.seconds ?? 20) }
      return
    }
    case 'abilityBoost': {
      if (src) src.abBoost = tierValue(s, eff.tier ?? 'small')
      return
    }
    case 'modeSwap': { if (src && eff.weapon) src.mainOverride = { ...eff.weapon } as Weapon; return }
    case 'transform': {
      if (!src) return
      const t = eff.tier ?? 'medium'
      for (const st of ['melee', 'ranged', 'speed'] as const) addBuff(s, src, st, t, 'fixed', false, undefined, 'transform')
      src.transformed = true
      ev.push({ type: 'status', tick: s.tick, side: ctx.side, slot: src.slot, status: 'transform' })
      return
    }
    case 'strikeHit': {
      if (!src || !onField(src)) return
      const tg = ctx.target ?? src.lock
      if (!tg || !refTargetable(s, tg)) return
      if (eff.onlyIfHexed) { const tu = sortieOf(s, tg); if (!tu || !tu.buffs.some((b) => b.kind === 'hex')) return }
      landHit(s, ev, ctx.side, src, tg, computeHit(s, ev, ctx.side, src, tg, attackKind(src), eff.mult ?? 1, false, !!eff.alwaysCrit))
      return
    }
    case 'aptitudePower': case 'killGrowth': return   // Strike modifiers, handled when the Strike resolves
  }
  for (const t of selectTargets(s, eff, ctx)) {
    const u = sortieOf(s, t)
    switch (eff.type) {
      case 'damage': {
        const lost = dealDamage(s, ev, t, Math.max(1, Math.round(eff.amount ?? 0)), { side: ctx.side, slot: ctx.slot ?? -1 })
        if (t.kind !== 'bastion' && t.kind !== 'carrier' && lost > 0) ev.push({ type: 'hit', tick: s.tick, source: { side: ctx.side, slot: ctx.slot ?? -1 }, target: t, weapon: 'effect', amount: lost, crit: false, roll: null, guard: false, role: 1, aptitude: 1, point: refX(s, t), tag: ctx.tag || 'effect' })
        break
      }
      case 'heal': {
        if (!u || u.hp <= 0) break
        const cap = Math.round(u.def.maxHp * tn(s, 'overheal.max'))
        const before = u.hp
        u.hp = Math.min(Math.max(u.hp, cap), u.hp + (eff.amount ?? 0))
        if (u.hp > before) ev.push({ type: 'heal', tick: s.tick, target: t, amount: u.hp - before })
        break
      }
      case 'buff': {
        if (!u || !eff.stat) break
        addBuff(s, u, eff.stat, eff.tier ?? 'small', eff.kind ?? 'boon', !!eff.down, eff.seconds, ctx.tag)
        break
      }
      case 'mark': {
        if (!u || hexBlocked(u)) break
        u.markUntil = s.clock + ticks(s, eff.seconds ?? 0)
        addBuff(s, u, 'damageTaken', eff.tier ?? 'small', 'hex', false, eff.seconds, 'mark')
        ev.push({ type: 'status', tick: s.tick, side: t.side, slot: u.slot, status: 'mark', by: ctx.slot })
        break
      }
      case 'stun': {
        if (!u || u.stun > 0 || u.stunImm > 0 || hexBlocked(u)) break
        u.stun = Math.max(1, Math.round(Math.min(eff.seconds ?? 0, tn(s, 'stun.max')) * hz(s)))
        ev.push({ type: 'status', tick: s.tick, side: t.side, slot: u.slot, status: 'stun', seconds: u.stun / hz(s) })
        break
      }
      case 'weaponBreak': {
        if (!u || hexBlocked(u)) break
        u.wbreak = Math.max(u.wbreak, ticks(s, eff.seconds ?? 0))
        ev.push({ type: 'status', tick: s.tick, side: t.side, slot: u.slot, status: 'weaponBreak' })
        break
      }
      case 'strip': {
        if (!u) break
        u.buffs = u.buffs.filter((b) => b.kind !== 'boon' && b.tag !== 'transform')
        if (u.transformed) u.transformed = false
        if (u.barrier > 0 && t.side !== ctx.side) { /* barriers are boons: stripped */ u.barrier = 0 }
        ev.push({ type: 'status', tick: s.tick, side: t.side, slot: u.slot, status: 'strip' })
        break
      }
      case 'cleanse': { if (u) u.buffs = u.buffs.filter((b) => b.kind !== 'hex'); break }
      case 'undying': { if (u) u.undying = Math.max(u.undying, ticks(s, eff.seconds ?? 0)); break }
      case 'poise': { if (u) u.poise = Math.max(u.poise, ticks(s, eff.seconds ?? 0)); break }
      case 'berserk': { if (u && !u.berserk) { u.berserk = true; ev.push({ type: 'status', tick: s.tick, side: t.side, slot: u.slot, status: 'berserk' }) } break }
      case 'barrier': {
        if (!u) break
        const amt = eff.amount ?? 0
        if (amt > u.barrier) { u.barrier = amt; u.barrierUntil = s.clock + ticks(s, eff.seconds ?? 0) }
        break
      }
      case 'push': {
        if (!u || u.poise > 0) break
        const d = eff.distance ?? eff.amount ?? 0
        const home = launchX(s, t.side)
        u.x = t.side === 'A' ? Math.max(home, u.x - d) : Math.min(home, u.x + d)
        break
      }
      case 'ram': {
        if (!u || u.poise > 0) break
        const home = launchX(s, t.side)
        const d = eff.distance ?? 0
        u.x = t.side === 'A' ? Math.max(home, u.x - d) : Math.min(home, u.x + d)
        if (u.stun === 0 && u.stunImm === 0 && !hexBlocked(u)) u.stun = Math.max(1, Math.round(Math.min(eff.stun ?? 0, tn(s, 'stun.max')) * hz(s)))
        ev.push({ type: 'status', tick: s.tick, side: t.side, slot: u.slot, status: 'ram', distance: d })
        break
      }
      case 'repairExtend': {
        if (u) { u.repairPlus = eff.seconds ?? 0; u.repairPlusUntil = s.clock + Math.round(tn(s, 'repairExtend.window') * hz(s)) }
        break
      }
    }
  }
  void refLane; void bastionX; void unit
}

export function applyEffects(s: State, ev: GameEvent[], effects: Effect[], ctx: Ctx): void {
  for (const e of effects) applyEffect(s, ev, e, ctx)
}
