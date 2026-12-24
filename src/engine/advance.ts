// ARCH-2: advance() simulates one tick in the DOC-7 order (or one hold tick, STRIKE-5). Pure: works on a structural copy.
import { abilityCooldown, abilityCostOf, checkCommand, discountFor, launchCostOf } from './commands'
import { CONTINUOUS_TRIGGERS } from './cards'
import {
  atPost, attackTicks, bastionX, carrierX, computeLock, dirOf, flightTicks, gaugePct, holdRange, inert, lanes, launchX, lockedByCount, ownX, resolveLaunchPos, mainWeapon, nearestEnemy, onField, oneSided, postX,
  refTargetable, refX, sameRef, sharedTarget, speedOf, wardenReach, weaponFor,
} from './core'
import { freshSortie } from './create'
import { applyEffects, computeHit, dealDamage, landHit, landLeap, scaleEffects } from './effects'
import type { Ctx, Hit } from './effects'
import { strikeAmount, strikeTargets } from './strike'
import { jointCost } from './joint'
import { secToTicks, tn } from './tuning'
import type { AdvanceResult, Command, GameEvent, HoldStrike, InputCommand, Lane, Side, SideState, Sortie, State, TargetRef } from './types'
import { other } from './types'

function cloneSortie(u: Sortie): Sortie {
  return {
    ...u, buffs: u.buffs.map((b) => ({ ...b })), lastHit: u.lastHit ? { ...u.lastHit } : null, lock: u.lock ? { ...u.lock } : null, forced: u.forced ? { ...u.forced } : null,
    duel: u.duel ? { ...u.duel } : null, dest: { ...u.dest }, leapFx: u.leapFx ? { ...u.leapFx } : null, mainOverride: u.mainOverride ? { ...u.mainOverride } : null,
    revenge: u.revenge ? { ...u.revenge } : null,
  }
}
function cloneSide(sd: SideState): SideState {
  return {
    ...sd,
    bastions: [{ ...sd.bastions[0] }, { ...sd.bastions[1] }],
    carrier: { ...sd.carrier, cd: [sd.carrier.cd[0], sd.carrier.cd[1]] },
    sorties: sd.sorties.map(cloneSortie),
    summons: sd.summons.map((m) => ({ ...m })),
    fields: sd.fields.map((f) => ({ ...f })),
    tactics: sd.tactics.map((t) => ({ ...t })),
    discounts: sd.discounts.map((d) => ({ ...d })),
  }
}
/** Structural copy. Immutable parts (tuning, texts, sortie defs, tactic effects, log entries) are shared. */
export function cloneState(s: State): State {
  return {
    ...s, rng: s.rng.slice(), ended: s.ended ? { ...s.ended, gauges: { ...s.ended.gauges } } : null,
    sides: { A: cloneSide(s.sides.A), B: cloneSide(s.sides.B) },
    hold: s.hold ? { ...s.hold, lock: s.hold.lock ? { ...s.hold.lock } : null, targets: s.hold.targets.map((t) => ({ ...t })) } : null,
    queue: s.queue.map((q) => ({ ...q })), shells: s.shells.map((x) => ({ ...x })),
    fieldEvent: s.fieldEvent ? { ...s.fieldEvent } : null,
  }
}

const sideOfSortie = (s: State, u: Sortie): Side => (s.sides.A.sorties[u.slot] === u ? 'A' : 'B')
function ctxFor(side: Side, u: Sortie | null, target: TargetRef | null = null, point: number | null = null, lane: Lane | null = null, tag = ''): Ctx {
  return { side, slot: u ? u.slot : null, lane: u ? (lane ?? u.lane) : lane, point, target, tag }
}

// ---------------------------------------------------------------- skills (SKILL-3, SKILL-4)
const NO_REUSE = new Set(['onLaunch', 'every', 'surge', 'bastionLost', 'hullBelow'])
function fireSkill(s: State, ev: GameEvent[], u: Sortie, trigger: string, target: TargetRef | null = null): void {
  const sk = u.def.skill
  if (sk.trigger !== trigger) return
  if (trigger === 'hullBelow' || sk.once) { if (u.skillFired) return; u.skillFired = true }
  else if (!NO_REUSE.has(trigger)) { if (u.skillCd > 0) return; u.skillCd = secToTicks(s, tn(s, 'skill.reuse')) }
  const side = sideOfSortie(s, u)
  ev.push({ type: 'skill', tick: s.tick, side, slot: u.slot, name: sk.name, trigger })
  applyEffects(s, ev, sk.effects, ctxFor(side, u, target, null, null, trigger === 'every' ? `every${u.stacks}` : ''))
}

