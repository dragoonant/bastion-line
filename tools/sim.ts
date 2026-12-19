// npm run sim -- --games N [--seed S] [--a normal --b random] [--decks fixture|starters|random] [--env ground]
import { advance, checkInvariants, createMatch, hashState, replay, view } from '../src/engine'
import type { Deck, Env, GameEvent, Setup, Side, State } from '../src/engine'
import { botCommands, botSeed, deckFaction, fixtureDb, fixtureDecks, loadRealCards, randomDeck } from './lib'
import type { BotName } from './lib'
import { seedRng } from '../src/engine'
import { pathToFileURL } from 'node:url'

export interface MatchResult {
  winner: Side | 'draw'; reason: string; ticks: number; fallen: number; strikes: number; failures: string[]; state: State; setup: Setup
}

export function playMatch(setup: Setup, botA: BotName, botB: BotName, seed: number, check = true): MatchResult {
  let s = createMatch(setup)
  let ra = botSeed(seed, 'A'), rb = botSeed(seed, 'B')
  const failures: string[] = []
  let strikes = 0
  while (!s.ended) {
    const a = botCommands(botA, view(s, 'A'), 'A', ra); ra = a.rngState
    const b = botCommands(botB, view(s, 'B'), 'B', rb); rb = b.rngState
    const prev = s
    const r = advance(s, [...a.commands.map((c) => ({ ...c, side: 'A' as const })), ...b.commands.map((c) => ({ ...c, side: 'B' as const }))])
    s = r.state
    for (const e of r.events as GameEvent[]) if (e.type === 'strike') strikes++
    if (check) { const f = checkInvariants(prev, s); if (f.length) { failures.push(`tick ${prev.tick}: ${f.join('; ')}`); break } }
  }
  if (check) {
    if (!s.ended || s.tick > 2400) failures.push(`INV-6 not ended by tick 2400 (${s.tick})`)
    const rt = JSON.parse(JSON.stringify(s)) as State
    if (hashState(rt) !== hashState(s) || JSON.stringify(rt) !== JSON.stringify(s)) failures.push('INV-5 json round trip')
    const rp = replay(setup, s.log)
    if (hashState(rp) !== hashState(s)) failures.push('INV-5 replay hash differs')
  }
  const fallen = [...s.sides.A.bastions, ...s.sides.B.bastions].filter((b) => b.fallen).length
  return { winner: s.ended!.winner, reason: s.ended!.reason, ticks: s.tick, fallen, strikes, failures, state: s, setup }
}

function arg(name: string, def: string): string {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : def
}

export interface SimOpts { games: number; seed: number; a: BotName; b: BotName; decks: string; env: Env | 'cycle'; quiet?: boolean; tuning?: Record<string, number> }

