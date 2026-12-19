// Ladder handicap search: for each rung, tries Supply/hull percentages for the ladder Commander and prints the one
// whose measured win rate (the three starters on the debug autopilot) is nearest the target curve.
//   npx tsx src/client/tools/ladder_tune.mts [--games 10] [--only 5,6]
import { starters, starterIds, db } from '../data'
import { RUNGS, rungDeck } from '../progress'
import { MatchSim } from '../sim'
import type { Setup } from '../../engine'

const arg = (k: string, d: string): string => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] ?? d : d }
const games = Number(arg('games', '10'))
const TARGET = [90, 85, 80, 74, 68, 62, 56, 50, 44, 38, 32, 25]
const STEPS = [55, 65, 75, 85, 100, 115, 130, 145, 160]
const hullOf = (supply: number): number => Math.round(100 + (supply - 100) / 2)
function rate(i: number, supply: number): number {
  const r = RUNGS[i]!
  let w = 0, n = 0
  for (const k of starterIds) for (let g = 0; g < games; g++) {
    const setup: Setup = { seed: 5000 + g * 13 + i, env: r.env, decks: { A: starters[k]!, B: rungDeck(r) }, cards: db, ...(supply === 100 ? {} : { handicap: { B: { supplyRate: supply / 100, hullMult: hullOf(supply) / 100 } } }) }
    const sim = MatchSim.start(setup, r.handicap.level, 900 + g)
    sim.autopilot = true
    while (!sim.ended) sim.tick()
    if (sim.state.ended!.winner === 'A') w++
    n++
  }
  return (100 * w) / n
}
const only = arg('only', '').split(',').filter(Boolean).map(Number) // rung numbers, 1-based
for (let i = 0; i < RUNGS.length; i++) {
  if (only.length && !only.includes(i + 1)) continue
  const tried = STEPS.map((s) => ({ s, r: rate(i, s) }))
  const best = tried.reduce((a, b) => (Math.abs(b.r - TARGET[i]!) < Math.abs(a.r - TARGET[i]!) ? b : a))
  console.log(`${RUNGS[i]!.id} ${RUNGS[i]!.handicap.level.padEnd(6)} target ${TARGET[i]}  pick supply ${best.s} hull ${hullOf(best.s)} -> ${best.r.toFixed(0)}%   [${tried.map((t) => `${t.s}:${t.r.toFixed(0)}`).join(' ')}]`)
}