/** Continuous skills: while the condition holds, their buff effects are refreshed every tick. */
function continuousSkill(s: State, ev: GameEvent[], side: Side, u: Sortie): void {
  const sk = u.def.skill
  if (!CONTINUOUS_TRIGGERS.includes(sk.trigger)) return
  let on = false
  switch (sk.trigger) {
    case 'sharedTarget': on = sharedTarget(s, side, u); break
    case 'oneSidedLock': on = oneSided(s, side, u); break
    case 'lockedByMany': on = lockedByCount(s, side, u.slot) >= (sk.min ?? 2); break
    case 'hullAbove': on = u.hp * 100 >= (sk.value ?? 0) * u.def.maxHp; break
    case 'guarding': on = atPost(s, side, u); break
  }
  if (!on) return
  const dur = 2 / tn(s, 'tick.hz')
  for (const e of sk.effects) if (e.type === 'buff') applyEffects(s, ev, [{ ...e, seconds: dur }], ctxFor(side, u, null, null, null, 'cont'))
}

// ---------------------------------------------------------------- arrival and launch
function arrive(s: State, ev: GameEvent[], side: Side, u: Sortie): void {
  const kind = u.transitKind
  u.lane = u.dest.lane; u.x = u.dest.x
  ev.push({ type: 'arrive', tick: s.tick, side, slot: u.slot, lane: u.lane, point: u.x, how: kind })
  if (kind === 'leap') { landLeap(s, ev, side, u); return }
  if (kind === 'reloc') return
  u.recover = Math.round(tn(s, 'launch.recovery') * tn(s, 'tick.hz')); u.landed = s.clock
  fireSkill(s, ev, u, 'onLaunch')
  if (s.surge) fireSkill(s, ev, u, 'surge')
  const ab = u.def.ability
  if (ab && ab.mode === 'onLaunch') {
    ev.push({ type: 'ability', tick: s.tick, side, slot: u.slot, name: ab.name, point: null, free: true })
    applyEffects(s, ev, scaleEffects(ab.effects, u.abBoost), ctxFor(side, u))
    fireSkill(s, ev, u, 'onAbility')
  }
}

function useDiscount(sd: SideState, what: 'ability' | 'launch'): void {
  for (const d of sd.discounts) if (d.what === what && d.uses > 0) { d.uses--; break }
  sd.discounts = sd.discounts.filter((d) => d.uses > 0)
}

// ---------------------------------------------------------------- strike hold (STRIKE-5)
function beginHold(s: State, ev: GameEvent[], side: Side, slot: number, timing: HoldStrike['timing'], id: number, partner?: number): boolean {
  const twoPhase = timing === null
  const u = s.sides[side].sorties[slot]!
  const st = onField(u) && u.hp > 0 && !inert(u) ? strikeTargets(s, side, slot) : null
  if (!st) {
    const sd = s.sides[side]
    const paid = partner !== undefined ? jointCost(s, side, slot, partner) : u.def.strike.cost
    sd.strike = Math.min(Math.round(tn(s, 'strike.maxSegments') * 1000), sd.strike + Math.round(paid * 1000 * tn(s, 'strike.wasteRefund')))
    ev.push({ type: 'strikeWasted', tick: s.tick, side, slot, id })
    return false
  }
  const window = secToTicks(s, tn(s, 'strike.windup'))
  s.hold = { id, side, slot, timing, twoPhase, brace: null, ticksLeft: window, window, lock: st.lock, targets: st.targets, shape: u.def.strike.shape, name: u.def.strike.name, ...(partner !== undefined ? { partner } : {}) }
  ev.push({ type: 'hold', tick: s.tick, id, side, slot, ...(partner !== undefined ? { partner, joint: true } : {}), name: u.def.strike.name, shape: u.def.strike.shape, timing, cost: partner !== undefined ? jointCost(s, side, slot, partner) : u.def.strike.cost, target: st.lock, targets: st.targets, ticks: window, window, twoPhase, awaiting: twoPhase ? ['strikeTiming', 'brace'] : ['brace'], signature: u.def.signature, cutIn: u.def.strike.cutIn ?? null })
  return true
}
function nextHold(s: State, ev: GameEvent[]): void {
  while (!s.hold && s.queue.length) {
    const q = s.queue.shift()!
    beginHold(s, ev, q.side, q.slot, q.timing, q.id, q.partner)
  }
}
function resolveHold(s: State, ev: GameEvent[]): void {
  const k = s.hold!
  s.hold = null
  const u = s.sides[k.side].sorties[k.slot]!
  const pu = k.partner !== undefined ? s.sides[k.side].sorties[k.partner]! : null
  const partner = !!pu && onField(pu) && pu.hp > 0
  const res: { target: TargetRef; amount: number }[] = []
  for (const t of k.targets) {
    if (!refTargetable(s, t)) continue
    let amt = strikeAmount(s, k.side, k.slot, k.timing ?? 'miss', k.brace, t, sameRef(t, k.lock))
    if (partner) amt = Math.max(tn(s, 'damage.min'), Math.round((amt + strikeAmount(s, k.side, k.partner!, k.timing ?? 'miss', k.brace, t, sameRef(t, k.lock))) * tn(s, 'joint.mult')))
    res.push({ target: t, amount: dealDamage(s, ev, t, amt, { side: k.side, slot: k.slot }) })
  }
  ev.push({ type: 'strike', tick: s.tick, id: k.id, side: k.side, slot: k.slot, name: k.name, shape: k.shape, timing: k.timing ?? 'miss', timed: k.timing !== null, braced: k.brace !== null, brace: k.brace ?? 'none', ...(k.partner !== undefined ? { partner: k.partner, joint: true } : {}), targets: res, amount: res.reduce((a, r) => a + r.amount, 0) })
  const fx = (u.def.strike.effects ?? []).filter((e) => e.type !== 'aptitudePower' && e.type !== 'killGrowth')
  if (u.hp > 0 && u.status === 'field') applyEffects(s, ev, fx, ctxFor(k.side, u, k.lock))
  if (u.hp > 0 && u.status === 'field') fireSkill(s, ev, u, 'onStrike', k.lock)
  if (pu && partner) {
    const pfx = (pu.def.strike.effects ?? []).filter((e) => e.type !== 'aptitudePower' && e.type !== 'killGrowth')
    applyEffects(s, ev, pfx, ctxFor(k.side, pu, k.lock))
    if (pu.hp > 0 && pu.status === 'field') fireSkill(s, ev, pu, 'onStrike', k.lock)
  }
}

