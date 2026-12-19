// AI-1..3: pure AI outside the engine core. Reads only the (viewed) state and returns commands plus its own RNG state.
import { checkCommand, legalCommands, POINTS, strikeTarget } from './commands'
import { beats, lanes, nearestEnemySortie, onField, refX, structureInFront } from './core'
import { selectTargets } from './effects'
import type { Ctx } from './effects'
import type { Effect } from './cards'
import { sfc32Next } from './rng'
import { tn } from './tuning'
import type { Command, Lane, Side, Sortie, State, Timing } from './types'
import { other } from './types'

export type Difficulty = 'easy' | 'normal' | 'hard'
type Out = { commands: Command[]; rngState: number[] }

const power = (u: Sortie): number => u.def.maxHp * 0.1 + Math.max(u.def.melee, u.def.ranged) + u.def.speed * 0.5
const livePower = (u: Sortie): number => power(u) * (u.hp / u.def.maxHp)

function sampleTiming(s: State, d: Difficulty, rng: number[]): Timing {
  const r = sfc32Next(rng)
  const p = tn(s, `ai.${d}.timing.perfect`), g = tn(s, `ai.${d}.timing.good`)
  return r < p ? 'perfect' : r < p + g ? 'good' : 'miss'
}

function engaged(s: State, side: Side, u: Sortie): boolean {
  const e = nearestEnemySortie(s, side, u.lane, u.x)
  if (e && Math.abs(e.x - u.x) <= 25) return true
  const f = structureInFront(s, other(side), u.lane)
  return Math.abs(refX(s, f) - u.x) <= 25
}

/** How many things the effect list would usefully catch right now. */
function effectsValue(s: State, side: Side, effects: Effect[], ctx: Ctx): number {
  let total = 0
  const src = ctx.slot !== null ? s.sides[side].sorties[ctx.slot]! : null
  const sd = s.sides[side]
  for (const eff of effects) {
    if (eff.type === 'supply') { if (sd.supply + (eff.amount ?? 0) <= tn(s, 'supply.max')) total += 1; continue }
    if (eff.type === 'repairTime') { total += sd.sorties.filter((u) => u.status === 'repair' && u.repairLeft > 20).length; continue }
    for (const t of selectTargets(s, eff, ctx)) {
      const mine = t.side === side
      if (t.kind !== 'sortie') {
        if (eff.type === 'damage' && !mine) total += 2
        if (eff.type === 'heal' && mine) { const b = sd.bastions[t.kind === 'bastion' ? t.lane : 0]; if (b.hp < b.max * 0.6) total += 1 }
        continue
      }
      const u = s.sides[t.side].sorties[t.slot]!
      switch (eff.type) {
        case 'damage': if (!mine) total += 1; break
        case 'heal': if (mine && u.def.maxHp - u.hp >= (eff.amount ?? 0) * 0.6) total += 1; break
        case 'shield': if (mine && engaged(s, side, u)) total += 1; break
        case 'buff': {
          const m = eff.mult ?? 1
          const good = eff.stat === 'damageTaken' || eff.stat === 'interval' ? m < 1 : m > 1
          if (mine && good && engaged(s, side, u)) total += 1
          if (!mine && !good) total += 1
          break
        }
        case 'stun': case 'push': if (!mine) total += 1; break
        case 'gauge': if (mine && u.gauge < 70) total += 1; break
      }
    }
  }
  void src
  return total
}

function bestPointCtx(s: State, side: Side, u: Sortie, effects: Effect[], usePoint: boolean): { value: number; point: number | null } {
  if (!usePoint) return { value: effectsValue(s, side, effects, { side, slot: u.slot, lane: u.lane, point: null, target: null, tag: '' }), point: null }
  let best = { value: -1, point: 0 as number | null }
  for (const p of POINTS) {
    const v = effectsValue(s, side, effects, { side, slot: u.slot, lane: u.lane, point: p, target: null, tag: '' })
    if (v > best.value) best = { value: v, point: p }
  }
  return best
}

function launchScore(s: State, side: Side, d: Difficulty, u: Sortie, lane: Lane, rng: number[]): number {
  const enemy = other(side)
  const E = s.sides[enemy].sorties.filter((e) => onField(e) && e.lane === lane)
  const A = s.sides[side].sorties.filter((a) => onField(a) && a.lane === lane)
  const eP = E.reduce((a, e) => a + livePower(e), 0), aP = A.reduce((a, e) => a + livePower(e), 0)
  const cost = u.def.cost
  let sc = power(u) / cost
  const surplus = Math.max(0, eP - aP)
  const doc = u.def.doctrine
  sc += 0.04 * surplus * (doc === 'warden' ? 3 : doc === 'hunter' ? 1.5 : 0.3)
  if (doc !== 'warden') sc += tn(s, 'ai.push') * aP - 0.01 * Math.max(0, eP - aP) * (doc === 'breacher' ? 2 : 0.5)
  if (doc === 'warden') { if (A.some((a) => a.def.doctrine === 'warden')) sc -= 6; if (E.length === 0) sc -= 3 }
  if (doc === 'breacher') sc += E.length === 0 ? 3 : -2 * E.length + (aP > eP ? 2 : 0)
  if (E.length) {
    const near = nearestEnemySortie(s, side, lane, s.sides[side].bastions[lane].hp > 0 ? (side === 'A' ? 22 : 78) : 0)
    if (near) { if (beats(u.def.class, near.def.class)) sc += 8; if (beats(near.def.class, u.def.class)) sc -= 8 }
  }
  const eb = s.sides[enemy].bastions[lane]
  sc += (1 - eb.hp / eb.max) * 6 + (eb.fallen ? 6 : 0)
  const fb = s.sides[side].bastions[lane]
  sc += (1 - fb.hp / fb.max) * 4
  sc += (sfc32Next(rng) - 0.5) * tn(s, `ai.${d}.noise`)
  return sc
}

