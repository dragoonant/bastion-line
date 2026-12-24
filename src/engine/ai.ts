// AI-1..4: pure AI outside the engine core. Reads only the (viewed) state and returns commands plus its own RNG state.
import { checkCommand, legalCommands, pointsOf } from './commands'
import { jointCost, jointPairs, overdriveReason } from './joint'
import { aliasPos, atPost, bastionX, carrierX, guarded, inert, lanes, launchRange, onField, postX, refX, refLane, roleMult, snapPos, structureInFront } from './core'
import { planLaunch } from './plan'
import { seedRng, sfc32Next } from './rng'
import { strikeTargets } from './strike'
import { tn } from './tuning'
import type { Doctrine } from './cards'
import type { Command, Depth, Lane, Side, Sortie, State, TargetRef, Timing } from './types'
import { other } from './types'

export type Difficulty = 'easy' | 'normal' | 'hard'
type Out = { commands: Command[]; rngState: number[] }

function sampleTiming(s: State, d: Difficulty, rng: number[]): Timing {
  const r = sfc32Next(rng)
  const p = tn(s, `ai.${d}.timing.perfect`), g = tn(s, `ai.${d}.timing.good`)
  return r < p ? 'perfect' : r < p + g ? 'good' : 'miss'
}

const nearestFoe = (s: State, side: Side, u: Sortie): number => {
  let best = Infinity
  for (const e of s.sides[other(side)].sorties) if (onField(e) && e.lane === u.lane) best = Math.min(best, Math.abs(e.x - u.x))
  for (const m of s.sides[other(side)].summons) if (m.lane === u.lane) best = Math.min(best, Math.abs(m.x - u.x))
  return best
}
function engaged(s: State, side: Side, u: Sortie): boolean {
  if (nearestFoe(s, side, u) <= 30) return true
  return Math.abs(refX(s, structureInFront(s, other(side), u.lane)) - u.x) <= 30
}

/** Pressure on `lane` of `side`: enemy Sorties in that lane weighted by how close they are to the structure. */
function threat(s: State, side: Side, lane: Lane): number {
  let t = 0
  const fx = refX(s, structureInFront(s, side, lane))
  for (const e of s.sides[other(side)].sorties) {
    // AI-3: inbound launches are public (launchInbound), so they count at their landing point
    const inbound = e.status === 'field' && e.transit > 0 && e.transitKind === 'launch'
    if (!onField(e) && !inbound) continue
    const ex = inbound ? e.dest.x : e.x, el = inbound ? e.dest.lane : e.lane
    if (el === lane) t += (inbound ? 0.8 : 1) * (1 + Math.max(0, 1 - Math.abs(ex - fx) / 60))
  }
  if (s.sides[side].bastions[lane].fallen) t += 1
  return t
}
/** Lanes where an enemy Breacher is on the field or inbound (launchInbound) and no own Warden is posted or on its way (AI-3). */
function breachLanes(s: State, side: Side): Lane[] {
  return lanes.filter((l) => {
    const br = s.sides[other(side)].sorties.some((e) => e.status === 'field' && e.hp > 0 && e.def.doctrine === 'breacher' && (e.transit > 0 && e.transitKind === 'launch' ? e.dest.lane : e.lane) === l)
    return br && !s.sides[side].sorties.some((w) => w.status === 'field' && w.hp > 0 && w.def.doctrine === 'warden' && w.lane === l)
  })
}
const own = (s: State, side: Side, lane: Lane, f: (u: Sortie) => boolean): number => s.sides[side].sorties.filter((u) => u.lane === lane && (u.status === 'field') && f(u)).length

function surgeNear(s: State): boolean {
  if (s.surge) return false
  const left = tn(s, 'match.seconds') * tn(s, 'tick.hz') - s.clock
  return left > tn(s, 'surge.timeLeft') * tn(s, 'tick.hz') && left < (tn(s, 'surge.timeLeft') + 12) * tn(s, 'tick.hz')
}