// ---------------------------------------------------------------- commands (step 1)
function applyCommand(s: State, ev: GameEvent[], side: Side, c: Command): boolean {
  const reason = checkCommand(s, side, c)
  if (reason) { ev.push({ type: 'rejected', tick: s.tick, side, command: c, reason }); return false }
  const sd = s.sides[side]
  switch (c.type) {
    case 'launch': {
      const u = sd.sorties[c.slot]!
      const cost = launchCostOf(sd, u)
      if (discountFor(sd, 'launch') > 0) useDiscount(sd, 'launch')
      sd.supply -= cost
      if (!sd.launched) {
        sd.launched = true
        if (s.clock < tn(s, 'hotLaunch.window') * tn(s, 'tick.hz')) {
          const before = sd.supply
          sd.supply = Math.min(tn(s, 'supply.max'), sd.supply + tn(s, 'hotLaunch.bonus'))
          ev.push({ type: 'supply', tick: s.tick, side, amount: sd.supply - before, reason: 'hotLaunch' })
        }
      }
      Object.assign(u, freshSortie(u.def, u.slot))
      const pos = resolveLaunchPos(s, side, u, c.lane, c.pos, c.depth)
      const lx = ownX(s, side, pos)
      u.status = 'field'; u.lane = c.lane; u.x = lx; u.lat = Math.round((c.lat ?? 0) * 100) / 100
      // LAUNCH-7d: a Warden placed off its circle walks to its post before it may go on a foray (LOCK-3a)
      if (u.def.doctrine === 'warden' && Math.abs(lx - postX(s, side, c.lane)) > tn(s, 'warden.zone')) u.foray = -1
      u.transit = flightTicks(s, pos); u.transitKind = 'launch'
      u.dest = { lane: c.lane, x: lx }
      for (const b of u.def.linkBuffs) u.buffs.push({ stat: b.stat, mult: b.mult, until: -1, tag: b.tag, kind: 'fixed' })
      ev.push({ type: 'launch', tick: s.tick, side, slot: u.slot, lane: c.lane, pos, depth: c.depth ?? null, lat: u.lat, cost, delay: u.transit, point: u.dest.x })
      ev.push({ type: 'launchInbound', tick: s.tick, side, slot: u.slot, lane: c.lane, pos, x: lx, lat: u.lat, eta: u.transit })
      break
    }
    case 'ability': {
      const u = sd.sorties[c.slot]!
      const ab = u.def.ability!
      const cost = abilityCostOf(sd, u)
      if (discountFor(sd, 'ability') > 0) useDiscount(sd, 'ability')
      sd.supply -= cost
      u.abCd = secToTicks(s, abilityCooldown(s, u))
      ev.push({ type: 'ability', tick: s.tick, side, slot: u.slot, name: ab.name, point: c.point ?? null, lane: c.lane ?? u.lane, targeting: ab.targeting })
      const target = ab.targeting === 'lock' ? u.lock : null
      const lane = ab.targeting === 'anywhere' ? c.lane ?? null : null
      const point = ab.targeting === 'point' || ab.targeting === 'anywhere' ? c.point ?? null : null
      applyEffects(s, ev, scaleEffects(ab.effects, u.abBoost), ctxFor(side, u, target, point, lane))
      fireSkill(s, ev, u, 'onAbility')
      break
    }
    case 'strike': {
      const u = sd.sorties[c.slot]!
      sd.strike -= u.def.strike.cost * 1000
      const id = s.nextId++
      if (s.hold) { s.queue.push({ id, side, slot: c.slot, timing: c.timing ?? null }); ev.push({ type: 'strikeQueued', tick: s.tick, side, slot: c.slot, id }) }
      else beginHold(s, ev, side, c.slot, c.timing ?? null, id)
      break
    }
    case 'jointStrike': {
      sd.strike -= jointCost(s, side, c.a, c.b) * 1000
      const id = s.nextId++
      if (s.hold) { s.queue.push({ id, side, slot: c.a, timing: c.timing ?? null, partner: c.b }); ev.push({ type: 'strikeQueued', tick: s.tick, side, slot: c.a, partner: c.b, id }) }
      else beginHold(s, ev, side, c.a, c.timing ?? null, id, c.b)
      break
    }
    case 'overdrive': {
      sd.supply -= tn(s, 'overdrive.cost'); sd.odUsed = true; sd.odUntil = s.clock + secToTicks(s, tn(s, 'overdrive.seconds'))
      ev.push({ type: 'overdrive', tick: s.tick, side, until: sd.odUntil, seconds: tn(s, 'overdrive.seconds') })
      break
    }
    case 'brace': {
      s.hold!.brace = c.timing
      ev.push({ type: 'brace', tick: s.tick, side, id: s.hold!.id, timing: c.timing })
      break
    }
    case 'strikeTiming': {
      s.hold!.timing = c.timing
      ev.push({ type: 'strikeTiming', tick: s.tick, side, id: s.hold!.id, timing: c.timing })
      break
    }
    case 'concede': {
      const gauges = { A: gaugePct(s, 'A'), B: gaugePct(s, 'B') }
      s.ended = { winner: other(side), reason: 'concede', gauges }
      ev.push({ type: 'concede', tick: s.tick, side })
      ev.push({ type: 'end', tick: s.tick, winner: other(side), reason: 'concede', gauges })
      break
    }
    case 'tactic': {
      const t = sd.tactics.find((x) => x.slot === c.slot)!
      t.used = true
      ev.push({ type: 'tactic', tick: s.tick, side, slot: c.slot, id: t.id, lane: c.lane ?? null, point: c.point ?? null })
      applyEffects(s, ev, t.effects, { side, slot: null, lane: c.lane ?? null, point: t.target === 'point' ? c.point ?? null : null, target: null, tag: '' })
      break
    }
    case 'relocate': {
      const u = sd.sorties[c.slot]!
      sd.supply -= tn(s, 'warden.relocateCost')
      const to: Lane = u.lane === 0 ? 1 : 0
      const dx = postX(s, side, to)
      const per = speedOf(s, u)
      const need = per > 0 ? Math.ceil(Math.abs(dx - u.x) / per) : 0
      fireSkill(s, ev, u, 'onRelocate')
      u.transit = Math.max(need, secToTicks(s, tn(s, 'warden.relocateMin'))); u.transitKind = 'reloc'; u.dest = { lane: to, x: dx }; u.lock = null
      ev.push({ type: 'relocate', tick: s.tick, side, slot: u.slot, to, ticks: u.transit })
      break
    }
  }
  return true
}

