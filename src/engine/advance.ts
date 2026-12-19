// ARCH-2: advance() simulates exactly one tick in the DOC-7 order. Pure: works on a structural copy.
import { checkCommand, strikeTarget } from './commands'
import { aptMult, attackTicks, bastionX, buffMult, carrierOpen, carrierX, dirOf, edgeMult, gaugePct, launchX, lanes, nearestEnemySortie, onField, pickTarget, postX, refX, speedOf, structureInFront, reachOf, classRange } from './core'
import { applyEffects } from './effects'
import type { Ctx, DamageSource } from './effects'
import { dealDamage } from './effects'
import { sfc32Next } from './rng'
import { secToTicks, tn } from './tuning'
import type { AdvanceResult, Command, GameEvent, InputCommand, Lane, PendingStrike, Side, SideState, Sortie, State, TargetRef } from './types'
import { other } from './types'

function cloneSortie(u: Sortie): Sortie {
  return { ...u, buffs: u.buffs.map((b) => ({ ...b })), lastHit: u.lastHit ? { ...u.lastHit } : null }
}
function cloneSide(sd: SideState): SideState {
  return {
    ...sd,
    bastions: [{ ...sd.bastions[0] }, { ...sd.bastions[1] }],
    carrier: { ...sd.carrier, cd: [sd.carrier.cd[0], sd.carrier.cd[1]] },
    sorties: sd.sorties.map(cloneSortie),
    tactics: sd.tactics.map((t) => ({ ...t })),
  }
}
/** Structural copy. Immutable parts (tuning, texts, sortie defs, tactic effects, log entries) are shared. */
export function cloneState(s: State): State {
  return {
    ...s, rng: s.rng.slice(), ended: s.ended ? { ...s.ended, gauges: { ...s.ended.gauges } } : null,
    sides: { A: cloneSide(s.sides.A), B: cloneSide(s.sides.B) },
    strikes: s.strikes.map((k) => ({ ...k, target: { ...k.target } })),
  }
}

interface Pending { src: Side; srcSlot: number; target: TargetRef; amount: number; crit: boolean; roll: number | null; edge: number; apt: number }

function ctxFor(side: Side, u: Sortie | null, target: TargetRef | null = null, point: number | null = null, lane: Lane | null = null, tag = ''): Ctx {
  return { side, slot: u ? u.slot : null, lane: u ? u.lane : lane, point, target, tag }
}

function fireSkill(s: State, ev: GameEvent[], u: Sortie, trigger: string, target: TargetRef | null = null): void {
  const sk = u.def.skill
  if (sk.trigger !== trigger) return
  if (trigger === 'hullBelow' || sk.once) { if (u.skillFired) return; u.skillFired = true }
  ev.push({ type: 'skill', tick: s.tick, side: sideOfSortie(s, u), slot: u.slot, name: sk.name, trigger })
  applyEffects(s, ev, sk.effects, ctxFor(sideOfSortie(s, u), u, target))
}
function sideOfSortie(s: State, u: Sortie): Side { return s.sides.A.sorties[u.slot] === u ? 'A' : 'B' }

