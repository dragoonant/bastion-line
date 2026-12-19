import { describe, expect, it } from 'vitest'
import { db, starters, starterIds } from '../../src/client/data'
import { exportDeck, importDeck, checksum } from '../../src/client/deckcode'

describe('deck codes', () => {
  it('round-trips every starter deck with its name', () => {
    for (const id of starterIds) {
      const code = exportDeck(starters[id]!, `First ${id}`)
      expect(code).toMatch(/^BL1-[A-Za-z0-9_-]+-[a-z0-9]{6}$/)
      const r = importDeck(db, code)
      expect(r.problem).toBeNull()
      expect(r.deck).toEqual(starters[id])
      expect(r.name).toBe(`First ${id}`)
    }
  })
  it('round-trips a partial deck and ignores whitespace', () => {
    const d = { sorties: starters[starterIds[0]!]!.sorties.slice(0, 2), tactics: {} }
    const code = exportDeck(d)
    const r = importDeck(db, `  ${code.slice(0, 10)}\n ${code.slice(10)} `)
    expect(r.deck).toEqual(d)
  })
  it('rejects a damaged code by its checksum', () => {
    const code = exportDeck(starters[starterIds[0]!]!, 'x')
    const i = 8
    const bad = code.slice(0, i) + (code[i] === 'A' ? 'B' : 'A') + code.slice(i + 1)
    expect(importDeck(db, bad).problem).toMatch(/damaged/)
    expect(importDeck(db, bad).deck).toBeNull()
  })
  it('rejects unknown card ids and names them', () => {
    const d = { sorties: [{ rig: 'R9-999', operator: starters[starterIds[0]!]!.sorties[0]!.operator }], tactics: { main: 'T9-123' } }
    const r = importDeck(db, exportDeck(d))
    expect(r.deck).toBeNull()
    expect(r.problem).toContain('R9-999')
    expect(r.problem).toContain('T9-123')
  })
  it('rejects a newer version, an empty string and nonsense', () => {
    const payload = 'eHh4'
    expect(importDeck(db, `BL9-${payload}-${checksum(`9:${payload}`)}`).problem).toMatch(/newer/)
    expect(importDeck(db, '').problem).toBeTruthy()
    expect(importDeck(db, 'hello world').problem).toMatch(/not a Bastion Line deck code/)
  })
})