/** Enemy Sorties in a lane, on the field or inbound (read from their `launchInbound` landing markers), as distances from this side's own Carrier line. */
function enemiesIn(s: State, side: Side, lane: Lane): { d: number; inbound: boolean; eta: number; doctrine: string }[] {
  const out: { d: number; inbound: boolean; eta: number; doctrine: string }[] = []
  for (const e of s.sides[other(side)].sorties) {
    if (e.status !== 'field' || e.hp <= 0) continue
    const inbound = e.transit > 0 && e.transitKind === 'launch'
    const ex = inbound ? e.dest.x : e.x, el = inbound ? e.dest.lane : e.lane
    if (el === lane) out.push({ d: Math.abs(ex - carrierX(s, side)), inbound, eta: inbound ? e.transit : 0, doctrine: e.def.doctrine })
  }
  return out
}

/** AI-3: how well a doctrine does against the enemy Sorties in a lane (field or inbound), by the role table: sum of (our multiplier - theirs). */
function counterValue(s: State, side: Side, ds: Doctrine, lane: Lane): number {
  let v = 0
  for (const e of s.sides[other(side)].sorties) {
    const inbound = e.status === 'field' && e.transit > 0 && e.transitKind === 'launch'
    if (e.status !== 'field' || e.hp <= 0) continue
    if ((inbound ? e.dest.lane : e.lane) !== lane) continue
    v += roleMult(s, ds, e.def.doctrine) - roleMult(s, e.def.doctrine, ds)
  }
  return v
}

/** AI-2: where to land a Sortie (LAUNCH-7). Defenders meet an attacker inside own Bastion support or guard, Breachers go as far forward as is safe. */
function placement(s: State, side: Side, lane: Lane, u: Sortie, d: Difficulty, rng: number[]): number {
  const r = launchRange(s, side, lane)
  const bd = s.sides[side].bastions[lane].fallen ? 0 : Math.abs(bastionX(s, side) - carrierX(s, side))
  const clamp = (p: number): number => Math.max(r.min, Math.min(r.max, snapPos(s, p)))
  const ds = u.def.doctrine
  const jitter = (sfc32Next(rng) - 0.5) * (d === 'easy' ? 24 : d === 'normal' ? 4 : 1)
  const foes = enemiesIn(s, side, lane).sort((a, b) => a.d - b.d)
  if (d === 'easy') return clamp((ds === 'warden' ? aliasPos(s, side, lane, 'bastion', true) : ds === 'hunter' ? 27 : 6 + sfc32Next(rng) * 40) + jitter)
  if (ds === 'warden') return clamp(aliasPos(s, side, lane, 'bastion', true))
  if (ds === 'hunter') {
    const near = foes[0]
    const support = bd + tn(s, 'bastion.range') * 0.6
    if (near && near.d <= 75) return clamp(Math.min(near.d - tn(s, 'hunter.engage') * 0.35, support) + jitter)
    return clamp(bd + tn(s, 'ai.place.hunter') + jitter)
  }
  // Breacher: as far forward as is safe; stay behind a Hunter-dense front
  const front = clamp(r.max - tn(s, 'ai.place.breacher'))
  const guard = foes.filter((f) => f.doctrine === 'hunter' && Math.abs(f.d - front) < tn(s, 'hunter.engage') * 0.5).length
  return clamp(guard >= 2 ? front - tn(s, 'hunter.engage') * 0.5 : front)
}

