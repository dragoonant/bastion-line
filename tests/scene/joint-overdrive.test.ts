// JOINT-1 / OVERDRIVE-1 as the scene is told them: partner ids on the hold and the hit, an overdrive event, and the frame's seconds left.
import { describe, expect, it } from 'vitest'
import { db, starters, starterIds } from '../../src/client/data'
import { MatchSim } from '../../src/client/sim'
import { SceneAdapter } from '../../src/client/sceneAdapter'
import { scaleFrame } from '../../src/scene/fieldscale'
import type { GameEvent, Setup } from '../../src/engine'

const setup: Setup = { seed: 3, env: 'orbit', decks: { A: starters[starterIds[0]!]!, B: starters[starterIds[1]!]! }, cards: db }

describe('joint Strike and Overdrive in the scene seam', () => {
  const s = MatchSim.start(setup, 'normal', 3).state
  const ad = new SceneAdapter(db)
  it('JOINT-1 the hold and the strike name the partner machine', () => {
    const hold: GameEvent = { type: 'hold', tick: 5, id: 9, side: 'A', slot: 0, partner: 1, joint: true, name: 'Pair', shape: 'single', ticks: 40, target: { kind: 'carrier', side: 'B' }, targets: [] }
    const strike: GameEvent = { type: 'strike', tick: 45, id: 9, side: 'A', slot: 0, partner: 1, joint: true, timing: 'good', brace: 'none', targets: [], amount: 300 }
    const out = ad.events(s, [hold, strike])
    const st = out.find((e) => e.type === 'strikeStart'), hit = out.find((e) => e.type === 'strike')
    expect(st && st.type === 'strikeStart' && st.partner).toBe('A-1'); expect(st && st.type === 'strikeStart' && st.joint).toBe(true)
    expect(hit && hit.type === 'strike' && hit.partner).toBe('A-1')
  })
  it('a plain Strike carries no partner', () => {
    const out = ad.events(s, [{ type: 'hold', tick: 5, id: 10, side: 'A', slot: 0, name: 'Solo', shape: 'single', ticks: 40, target: { kind: 'carrier', side: 'B' }, targets: [] }])
    const st = out.find((e) => e.type === 'strikeStart')
    expect(st && 'partner' in st).toBe(false)
  })
  it('OVERDRIVE-1 the event and the frame carry the side and the seconds left', () => {
    const out = ad.events(s, [{ type: 'overdrive', tick: 9, side: 'B', until: 999, seconds: 8 }])
    expect(out).toEqual([{ t: 9 / 20, type: 'overdrive', side: 'B', seconds: 8 }].map((e) => ({ ...e, t: expect.any(Number) })))
    const f = ad.frame(s)
    expect(f.overdrive).toEqual({ A: 0, B: 0 })
    expect(scaleFrame({ ...f, overdrive: { A: 5 } }, 100 / 130).overdrive).toEqual({ A: 5 })
  })
})
