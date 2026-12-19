// Ranked rating: Elo with a faster K for the first games, a visible tier of five steps, and the spec's PROG-4 softeners
// (no loss in the lowest tiers, a small streak bonus). Pure functions.
import type { RankInfo } from '../src/net/protocol'
import type { Config } from './config'

export interface Ranked { rating: number; games: number; wins: number; losses: number; draws: number; streak: number }
export const freshRanked = (cfg: Config): Ranked => ({ rating: cfg.ratingStart, games: 0, wins: 0, losses: 0, draws: 0, streak: 0 })

/** Six tiers of five steps, then a top tier (spec PROG-4). A tier spans TIER_SPAN rating points from TIER_FLOOR up. */
export const TIER_NAMES = ['Deckhand', 'Picket', 'Vanguard', 'Bulwark', 'Citadel', 'Paragon'] as const
export const TOP_TIER = 'Line Sovereign'
export const UNPLACED = 'Unplaced'
export const STEPS = 5
const TIER_SPAN = 200
const tierFloor = (cfg: Config): number => cfg.ratingStart - TIER_SPAN

export function tierIndex(cfg: Config, rating: number): number {
  return Math.max(0, Math.min(TIER_NAMES.length, Math.floor((rating - tierFloor(cfg)) / TIER_SPAN)))
}
/** The visible rank. Before the first ranked match (placement) it reads Unplaced. Step 1 is the lowest of a tier. */
export function tierOf(cfg: Config, r: Ranked): { tier: string; step: number } {
  if (r.games < 1) return { tier: UNPLACED, step: 0 }
  const i = tierIndex(cfg, r.rating)
  if (i >= TIER_NAMES.length) return { tier: TOP_TIER, step: 0 }
  const into = Math.max(0, r.rating - tierFloor(cfg) - i * TIER_SPAN)
  return { tier: TIER_NAMES[i]!, step: Math.min(STEPS, 1 + Math.floor(into / (TIER_SPAN / STEPS))) }
}
export const rankInfo = (cfg: Config, r: Ranked): RankInfo => ({ ...r, placed: r.games >= 1, ...tierOf(cfg, r) })

const expected = (a: number, b: number): number => 1 / (1 + Math.pow(10, (b - a) / 400))

/** Applies one ranked result. `score` is A's: 1 win, 0.5 draw, 0 loss. Returns new records; the inputs are not changed. */
export function applyResult(cfg: Config, a: Ranked, b: Ranked, score: 0 | 0.5 | 1): { a: Ranked; b: Ranked } {
  const one = (me: Ranked, foe: Ranked, s: number): Ranked => {
    const k = me.games < cfg.ratingEarlyGames ? cfg.ratingKEarly : cfg.ratingK
    let d = Math.round(k * (s - expected(me.rating, foe.rating)))
    if (d < 0 && tierIndex(cfg, me.rating) < cfg.protectTiers) d = 0
    const streak = s === 1 ? me.streak + 1 : 0
    if (s === 1 && streak >= cfg.streakFrom) d += cfg.streakBonus
    return { rating: Math.max(0, me.rating + d), games: me.games + 1, wins: me.wins + (s === 1 ? 1 : 0), losses: me.losses + (s === 0 ? 1 : 0), draws: me.draws + (s === 0.5 ? 1 : 0), streak }
  }
  return { a: one(a, b, score), b: one(b, a, 1 - score) }
}