function launches(s: State, side: Side, d: Difficulty, rng: number[], noise: number): Command[] {
  const sd = s.sides[side]
  const en = other(side)
  const out: Command[] = []
  let supply = sd.supply
  const ready = sd.sorties.filter((u) => u.status === 'ready' && supply >= u.def.cost)
  if (!ready.length) return out
  const fielded = sd.sorties.filter((u) => u.status === 'field').length
  // want: a Warden early when a lane is threatened, then doctrine mix; noise shuffles equal choices
  const score = (u: Sortie): number => {
    let v = 10 - u.def.cost * 0.4
    if (fielded === 0) v += u.def.doctrine === 'warden' ? 4 : u.def.doctrine === 'hunter' ? 3 : 1
    else if (u.def.doctrine === 'warden' && sd.sorties.some((w) => w.def.doctrine === 'warden' && w.status === 'field')) v -= 3
    if (u.def.doctrine === 'breacher' && fielded >= 1) v += 2
    if (d !== 'easy' && u.def.doctrine === 'warden' && breachLanes(s, side).length) v += 5
    if (u.def.doctrine === 'hunter' && lanes.some((l) => s.sides[en].sorties.some((w) => w.def.doctrine === 'warden' && atPost(s, en, w) && w.lane === l))) v += 1.5
    return v + (sfc32Next(rng) - 0.5) * noise
  }
  ready.sort((a, b) => score(b) - score(a))
  const planned: { lane: Lane; doc: string }[] = [] // launches chosen earlier in this same call, not yet on the field
  const plannedIn = (l: Lane, f: (doc: string) => boolean): number => planned.filter((p) => p.lane === l && f(p.doc)).length
  for (const u of ready) {
    if (supply < u.def.cost) continue
    if (d !== 'easy' && supply - u.def.cost < tn(s, 'ai.reserve') - 1 && fielded > 0 && u.def.cost > 2 && !s.surge) continue
    const ds = u.def.doctrine
    // one new Warden per call unless a Breacher is coming into an unguarded lane: the rest of the supply goes to offence
    if (d !== 'easy' && ds === 'warden' && planned.some((p) => p.doc === 'warden') && !breachLanes(s, side).length) continue
    let lane: Lane = 0, best = -Infinity
    for (const l of lanes) {
      const enemyWarden = s.sides[en].sorties.some((w) => w.lane === l && atPost(s, en, w))
      const myThreat = threat(s, side, l)
      let v = (sfc32Next(rng) - 0.5) * noise
      if (d !== 'easy') v += counterValue(s, side, ds, l) * tn(s, 'ai.counter')
      if (ds === 'warden') v += myThreat * 3 - (own(s, side, l, (w) => w.def.doctrine === 'warden') + plannedIn(l, (x) => x === 'warden')) * 4
      else if (ds === 'hunter') v += (enemyWarden ? 2 : 0) + myThreat * 2.5 + (own(s, side, l, () => true) + plannedIn(l, () => true)) * -tn(s, 'ai.spread')
      else v += (enemyWarden ? -2.5 : 2.5) + (s.sides[en].bastions[l].fallen ? 3 : 0) + own(s, side, l, (w) => w.def.doctrine === 'hunter') * 0.8 - myThreat * 0.5 - tn(s, 'ai.defenderFear') * s.sides[en].sorties.filter((w) => w.status === 'field' && w.hp > 0 && w.lane === l && w.def.doctrine !== 'breacher').length
      if (v > best) { best = v; lane = l }
    }
    const t0 = threat(s, side, 0), t1 = threat(s, side, 1)
    if (d !== 'easy' && (ds !== 'breacher' || Math.max(t0, t1) >= 2.5)) if (Math.abs(t0 - t1) > 0.01) lane = t0 > t1 ? 0 : 1 // defend the lane under pressure first; Breachers pick the lane the enemy guards least
    if (d !== 'easy' && ds === 'warden') { const bl = breachLanes(s, side); if (bl.length) lane = bl.length > 1 ? (threat(s, side, 0) >= threat(s, side, 1) ? 0 : 1) : bl[0]! }
    if (d !== 'easy' && ds === 'warden' && own(s, side, lane, (w) => w.def.doctrine === 'warden') + plannedIn(lane, (x) => x === 'warden') >= tn(s, 'ai.wardenCap')) continue
    if (d !== 'easy' && ds === 'breacher' && tn(s, 'ai.escort') > 0) {
      const defenders = s.sides[en].sorties.filter((w) => w.status === 'field' && w.hp > 0 && w.lane === lane && w.def.doctrine !== 'breacher').length
      const escorts = own(s, side, lane, (w) => w.def.doctrine !== 'breacher') + plannedIn(lane, (x) => x !== 'breacher')
      if (defenders > escorts) continue
    }
    const c: Command = { type: 'launch', slot: u.slot, lane, pos: placement(s, side, lane, u, d, rng) }
    if (checkCommand(s, side, c) === null) { out.push(c); supply -= u.def.cost; planned.push({ lane, doc: ds }) }
  }
  return out
}