// ---------------------------------------------------------------- timers and surge (steps 2, 3)
function surgeCheck(s: State, ev: GameEvent[]): void {
  if (s.surge) return
  const hz = tn(s, 'tick.hz')
  const left = tn(s, 'match.seconds') - s.clock / hz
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
  for (const side of ['A', 'B'] as Side[]) for (const u of s.sides[side].sorties) if (onField(u)) fireSkill(s, ev, u, 'surge')
}

function timers(s: State, ev: GameEvent[]): void {
  const hz = tn(s, 'tick.hz')
  const gain = Math.max(1, Math.round(1000 / (tn(s, 'strike.segmentSeconds') * hz)))
  const maxSeg = Math.round(tn(s, 'strike.maxSegments') * 1000)
  for (const side of ['A', 'B'] as Side[]) {
    const sd = s.sides[side]
    sd.supplyAcc += s.handicap ? s.handicap[side].supplyRate : 1
    if (sd.supplyAcc >= secToTicks(s, tn(s, s.surge ? 'supply.surgeInterval' : 'supply.interval'))) {
      sd.supplyAcc = 0
      if (sd.supply < tn(s, 'supply.max')) sd.supply++
    }
    sd.strike = Math.min(maxSeg, sd.strike + gain)
    for (const b of sd.bastions) if (b.cd > 0) b.cd--
    if (sd.carrier.cd[0] > 0) sd.carrier.cd[0]--
    if (sd.carrier.cd[1] > 0) sd.carrier.cd[1]--
    if (sd.fields.length) sd.fields = sd.fields.filter((f) => f.until > s.clock)
    if (sd.summons.length) {
      sd.summons = sd.summons.filter((m) => m.hp > 0 && m.until > s.clock)
      for (const m of sd.summons) { if (m.cd > 0) m.cd-- }
    }
    for (const u of sd.sorties) {
      if (u.status !== 'field') continue
      if (u.abCd > 0) u.abCd--
      if (u.atkCd > 0) u.atkCd--
      if (u.skillCd > 0) u.skillCd--
      if (u.recover > 0) u.recover--
      if (u.stun > 0) { u.stun--; if (u.stun === 0) u.stunImm = secToTicks(s, tn(s, 'stun.immunity')) } else if (u.stunImm > 0) u.stunImm--
      if (u.poise > 0) u.poise--
      if (u.wbreak > 0) u.wbreak--
      if (u.undying > 0) u.undying--
      if (u.stealth > 0) u.stealth--
      if (u.barrier > 0 && s.clock >= u.barrierUntil) { u.barrier = 0; ev.push({ type: 'barrierEnd', tick: s.tick, side, slot: u.slot, reason: 'time' }) }
      if (u.buffs.length) u.buffs = u.buffs.filter((b) => b.until < 0 || b.until > s.clock)
      if (u.transit > 0) {
        u.transit--
        if (u.transit === 0) arrive(s, ev, side, u)
        continue
      }
      const sk = u.def.skill
      if (sk.trigger === 'every' && u.hp > 0) {
        if (u.everyCd > 0) u.everyCd--
        if (u.everyCd === 0 && u.stacks < (sk.maxStacks ?? 1)) { u.stacks++; u.everyCd = secToTicks(s, sk.seconds ?? 10); fireSkill(s, ev, u, 'every') }
      }
    }
  }
  void hz
}