function rejectionOrApply(s: State, ev: GameEvent[], side: Side, c: Command): boolean {
  const reason = checkCommand(s, side, c)
  if (reason) { ev.push({ type: 'rejected', tick: s.tick, side, command: c, reason }); return false }
  const sd = s.sides[side]
  switch (c.type) {
    case 'launch': {
      const u = sd.sorties[c.slot]!
      sd.supply -= u.def.cost
      if (!sd.launched) {
        sd.launched = true
        if (s.tick < tn(s, 'hotLaunch.window') * tn(s, 'tick.hz')) {
          const before = sd.supply
          sd.supply = Math.min(tn(s, 'supply.max'), sd.supply + tn(s, 'hotLaunch.bonus'))
          ev.push({ type: 'supply', tick: s.tick, side, amount: sd.supply - before, reason: 'hotLaunch' })
        }
      }
      u.status = 'field'; u.hp = u.def.maxHp; u.lane = c.lane; u.x = launchX(s, side)
      u.atkCd = 0; u.gauge = 0; u.abCd = 0; u.shield = 0; u.shieldUntil = 0; u.buffs = []
      u.stun = 0; u.stunImm = 0; u.reloc = 0; u.skillFired = false; u.lock = false; u.lastHit = null
      ev.push({ type: 'launch', tick: s.tick, side, slot: u.slot, lane: c.lane, cost: u.def.cost })
      fireSkill(s, ev, u, 'onLaunch')
      if (s.surge) fireSkill(s, ev, u, 'surge')
      break
    }
    case 'ability': {
      const u = sd.sorties[c.slot]!
      const ab = u.def.ability
      sd.supply -= ab.cost
      u.abCd = secToTicks(s, ab.cooldown)
      ev.push({ type: 'ability', tick: s.tick, side, slot: u.slot, name: ab.name, point: c.point ?? null })
      applyEffects(s, ev, ab.effects, ctxFor(side, u, null, ab.target === 'point' ? c.point ?? null : null))
      break
    }
    case 'strike': {
      const u = sd.sorties[c.slot]!
      const t = strikeTarget(s, side, c.slot)!
      u.gauge = 0; u.lock = true
      if (t.kind === 'sortie') s.sides[t.side].sorties[t.slot]!.lock = true
      else if (t.kind === 'bastion') s.sides[t.side].bastions[t.lane].lock = true
      else s.sides[t.side].carrier.lock = true
      const k: PendingStrike = { id: s.nextStrikeId++, side, slot: u.slot, target: t, timing: c.timing, brace: null, ticksLeft: secToTicks(s, tn(s, 'strike.windup')) + 1 }
      s.strikes.push(k)
      ev.push({ type: 'strikeStart', tick: s.tick, side, slot: u.slot, target: t, timing: c.timing, id: k.id })
      break
    }
    case 'brace': {
      const k = s.strikes.find((x) => x.target.side === side && x.brace === null)!
      k.brace = c.timing
      ev.push({ type: 'brace', tick: s.tick, side, id: k.id, timing: c.timing })
      break
    }
    case 'tactic': {
      const t = sd.tactics[c.index]!
      t.used = true
      ev.push({ type: 'tactic', tick: s.tick, side, id: t.id, lane: c.lane ?? null, point: c.point ?? null })
      applyEffects(s, ev, t.effects, { side, slot: null, lane: c.lane ?? null, point: t.target === 'point' ? c.point ?? null : null, target: null, tag: '' })
      break
    }
    case 'relocate': {
      const u = sd.sorties[c.slot]!
      sd.supply -= tn(s, 'warden.relocateCost')
      u.reloc = secToTicks(s, tn(s, 'warden.relocateSeconds'))
      u.relocTo = u.lane === 0 ? 1 : 0
      ev.push({ type: 'relocate', tick: s.tick, side, slot: u.slot, to: u.relocTo })
      break
    }
  }
  return true
}

function surgeCheck(s: State, ev: GameEvent[]): void {
  if (s.surge) return
  const hz = tn(s, 'tick.hz')
  const left = tn(s, 'match.seconds') - s.tick / hz
  let why = ''
  if (left <= tn(s, 'surge.timeLeft')) why = 'time'
  for (const side of ['A', 'B'] as Side[]) {
    const sd = s.sides[side]
    if (sd.carrier.hp * 100 <= tn(s, 'surge.carrierPct') * sd.carrier.max) why = why || 'carrier'
    if (sd.bastions[0].fallen && sd.bastions[1].fallen) why = why || 'bastions'
  }
  if (!why) return
  s.surge = true
  ev.push({ type: 'surge', tick: s.tick, why })
  for (const side of ['A', 'B'] as Side[]) for (const u of s.sides[side].sorties) if (u.status === 'field') fireSkill(s, ev, u, 'surge')
}

