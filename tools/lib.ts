// Shared helpers for sim and fuzz: card loading, deck building, bots.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { aiCommands, buildCardDb, deckErrors, randomBot, sfc32Next, seedRng } from '../src/engine'
import type { CardDb, Command, Deck, Difficulty, LinksData, OperatorCard, RigCard, Side, State, TacticCard } from '../src/engine'
import { DECK_ALT, DECK_SIM, fixtureDb as rawFixtureDb, fixtureSetup } from '../tests/fixtures/cards'
import type { Setup } from '../src/engine'

export const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const readJson = (p: string): unknown => JSON.parse(readFileSync(join(root, p), 'utf8'))

export interface RealCards { db: CardDb; starters: Record<string, Deck> | null }
export function loadRealCards(): RealCards | null {
  const f = ['rigs', 'operators', 'tactics'].map((n) => `src/data/cards/${n}.json`)
  if (!f.every((p) => existsSync(join(root, p)))) return null
  const db = buildCardDb(readJson(f[0]!) as RigCard[], readJson(f[1]!) as OperatorCard[], readJson(f[2]!) as TacticCard[], existsSync(join(root, 'src/data/links.json')) ? (readJson('src/data/links.json') as LinksData) : undefined)
  const sp = 'src/data/cards/starters.json'
  return { db, starters: existsSync(join(root, sp)) ? (readJson(sp) as Record<string, Deck>) : null }
}

export const fixtureDecks: Deck[] = [DECK_SIM, DECK_ALT]

/** A mirrored-role deck: h Hunters, b Breachers, w Wardens (h+b+w = 5) from fixture cards. */
export function roleDeck(h: number, b: number, w: number): Deck {
  const hunters = ['FO1', 'FO2', 'FO3', 'FO10', 'FO11'], breachers = ['FO4', 'FO5', 'FO6', 'FO12'], wardens = ['FO7', 'FO8', 'FO9', 'FO15']
  const ops = [...hunters.slice(0, h), ...breachers.slice(0, b), ...wardens.slice(0, w)]
  const rigs = ['FR1', 'FR4', 'FR7', 'FR3', 'FR6']
  return { sorties: ops.map((o, i) => ({ rig: rigs[i]!, operator: o })), tactics: { main: 'FT1', sub: 'FT2' } }
}
/** Attack scale that puts the fixture decks on the real line/veteran card scale (balance pass: fixture and real match shapes agree). */
export const FIXTURE_SIM_SCALE = 1.6
/** The fixture cards with melee, ranged and Strike power scaled by `k`; tests of single rules use the raw fixtures, sims and AI gates use this. */
export function scaleCards(db: CardDb, k: number): CardDb {
  const d = JSON.parse(JSON.stringify(db)) as CardDb
  for (const r of Object.values(d.rigs)) { r.melee = Math.round(r.melee * k); r.ranged = Math.round(r.ranged * k); r.strike.power = Math.round(r.strike.power * k) }
  for (const o of Object.values(d.operators)) { o.melee = Math.round(o.melee * k); o.ranged = Math.round(o.ranged * k) }
  return d
}
export const fixtureDb: CardDb = scaleCards(rawFixtureDb, FIXTURE_SIM_SCALE)
/** A fixture match setup on the sim scale. */
export const simSetup = (over: Partial<Setup> = {}): Setup => ({ ...fixtureSetup(), cards: fixtureDb, tuning: {}, ...over })

function shuffle<T>(a: T[], rng: number[]): T[] {
  const r = a.slice()
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(sfc32Next(rng) * (i + 1)); [r[i], r[j]] = [r[j]!, r[i]!] }
  return r
}

/** A random legal deck from any card database (retries until deckErrors is empty). */
export function randomDeck(db: CardDb, rng: number[]): Deck {
  for (let tries = 0; tries < 50; tries++) {
    const rigs = shuffle(Object.keys(db.rigs), rng)
    const ops = shuffle(Object.keys(db.operators), rng)
    const chosenOps: string[] = [], chars = new Set<string>()
    for (const o of ops) { const c = db.operators[o]!.character; if (!chars.has(c)) { chars.add(c); chosenOps.push(o) } if (chosenOps.length === 5) break }
    const tacs = shuffle(Object.keys(db.tactics), rng)
    const main = tacs.find((t) => db.tactics[t]!.slot === 'main'), sub = tacs.find((t) => db.tactics[t]!.slot === 'sub')
    const deck: Deck = { sorties: rigs.slice(0, 5).map((r, i) => ({ rig: r, operator: chosenOps[i]! })), tactics: { ...(main && sfc32Next(rng) < 0.9 ? { main } : {}), ...(sub && sfc32Next(rng) < 0.9 ? { sub } : {}) } }
    if (deckErrors(db, deck).length === 0) return deck
  }
  throw new Error('could not build a legal random deck')
}

export function deckFaction(db: CardDb, d: Deck): string {
  const n: Record<string, number> = {}
  for (const s of d.sorties) { const f = db.rigs[s.rig]!.faction; n[f] = (n[f] ?? 0) + 1 }
  return Object.entries(n).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]![0]
}

export type BotName = Difficulty | 'random'
export function botCommands(bot: BotName, view: State, side: Side, rng: number[]): { commands: Command[]; rngState: number[] } {
  return bot === 'random' ? randomBot(view, side, rng) : aiCommands(view, side, bot, rng)
}
export const botSeed = (seed: number, side: Side): number[] => seedRng(seed * 2 + (side === 'A' ? 1 : 2))