// ---------------------------------------------------------------- sorties act (step 4)
interface Pending { side: Side; u: Sortie | null; srcSlot: number; t: TargetRef; hit: Hit }
interface Move { u: Sortie; x: number }

function moveToward(s: State, u: Sortie, tx: number, stopDist: number, moves: Move[], speedMult = 1, lo = -Infinity, hi = Infinity): void {
  const d = tx - u.x
  const room = Math.max(0, Math.abs(d) - stopDist)
  const step = Math.min(speedOf(s, u, speedMult), room)
  moves.push({ u, x: Math.min(hi, Math.max(lo, u.x + Math.sign(d) * step)) })
}

function lockPhase(s: State, ev: GameEvent[], side: Side, u: Sortie): void {
  if (u.status !== 'field' || u.hp <= 0 || u.transit > 0) { u.lock = null; return }
  const nl = computeLock(s, side, u)
  if (!sameRef(nl, u.lock)) {
    u.lock = nl
    ev.push({ type: 'lock', tick: s.tick, side, slot: u.slot, target: nl })
    if (nl) fireSkill(s, ev, u, nl.kind === 'bastion' || nl.kind === 'carrier' ? 'onLockStructure' : 'onLockSortie', nl)
  }
}

/**
 * LOCK-3a: foray clock of a Warden. Off its circle the clock runs; at `warden.forayMax` seconds it breaks off (foray < 0) and
 * walks back. Back inside its circle it rests `warden.forayRest` seconds (counting up to 0) before it may go out again.
 */
function forayTick(s: State, u: Sortie, post: number): void {
  const off = Math.abs(u.x - post) > tn(s, 'warden.zone')
  const f = u.foray ?? 0
  if (f >= 0) {
    if (!off) { u.foray = 0; return }
    u.foray = f + 1
    if (u.foray >= secToTicks(s, tn(s, 'warden.forayMax'))) { u.foray = -Math.max(1, secToTicks(s, tn(s, 'warden.forayRest'))); u.lock = null }
  } else if (!off) u.foray = f + 1
}

