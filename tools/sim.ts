// npm run sim -- --games N [--seed S] [--a normal --b random] [--decks fixture|starters|random|mirror] [--env ground] [--roles] [--tune k=v,k=v]
import { advance, checkInvariants, createMatch, hashState, replay, seedRng, tn, view } from '../src/engine'
import type { Deck, Env, GameEvent, Setup, Side, State } from '../src/engine'
import { guarded } from '../src/engine/core'
import { botCommands, botSeed, deckFaction, fixtureDb, fixtureDecks, loadRealCards, randomDeck, roleDeck } from './lib'
import type { BotName } from './lib'
import { pathToFileURL } from 'node:url'

export interface MatchResult {
  winner: Side | 'draw'; reason: string; ticks: number; clock: number; fallen: number; strikes: number; spent: number; potential: number
  guardedFalls: number; firstFall: number; failures: string[]; state: State; setup: Setup
}

export function playMatch(setup: Setup, botA: BotName, botB: BotName, seed: number, check = true): MatchResult {
  let s = createMatch(setup)
  let ra = botSeed(seed, 'A'), rb = botSeed(seed, 'B')
  const failures: string[] = []
  let strikes = 0, spent = 0, guardedFalls = 0, firstFall = -1
  while (!s.ended) {
    const a = botCommands(botA, view(s, 'A'), 'A', ra); ra = a.rngState
    const b = botCommands(botB, view(s, 'B'), 'B', rb); rb = b.rngState
    const prev = s
    const r = advance(s, [...a.commands.map((c) => ({ ...c, side: 'A' as const })), ...b.commands.map((c) => ({ ...c, side: 'B' as const }))])
    s = r.state
    for (const e of r.events as GameEvent[]) {
      if (e.type === 'strike') strikes++
      if (e.type === 'hold') spent += e.cost as number
      if (e.type === 'bastionFallen') {
        if (firstFall < 0) firstFall = s.clock
        const side = e.side as Side, lane = e.lane as 0 | 1
        if (guarded(prev, side, { kind: 'bastion', side, lane })) guardedFalls++
      }
    }
    if (check) { const f = checkInvariants(prev, s, r.events); if (f.length) { failures.push(`tick ${prev.tick}: ${f.join('; ')}`); break } }
  }
  if (check) {
    if (!s.ended || s.clock > tn(s, 'match.seconds') * tn(s, 'tick.hz')) failures.push(`INV-6 not ended by clock limit (${s.clock})`)
    const rt = JSON.parse(JSON.stringify(s)) as State
    if (hashState(rt) !== hashState(s) || JSON.stringify(rt) !== JSON.stringify(s)) failures.push('INV-5 json round trip')
    const rp = replay(setup, s.log)
    if (hashState(rp) !== hashState(s)) failures.push('INV-5 replay hash differs')
  }
  const fallen = [...s.sides.A.bastions, ...s.sides.B.bastions].filter((b) => b.fallen).length
  const potential = 2 * s.clock / (tn(s, 'strike.segmentSeconds') * tn(s, 'tick.hz'))
  return { winner: s.ended?.winner ?? 'draw', reason: s.ended?.reason ?? 'none', ticks: s.tick, clock: s.clock, fallen, strikes, spent, potential, guardedFalls, firstFall, failures, state: s, setup }
}

function arg(name: string, def: string): string {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : def
}

export interface SimOpts { games: number; seed: number; a: BotName; b: BotName; decks: string; env: Env | 'cycle'; quiet?: boolean; tuning?: Record<string, number>; deckA?: Deck; deckB?: Deck }
const ENVS: Env[] = ['orbit', 'ground', 'storm', 'deep']