function relocations(s: State, side: Side, d: Difficulty): Command[] {
  if (d === 'easy') return []
  const sd = s.sides[side]
  for (const u of sd.sorties) {
    if (!onField(u) || u.def.doctrine !== 'warden') continue
    const l = u.lane, o: Lane = l === 0 ? 1 : 0
    const mineHere = threat(s, side, l), mineThere = threat(s, side, o)
    const otherWarden = own(s, side, o, (w) => w.def.doctrine === 'warden') > 0
    const breached = sd.bastions[o].fallen && !sd.bastions[l].fallen
    if (!otherWarden && (breached || mineThere > mineHere + 2.5) && mineHere < 1.5) {
      const c: Command = { type: 'relocate', slot: u.slot }
      if (checkCommand(s, side, c) === null) return [c]
    }
  }
  return []
}

function abilities(s: State, side: Side, d: Difficulty): Command[] {
  const out: Command[] = []
  const sd = s.sides[side]
  let supply = sd.supply
  for (const u of sd.sorties) {
    const ab = u.def.ability
    if (!ab || ab.mode !== 'manual' || !onField(u) || u.abCd > 0 || inert(u)) continue
    const readyCost = Math.min(99, ...sd.sorties.filter((x) => x.status === 'ready').map((x) => x.def.cost))
    if (supply < ab.cost || (d !== 'easy' && readyCost < 99 && supply - ab.cost < readyCost && !s.surge)) continue
    if (!(d === 'easy' ? engaged(s, side, u) : nearestFoe(s, side, u) <= 16)) continue
    let c: Command | null = null
    if (ab.targeting === 'self') c = { type: 'ability', slot: u.slot }
    else if (ab.targeting === 'lock') c = u.lock ? { type: 'ability', slot: u.slot } : null
    else {
      // aim at the nearest enemy Sortie in range (or the one we are locked on)
      let tx = -1, tl: Lane = u.lane, bd = Infinity
      const reach = (ab.range ?? 0) * tn(s, 'range.unit')
      for (const l of ab.targeting === 'anywhere' ? lanes : [u.lane]) {
        for (const e of s.sides[other(side)].sorties) {
          if (!onField(e) || e.lane !== l) continue
          const dist = Math.abs(e.x - u.x)
          if (ab.targeting === 'point' && dist > reach) continue
          if (dist < bd) { bd = dist; tx = e.x; tl = l }
        }
      }
      if (tx < 0) continue
      const p = pointsOf(s).reduce((a, b) => (Math.abs(b - tx) < Math.abs(a - tx) ? b : a), 0)
      c = ab.targeting === 'anywhere' ? { type: 'ability', slot: u.slot, point: p, lane: tl } : { type: 'ability', slot: u.slot, point: Math.abs(tx - u.x) <= reach ? tx : p }
    }
    if (c && checkCommand(s, side, c) === null) { out.push(c); supply -= ab.cost }
  }
  return out
}

