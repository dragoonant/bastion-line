// npm run balance -- [--games N] [--seed S] [--only shape,starters,roles,rarity,faction,fixture] [--tune k=v,...]
// Prints every balance table in one run (normal vs normal AI, sides mirrored). Re-run after any card or tuning change.
import { pathToFileURL } from 'node:url'
import { deckErrors, seedRng, sfc32Next } from '../src/engine'
import type { CardDb, Deck, Doctrine, Env, Faction, Rarity, Setup, Side } from '../src/engine'
import { loadRealCards, fixtureDb, fixtureDecks } from './lib'
import { playMatch } from './sim'

type Gen = (rng: number[]) => Deck
const ENVS: Env[] = ['orbit', 'ground', 'storm', 'deep']
const shuffle = <T>(a: T[], rng: number[]): T[] => { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(sfc32Next(rng) * (i + 1)); [r[i], r[j]] = [r[j]!, r[i]!] } return r }

export interface DeckSpec { faction?: Faction; opAny?: boolean; rig?: Rarity[]; op?: Rarity[]; mix?: [number, number, number]; cost?: [number, number] }
const DOCS: Doctrine[] = ['hunter', 'breacher', 'warden']

/** A random legal deck from the pool a spec describes (rejection sampling; null when the pool cannot make one). */
export function specDeck(db: CardDb, rng: number[], spec: DeckSpec): Deck | null {
  const rigs = Object.values(db.rigs).filter((r) => (!spec.faction || r.faction === spec.faction) && (!spec.rig || spec.rig.includes(r.rarity)))
  const ops = Object.values(db.operators).filter((o) => (!spec.faction || spec.opAny || o.faction === spec.faction) && (!spec.op || spec.op.includes(o.rarity)))
  const tacs = Object.values(db.tactics).filter((t) => !t.requiresLink)
  const main = tacs.filter((t) => t.slot === 'main' && (!spec.rig || spec.rig.includes(t.rarity))), sub = tacs.filter((t) => t.slot === 'sub' && (!spec.rig || spec.rig.includes(t.rarity)))
  for (let tries = 0; tries < 400; tries++) {
    const chosen: string[] = [], chars = new Set<string>()
    const want: Doctrine[] = spec.mix ? DOCS.flatMap((d, i) => Array<Doctrine>(spec.mix![i]!).fill(d)) : []
    const order = shuffle(ops, rng)
    if (spec.mix) { for (const d of want) { const o = order.find((x) => x.doctrine === d && !chars.has(x.character) && !chosen.includes(x.id)); if (o) { chosen.push(o.id); chars.add(o.character) } } } else for (const o of order) { if (!chars.has(o.character)) { chosen.push(o.id); chars.add(o.character) } if (chosen.length === 5) break }
    if (chosen.length < 5) continue
    const rr = shuffle(rigs, rng).slice(0, 5)
    if (rr.length < 5) return null
    const deck: Deck = { sorties: rr.map((r, i) => ({ rig: r.id, operator: chosen[i]! })), tactics: { ...(main.length ? { main: shuffle(main, rng)[0]!.id } : {}), ...(sub.length ? { sub: shuffle(sub, rng)[0]!.id } : {}) } }
    if (spec.cost) { const c = deck.sorties.reduce((n, s) => n + db.rigs[s.rig]!.cost + db.operators[s.operator]!.cost, 0); if (c < spec.cost[0] || c > spec.cost[1]) continue }
    if (deckErrors(db, deck).length === 0) return deck
  }
  return null
}
const gen = (db: CardDb, spec: DeckSpec): Gen => (rng) => { const d = specDeck(db, rng, spec); if (!d) throw new Error(`no deck for ${JSON.stringify(spec)}`); return d }

export interface PairStats { games: number; x: number; y: number; draws: number; carrier: number; gauge: number; length: number; fallen: number; firstFall: number; early: number; strikes: number }
export function runPair(db: CardDb, gx: Gen, gy: Gen, games: number, seed: number, tuning?: Record<string, number>): PairStats {
  const rng = seedRng(seed + 1234)
  const o: PairStats = { games, x: 0, y: 0, draws: 0, carrier: 0, gauge: 0, length: 0, fallen: 0, firstFall: 0, early: 0, strikes: 0 }
  let ff = 0, ffN = 0
  for (let g = 0; g < games; g++) {
    const dx = gx(rng), dy = gy(rng)
    const flip = g % 2 === 1
    const setup: Setup = { seed: seed + g, env: ENVS[g % 4]!, decks: flip ? { A: dy, B: dx } : { A: dx, B: dy }, cards: db, ...(tuning ? { tuning } : {}) }
    const r = playMatch(setup, 'normal', 'normal', seed + g, false)
    if (r.winner === 'draw') o.draws++
    else if ((r.winner === 'A') !== flip) o.x++
    else o.y++
    if (r.reason === 'carrier') o.carrier++
    else if (r.reason === 'gauge') o.gauge++
    o.length += r.clock / 10; o.fallen += r.fallen; o.strikes += r.strikes
    if (r.firstFall >= 0) { ff += r.firstFall / 10; ffN++; if (r.firstFall < 450) o.early++ }
  }
  o.length /= games; o.fallen /= games; o.strikes /= games; o.firstFall = ffN ? ff / ffN : -1
  return o
}
const P = (n: number, d: number): string => (100 * n / d).toFixed(1) + '%'
const rate = (s: PairStats): number => (s.x + s.draws / 2) / s.games