export function aiCommands(view: State, side: Side, difficulty: Difficulty, rngState: number[]): Out {
  const s = view
  const rng = rngState.slice()
  const commands: Command[] = []
  if (s.ended) return { commands, rngState: rng }
  const sd = s.sides[side]
  // bracing is time-critical, so it is checked every tick
  if (s.strikes.some((k) => k.target.side === side && k.brace === null)) commands.push({ type: 'brace', timing: sampleTiming(s, difficulty, rng) })

  const hz = tn(s, 'tick.hz')
  const thinkTicks = Math.max(1, Math.round(tn(s, `ai.${difficulty}.thinkSeconds`) * hz))
  const phase = 0 // both sides decide on the same ticks from the same view: no reaction-time edge for either side
  if ((s.tick + phase) % thinkTicks !== 0) return { commands, rngState: rng }

  let supply = sd.supply
  // Strikes
  for (const u of sd.sorties) {
    if (!onField(u) || u.gauge < 100 || u.lock || u.stun > 0) continue
    if (!strikeTarget(s, side, u.slot)) continue
    if (sfc32Next(rng) <= tn(s, `ai.${difficulty}.strikeChance`)) commands.push({ type: 'strike', slot: u.slot, timing: sampleTiming(s, difficulty, rng) })
  }
  // Abilities
  const minT = tn(s, 'ai.minTargets')
  for (const u of sd.sorties) {
    if (!onField(u) || u.abCd > 0) continue
    const ab = u.def.ability
    if (supply < ab.cost) continue
    const { value, point } = bestPointCtx(s, side, u, ab.effects, ab.target === 'point')
    if (value >= minT || (value >= 1 && ab.effects.every((e) => e.type === 'damage') && sd.supply >= 20)) {
      const c: Command = point === null ? { type: 'ability', slot: u.slot } : { type: 'ability', slot: u.slot, point }
      if (checkCommand(s, side, c) === null) { commands.push(c); supply -= ab.cost }
    }
  }
  // Tactics
  sd.tactics.forEach((t, index) => {
    if (t.used) return
    let best: { value: number; c: Command } | null = null
    const cands: Command[] = []
    if (t.target === 'none') cands.push({ type: 'tactic', index })
    else if (t.target === 'lane') for (const lane of lanes) cands.push({ type: 'tactic', index, lane })
    else for (const lane of lanes) for (const point of POINTS) cands.push({ type: 'tactic', index, lane, point })
    for (const c of cands) {
      if (c.type !== 'tactic') continue
      const v = effectsValue(s, side, t.effects, { side, slot: null, lane: c.lane ?? null, point: c.point ?? null, target: null, tag: '' })
      if (!best || v > best.value) best = { value: v, c }
    }
    if (best && best.value >= minT + 1) commands.push(best.c)
  })
  // Relocate wardens (not on easy)
  if (difficulty !== 'easy') {
    for (const u of sd.sorties) {
      if (!onField(u) || u.def.doctrine !== 'warden' || u.lock || supply < tn(s, 'warden.relocateCost') + tn(s, 'ai.reserve')) continue
      const mine = (l: Lane): number => s.sides[other(side)].sorties.filter((e) => onField(e) && e.lane === l).reduce((a, e) => a + livePower(e), 0)
      const o: Lane = u.lane === 0 ? 1 : 0
      if (mine(u.lane) === 0 && mine(o) > 120 && !sd.sorties.some((w) => w !== u && onField(w) && w.lane === o && w.def.doctrine === 'warden')) { commands.push({ type: 'relocate', slot: u.slot }); supply -= tn(s, 'warden.relocateCost'); break }
    }
  }
  // Launch (at most two per think)
  const field = sd.sorties.filter((u) => u.status === 'field').length
  for (let n = 0; n < 2; n++) {
    let best: { sc: number; slot: number; lane: Lane } | null = null
    for (const u of sd.sorties) {
      if (u.status !== 'ready' || commands.some((c) => c.type === 'launch' && c.slot === u.slot)) continue
      if (supply < u.def.cost) continue
      if (field + n >= 2 && supply - u.def.cost < tn(s, 'ai.reserve')) continue
      for (const lane of lanes) {
        const sc = launchScore(s, side, difficulty, u, lane, rng)
        if (!best || sc > best.sc) best = { sc, slot: u.slot, lane }
      }
    }
    if (!best) break
    commands.push({ type: 'launch', slot: best.slot, lane: best.lane })
    supply -= sd.sorties[best.slot]!.def.cost
  }
  return { commands, rngState: rng }
}

/** A bot that acts randomly among legal commands. Used as the AI-4 baseline. */
export function randomBot(view: State, side: Side, rngState: number[]): Out {
  const rng = rngState.slice()
  const commands: Command[] = []
  if (view.ended) return { commands, rngState: rng }
  if (sfc32Next(rng) < tn(view, 'ai.random.actChance')) {
    const legal = legalCommands(view, side)
    if (legal.length) commands.push(legal[Math.floor(sfc32Next(rng) * legal.length)]!)
  }
  return { commands, rngState: rng }
}
