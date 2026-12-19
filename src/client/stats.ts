// Match statistics for the result screen, folded from the engine's event log (never recomputed from rules).
import type { GameEvent, Side } from '../engine'

export interface SideStats {
  launches: number; lost: number; downs: number; strikes: number; perfectStrikes: number; braces: number; perfectBraces: number
  abilities: number; tactics: number; structureDamage: number; strikeDamage: number; bastionsLost: number
}
/** A key moment of the match, for the after-action timeline. `side` is who did it (or, for a fallen Bastion, who lost it). */
export type Moment =
  | { kind: 'bastion'; tick: number; side: Side; lane: number }
  | { kind: 'exposed'; tick: number; side: Side }
  | { kind: 'strike'; tick: number; side: Side; name: string; timing: string; brace: string; amount: number }
  | { kind: 'surge'; tick: number }
export interface BigHit { tick: number; side: Side; amount: number; weapon: string }
export interface MatchStats { A: SideStats; B: SideStats; moments?: Moment[]; bigHit?: BigHit | null }
const MAX_MOMENTS = 40

const side0 = (): SideStats => ({ launches: 0, lost: 0, downs: 0, strikes: 0, perfectStrikes: 0, braces: 0, perfectBraces: 0, abilities: 0, tactics: 0, structureDamage: 0, strikeDamage: 0, bastionsLost: 0 })
export const emptyStats = (): MatchStats => ({ A: side0(), B: side0(), moments: [], bigHit: null })
const isSide = (v: unknown): v is Side => v === 'A' || v === 'B'
const foe = (s: Side): Side => (s === 'A' ? 'B' : 'A')
const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

/** Mutates and returns `st`. */
export function foldStats(st: MatchStats, events: readonly GameEvent[]): MatchStats {
  const moments = (st.moments ??= [])
  const note = (m: Moment): void => { if (moments.length < MAX_MOMENTS) moments.push(m) }
  for (const e of events) {
    const side = e.side
    switch (e.type) {
      case 'launch': if (isSide(side)) st[side].launches++; break
      case 'downed': if (isSide(side)) { st[side].lost++; st[foe(side)].downs++ } break
      case 'ability': if (isSide(side)) st[side].abilities++; break
      case 'tactic': if (isSide(side)) st[side].tactics++; break
      case 'brace': if (isSide(side)) { st[side].braces++; if (e.timing === 'perfect') st[side].perfectBraces++ } break
      case 'strike': if (isSide(side)) { note({ kind: 'strike', tick: n(e.tick), side, name: typeof e.name === 'string' ? e.name : 'Strike', timing: typeof e.timing === 'string' ? e.timing : '', brace: typeof e.brace === 'string' ? e.brace : 'none', amount: n(e.amount) }); st[side].strikes++; st[side].strikeDamage += n(e.amount); if (e.timing === 'perfect') st[side].perfectStrikes++ } break
      case 'bastionFallen': if (isSide(side)) { st[side].bastionsLost++; note({ kind: 'bastion', tick: n(e.tick), side, lane: n(e.lane) }) } break
      case 'carrierExposed': if (isSide(side)) note({ kind: 'exposed', tick: n(e.tick), side }); break
      case 'surge': note({ kind: 'surge', tick: n(e.tick) }); break
      case 'hit': {
        const src = e.source as { side?: unknown } | undefined
        if (src && isSide(src.side) && n(e.amount) > (st.bigHit?.amount ?? 0)) st.bigHit = { tick: n(e.tick), side: src.side, amount: n(e.amount), weapon: typeof e.weapon === 'string' ? e.weapon : '' }
        break
      }
      case 'structureHit': {
        const t = e.target as { side?: unknown } | undefined
        if (t && isSide(t.side)) st[foe(t.side)].structureDamage += n(e.amount)
        break
      }
    }
  }
  return st
}
