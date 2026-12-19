import { advance, createMatch } from '../src/engine'
import type { GameEvent, InputCommand, Setup, Sortie, State } from '../src/engine'
import { fixtureSetup } from './fixtures/cards'

export const mk = (over: Partial<Setup> = {}): State => createMatch(fixtureSetup(over))
export const A = (c: object): InputCommand => ({ side: 'A', ...c }) as InputCommand
export const B = (c: object): InputCommand => ({ side: 'B', ...c }) as InputCommand

export interface Run { state: State; events: GameEvent[] }
/** Advances `n` ticks; `cmds` go into the first tick only. Events are collected across all ticks. */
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
  Object.assign(u, { status: 'field', hp: u.def.maxHp, atkCd: 0, gauge: 0, abCd: 0 }, p)
  return u
}
/** Launches every Sortie of a side far from the action so only the placed ones matter. */
export const parked = (s: State): void => { for (const side of ['A', 'B'] as const) for (const u of s.sides[side].sorties) { u.status = 'ready' } }
export const sup = (s: State, side: 'A' | 'B', n: number): void => { s.sides[side].supply = n }

import { aiCommands, seedRng, view } from '../src/engine'
/** Plays `n` ticks with the normal AI on both sides. */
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