export function runSim(o: SimOpts) {
  const real = loadRealCards()
  const useReal = (o.decks === 'starters' || o.decks === 'random' || o.decks === 'mirror') && real
  if ((o.decks === 'starters' || o.decks === 'random' || o.decks === 'mirror') && !real) console.log('warning: real card files missing, falling back to fixtures')
  const db = useReal ? real!.db : fixtureDb
  const swap = o.a !== o.b
  const wins = { A: 0, B: 0, draw: 0 }
  const byBot: Record<string, number> = { [o.a]: 0, [o.b]: 0, draw: 0 }
  const reasons: Record<string, number> = {}
  const fac: Record<string, { w: number; g: number }> = {}
  let fallen = 0, clock = 0, strikes = 0, failed = 0, spent = 0, potential = 0, guardedMatches = 0, ms = 0
  const deckRng = seedRng(o.seed + 7919)
  const starterKeys = real?.starters ? Object.keys(real.starters) : []
  for (let g = 0; g < o.games; g++) {
    const seed = o.seed + g
    let dA: Deck, dB: Deck
    if (o.deckA && o.deckB) { dA = o.deckA; dB = o.deckB }
    else if (o.decks === 'random' && useReal) { dA = randomDeck(db, deckRng); dB = randomDeck(db, deckRng) }
    else if (o.decks === 'mirror' && useReal) { dA = randomDeck(db, deckRng); dB = dA }
    else if (o.decks === 'starters' && useReal && starterKeys.length) { dA = real!.starters![starterKeys[g % starterKeys.length]!]!; dB = real!.starters![starterKeys[Math.floor(g / starterKeys.length) % starterKeys.length]!]! }
    else { dA = fixtureDecks[0]!; dB = fixtureDecks[0]! }
    const env: Env = o.env === 'cycle' ? ENVS[g % 4]! : o.env
    const flip = swap && g % 2 === 1
    const setup: Setup = { seed, env, decks: { A: dA, B: dB }, cards: db, ...(o.tuning ? { tuning: o.tuning } : {}) }
    const t0 = performance.now()
    const r = playMatch(setup, flip ? o.b : o.a, flip ? o.a : o.b, seed)
    ms += performance.now() - t0
    if (r.failures.length) { failed++; console.log(`INVARIANT FAILURE seed ${seed}: ${r.failures.join(' | ')}`) }
    wins[r.winner]++
    const botWin = r.winner === 'draw' ? 'draw' : (r.winner === 'A') !== flip ? o.a : o.b
    byBot[botWin] = (byBot[botWin] ?? 0) + (o.a === o.b && botWin !== 'draw' ? 0 : 1)
    reasons[r.reason] = (reasons[r.reason] ?? 0) + 1
    fallen += r.fallen; clock += r.clock; strikes += r.strikes; spent += r.spent; potential += r.potential; if (r.guardedFalls) guardedMatches++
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
    avgFallen: fallen / o.games, avgSeconds: clock / o.games / 10, avgStrikes: strikes / o.games,
    segmentsSpent: potential ? spent / potential : 0, guardedFall: guardedMatches / o.games, msPerMatch: ms / o.games,
    botWins: Object.fromEntries(Object.entries(byBot).map(([k, v]) => [k, v / o.games])),
    factions: Object.fromEntries(Object.entries(fac).map(([k, v]) => [k, v.w / v.g])),
  }
  if (!o.quiet) {
    console.log(`sim: ${o.games} games, seed ${o.seed}, ${o.a} vs ${o.b}, decks ${o.decks}${useReal ? ' (real cards)' : ' (fixtures)'}`)
    console.log(`| side A wins | side B wins | draws |\n|---|---|---|\n| ${pct(wins.A)} | ${pct(wins.B)} | ${pct(wins.draw)} |`)
    if (swap) console.log(`by bot: ${Object.entries(byBot).map(([k, v]) => `${k} ${pct(v)}`).join(', ')}`)
    console.log(`end reasons: carrier kill ${pct(reasons['carrier'] ?? 0)}, gauge ${pct(reasons['gauge'] ?? 0)}, draw ${pct(reasons['draw'] ?? 0)}`)
    console.log(`avg Bastions fallen ${res.avgFallen.toFixed(2)}, avg match length ${res.avgSeconds.toFixed(1)} s, avg Strikes ${res.avgStrikes.toFixed(1)}`)
    console.log(`Strike segments spent ${(100 * res.segmentsSpent).toFixed(0)}% of those gained; a guarded Bastion fell in ${pct(guardedMatches)} of matches; ${res.msPerMatch.toFixed(0)} ms per match`)
    if (o.decks !== 'fixture' && useReal) console.log(`by faction (win rate per deck side): ${Object.entries(fac).map(([k, v]) => `${k} ${(100 * v.w / v.g).toFixed(1)}% (${v.g})`).join(', ')}`)
    console.log(failed ? `INVARIANT FAILURES: ${failed}` : 'invariants: all clean')
  }
  return res
}