export function runSim(o: SimOpts) {
  const real = loadRealCards()
  const useReal = (o.decks === 'starters' || o.decks === 'random') && real
  if ((o.decks === 'starters' || o.decks === 'random') && !real) console.log('warning: real card files missing, falling back to fixtures')
  const db = useReal ? real!.db : fixtureDb
  const swap = o.a !== o.b
  const wins = { A: 0, B: 0, draw: 0 }
  const byBot: Record<string, number> = { [o.a]: 0, [o.b]: 0, draw: 0 }
  const reasons: Record<string, number> = {}
  const fac: Record<string, { w: number; g: number }> = {}
  let fallen = 0, ticks = 0, strikes = 0, failed = 0
  const envs: Env[] = ['orbit', 'ground', 'storm']
  const deckRng = seedRng(o.seed + 7919)
  const starterKeys = real?.starters ? Object.keys(real.starters) : []
  for (let g = 0; g < o.games; g++) {
    const seed = o.seed + g
    let dA: Deck, dB: Deck
    if (o.decks === 'random' && useReal) { dA = randomDeck(db, deckRng); dB = randomDeck(db, deckRng) }
    else if (o.decks === 'starters' && useReal && starterKeys.length) { dA = real!.starters![starterKeys[g % starterKeys.length]!]!; dB = real!.starters![starterKeys[Math.floor(g / starterKeys.length) % starterKeys.length]!]! }
    else { dA = fixtureDecks[0]!; dB = fixtureDecks[0]! }
    const env: Env = o.env === 'cycle' ? envs[g % 3]! : o.env
    const flip = swap && g % 2 === 1
    const setup: Setup = { seed, env, decks: { A: dA, B: dB }, cards: db, ...(o.tuning ? { tuning: o.tuning } : {}) }
    const r = playMatch(setup, flip ? o.b : o.a, flip ? o.a : o.b, seed)
    if (r.failures.length) { failed++; console.log(`INVARIANT FAILURE seed ${seed}: ${r.failures.join(' | ')}`) }
    wins[r.winner]++
    const botWin = r.winner === 'draw' ? 'draw' : (r.winner === 'A') !== flip ? o.a : o.b
    byBot[botWin] = (byBot[botWin] ?? 0) + (o.a === o.b && botWin !== 'draw' ? 0 : 1)
    reasons[r.reason] = (reasons[r.reason] ?? 0) + 1
    fallen += r.fallen; ticks += r.ticks; strikes += r.strikes
    for (const side of ['A', 'B'] as Side[]) {
      const f = deckFaction(db, side === 'A' ? dA : dB)
      const e = (fac[f] ??= { w: 0, g: 0 }); e.g++
      if (r.winner === side) e.w++
    }
  }
  const pct = (n: number): string => (100 * n / o.games).toFixed(1) + '%'
  const res = {
    games: o.games, failed,
    sideA: wins.A / o.games, sideB: wins.B / o.games, draws: wins.draw / o.games,
    carrierKill: (reasons['carrier'] ?? 0) / o.games, gauge: (reasons['gauge'] ?? 0) / o.games,
    avgFallen: fallen / o.games, avgSeconds: ticks / o.games / 10, avgStrikes: strikes / o.games,
    botWins: Object.fromEntries(Object.entries(byBot).map(([k, v]) => [k, v / o.games])),
    factions: Object.fromEntries(Object.entries(fac).map(([k, v]) => [k, v.w / v.g])),
  }
  if (!o.quiet) {
    console.log(`sim: ${o.games} games, seed ${o.seed}, ${o.a} vs ${o.b}, decks ${o.decks}${useReal ? ' (real cards)' : ' (fixtures)'}`)
    console.log(`| side A wins | side B wins | draws |\n|---|---|---|\n| ${pct(wins.A)} | ${pct(wins.B)} | ${pct(wins.draw)} |`)
    if (swap) console.log(`by bot: ${Object.entries(byBot).map(([k, v]) => `${k} ${pct(v)}`).join(', ')}`)
    console.log(`end reasons: carrier kill ${pct(reasons['carrier'] ?? 0)}, gauge ${pct(reasons['gauge'] ?? 0)}, draw ${pct(reasons['draw'] ?? 0)}`)
    console.log(`avg Bastions fallen ${(fallen / o.games).toFixed(2)}, avg match length ${(ticks / o.games / 10).toFixed(1)} s, avg Strikes ${(strikes / o.games).toFixed(1)}`)
    if (o.decks !== 'fixture') console.log(`by faction (win rate per deck side): ${Object.entries(fac).map(([k, v]) => `${k} ${(100 * v.w / v.g).toFixed(1)}% (${v.g})`).join(', ')}`)
    console.log(failed ? `INVARIANT FAILURES: ${failed}` : 'invariants: all clean')
  }
  return res
}

function parseTune(s: string): Record<string, number> | undefined {
  if (!s) return undefined
  return Object.fromEntries(s.split(',').map((kv) => { const [k, v] = kv.split('='); return [k!, Number(v)] }))
}

if (import.meta.url === pathToFileURL(process.argv[1]!).href) {
  const t0 = Date.now()
  const res = runSim({ games: Number(arg('games', '200')), seed: Number(arg('seed', '1')), a: arg('a', 'normal') as BotName, b: arg('b', 'normal') as BotName, decks: arg('decks', 'fixture'), env: arg('env', 'cycle') as Env | 'cycle', tuning: parseTune(arg('tune', '')) })
  console.log(`(${((Date.now() - t0) / 1000).toFixed(1)} s)`)
  if (res.failed) process.exit(1)
}
