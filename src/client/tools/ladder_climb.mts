// Ladder climb check: a starter deck flown by the debug autopilot (the engine's AI at "normal") against each of the
// twelve rungs with that rung's AI level and handicap. Prints the win rate per rung.
//   npx tsx src/client/tools/ladder_climb.mts [--games 20] [--starter concord] [--seed 1]
import { starters, starterIds, db } from '../data'
import { RUNGS, rungDeck, rungHandicap } from '../progress'
import { MatchSim } from '../sim'
import type { Setup } from '../../engine'

const arg = (k: string, d: string): string => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1] ?? d : d }
const games = Number(arg('games', '20')), seed0 = Number(arg('seed', '1'))
const only = arg('starter', '')
const rows: string[] = []
for (const k of starterIds.filter((x) => !only || x === only)) {
  const line: string[] = []
  for (const r of RUNGS) {
    let w = 0, d = 0
    for (let g = 0; g < games; g++) {
      const h = rungHandicap(r)
      const setup: Setup = { seed: seed0 * 1000 + g * 7 + 1, env: r.env, decks: { A: starters[k]!, B: rungDeck(r) }, cards: db, ...(h ? { handicap: h } : {}) }
      const sim = MatchSim.start(setup, r.handicap.level, seed0 * 77 + g)
      sim.autopilot = true
      while (!sim.ended) sim.tick()
      const e = sim.state.ended!
      if (e.winner === 'A') w++; else if (e.winner === 'draw') d++
    }
    line.push(`${Math.round((100 * w) / games)}%${d ? `(${d}d)` : ''}`)
  }
  rows.push(`${k.padEnd(9)} ${line.map((x) => x.padStart(6)).join(' ')}`)
  console.log(rows[rows.length - 1])
}
console.log(`rungs     ${RUNGS.map((r, i) => String(i + 1).padStart(6)).join(' ')}   (${games} games each, autopilot normal)`)
console.log(`level     ${RUNGS.map((r) => r.handicap.level.slice(0, 4).padStart(6)).join(' ')}`)
