// How to Play: the page quotes the engine's numbers, not its own.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { db, starterIds, starters } from '../../src/client/data'
import { howToFacts, referenceState, times } from '../../src/client/howto'
import { HowToPanel } from '../../src/client/screens/HowTo'
import { createMatch, DEFAULT_TUNING, query } from '../../src/engine'

describe('How to Play', () => {
  it('ROLE-1 GUARD-1 the multipliers on the page are the engine\'s, and follow a tuning change', () => {
    const s = referenceState()
    const f = howToFacts(s)
    expect(f.edge.hunterVsWarden).toBe(query.roleEdge(s, 'hunter', 'warden'))
    expect(f.edge.breacherVsStructure).toBe(query.roleEdge(s, 'breacher', 'structure'))
    expect(f.guard).toBe(query.guard(s).multiplier)
    const tuned = createMatch({ seed: 1, env: 'orbit', decks: { A: starters[starterIds[0]!]!, B: starters[starterIds[0]!]! }, cards: db, tuning: { ...DEFAULT_TUNING, 'role.breacherVsStructure': 3.5, 'warden.guard': 0.5 } })
    const g = howToFacts(tuned)
    expect(g.edge.breacherVsStructure).toBe(3.5); expect(g.guard).toBe(0.5)
    expect(times(1.8)).toBe('×1.8'); expect(times(0.25)).toBe('×0.25'); expect(times(2)).toBe('×2')
  })
  it('the page renders its seven sections with those numbers in the text', () => {
    const h = renderToStaticMarkup(createElement(HowToPanel))
    const f = howToFacts()
    for (const id of ['roles', 'guard', 'bastion', 'supply', 'place', 'strike', 'surge']) expect(h).toContain(`data-testid="how-${id}"`)
    expect(h).toContain(`data-testid="how-hvw">${times(f.edge.hunterVsWarden)}<`)
    expect(h).toContain(`data-testid="how-bvs">${times(f.edge.breacherVsStructure)}<`)
    expect(h).toContain(`data-testid="how-guard-mult">${times(f.guard)}<`)
    expect(h).toContain('A second Warden adds nothing to the guard.')
    expect(h).not.toMatch(/<title>/) // no native tooltips
    expect(h.toLowerCase()).not.toContain('landing shield')
  })
})
