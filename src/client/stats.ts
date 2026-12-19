// Match statistics for the result screen, folded from the engine's event log (never recomputed from rules).
import type { GameEvent, Side } from '../engine'

export interface SideStats {
  launches: number; lost: number; downs: number; strikes: number; perfectStrikes: number; braces: number; perfectBraces: number
  abilities: number; tactics: number; structureDamage: number; strikeDamage: number; bastionsLost: number
}
export interface MatchStats { A: SideStats; B: SideStats }

const side0 = (): SideStats => ({ launches: 0, lost: 0, downs: 0, strikes: 0, perfectStrikes: 0, braces: 0, perfectBraces: 0, abilities: 0, tactics: 0, structureDamage: 0, strikeDamage: 0, bastionsLost: 0 })
export const emptyStats = (): MatchStats => ({ A: side0(), B: side0() })
const isSide = (v: unknown): v is Side => v === 'A' || v === 'B'
const foe = (s: Side): Side => (s === 'A' ? 'B' : 'A')
const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

/** Mutates and returns `st`. */
export function foldStats(st: MatchStats, events: readonly GameEvent[]): MatchStats {
  for (const e of events) {
    const side = e.side
    switch (e.type) {
      case 'launch': if (isSide(side)) st[side].launches++; break
      case 'downed': if (isSide(side)) { st[side].lost++; st[foe(side)].downs++ } break
      case 'ability': if (isSide(side)) st[side].abilities++; break
      case 'tactic': if (isSide(side)) st[side].tactics++; break
      case 'brace': if (isSide(side)) { st[side].braces++; if (e.timing === 'perfect') st[side].perfectBraces++ } break
      case 'strike': if (isSide(side)) { st[side].strikes++; st[side].strikeDamage += n(e.amount); if (e.timing === 'perfect') st[side].perfectStrikes++ } break
      case 'bastionFallen': if (isSide(side)) st[side].bastionsLost++; break
      case 'structureHit': {
        const t = e.target as { side?: unknown } | undefined
        if (t && isSide(t.side)) st[foe(t.side)].structureDamage += n(e.amount)
        break
      }
    }
  }
  return st
}
