// Match sound: every cue and line the client can ask for exists in the audio manifest, and the mapping from
// engine events to sounds behaves (Operator lines only for Operators who have them, routine lines not repeated).
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { db, starters, starterIds } from '../../src/client/data'
import { localDriver } from '../../src/client/driver'
import { REVEAL_CUE } from '../../src/client/components/Reward'
import { newAudioMemo, OPERATOR_VOICES, soundsFor, TABLE_CUES, type Sound } from '../../src/client/match/matchAudio'
import { RUNGS } from '../../src/client/progress'
import type { GameEvent, Setup, State } from '../../src/engine'

const ROOT = path.resolve(__dirname, '..', '..')
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'public', 'audio', 'manifest.json'), 'utf8')) as { cues: Record<string, { category: string; also?: string[] }> }
const has = (c: string): boolean => manifest.cues[c] !== undefined
function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) { const p = path.join(dir, f); if (statSync(p).isDirectory()) walk(p, out); else out.push(p) }
  return out
}
const names = (list: Sound[]): string[] => list.flatMap((x) => ('cue' in x ? [x.cue] : 'say' in x ? [x.say] : []))

describe('match audio', () => {
  it('every cue in the mapping tables and every literal cue or line in the client source is in the manifest', () => {
    const used = new Set<string>([...TABLE_CUES, ...Object.values(REVEAL_CUE)])
    for (const file of walk(path.join(ROOT, 'src', 'client')).filter((p) => /\.tsx?$/.test(p) && !p.includes(`${path.sep}audio${path.sep}`))) {
      const text = readFileSync(file, 'utf8')
      for (const m of text.matchAll(/\b(?:play|cue)\((?:[^'"`()\n]*\? *)?'([a-z][\w.]*)'(?: *: *'([a-z][\w.]*)')?/g)) { used.add(m[1]!); if (m[2]) used.add(m[2]) }
      for (const m of text.matchAll(/\bofficer\(([^)\n]*)\)/g)) for (const lit of m[1]!.matchAll(/'([a-z][a-z0-9_]*)'/g)) used.add(`vo.officer.${lit[1]!}`)
      for (const m of text.matchAll(/\bloop\('([a-z][\w.]*)'/g)) used.add(m[1]!)
    }
    for (const v of OPERATOR_VOICES) for (const l of ['launch', 'attack', 'skill']) used.add(`vo.${v.key}.${l}`)
    expect(used.size).toBeGreaterThan(70)
    expect([...used].filter((c) => !has(c)).sort()).toEqual([])
  })
  it('the Operators with lines are exactly the ones the manifest has, and each is a real character', () => {
    const inManifest = new Set(Object.keys(manifest.cues).filter((k) => k.startsWith('vo.') && !/^vo\.(officer|bridge|intercept)\./.test(k)).map((k) => k.split('.')[1]!))
    expect(OPERATOR_VOICES.map((v) => v.key).sort()).toEqual([...inManifest].sort())
    for (const v of OPERATOR_VOICES) expect(Object.values(db.operators).some((o) => o.character === v.character), v.character).toBe(true)
  })
  it('whole matches only ever ask for sounds that exist, and use most of the effect cues', () => {
    const heard = new Set<string>()
    const decks = [starters[starterIds[0]!]!, starters[starterIds[1]!]!, starters[starterIds[2]!]!, RUNGS[RUNGS.length - 1]!.deck, RUNGS[9]!.deck, RUNGS[10]!.deck]
    for (let g = 0; g < 6; g++) {
      const setup: Setup = { seed: 20 + g, env: 'orbit', decks: { A: decks[g]!, B: decks[(g + 1) % decks.length]! }, cards: db }
      const d = localDriver(setup, 'hard', 9 + g)
      d.autopilot = true
      const memo = newAudioMemo()
      d.onTick = (state, events, prev) => { for (const n of names(soundsFor(prev, state, events, memo))) heard.add(n) }
      d.advanceSeconds(400)
      expect(d.ended).toBe(true)
    }
    expect([...heard].filter((c) => !has(c))).toEqual([])
    const effects = Object.keys(manifest.cues).filter((k) => manifest.cues[k]!.category === 'sfx')
    // not every cue can fire in six matches, but the event wiring must reach well over half of the match effects
    expect([...heard].filter((c) => manifest.cues[c]!.category === 'sfx').length).toBeGreaterThan(effects.length * 0.5)
    expect([...heard].some((c) => c.startsWith('vo.officer.'))).toBe(true)
  })
  it('an Operator with lines speaks on launch, others get the launch officer; a routine line is not repeated at once', () => {
    const voiced = Object.values(db.operators).find((o) => o.character === OPERATOR_VOICES[0]!.character)!
    const base = starters[starterIds.find((id) => starters[id]!.sorties.some((s) => db.operators[s.operator]!.faction === voiced.faction))!]!
    const others = base.sorties.filter((s) => db.operators[s.operator]!.character !== voiced.character)
    const deck = { ...base, sorties: [{ rig: base.sorties.find((s) => !others.slice(0, 4).includes(s))?.rig ?? base.sorties[0]!.rig, operator: voiced.id }, ...others.slice(0, 4)] }
    const d = localDriver({ seed: 3, env: 'orbit', decks: { A: deck, B: starters[starterIds[1]!]! }, cards: db }, 'easy', 3)
    const s: State = d.state
    const ev = (slot: number): GameEvent => ({ type: 'launch', tick: s.tick, side: 'A', slot }) as GameEvent
    const memo = newAudioMemo()
    expect(names(soundsFor(s, s, [ev(0)], memo))).toContain(`vo.${OPERATOR_VOICES[0]!.key}.launch`)
    const silent = s.sides.A.sorties.filter((u) => !OPERATOR_VOICES.some((v) => v.character === u.def.character)).map((u) => u.slot)
    if (silent.length >= 2) {
      expect(names(soundsFor(s, s, [ev(silent[0]!)], memo))).toContain('vo.officer.rail_away')
      expect(names(soundsFor(s, s, [ev(silent[1]!)], memo))).not.toContain('vo.officer.rail_away')
    } else {
      // since the final audio pass every Operator has lines, so each of our launches is answered by its own pilot
      for (const u of s.sides.A.sorties.slice(1)) expect(names(soundsFor(s, s, [ev(u.slot)], newAudioMemo())).some((n) => /^vo\.(?!officer\.)[a-z]+\.launch$/.test(n)), u.def.character).toBe(true)
    }
    // the enemy's launch never plays one of our Operators' lines
    expect(names(soundsFor(s, s, [{ ...ev(0), side: 'B' } as GameEvent], memo)).some((n) => n.startsWith('vo.') && !n.startsWith('vo.officer.'))).toBe(false)
  })
})

describe('Joint Strike, Overdrive and lock-on cues', () => {
  const d = localDriver({ seed: 4, env: 'orbit', decks: { A: starters[starterIds[0]!]!, B: starters[starterIds[1]!]! }, cards: db }, 'easy', 4)
  const s: State = d.state
  const e = (o: Record<string, unknown>): GameEvent => ({ tick: s.tick, ...o }) as GameEvent
  it('JOINT-1: a joint Strike adds its own cue to the timing cue; a plain Strike does not', () => {
    expect(names(soundsFor(s, s, [e({ type: 'strike', id: 1, side: 'A', slot: 0, timing: 'good', joint: true, partner: 1 })], newAudioMemo()))).toContain('strike.joint')
    expect(names(soundsFor(s, s, [e({ type: 'strike', id: 1, side: 'A', slot: 0, timing: 'good' })], newAudioMemo()))).not.toContain('strike.joint')
  })
  it('OD-1: Overdrive starting is heard for either side', () => {
    for (const side of ['A', 'B']) expect(names(soundsFor(s, s, [e({ type: 'overdrive', side })], newAudioMemo()))).toContain('overdrive')
  })
  it('LOCK-1: the lock tone sounds for the player\'s own units only, and not twice in a row', () => {
    const memo = newAudioMemo()
    const lock = (side: string, slot: number): GameEvent => e({ type: 'lock', side, slot, target: { kind: 'sortie', side: 'B', slot: 0 } })
    expect(names(soundsFor(s, s, [lock('B', 0)], memo))).not.toContain('lock.on')
    expect(names(soundsFor(s, s, [lock('A', 0), lock('A', 1)], memo)).filter((n) => n === 'lock.on')).toHaveLength(1)
    expect(names(soundsFor(s, s, [lock('A', 2)], memo))).not.toContain('lock.on')
  })
})