function shapeTable(name: string, s: PairStats): string {
  return `| ${name} | ${s.length.toFixed(0)} s | ${P(s.carrier, s.games)} | ${s.fallen.toFixed(2)} | ${P(s.draws, s.games)} | ${s.firstFall.toFixed(0)} s | ${P(s.early, s.games)} | ${s.strikes.toFixed(1)} |`
}

export function balance(games: number, seed: number, only: Set<string>, tuning?: Record<string, number>): { lines: string[]; flags: string[] } {
  const real = loadRealCards()
  const out: string[] = [], flags: string[] = []
  const db = real?.db ?? fixtureDb
  const want = (k: string): boolean => only.size === 0 || only.has(k)
  const band = (label: string, v: number, lo: number, hi: number): void => { if (v < lo || v > hi) flags.push(`${label} ${(100 * v).toFixed(1)}% outside ${(100 * lo).toFixed(0)}-${(100 * hi).toFixed(0)}%`) }
  const shapeHdr = '| decks | avg length | Carrier kills | Bastions fallen | draws | first Bastion falls | lost before 45 s | Strikes |\n|---|---|---|---|---|---|---|---|'

  if (want('shape')) {
    const rows: string[] = []
    const keys = real?.starters ? Object.keys(real.starters) : []
    if (keys.length) {
      const all: PairStats[] = []
      for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) all.push(runPair(db, () => real!.starters![keys[i]!]!, () => real!.starters![keys[j]!]!, Math.max(2, Math.floor(games / 3)), seed, tuning))
      const m = (f: (s: PairStats) => number): number => all.reduce((a, s) => a + f(s), 0) / all.length
      const agg: PairStats = { games: 1, x: 0, y: 0, draws: m((s) => s.draws / s.games), carrier: m((s) => s.carrier / s.games), gauge: 0, length: m((s) => s.length), fallen: m((s) => s.fallen), firstFall: m((s) => s.firstFall), early: m((s) => s.early / s.games), strikes: m((s) => s.strikes) }
      rows.push(shapeTable('real starters (3 pairings)', agg))
      band('starters length', agg.length / 180, 160 / 180, 195 / 180); band('starters Carrier kills', agg.carrier, 0.3, 0.5); band("starters fallen", agg.fallen, 1.5, 3); band('starters draws', agg.draws, 0, 0.05); if (agg.firstFall < 60 || agg.firstFall > 100) flags.push(`starters first Bastion falls at ${agg.firstFall.toFixed(0)} s (target 60-100)`); if (agg.early > 0.1) flags.push(`starters lose a Bastion before 45 s in ${(100 * agg.early).toFixed(0)}% (target under 10%)`)
    }
    const rnd = runPair(db, gen(db, {}), gen(db, {}), games, seed, tuning)
    rows.push(shapeTable('random legal real decks', rnd))
    band('random length', rnd.length / 180, 160 / 180, 195 / 180); band('random Carrier kills', rnd.carrier / rnd.games, 0.3, 0.5); band("random fallen", rnd.fallen, 1.5, 3); band('random draws', rnd.draws / rnd.games, 0, 0.05); band('random side-fair', rate(rnd), 0.45, 0.55)
    const fx = runPair(fixtureDb, () => fixtureDecks[0]!, () => fixtureDecks[0]!, games, seed, tuning)
    rows.push(shapeTable('fixture decks', fx))
    out.push('### Match shape (normal vs normal; targets: 160-195 s (D27, a 180 s match), Carrier kills 30-50%, fallen 1.5-3, draws < 5%, first Bastion 60-100 s, under 10% before 45 s)', shapeHdr, ...rows, '')
    const ffm = rnd.firstFall
    if (ffm < 60 || ffm > 100) flags.push(`first Bastion falls after ${ffm.toFixed(0)} s (target 60-100)`)
    if (rnd.early / rnd.games > 0.1) flags.push(`random decks lose a Bastion before 45 s in ${P(rnd.early, rnd.games)} (target under 10%)`)
  }

  if (want('starters') && real?.starters) {
    const keys = Object.keys(real.starters)
    out.push('### Starter fairness (row deck win rate vs column deck, mirrored sides; target 45-55%)', `| | ${keys.join(' | ')} |`, `|---|${keys.map(() => '---').join('|')}|`)
    const memo: Record<string, number> = {}
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) { const s = runPair(db, () => real.starters![keys[i]!]!, () => real.starters![keys[j]!]!, games, seed, tuning); memo[`${i}${j}`] = rate(s); band(`starter ${keys[i]} vs ${keys[j]}`, rate(s), 0.45, 0.55) }
    keys.forEach((a, i) => out.push(`| ${a} | ${keys.map((_, j) => (i === j ? '-' : P(i < j ? memo[`${i}${j}`]! : 1 - memo[`${j}${i}`]!, 1))).join(' | ')} |`))
    out.push('')
  }

  if (want('roles')) {
    const mixes: [number, number, number][] = [[2, 2, 1], [3, 1, 1], [1, 3, 1]]
    const rar: Rarity[] = ['line', 'veteran']
    const spec = (m: [number, number, number]): DeckSpec => ({ rig: rar, op: rar, mix: m, cost: [18, 22] })
    out.push('### Role ratios (real line/veteran cards, equal cost 18-22, Hunter-Breacher-Warden; target 42-58%)', '| first mix | second mix | first wins | second wins |', '|---|---|---|---|')
    const tot: Record<string, [number, number]> = {}
    for (let i = 0; i < mixes.length; i++) for (let j = i + 1; j < mixes.length; j++) {
      const a = mixes[i]!, b = mixes[j]!
      let s: PairStats
      try { s = runPair(db, gen(db, spec(a)), gen(db, spec(b)), games, seed, tuning) } catch (e) { out.push(`| ${a.join('-')} | ${b.join('-')} | n/a | ${(e as Error).message} |`); continue }
      out.push(`| ${a.join('-')}-ish | ${b.join('-')}-ish | ${P(s.x + s.draws / 2, s.games)} | ${P(s.y + s.draws / 2, s.games)} |`)
      for (const [m, w] of [[a, rate(s)], [b, 1 - rate(s)]] as [number[], number][]) { const k = m.join('-'); const t = (tot[k] ??= [0, 0]); t[0] += w; t[1]++ }
      band(`roles ${a.join('-')} vs ${b.join('-')}`, rate(s), 0.42, 0.58)
    }
    out.push(`overall: ${Object.entries(tot).map(([k, [w, n]]) => `${k} ${(100 * w / n).toFixed(1)}%`).join(', ')}`, '')
  }

  if (want('rarity')) {
    out.push('### Rarity (rarer deck win rate against an all-line deck; target elite 60-72%)', '| rarer deck | win rate | avg length |', '|---|---|---|')
    const line = gen(db, { rig: ['line'], op: ['line'] })
    const specs: [string, DeckSpec][] = [['all-veteran', { rig: ['veteran'], op: ['veteran'] }], ['all-elite', { rig: ['elite'], op: ['elite'] }], ['all-ace (rigs ace+legend)', { rig: ['ace', 'legend'], op: ['ace', 'legend', 'elite'] }]]
    for (const [name, sp] of specs) {
      try { const s = runPair(db, gen(db, sp), line, games, seed, tuning); out.push(`| ${name} | ${P(s.x + s.draws / 2, s.games)} | ${s.length.toFixed(0)} s |`); if (name === 'all-elite') band('elite vs line', rate(s), 0.6, 0.72); if (name === 'all-veteran') band('veteran vs line', rate(s), 0.5, 0.65) } catch (e) { out.push(`| ${name} | n/a | ${(e as Error).message} |`) }
    }
    out.push('')
  }

  if (want('faction')) {
    out.push('### Faction parity (random legal mono-faction decks, all rarities; target 45-55%)', '| faction | win rate vs the other two |', '|---|---|')
    const fs: Faction[] = ['concord', 'dominion', 'league']
    const tot: Record<string, number> = {}
    for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) {
      const s = runPair(db, gen(db, { faction: fs[i]! }), gen(db, { faction: fs[j]! }), games, seed, tuning)
      tot[fs[i]!] = (tot[fs[i]!] ?? 0) + rate(s); tot[fs[j]!] = (tot[fs[j]!] ?? 0) + 1 - rate(s)
    }
    for (const f of fs) { out.push(`| ${f} | ${(50 * tot[f]!).toFixed(1)}% |`); band(`faction ${f}`, tot[f]! / 2, 0.45, 0.55) }
    out.push('')
  }
  return { lines: out, flags }
}

function arg(name: string, def: string): string { const i = process.argv.indexOf(`--${name}`); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : def }
if (import.meta.url === pathToFileURL(process.argv[1]!).href) {
  const t0 = Date.now()
  const tune = arg('tune', '')
  const tuning = tune ? Object.fromEntries(tune.split(',').map((kv) => { const [k, v] = kv.split('='); return [k!, Number(v)] })) : undefined
  const only = new Set(arg('only', '').split(',').filter(Boolean))
  const r = balance(Number(arg('games', '200')), Number(arg('seed', '1')), only, tuning)
  console.log(r.lines.join('\n'))
  console.log(r.flags.length ? `OUTSIDE TARGET:\n- ${r.flags.join('\n- ')}` : 'all balance targets met')
  console.log(`(${((Date.now() - t0) / 1000).toFixed(0)} s)`)
}
export type { Side }