function timers(s: State, ev: GameEvent[]): void {
  const hz = tn(s, 'tick.hz')
  const per = tn(s, 'strike.perSecond') / hz
  for (const side of ['A', 'B'] as Side[]) {
    const sd = s.sides[side]
    sd.supplyAcc++
    if (sd.supplyAcc >= secToTicks(s, tn(s, s.surge ? 'supply.surgeInterval' : 'supply.interval'))) {
      sd.supplyAcc = 0
      if (sd.supply < tn(s, 'supply.max')) sd.supply++
    }
    for (const b of sd.bastions) if (b.cd > 0) b.cd--
    if (sd.carrier.cd[0] > 0) sd.carrier.cd[0]--
    if (sd.carrier.cd[1] > 0) sd.carrier.cd[1]--
    for (const u of sd.sorties) {
      if (u.status !== 'field') continue
      if (u.abCd > 0) u.abCd--
      if (u.atkCd > 0) u.atkCd--
      if (u.stun > 0) { u.stun--; if (u.stun === 0) u.stunImm = secToTicks(s, tn(s, 'stun.immunity')) } else if (u.stunImm > 0) u.stunImm--
      if (u.gauge < 100) u.gauge = Math.min(100, u.gauge + per)
      if (u.shield > 0 && s.tick >= u.shieldUntil) u.shield = 0
      if (u.buffs.length) u.buffs = u.buffs.filter((b) => b.until > s.tick)
      if (u.reloc > 0) {
        u.reloc--
        if (u.reloc === 0) { u.lane = u.relocTo; u.x = postX(s, side, u.lane); ev.push({ type: 'relocated', tick: s.tick, side, slot: u.slot, lane: u.lane }) }
      }
    }
  }
}

function moveToward(s: State, u: Sortie, tx: number, stopDist: number, moves: Move[], clampLo = -Infinity, clampHi = Infinity): void {
  const d = tx - u.x
  const dist = Math.abs(d)
  const room = Math.max(0, dist - stopDist)
  const step = Math.min(speedOf(s, u), room)
  const nx = u.x + Math.sign(d) * step
  moves.push({ u, x: Math.min(clampHi, Math.max(clampLo, nx)) })
}

interface Move { u: Sortie; x: number }

/** Decides from start-of-tick positions: moves are collected and committed together (RULING DOC-7). */
function sortieAct(s: State, ev: GameEvent[], side: Side, u: Sortie, pend: Pending[], moves: Move[]): void {
  if (u.status !== 'field' || u.hp <= 0 || u.reloc > 0) return
  // guarding skill: continuous buff while at the post
  if (u.def.skill.trigger === 'guarding' && u.def.doctrine === 'warden' && Math.abs(u.x - postX(s, side, u.lane)) <= 1) {
    const dur = 2 / tn(s, 'tick.hz')
    for (const e of u.def.skill.effects) if (e.type === 'buff') applyEffects(s, ev, [{ ...e, seconds: dur }], ctxFor(side, u, null, null, null, 'guard'))
  }
  if (u.lock || u.stun > 0) return
  const t = pickTarget(s, side, u)
  const warden = u.def.doctrine === 'warden'
  const post = warden ? postX(s, side, u.lane) : 0
  const zone = tn(s, 'warden.zone')
  const lo = warden ? post - zone : -Infinity, hi = warden ? post + zone : Infinity
  if (!t) { if (warden) moveToward(s, u, post, 0, moves, lo, hi); return }
  const tx = refX(s, t)
  const dist = Math.abs(tx - u.x)
  const reach = reachOf(s, u)
  if (dist > reach) { moveToward(s, u, tx, reach, moves, lo, hi); return }
  if (u.atkCd > 0) return
  const melee = dist <= tn(s, 'melee.range')
  const stat = melee ? u.def.melee * buffMult(s, u, 'melee') : u.def.ranged * buffMult(s, u, 'ranged')
  const edge = t.kind === 'sortie' ? edgeMult(s, u.def.class, s.sides[t.side].sorties[t.slot]!.def.class) : 1
  const apt = aptMult(s, u)
  const roll = sfc32Next(s.rng)
  const crit = roll < tn(s, 'crit.chance')
  const amount = Math.max(tn(s, 'damage.min'), Math.round(stat * edge * apt * (crit ? tn(s, 'crit.mult') : 1)))
  u.atkCd = attackTicks(s, u)
  u.gauge = Math.min(100, u.gauge + tn(s, 'strike.perHit'))
  pend.push({ src: side, srcSlot: u.slot, target: t, amount, crit, roll, edge, apt })
}

