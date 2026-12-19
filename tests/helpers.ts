import { advance, aiCommands, createMatch, seedRng, view } from '../src/engine'
import type { GameEvent, InputCommand, Setup, Sortie, State } from '../src/engine'
import { fixtureSetup } from './fixtures/cards'

export const mk = (over: Partial<Setup> = {}): State => createMatch(fixtureSetup(over))
export const A = (c: object): InputCommand => ({ side: 'A', ...c }) as InputCommand
export const B = (c: object): InputCommand => ({ side: 'B', ...c }) as InputCommand

export interface Run { state: State; events: GameEvent[] }
/** Advances `n` calls; `cmds` go into the first call only. Events are collected across all calls. */
export function run(s: State, n = 1, cmds: InputCommand[] = []): Run {
  const events: GameEvent[] = []
  let cur = s
  for (let i = 0; i < n; i++) {
    const r = advance(cur, i === 0 ? cmds : [])
    cur = r.state
    events.push(...r.events)
  }
  return { state: cur, events }
}
export const ev = (events: GameEvent[], type: string): GameEvent[] => events.filter((e) => e.type === type)

/** Puts a Sortie on the field directly (mutates the given state, which tests own). */
export function put(s: State, side: 'A' | 'B', slot: number, p: Partial<Sortie> & { x: number; lane: 0 | 1 }): Sortie {
  const u = s.sides[side].sorties[slot]!
  Object.assign(u, { status: 'field', hp: u.def.maxHp, atkCd: 0, transit: 0, recover: 0, landed: -100000 }, p)
  return u
}
export const sup = (s: State, side: 'A' | 'B', n: number): void => { s.sides[side].supply = n }
export const seg = (s: State, side: 'A' | 'B', n: number): void => { s.sides[side].strike = Math.round(n * 1000) }

/** Plays `n` calls with the AI on both sides. */
export function playAi(s: State, n: number, seed = 1, diff: 'easy' | 'normal' | 'hard' = 'normal'): Run {
  let ra = seedRng(seed * 2 + 1), rb = seedRng(seed * 2 + 2)
  const events: GameEvent[] = []
  let cur = s
  for (let i = 0; i < n && !cur.ended; i++) {
    const a = aiCommands(view(cur, 'A'), 'A', diff, ra); ra = a.rngState
    const b = aiCommands(view(cur, 'B'), 'B', diff, rb); rb = b.rngState
    const r = advance(cur, [...a.commands.map((c) => ({ ...c, side: 'A' as const })), ...b.commands.map((c) => ({ ...c, side: 'B' as const }))])
    cur = r.state
    events.push(...r.events)
  }
  return { state: cur, events }
}

import { evaluateLinks } from '../src/engine'
import { bakeSortie, freshSortie } from '../src/engine/create'
import { fixtureDb } from './fixtures/cards'
/** Replaces the Sortie in `slot` with any Rig/Operator pairing (test-only; bypasses deck rules so tests can mix cards freely). */
export function swap(s: State, side: 'A' | 'B', slot: number, rig: string, operator: string): void {
  const deck = { sorties: [{ rig, operator }], tactics: {} }
  const def = bakeSortie(s, fixtureDb, deck, 0, s.env, evaluateLinks(fixtureDb, deck))
  s.sides[side].sorties[slot] = freshSortie(def, slot)
}
/** A fresh fixture match whose slots hold the given pairings (A, then B). */
export function duelOf(a: [string, string][], b: [string, string][] = a, tuning?: Record<string, number>, seed = 1): State {
  const s = mk({ seed, ...(tuning ? { tuning } : {}) })
  a.forEach(([r, o], i) => swap(s, 'A', i, r, o))
  b.forEach(([r, o], i) => swap(s, 'B', i, r, o))
  return s
}