/** Decides from start-of-tick positions: moves are collected and committed together (RULING DOC-7). */
function sortieAct(s: State, ev: GameEvent[], side: Side, u: Sortie, pend: Pending[], moves: Move[]): void {
  if (u.status !== 'field' || u.hp <= 0 || u.transit > 0) return
  continuousSkill(s, ev, side, u)
  if (inert(u)) return
  const warden = u.def.doctrine === 'warden'
  const post = warden ? postX(s, side, u.lane) : 0
  if (warden) forayTick(s, u, post)
  // LOCK-3a: on a foray the Warden may chase up to its leash; breaking off, it keeps to its circle
  const zone = warden ? wardenReach(s, u) : Infinity
  const outside = warden && Math.abs(u.x - post) > zone
  const lo = warden && !outside ? post - zone : -Infinity, hi = warden && !outside ? post + zone : Infinity
  const t = u.lock
  if (!t || outside) { if (warden) moveToward(s, u, post, 0, moves, 1, lo, hi); return }
  const tx = refX(s, t)
  const dist = Math.round(Math.abs(tx - u.x) * 1e4) / 1e4
  const main = mainWeapon(u)
  const range = holdRange(s, u)
  if (dist > range) {
    const dash = main && main.kind === 'melee' && dist <= tn(s, 'dash.trigger') ? tn(s, 'dash.mult') : 1
    moveToward(s, u, tx, range, moves, dash, lo, hi)
  } else if (main && main.range >= 2 && t.kind !== 'bastion' && t.kind !== 'carrier' && dist < tn(s, 'kite.ratio') * range) {
    const away = -Math.sign(tx - u.x) || -dirOf(side)
    const back = launchX(s, side, 'carrier')
    const nx = u.x + away * speedOf(s, u, tn(s, 'kite.speed'))
    moves.push({ u, x: Math.min(hi, Math.max(lo, side === 'A' ? Math.max(back, nx) : Math.min(back, nx))) })
  }
  if (u.atkCd > 0) return
  const w = weaponFor(s, u, dist)
  if (!w || w.kind === 'shield') return
  u.atkCd = attackTicks(s, u, w)
  u.flinchAcc = 0
  pend.push({ side, u, srcSlot: u.slot, t, hit: computeHit(s, ev, side, u, t, w.kind === 'melee' ? 'melee' : 'ranged', 1, false) })
}

const flat = (s: State, t: TargetRef, amount: number): Hit => ({ amount, dodged: false, guard: false, crit: false, roll: null, role: 1, apt: 1, kind: 'ranged', area: true, point: refX(s, t) })

function summonsAct(s: State, side: Side, pend: Pending[]): void {
  const sd = s.sides[side]
  for (const m of sd.summons) {
    const o = sd.sorties[m.owner]!
    if (m.unit === 'drone') {
      if (!onField(o)) { m.hp = 0; continue }
      m.lane = o.lane; m.x = Math.max(0, Math.min(tn(s, 'field.length'), o.x - dirOf(side) * 2))
    }
    if (m.cd > 0 || m.hp <= 0) continue
    const t = nearestEnemy(s, side, m.lane, m.x, null, m.range * tn(s, 'range.unit'))
    if (!t) continue
    m.cd = secToTicks(s, tn(s, 'summon.interval'))
    pend.push({ side, u: null, srcSlot: -1, t, hit: flat(s, t, m.attack) })
  }
}

function structureFire(s: State, side: Side, pend: Pending[]): void {
  const sd = s.sides[side]
  const dt = secToTicks(s, tn(s, 'structure.interval'))
  const inter = tn(s, 'structure.interval')
  for (const lane of lanes) {
    const b = sd.bastions[lane]
    if (!b.fallen && b.hp > 0 && b.cd <= 0) {
      const e = nearestEnemy(s, side, lane, bastionX(s, side), null, tn(s, 'bastion.range'))
      if (e) { pend.push({ side, u: null, srcSlot: -1, t: e, hit: flat(s, e, Math.round(tn(s, 'bastion.dps') * inter * sd.gunMult)) }); b.cd = dt }
    }
    const c = sd.carrier
    if (c.hp > 0 && c.cd[lane] <= 0) {
      const e = nearestEnemy(s, side, lane, carrierX(s, side), null, tn(s, 'carrier.range'))
      if (e) { pend.push({ side, u: null, srcSlot: -1, t: e, hit: flat(s, e, Math.round(tn(s, 'carrier.dps') * inter)) }); c.cd[lane] = dt }
    }
  }
}