function structureFire(s: State, side: Side, pend: Pending[]): void {
  const sd = s.sides[side]
  const enemy = other(side)
  const dt = secToTicks(s, tn(s, 'structure.interval'))
  const inter = tn(s, 'structure.interval')
  for (const lane of lanes) {
    const b = sd.bastions[lane]
    if (!b.fallen && !b.lock && b.hp > 0 && b.cd <= 0) {
      const e = nearestEnemySortie(s, side, lane, bastionX(s, side), tn(s, 'bastion.range'))
      if (e) { pend.push({ src: side, srcSlot: -1, target: { kind: 'sortie', side: enemy, slot: e.slot }, amount: Math.round(tn(s, 'bastion.dps') * inter), crit: false, roll: null, edge: 1, apt: 1 }); b.cd = dt }
    }
    const c = sd.carrier
    if (!c.lock && c.hp > 0 && c.cd[lane] <= 0) {
      const e = nearestEnemySortie(s, side, lane, carrierX(s, side), tn(s, 'carrier.range'))
      if (e) { pend.push({ src: side, srcSlot: -1, target: { kind: 'sortie', side: enemy, slot: e.slot }, amount: Math.round(tn(s, 'carrier.dps') * inter), crit: false, roll: null, edge: 1, apt: 1 }); c.cd[lane] = dt }
    }
  }
}

function strikeDamage(s: State, k: PendingStrike): number {
  const u = s.sides[k.side].sorties[k.slot]!
  const edge = k.target.kind === 'sortie' ? edgeMult(s, u.def.class, s.sides[k.target.side].sorties[k.target.slot]!.def.class) : 1
  const raw = u.def.strike.power * tn(s, `strike.attack.${k.timing}`) * tn(s, `strike.brace.${k.brace ?? 'none'}`) * edge * aptMult(s, u)
  return Math.max(tn(s, 'damage.min'), Math.round(raw))
}
export { strikeDamage }

function resolveStrikes(s: State, ev: GameEvent[]): void {
  const keep: PendingStrike[] = []
  for (const k of s.strikes) {
    k.ticksLeft--
    if (k.ticksLeft > 0) { keep.push(k); continue }
    const u = s.sides[k.side].sorties[k.slot]!
    const t = k.target
    u.lock = false
    if (t.kind === 'sortie') s.sides[t.side].sorties[t.slot]!.lock = false
    else if (t.kind === 'bastion') s.sides[t.side].bastions[t.lane].lock = false
    else s.sides[t.side].carrier.lock = false
    const amount = strikeDamage(s, k)
    const lost = dealDamage(s, ev, t, amount, { side: k.side, slot: k.slot })
    ev.push({ type: 'strike', tick: s.tick, side: k.side, slot: k.slot, target: t, timing: k.timing, brace: k.brace ?? 'none', amount: lost, id: k.id })
    applyEffects(s, ev, u.def.strike.effects, ctxFor(k.side, u, t))
  }
  s.strikes = keep
}

function applyPending(s: State, ev: GameEvent[], pend: Pending[]): void {
  // Simultaneous damage: everything is applied after all Sorties and structures have acted. The application order
  // alternates by tick parity so that only kill credit, never the outcome, can favour a side (RULING DOC-7).
  const order: Side[] = s.tick % 2 === 0 ? ['A', 'B'] : ['B', 'A']
  for (const side of order) {
    for (const p of pend) {
      if (p.src !== side) continue
      const src: DamageSource = { side: p.src, slot: p.srcSlot }
      const lost = dealDamage(s, ev, p.target, p.amount, src)
      ev.push({ type: 'hit', tick: s.tick, source: src, target: p.target, amount: lost, crit: p.crit, roll: p.roll, edge: p.edge, aptitude: p.apt })
    }
  }
}