function strikeValue(s: State, side: Side, slot: number, d: Difficulty): number {
  const st = strikeTargets(s, side, slot)
  if (!st) return -1
  const u = s.sides[side].sorties[slot]!
  let v = 1
  const lock = st.lock
  if (lock && (lock.kind === 'bastion' || lock.kind === 'carrier') && d !== 'easy' && tn(s, 'ai.guardSafe') > 0) {
    if (guarded(s, lock.side, lock)) return st.targets.some((t) => t.kind === 'sortie') ? 0.6 : -1
    v += 1.5
  }
  for (const t of st.targets) {
    if (t.side === side) continue
    if (t.kind === 'sortie') {
      const e = s.sides[t.side].sorties[t.slot]!
      v += 1 + (1 - e.hp / e.def.maxHp) * 1.5 + roleMult(s, u.def.doctrine, t) - 1
    } else if (t.kind === 'summon') v += 0.5
    else v += 1
  }
  return v
}

function strikes(s: State, side: Side, d: Difficulty, rng: number[]): Command[] {
  if (sfc32Next(rng) > tn(s, `ai.${d}.strikeChance`)) return []
  const sd = s.sides[side]
  const segs = sd.strike / 1000
  const max = tn(s, 'strike.maxSegments')
  // hold segments just before Surge unless the gauge is full (a Strike during Surge hits for more tempo)
  if (d !== 'easy' && surgeNear(s) && segs < max - 0.01) return []
  let best: { slot: number; v: number } | null = null
  for (const u of sd.sorties) {
    if (!onField(u) || inert(u) || segs < u.def.strike.cost - 1e-9) continue
    const v = strikeValue(s, side, u.slot, d)
    if (v < 0) continue
    const trading = !!s.hold && s.hold.side !== side
    // keep a segment back for a counter-Strike only when the gauge is nearly empty and nothing is pressing
    const threshold = trading ? 1.2 : segs >= max - 0.5 ? 1.2 : tn(s, 'ai.strikeThreshold')
    if (v >= threshold && (!best || v > best.v)) best = { slot: u.slot, v }
  }
  // JOINT-1: a linked pair in one lane is worth a joint Strike when it beats the best single one clearly
  if (d !== 'easy' && tn(s, 'ai.joint') > 0) {
    let bj: { a: number; b: number; v: number } | null = null
    for (const [a, b] of jointPairs(s, side)) {
      const v = strikeValue(s, side, a, d) + 0.7 * Math.max(0, strikeValue(s, side, b, d)) - 0.15 * jointCost(s, side, a, b)
      if (v >= 2.6 && (!bj || v > bj.v)) bj = { a, b, v }
    }
    if (bj && (!best || bj.v > best.v * 1.1)) return [{ type: 'jointStrike', a: bj.a, b: bj.b }]
  }
  if (!best) return []
  const c: Command = { type: 'strike', slot: best.slot } // two-phase (STRIKE-10): the timing follows inside the window
  return checkCommand(s, side, c) === null ? [c] : []
}

/** OVERDRIVE-1: call the team rush once, when at least two own Sorties are engaged on the field (hard waits for three or a lost Bastion). */
function overdrives(s: State, side: Side, d: Difficulty): Command[] {
  if (d === 'easy' || tn(s, 'ai.overdrive') <= 0 || overdriveReason(s, side) !== null) return []
  const mine = s.sides[side].sorties.filter((u) => onField(u) && u.hp > 0 && u.lock !== null)
  const need = d === 'hard' ? 3 : 2
  const lost = s.sides[side].bastions.some((b) => b.fallen)
  if (mine.length < need && !(d === 'hard' && lost && mine.length >= 2)) return []
  return [{ type: 'overdrive' }]
}

