// Ladder handicap search: for each rung, tries Supply/hull percentages for the ladder Commander and prints the one
// whose measured win rate (the three starters on the debug autopilot, same seeds as ladder_climb.mts) is nearest the
// target curve, while keeping every starter at or above the floor on the rungs the floor covers.
//   npx tsx src/client/tools/ladder_tune.mts [--games 20] [--only 5,6] [--level normal] [--steps 55,65,75] [--hull 120] [--seed 1]
import { starters, starterIds, db } from '../data'
import { RUNGS, rungDeck } from '../progress'
import { MatchSim } from '../sim'
import type { Setup } from '../../engine'

const arg = (k: string, d: string): string => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] ?? d : d }
const games = Number(arg('games', '20')), seed0 = Number(arg('seed', '1'))
const TARGET = [90, 84, 77, 71, 65, 58, 52, 46, 39, 33, 26, 20] // mean starter win rate wanted per rung
const FLOOR = 35, FLOOR_RUNGS = 8 // no starter below FLOOR on rungs 1..FLOOR_RUNGS
const STEPS = arg('steps', '40,50,60,70,80,90,100,115,130,150,175,200').split(',').map(Number)
const level = arg('level', '') as '' | 'easy' | 'normal' | 'hard' // try a rung at another AI level
const hullArg = Number(arg('hull', '0')) // fixed hull percentage; 0 = half the Supply offset
const hullOf = (supply: number): number => hullArg || Math.round(100 + (supply - 100) / 2)
function rates(i: number, supply: number): number[] {
  const r = RUNGS[i]!
  return starterIds.map((k) => {
    let w = 0
    for (let g = 0; g < games; g++) {
      const setup: Setup = { seed: seed0 * 1000 + g * 7 + 1, env: r.env, decks: { A: starters[k]!, B: rungDeck(r) }, cards: db, ...(supply === 100 && hullOf(supply) === 100 ? {} : { handicap: { B: { supplyRate: supply / 100, hullMult: hullOf(supply) / 100 } } }) }
      const sim = MatchSim.start(setup, level || r.handicap.level, seed0 * 77 + g)
      sim.autopilot = true
      while (!sim.ended) sim.tick()
      if (sim.state.ended!.winner === 'A') w++
    }
    return (100 * w) / games
  })
}
const only = arg('only', '').split(',').filter(Boolean).map(Number) // rung numbers, 1-based
for (let i = 0; i < RUNGS.length; i++) {
  if (only.length && !only.includes(i + 1)) continue
  const tried = STEPS.map((s) => { const f = rates(i, s); const mean = f.reduce((a, b) => a + b, 0) / f.length; const low = Math.min(...f); return { s, f, mean, cost: Math.abs(mean - TARGET[i]!) + (i < FLOOR_RUNGS ? 3 * Math.max(0, FLOOR - low) : 0) } })
  const best = tried.reduce((a, b) => (b.cost < a.cost ? b : a))
  console.log(`${RUNGS[i]!.id} ${(level || RUNGS[i]!.handicap.level).padEnd(6)} target ${TARGET[i]}  pick supply ${best.s} hull ${hullOf(best.s)} -> ${best.mean.toFixed(0)}% (${best.f.map((x) => x.toFixed(0)).join('/')})   [${tried.map((t) => `${t.s}:${t.mean.toFixed(0)}(${t.f.map((x) => x.toFixed(0)).join('/')})`).join(' ')}]`)
}