function resolveDowns(s: State, ev: GameEvent[]): void {
  const order: Side[] = s.tick % 2 === 0 ? ['A', 'B'] : ['B', 'A']
  const downed: { side: Side; u: Sortie }[] = []
  for (const side of order) {
    for (const u of s.sides[side].sorties) {
      if (u.status === 'field' && u.hp <= 0) {
        u.status = 'repair'; u.repairLeft = secToTicks(s, tn(s, 'repair.seconds')); u.buffs = []; u.shield = 0
        u.stun = 0; u.stunImm = 0; u.reloc = 0; u.lock = false; u.gauge = 0
        downed.push({ side, u })
        ev.push({ type: 'downed', tick: s.tick, side, slot: u.slot, lane: u.lane, by: u.lastHit })
      }
    }
  }
  for (const d of downed) {
    const by = d.u.lastHit
    if (by && by.slot >= 0) {
      const k = s.sides[by.side].sorties[by.slot]!
      if (k.status === 'field' && k.hp > 0 && by.side !== d.side) fireSkill(s, ev, k, 'onKill', { kind: 'sortie', side: d.side, slot: d.u.slot })
    }
    for (const a of s.sides[d.side].sorties) if (a.status === 'field' && a.hp > 0 && a.lane === d.u.lane) fireSkill(s, ev, a, 'allyDowned')
  }
  for (const side of order) {
    const sd = s.sides[side]
    for (const lane of lanes) {
      const b = sd.bastions[lane]
      if (!b.fallen && b.hp <= 0) {
        b.fallen = true
        ev.push({ type: 'bastionFallen', tick: s.tick, side, lane })
        ev.push({ type: 'carrierExposed', tick: s.tick, side, lane })
        for (const a of sd.sorties) if (a.status === 'field' && a.hp > 0) fireSkill(s, ev, a, 'bastionLost')
      }
    }
    for (const u of sd.sorties) {
      if (u.status === 'field' && u.hp > 0 && u.def.skill.trigger === 'hullBelow' && !u.skillFired && u.hp * 100 < (u.def.skill.value ?? 0) * u.def.maxHp) fireSkill(s, ev, u, 'hullBelow')
    }
  }
  for (const side of order) {
    for (const u of s.sides[side].sorties) {
      if (u.status === 'repair' && !downed.some((d) => d.u === u)) {
        u.repairLeft--
        if (u.repairLeft <= 0) { u.status = 'ready'; u.repairLeft = 0; ev.push({ type: 'repaired', tick: s.tick, side, slot: u.slot }) }
      }
    }
  }
}

function checkVictory(s: State, ev: GameEvent[]): void {
  const a = s.sides.A.carrier.hp <= 0, b = s.sides.B.carrier.hp <= 0
  const gauges = { A: gaugePct(s, 'A'), B: gaugePct(s, 'B') }
  const total = tn(s, 'match.seconds') * tn(s, 'tick.hz')
  let ended = null as State['ended']
  if (a && b) ended = { winner: 'draw', reason: 'draw', gauges }
  else if (a) ended = { winner: 'B', reason: 'carrier', gauges }
  else if (b) ended = { winner: 'A', reason: 'carrier', gauges }
  else if (s.tick + 1 >= total) {
    ended = gauges.A === gauges.B ? { winner: 'draw', reason: 'draw', gauges } : { winner: gauges.A > gauges.B ? 'A' : 'B', reason: 'gauge', gauges }
  }
  if (ended) { s.ended = ended; ev.push({ type: 'end', tick: s.tick, winner: ended.winner, reason: ended.reason, gauges }) }
}

export function advance(prev: State, commands: InputCommand[] = []): AdvanceResult {
  if (prev.ended) return { state: prev, events: [] }
  const s = cloneState(prev)
  const ev: GameEvent[] = []
  // (1) commands: side A before side B, then arrival order
  const sorted = commands.filter((c) => c && (c.side === 'A' || c.side === 'B')).map((c, i) => ({ c, i })).sort((x, y) => (x.c.side === y.c.side ? x.i - y.i : x.c.side === 'A' ? -1 : 1))
  const bad = commands.filter((c) => !c || (c.side !== 'A' && c.side !== 'B'))
  for (const c of bad) ev.push({ type: 'rejected', tick: s.tick, side: null, command: c as unknown, reason: 'bad side' })
  let logAdd: State['log'] | null = null
  for (const { c } of sorted) {
    const { side, ...cmd } = c
    let ok = false
    try { ok = rejectionOrApply(s, ev, side, cmd as Command) } catch { ev.push({ type: 'rejected', tick: s.tick, side, command: cmd, reason: 'malformed' }) }
    if (ok) { logAdd = logAdd ?? s.log.slice(); logAdd.push({ ...(cmd as Command), side, tick: s.tick }) }
  }
  if (logAdd) s.log = logAdd
  // (2) timers and Supply, (3) Surge
  timers(s, ev)
  surgeCheck(s, ev)
  // (4) Sorties act, (5) structures fire; damage applies together
  const pend: Pending[] = []
  const moves: Move[] = []
  for (const side of ['A', 'B'] as Side[]) for (const u of s.sides[side].sorties) sortieAct(s, ev, side, u, pend, moves)
  for (const m of moves) m.u.x = m.x
  for (const side of ['A', 'B'] as Side[]) structureFire(s, side, pend)
  applyPending(s, ev, pend)
  // (6) Strikes
  resolveStrikes(s, ev)
  // (7) downs, repairs, victory
  resolveDowns(s, ev)
  checkVictory(s, ev)
  s.tick++
  return { state: s, events: ev }
}