function tactics(s: State, side: Side, d: Difficulty): Command[] {
  const sd = s.sides[side]
  const en = other(side)
  const minT = tn(s, 'ai.minTargets')
  const out: Command[] = []
  for (const t of sd.tactics) {
    if (t.used) continue
    let c: Command | null = null
    if (t.target === 'none') {
      const pressed = sd.bastions.some((b) => b.fallen) || s.surge || sd.sorties.filter((u) => onField(u)).length >= 3
      if (pressed) c = { type: 'tactic', slot: t.slot }
    } else if (t.target === 'lane') {
      let bl: Lane = 0, bv = 0
      for (const l of lanes) { const v = own(s, side, l, (u) => engaged(s, side, u)); if (v > bv) { bv = v; bl = l } }
      if (bv >= Math.min(2, minT)) c = { type: 'tactic', slot: t.slot, lane: bl }
    } else {
      let bl: Lane = 0, bx = 0, bv = 0
      for (const l of lanes) for (const p of pointsOf(s)) {
        let v = 0
        for (const e of s.sides[en].sorties) if (onField(e) && e.lane === l && Math.abs(e.x - p) <= 10) v++
        for (const m of s.sides[en].summons) if (m.lane === l && Math.abs(m.x - p) <= 10) v += 0.5
        if (v > bv) { bv = v; bl = l; bx = p }
      }
      if (bv >= minT || (bv >= 1 && (s.surge))) c = { type: 'tactic', slot: t.slot, lane: bl, point: bx }
    }
    if (c && checkCommand(s, side, c) === null) out.push(c)
  }
  return out
}

/** AI-1..3. `view` is the fogged state, `rng` the AI's own sfc32 state (a copy is advanced and returned). */
export function aiCommands(view: State, side: Side, d: Difficulty, rngIn: number[]): Out {
  const rng = rngIn.slice()
  const out: Command[] = []
  if (view.ended) return { commands: out, rngState: rng }
  // brace is a reaction (AI-3): it answers a hold at once
  if (view.hold) {
    if (view.hold.side !== side && view.hold.brace === null) out.push({ type: 'brace', timing: sampleTiming(view, d, rng) })
    if (view.hold.side === side && view.hold.timing === null) out.push({ type: 'strikeTiming', timing: sampleTiming(view, d, rng) })
    const trade = strikes(view, side, d, rng)
    return { commands: [...out, ...trade], rngState: rng }
  }
  const think = Math.max(1, Math.round(tn(view, `ai.${d}.thinkSeconds`) * tn(view, 'tick.hz')))
  // both sides think on the same ticks so that neither gets a systematic first move (AI-2)
  if (view.clock % think !== 0) return { commands: out, rngState: rng }
  const noise = tn(view, `ai.${d}.noise`) / 4
  out.push(...strikes(view, side, d, rng))
  out.push(...relocations(view, side, d))
  out.push(...overdrives(view, side, d))
  if (tn(view, `ai.${d}.plan`) > 0) { const en = other(side); const opp = d === 'hard' && tn(view, 'ai.hard.opponent') > 0 ? (st: State): Command[] => aiCommands(st, en, 'easy', seedRng(st.clock + 17)).commands : undefined
    const c = planLaunch(view, side, tn(view, `ai.${d}.planTicks`), d === 'hard' ? tn(view, 'ai.hard.breadth') : tn(view, 'ai.normal.breadth'), () => sfc32Next(rng), opp); if (c) out.push(c) }
  else out.push(...launches(view, side, d, rng, noise))
  out.push(...abilities(view, side, d))
  out.push(...tactics(view, side, d))
  return { commands: out, rngState: rng }
}

/** A bot that picks a random legal command now and then (the AI-4 baseline). */
export function randomBot(view: State, side: Side, rngIn: number[]): Out {
  const rng = rngIn.slice()
  if (view.ended) return { commands: [], rngState: rng }
  const legal = legalCommands(view, side)
  if (view.hold && view.hold.side !== side && view.hold.brace === null && sfc32Next(rng) < 0.5) return { commands: [{ type: 'brace', timing: TIM[Math.floor(sfc32Next(rng) * 3)]! }], rngState: rng }
  if (!legal.length || sfc32Next(rng) >= tn(view, 'ai.random.actChance')) return { commands: [], rngState: rng }
  return { commands: [legal[Math.floor(sfc32Next(rng) * legal.length)]!], rngState: rng }
}
const TIM: Timing[] = ['miss', 'good', 'perfect']
void postX; void refLane
export type { TargetRef }