/** Mirrored role-ratio round robin: each doctrine mix against the others, both sides, equal AIs. */
export function runRoles(games: number, seed: number, tuning?: Record<string, number>): { table: string; rates: Record<string, number>; failed: number } {
  const mixes: [number, number, number][] = [[2, 2, 1], [3, 1, 1], [1, 3, 1]]
  const name = (m: number[]): string => `${m[0]}H-${m[1]}B-${m[2]}W`
  const wins: Record<string, number> = {}, played: Record<string, number> = {}
  const rows: string[] = []
  let failed = 0
  for (let i = 0; i < mixes.length; i++) for (let j = i + 1; j < mixes.length; j++) {
    const a = mixes[i]!, b = mixes[j]!
    let aw = 0, bw = 0, dr = 0
    for (const flip of [false, true]) {
      const n = Math.floor(games / 2)
      const r = runSim({ games: n, seed: seed + (flip ? 5000 : 0), a: 'normal', b: 'normal', decks: 'fixture', env: 'cycle', quiet: true, ...(tuning ? { tuning } : {}), deckA: roleDeck(...(flip ? b : a)), deckB: roleDeck(...(flip ? a : b)) })
      failed += r.failed
      const x = Math.round(r.sideA * n), y = Math.round(r.sideB * n)
      if (flip) { bw += x; aw += y } else { aw += x; bw += y }
      dr += n - x - y
    }
    const n = aw + bw + dr
    rows.push(`| ${name(a)} vs ${name(b)} | ${(100 * aw / n).toFixed(1)}% | ${(100 * bw / n).toFixed(1)}% | ${(100 * dr / n).toFixed(1)}% |`)
    for (const [m, w] of [[a, aw], [b, bw]] as [number[], number][]) { wins[name(m)] = (wins[name(m)] ?? 0) + w + (dr / 2); played[name(m)] = (played[name(m)] ?? 0) + n }
  }
  const rates = Object.fromEntries(Object.keys(wins).map((k) => [k, wins[k]! / played[k]!]))
  const table = `| matchup | first mix | second mix | draws |\n|---|---|---|---|\n${rows.join('\n')}\noverall: ${Object.entries(rates).map(([k, v]) => `${k} ${(100 * v).toFixed(1)}%`).join(', ')}`
  return { table, rates, failed }
}

function parseTune(s: string): Record<string, number> | undefined {
  if (!s) return undefined
  return Object.fromEntries(s.split(',').map((kv) => { const [k, v] = kv.split('='); return [k!, Number(v)] }))
}

if (import.meta.url === pathToFileURL(process.argv[1]!).href) {
  const t0 = Date.now()
  const tuning = parseTune(arg('tune', ''))
  let failed = 0
  if (process.argv.includes('--roles')) {
    const r = runRoles(Number(arg('games', '300')), Number(arg('seed', '1')), tuning)
    console.log(r.table); failed = r.failed
  } else {
    const res = runSim({ games: Number(arg('games', '200')), seed: Number(arg('seed', '1')), a: arg('a', 'normal') as BotName, b: arg('b', 'normal') as BotName, decks: arg('decks', 'fixture'), env: arg('env', 'cycle') as Env | 'cycle', ...(tuning ? { tuning } : {}) })
    failed = res.failed
  }
  console.log(`(${((Date.now() - t0) / 1000).toFixed(1)} s)`)
  if (failed) process.exit(1)
}
