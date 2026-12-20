// npm run fuzz -- --steps N [--seed S]: random legal and illegal commands at random ticks; asserts no throw and invariants.
import { pathToFileURL } from 'node:url'
import { advance, checkCommand, checkInvariants, createMatch, hashState, legalCommands, seedRng, sfc32Next } from '../src/engine'
import type { Env, GameEvent, InputCommand, Setup, State } from '../src/engine'
import { loadRealCards, randomDeck, fixtureDb, fixtureDecks } from './lib'

const arg = (name: string, def: string): string => { const i = process.argv.indexOf(`--${name}`); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : def }

function garbage(rng: number[]): InputCommand {
  const r = (): number => sfc32Next(rng)
  const pick = <T>(l: T[]): T => l[Math.floor(r() * l.length)]!
  const types = ['launch', 'ability', 'strike', 'brace', 'tactic', 'relocate', 'strikeTiming', 'recall', '', 'skill']
  const weird: unknown[] = [-1, 0, 1, 2, 4, 5, 99, NaN, Infinity, -Infinity, 1.5, '1', null, undefined, {}, [], true, 100, 101, -0.5]
  const c: Record<string, unknown> = { side: pick(['A', 'B', 'A', 'B', 'C', null, 7]), type: pick(types) }
  for (const k of ['slot', 'lane', 'point', 'depth', 'timing', 'pos', 'lat']) if (r() < 0.7) c[k] = r() < 0.3 ? pick(['miss', 'good', 'perfect', 'slow', 'main', 'sub', 'carrier', 'bastion', 'forward', 'deep']) : r() < 0.3 ? r() * 120 - 10 : pick(weird)
  if (r() < 0.1) return null as never
  return c as unknown as InputCommand
}

export function fuzz(steps: number, seed: number): { steps: number; matches: number; failures: string[] } {
  const failures: string[] = []
  const rng = seedRng(seed)
  const real = loadRealCards()
  const db = real?.db ?? fixtureDb
  const envs: Env[] = ['orbit', 'ground', 'storm', 'deep']
  let done = 0, matches = 0
  while (done < steps && failures.length < 5) {
    const setup: Setup = {
      seed: seed * 1000 + matches, env: envs[matches % 4]!, cards: db,
      decks: real ? { A: randomDeck(db, rng), B: randomDeck(db, rng) } : { A: fixtureDecks[matches % 2]!, B: fixtureDecks[(matches + 1) % 2]! },
    }
    let s: State = createMatch(setup)
    matches++
    const pActive = 0.05 + sfc32Next(rng) * 0.4
    while (!s.ended && done < steps) {
      const cmds: InputCommand[] = []
      for (const side of ['A', 'B'] as const) {
        if (sfc32Next(rng) < pActive) {
          const legal = legalCommands(s, side)
          if (legal.length && sfc32Next(rng) < 0.85) cmds.push({ ...legal[Math.floor(sfc32Next(rng) * legal.length)]!, side } as InputCommand)
        }
      }
      while (sfc32Next(rng) < 0.25) cmds.push(garbage(rng))
      const prev = s
      let evs: GameEvent[] = []
      try {
        const r = advance(s, cmds); s = r.state; evs = r.events
      } catch (e) { failures.push(`match ${matches} tick ${prev.tick}: THROW ${(e as Error).message} cmds ${JSON.stringify(cmds)}`); break }
      const bad = checkInvariants(prev, s, evs)
      if (bad.length) { failures.push(`match ${matches} tick ${prev.tick}: ${bad.join('; ')}`); break }
      if (done % 97 === 0) {
        // a purely illegal tick must not change anything but the event list
        const g0 = garbage(rng)
        // a random command can be legal by chance now that launch positions are continuous: only illegal ones count as junk
        const g1 = g0 && (g0 as { side?: unknown }).side && (g0.side === 'A' || g0.side === 'B') && checkCommand(prev, g0.side, g0) === null ? ({ side: 'A', type: 'nope' } as unknown as InputCommand) : g0
        const junk = [g1, { side: 'A', type: 'launch', slot: 9, lane: 0, depth: 'carrier' } as InputCommand]
        try {
          if (hashState(advance(prev, junk).state) !== hashState(advance(prev, []).state)) failures.push(`match ${matches} tick ${prev.tick}: rejected commands changed state`)
        } catch (e) { failures.push(`THROW on junk: ${(e as Error).message}`) }
        if (JSON.stringify(JSON.parse(JSON.stringify(s))) !== JSON.stringify(s)) failures.push(`match ${matches}: state is not plain JSON`)
      }
      done++
    }
  }
  return { steps: done, matches, failures }
}

if (import.meta.url === pathToFileURL(process.argv[1]!).href) {
  const t0 = Date.now()
  const r = fuzz(Number(arg('steps', '20000')), Number(arg('seed', '1')))
  console.log(`fuzz: ${r.steps} ticks over ${r.matches} matches, ${r.failures.length} failure(s) (${((Date.now() - t0) / 1000).toFixed(1)} s)`)
  for (const f of r.failures) console.log(`FAIL ${f}`)
  if (r.failures.length) process.exit(1)
}
