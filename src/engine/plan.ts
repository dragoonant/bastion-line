// AI-5: lookahead planning for the harder levels. Pure: rollouts run the engine's own `advance` on copies of the visible state with
// no further commands (units follow their doctrines), and compare outcomes. Nothing here touches the real match.
import { advance } from './advance'
import { launchCostOf } from './commands'
import { aliasPos, carrierX, bastionX, launchRange, snapPos } from './core'
import { seedRng } from './rng'
import { tn } from './tuning'
import type { Command, Lane, Side, Sortie, State } from './types'
import { other } from './types'

/** How well `side` is doing: structure damage dealt minus taken, plus cost-weighted Sortie hull on the field. */
export function evaluate(s: State, side: Side): number {
  const en = other(side)
  const part = (sd: Side): number => {
    const x = s.sides[sd]
    let lost = 0
    for (const b of x.bastions) lost += b.fallen ? tn(s, 'ai.plan.fallenWeight') : 1 - b.hp / b.max
    lost += tn(s, 'ai.plan.carrierWeight') * (1 - x.carrier.hp / x.carrier.max)
    let units = 0
    for (const u of x.sorties) if (u.status === 'field' && u.hp > 0) units += (u.hp / u.def.maxHp) * u.def.cost * tn(s, 'ai.plan.unitValue')
    return units - lost
  }
  return part(side) - part(en)
}

export type Opponent = (st: State) => Command[]
function rollout(s0: State, first: Command | null, side: Side, ticks: number, opp?: Opponent): number {
  // a view carries no RNG state (VIEW-1): rolls in the lookahead use a stream seeded from the clock, which is all the AI may know
  const s = s0.rng.length ? s0 : { ...s0, rng: seedRng(s0.clock + 1) }
  let st = first ? advance(s, [{ ...first, side }]).state : s
  const en = other(side), every = Math.max(1, Math.round(tn(s, 'ai.plan.oppEvery') * tn(s, 'tick.hz')))
  for (let i = first ? 1 : 0; i < ticks && !st.ended; i++) st = advance(st, opp && st.clock % every === 0 ? opp(st).map((c) => ({ ...c, side: en })) : []).state
  if (st.ended) return st.ended.winner === side ? 99 : st.ended.winner === 'draw' ? 0 : -99
  return evaluate(st, side)
}

/** Where a Sortie could usefully land in a lane: behind the Bastion, in front of it, mid-field, just outside the enemy Bastion's range, and meeting each enemy. */
export function candidatePositions(s: State, side: Side, lane: Lane, u: Sortie, horizon: number): number[] {
  const r = launchRange(s, side, lane)
  const bd = s.sides[side].bastions[lane].fallen ? 0 : Math.abs(bastionX(s, side) - carrierX(s, side))
  const out = new Set<number>()
  const add = (p: number): void => { out.add(Math.max(r.min, Math.min(r.max, snapPos(s, p)))) }
  if (u.def.doctrine === 'warden') { add(aliasPos(s, side, lane, 'bastion', true)); return [...out] }
  add(bd + tn(s, 'ai.plan.near')); add((bd + r.max) / 2); add(r.max - tn(s, 'ai.place.breacher'))
  if (horizon > 1) {
    add(bd + tn(s, 'ai.plan.far')); add(r.max - tn(s, 'ai.plan.near'))
    for (const e of s.sides[other(side)].sorties) {
      if (e.status !== 'field' || e.hp <= 0) continue
      const inbound = e.transit > 0 && e.transitKind === 'launch'
      const el = inbound ? e.dest.lane : e.lane, ex = inbound ? e.dest.x : e.x
      if (el === lane) add(Math.abs(ex - carrierX(s, side)) - tn(s, 'hunter.engage') * 0.4)
    }
  }
  return [...out].slice(0, 6)
}

/** The best launch right now by lookahead, or null when holding the supply is better. */
export function planLaunch(s: State, side: Side, ticks: number, breadth: number, rng: () => number, opp?: Opponent): Command | null {
  const sd = s.sides[side]
  const ready = sd.sorties.filter((u) => u.status === 'ready' && sd.supply >= launchCostOf(sd, u))
  if (!ready.length) return null
  const base = rollout(s, null, side, ticks, opp)
  let best: Command | null = null, bv = tn(s, 'ai.plan.threshold')
  const cands: Command[] = []
  for (const u of ready) for (const lane of [0, 1] as Lane[]) for (const pos of candidatePositions(s, side, lane, u, breadth)) cands.push({ type: 'launch', slot: u.slot, lane, pos })
  // a fixed-size sample keeps the cost bounded; the rng only breaks ties and picks the sample
  const limit = Math.round(tn(s, 'ai.plan.maxCandidates') * breadth)
  while (cands.length > limit) cands.splice(Math.floor(rng() * cands.length), 1)
  for (const c of cands) {
    const u = sd.sorties[(c as { slot: number }).slot]!
    const v = rollout(s, c, side, ticks, opp) - base - tn(s, 'ai.plan.costWeight') * launchCostOf(sd, u) + (rng() - 0.5) * 0.02
    if (v > bv) { bv = v; best = c }
  }
  return best
}