/** Shells land (EFF-15): each target rolls dodge like any area shot. */
function landShells(s: State, ev: GameEvent[], pend: Pending[]): void {
  if (!s.shells.length) return
  const keep = []
  for (const sh of s.shells) {
    if (sh.due > s.clock) { keep.push(sh); continue }
    const u = s.sides[sh.side].sorties[sh.slot]!
    ev.push({ type: 'shellLanded', tick: s.tick, side: sh.side, slot: sh.slot, lane: sh.lane, point: sh.x, radius: sh.radius })
    const en = other(sh.side)
    for (const e of s.sides[en].sorties) {
      if (!onField(e) || e.lane !== sh.lane || Math.abs(e.x - sh.x) > sh.radius || e.hp <= 0) continue
      const t: TargetRef = { kind: 'sortie', side: en, slot: e.slot }
      const hit = computeHit(s, ev, sh.side, u, t, 'ranged', 0, true)
      const amount = hit.dodged ? 0 : Math.max(1, Math.round(sh.amount * hit.role * (hit.guard ? tn(s, 'guard.mult') : 1) * (hit.crit ? tn(s, 'crit.mult') : 1)))
      pend.push({ side: sh.side, u: null, srcSlot: sh.slot, t, hit: { ...hit, amount } })
    }
    for (const m of s.sides[en].summons) {
      if (m.hp > 0 && m.lane === sh.lane && Math.abs(m.x - sh.x) <= sh.radius) { const t: TargetRef = { kind: 'summon', side: en, id: m.id }; pend.push({ side: sh.side, u: null, srcSlot: sh.slot, t, hit: flat(s, t, sh.amount) }) }
    }
  }
  s.shells = keep
}

function applyPending(s: State, ev: GameEvent[], pend: Pending[]): void {
  // Simultaneous damage (RULING DOC-7): the application order alternates by clock parity, so only kill credit can favour a side.
  const order: Side[] = s.clock % 2 === 0 ? ['A', 'B'] : ['B', 'A']
  for (const side of order) for (const p of pend) if (p.side === side) landHit(s, ev, side, p.u, p.t, p.hit, p.srcSlot)
}

// ---------------------------------------------------------------- downs, repairs (step 7)
function repairTicks(s: State, sd: SideState, u: Sortie): number {
  let sec = tn(s, 'repair.seconds') - sd.repairBonus + (u.berserk ? tn(s, 'berserk.repairExtra') : 0) + (u.repairPlus > 0 && u.repairPlusUntil > s.clock ? u.repairPlus : 0)
  sec = Math.min(tn(s, 'repair.maxTotal'), Math.max(tn(s, 'repair.min'), sec))
  return secToTicks(s, sec)
}

function resolveDowns(s: State, ev: GameEvent[], tickRepair = true): void {
  const order: Side[] = s.clock % 2 === 0 ? ['A', 'B'] : ['B', 'A']
  const downed: { side: Side; u: Sortie }[] = []
  for (const side of order) {
    const sd = s.sides[side]
    for (const m of sd.summons) if (m.hp <= 0) ev.push({ type: 'summonDowned', tick: s.tick, side, id: m.id })
    sd.summons = sd.summons.filter((m) => m.hp > 0)
    for (const u of sd.sorties) {
      if (u.status === 'field' && u.hp <= 0) {
        const by = u.lastHit
        u.status = 'repair'; u.repairLeft = repairTicks(s, sd, u)
        u.buffs = []; u.barrier = 0; u.stun = 0; u.stunImm = 0; u.transit = 0; u.lock = null; u.stealth = 0; u.poise = 0; u.wbreak = 0; u.undying = 0
        u.berserk = false; u.forced = null; u.duel = null; u.markUntil = 0; u.mainOverride = null; u.spent = false; u.leapFx = null; u.transformed = false
        sd.summons = sd.summons.filter((m) => m.owner !== u.slot)
        downed.push({ side, u })
        ev.push({ type: 'downed', tick: s.tick, side, slot: u.slot, lane: u.lane, point: u.x, by })
      }
    }
  }
  for (const d of downed) {
    const by = d.u.lastHit
    if (by && by.slot >= 0 && by.side !== d.side) {
      const k = s.sides[by.side].sorties[by.slot]!
      if (k.status === 'field' && k.hp > 0) { k.kills++; fireSkill(s, ev, k, 'onKill', { kind: 'sortie', side: d.side, slot: d.u.slot }) }
    }
    for (const a of s.sides[d.side].sorties) if (a !== d.u && onField(a) && a.hp > 0 && a.lane === d.u.lane) fireSkill(s, ev, a, 'allyDowned')
  }
  for (const side of order) {
    const sd = s.sides[side]
    for (const lane of lanes) {
      const b = sd.bastions[lane]
      if (!b.fallen && b.hp <= 0) {
        b.fallen = true
        ev.push({ type: 'bastionFallen', tick: s.tick, side, lane })
        ev.push({ type: 'carrierExposed', tick: s.tick, side, lane })
        for (const a of sd.sorties) if (onField(a) && a.hp > 0) fireSkill(s, ev, a, 'bastionLost')
      }
    }
    for (const u of sd.sorties) {
      if (u.status === 'field' && u.hp > 0 && u.def.skill.trigger === 'hullBelow' && !u.skillFired && u.hp * 100 < (u.def.skill.value ?? 0) * u.def.maxHp) fireSkill(s, ev, u, 'hullBelow')
    }
  }
  if (tickRepair) for (const side of order) {
    for (const u of s.sides[side].sorties) {
      if (u.status === 'repair' && !downed.some((d) => d.u === u)) {
        u.repairLeft--
        if (u.repairLeft <= 0) { u.status = 'ready'; u.repairLeft = 0; ev.push({ type: 'repaired', tick: s.tick, side, slot: u.slot }) }
      }
    }
  }
}

