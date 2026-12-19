// CARD-5..8: stat budgets by rarity. Pure; the table comes from src/data/budget.json (docs/spec/20-card-data.md).
import type { OperatorCard, Rarity, RigCard } from './cards'

export interface Budget {
  tolerance: number
  scoreWeights: { hp: number; melee: number; ranged: number; speed: number }
  rig: { base: number; perCost: number }
  operator: { base: number; perCost: number }
  rarityMult: { rig: Record<Rarity, number>; operator: Record<Rarity, number> }
  design?: { rig: Record<Rarity, number>; operator: Record<Rarity, number> }
}

export const DEFAULT_BUDGET: Budget = {
  tolerance: 0.08,
  scoreWeights: { hp: 0.1, melee: 1, ranged: 1, speed: 0.5 },
  rig: { base: 80, perCost: 50 },
  operator: { base: 50, perCost: 62.5 },
  rarityMult: {
    rig: { line: 1, veteran: 1.08, elite: 1.16, ace: 1.26, legend: 1.38 },
    operator: { line: 1, veteran: 1.08, elite: 1.16, ace: 1.26, legend: 1.38 },
  },
}

type Stats = { hp: number; melee: number; ranged: number; speed: number }
export const statScore = (c: Stats, b: Budget = DEFAULT_BUDGET): number =>
  c.hp * b.scoreWeights.hp + c.melee * b.scoreWeights.melee + c.ranged * b.scoreWeights.ranged + c.speed * b.scoreWeights.speed

export const targetScore = (kind: 'rig' | 'operator', cost: number, rarity: Rarity, b: Budget = DEFAULT_BUDGET): number =>
  (b[kind].base + b[kind].perCost * cost) * b.rarityMult[kind][rarity]

/** Fractional deviation of a card's score from its target (0.03 = 3% over). */
export function budgetDeviation(c: RigCard | OperatorCard, kind: 'rig' | 'operator', b: Budget = DEFAULT_BUDGET): number {
  const t = targetScore(kind, c.cost, c.rarity, b)
  return (statScore(c, b) - t) / t
}
