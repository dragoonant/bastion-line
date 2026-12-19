// Shared helpers for sim and fuzz: card loading, deck building, bots.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { aiCommands, buildCardDb, randomBot, sfc32Next, seedRng } from '../src/engine'
import type { CardDb, Command, Deck, Difficulty, OperatorCard, RigCard, Side, State, TacticCard } from '../src/engine'
import { DECK_ALT, DECK_SIM, fixtureDb } from '../tests/fixtures/cards'

export const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const readJson = (p: string): unknown => JSON.parse(readFileSync(join(root, p), 'utf8'))

export interface RealCards { db: CardDb; starters: Record<string, Deck> | null }
export function loadRealCards(): RealCards | null {
  const f = ['rigs', 'operators', 'tactics'].map((n) => `src/data/cards/${n}.json`)
  if (!f.every((p) => existsSync(join(root, p)))) return null
  const db = buildCardDb(readJson(f[0]!) as RigCard[], readJson(f[1]!) as OperatorCard[], readJson(f[2]!) as TacticCard[])
  const sp = 'src/data/cards/starters.json'
  return { db, starters: existsSync(join(root, sp)) ? (readJson(sp) as Record<string, Deck>) : null }
}

export const fixtureDecks: Deck[] = [DECK_SIM, DECK_ALT]
export { fixtureDb }

function shuffle<T>(a: T[], rng: number[]): T[] {
  const r = a.slice()
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(sfc32Next(rng) * (i + 1)); [r[i], r[j]] = [r[j]!, r[i]!] }
  return r
}

/** A random legal deck from any card database. */
export function randomDeck(db: CardDb, rng: number[]): Deck {
  const rigs = shuffle(Object.keys(db.rigs), rng)
  const ops = shuffle(Object.keys(db.operators), rng)
  const chosenOps: string[] = [], chars = new Set<string>()
  for (const o of ops) { const c = db.operators[o]!.character; if (!chars.has(c)) { chars.add(c); chosenOps.push(o) } if (chosenOps.length === 5) break }
  const tacs = shuffle(Object.keys(db.tactics), rng).slice(0, 1 + Math.floor(sfc32Next(rng) * 2))
  return { sorties: rigs.slice(0, 5).map((r, i) => ({ rig: r, operator: chosenOps[i]! })), tactics: tacs }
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
