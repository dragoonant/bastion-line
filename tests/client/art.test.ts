import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { RARITIES } from '../../src/engine'
import type { OperatorCard, RigCard, TacticCard } from '../../src/engine'
import rigsJson from '../../src/data/cards/rigs.json'
import operatorsJson from '../../src/data/cards/operators.json'
import tacticsJson from '../../src/data/cards/tactics.json'
import { chassisArt, operatorArt } from '../../src/client/art'
import { tacticEmblem } from '../../src/client/components/ArtSlot'

const rigs = rigsJson as unknown as RigCard[], ops = operatorsJson as unknown as OperatorCard[], tactics = tacticsJson as unknown as TacticCard[]
const onDisk = (url: string | undefined): boolean => !!url && fs.existsSync(path.join('public', url.replace(/^\//, '')))

describe('card art', () => {
  it('every Rig has a chassis picture on disk and every Operator a portrait', () => {
    for (const r of rigs) expect(onDisk(chassisArt(r.chassis)), `chassis ${r.chassis}`).toBe(true)
    for (const o of ops) expect(onDisk(operatorArt(o)), `operator ${o.character}`).toBe(true)
  })
  it('the alternate portrait is used only for the highest-rarity printing of a character that has one', () => {
    const byChar = new Map<string, OperatorCard[]>()
    for (const o of ops) byChar.set(o.character, [...(byChar.get(o.character) ?? []), o])
    let alts = 0
    for (const [, list] of byChar) {
      const top = list.reduce((a, b) => (RARITIES.indexOf(b.rarity) > RARITIES.indexOf(a.rarity) ? b : a))
      for (const o of list) {
        const alt = /-alt\./.test(operatorArt(o) ?? '')
        if (alt) { alts++; expect(o.id).toBe(top.id) }
      }
    }
    expect(alts).toBeGreaterThan(0)
  })
  it('every Tactic gets a designed emblem, not the fallback', () => {
    for (const t of tactics) expect(tacticEmblem(t), t.name).not.toBe('order')
  })
})