function checkVictory(s: State, ev: GameEvent[], timed: boolean): void {
  const a = s.sides.A.carrier.hp <= 0, b = s.sides.B.carrier.hp <= 0
  const gauges = { A: gaugePct(s, 'A'), B: gaugePct(s, 'B') }
  const total = tn(s, 'match.seconds') * tn(s, 'tick.hz')
  let ended = null as State['ended']
  if (a && b) ended = { winner: 'draw', reason: 'draw', gauges }
  else if (a) ended = { winner: 'B', reason: 'carrier', gauges }
  else if (b) ended = { winner: 'A', reason: 'carrier', gauges }
  else if (timed && s.clock >= total) {
    ended = gauges.A === gauges.B ? { winner: 'draw', reason: 'draw', gauges } : { winner: gauges.A > gauges.B ? 'A' : 'B', reason: 'gauge', gauges }
  }
  if (ended) { s.ended = ended; ev.push({ type: 'end', tick: s.tick, winner: ended.winner, reason: ended.reason, gauges }) }
}

// ---------------------------------------------------------------- advance
export function advance(prev: State, commands: InputCommand[] = []): AdvanceResult {
  if (prev.ended) return { state: prev, events: [] }
  const s = cloneState(prev)
  const ev: GameEvent[] = []
  if (!s.fieldAnnounced) {
    s.fieldAnnounced = true
    if (s.fieldEvent) ev.push({ type: 'fieldEvent', tick: s.tick, lane: s.fieldEvent.lane, pct: s.fieldEvent.pct })
  }
  // (1) commands: side A before side B, then arrival order
  const sorted = commands.filter((c) => c && (c.side === 'A' || c.side === 'B')).map((c, i) => ({ c, i })).sort((x, y) => (x.c.side === y.c.side ? x.i - y.i : x.c.side === 'A' ? -1 : 1))
  for (const c of commands) if (!c || (c.side !== 'A' && c.side !== 'B')) ev.push({ type: 'rejected', tick: s.tick, side: null, command: c as unknown, reason: 'bad side' })
  let logAdd: State['log'] | null = null
  for (const { c } of sorted) {
    const { side, ...cmd } = c
    let ok = false
    try { ok = applyCommand(s, ev, side, cmd as Command) } catch { ev.push({ type: 'rejected', tick: s.tick, side, command: cmd, reason: 'malformed' }) }
    if (ok) { logAdd = logAdd ?? s.log.slice(); logAdd.push({ ...(cmd as Command), side, tick: s.tick }) }
  }
  if (logAdd) { s.log = logAdd; resolveDowns(s, ev, false) }
  // STRIKE-5: while a Strike holds the match, only its timer runs
  if (s.ended) { s.tick++; return { state: s, events: ev } }
  if (s.hold) {
    s.hold.ticksLeft--
    // STRIKE-10: a two-phase Strike resolves as soon as the attacker's timing and the defender's brace are both in
    if (s.hold.ticksLeft <= 0 || (s.hold.twoPhase && s.hold.timing !== null && s.hold.brace !== null)) {
      resolveHold(s, ev)
      resolveDowns(s, ev)
      nextHold(s, ev)
      checkVictory(s, ev, false)
    }
    s.tick++
    return { state: s, events: ev }
  }
  // (2) timers and Supply, (3) Surge
  timers(s, ev)
  surgeCheck(s, ev)
  // (4) locks, then Sorties act; (5) structures fire; (6) damage applies together
  const pend: Pending[] = []
  const moves: Move[] = []
  for (const side of ['A', 'B'] as Side[]) for (const u of s.sides[side].sorties) lockPhase(s, ev, side, u)
  for (const side of ['A', 'B'] as Side[]) for (const u of s.sides[side].sorties) sortieAct(s, ev, side, u, pend, moves)
  for (const m of moves) m.u.x = Math.max(0, Math.min(tn(s, "field.length"), m.x))
  for (const side of ['A', 'B'] as Side[]) { summonsAct(s, side, pend); structureFire(s, side, pend) }
  landShells(s, ev, pend)
  applyPending(s, ev, pend)
  // (7) downs, repairs, victory
  resolveDowns(s, ev)
  s.clock++
  checkVictory(s, ev, true)
  s.tick++
  return { state: s, events: ev }
}
