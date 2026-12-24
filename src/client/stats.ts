// Match statistics for the result screen, folded from the engine's event log (never recomputed from rules).
import type { GameEvent, Side } from '../engine'

export interface SideStats {
  launches: number; lost: number; downs: number; strikes: number; perfectStrikes: number; braces: number; perfectBraces: number
  abilities: number; tactics: number; structureDamage: number; strikeDamage: number; bastionsLost: number
  /** damage this side dealt to enemy Sorties (the amounts of the engine's `hit` events) */
  unitDamage?: number
  /** Supply this side paid for launches (the `cost` of its `launch` events) */
  launchSupply?: number
  goodStrikes?: number; missedStrikes?: number
  /** Joint Strikes fired (JOINT-1: `strike` events with `joint`) and Overdrives called (OVERDRIVE-1) */
  jointStrikes?: number; overdrives?: number
  /** per Sortie slot: what that machine did, for the MVP line */
  machines?: Record<string, MachineStats>
}
export interface MachineStats { unitDamage: number; structureDamage: number; downs: number; launches: number; lost: number }
/** A key moment of the match, for the after-action timeline. `side` is who did it (or, for a fallen Bastion, who lost it). */
export type Moment =
  | { kind: 'bastion'; tick: number; side: Side; lane: number }
  | { kind: 'exposed'; tick: number; side: Side }
  | { kind: 'strike'; tick: number; side: Side; name: string; timing: string; brace: string; amount: number }
  | { kind: 'surge'; tick: number }
export interface BigHit { tick: number; side: Side; amount: number; weapon: string }
export interface MatchStats { A: SideStats; B: SideStats; moments?: Moment[]; bigHit?: BigHit | null }
const MAX_MOMENTS = 40

const side0 = (): SideStats => ({ launches: 0, lost: 0, downs: 0, strikes: 0, perfectStrikes: 0, braces: 0, perfectBraces: 0, abilities: 0, tactics: 0, structureDamage: 0, strikeDamage: 0, bastionsLost: 0, unitDamage: 0, launchSupply: 0, goodStrikes: 0, missedStrikes: 0, jointStrikes: 0, overdrives: 0, machines: {} })
export const emptyStats = (): MatchStats => ({ A: side0(), B: side0(), moments: [], bigHit: null })
const isSide = (v: unknown): v is Side => v === 'A' || v === 'B'
const foe = (s: Side): Side => (s === 'A' ? 'B' : 'A')
const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
/** The `{ side, slot }` of an event's `source`, `by` or `target` when it names a Sortie. */
function sortieRef(v: unknown): { side: Side; slot: number } | null {
  const r = v as { side?: unknown; slot?: unknown; kind?: unknown } | null | undefined
  if (!r || !isSide(r.side) || typeof r.slot !== 'number' || r.slot < 0) return null
  if (r.kind !== undefined && r.kind !== 'sortie') return null
  return { side: r.side, slot: r.slot }
}
function machine(st: MatchStats, side: Side, slot: number): MachineStats {
  const all = (st[side].machines ??= {})
  return (all[String(slot)] ??= { unitDamage: 0, structureDamage: 0, downs: 0, launches: 0, lost: 0 })
}

/** Mutates and returns `st`. */
export function foldStats(st: MatchStats, events: readonly GameEvent[]): MatchStats {
  const moments = (st.moments ??= [])
  const note = (m: Moment): void => { if (moments.length < MAX_MOMENTS) moments.push(m) }
  for (const e of events) {
    const side = e.side
    switch (e.type) {
      case 'launch': if (isSide(side)) { st[side].launches++; st[side].launchSupply = (st[side].launchSupply ?? 0) + n(e.cost); if (typeof e.slot === 'number') machine(st, side, e.slot).launches++ } break
      case 'downed': if (isSide(side)) {
        st[side].lost++; st[foe(side)].downs++
        if (typeof e.slot === 'number') machine(st, side, e.slot).lost++
        const by = sortieRef(e.by)
        if (by && by.side !== side) machine(st, by.side, by.slot).downs++
      } break
      case 'ability': if (isSide(side)) st[side].abilities++; break
      case 'tactic': if (isSide(side)) st[side].tactics++; break
      case 'overdrive': if (isSide(side)) st[side].overdrives = (st[side].overdrives ?? 0) + 1; break
      case 'brace': if (isSide(side)) { st[side].braces++; if (e.timing === 'perfect') st[side].perfectBraces++ } break
      case 'strike': if (isSide(side)) { note({ kind: 'strike', tick: n(e.tick), side, name: typeof e.name === 'string' ? e.name : 'Strike', timing: typeof e.timing === 'string' ? e.timing : '', brace: typeof e.brace === 'string' ? e.brace : 'none', amount: n(e.amount) }); st[side].strikes++; if (e.joint === true) st[side].jointStrikes = (st[side].jointStrikes ?? 0) + 1; st[side].strikeDamage += n(e.amount); if (e.timing === 'perfect') st[side].perfectStrikes++; else if (e.timing === 'good') st[side].goodStrikes = (st[side].goodStrikes ?? 0) + 1; else st[side].missedStrikes = (st[side].missedStrikes ?? 0) + 1 } break
      case 'bastionFallen': if (isSide(side)) { st[side].bastionsLost++; note({ kind: 'bastion', tick: n(e.tick), side, lane: n(e.lane) }) } break
      case 'carrierExposed': if (isSide(side)) note({ kind: 'exposed', tick: n(e.tick), side }); break
      case 'surge': note({ kind: 'surge', tick: n(e.tick) }); break
      case 'hit': {
        const src = e.source as { side?: unknown } | undefined
        const by = e.sourceKind === 'structure' ? null : sortieRef(e.source)
        if (src && isSide(src.side)) st[src.side].unitDamage = (st[src.side].unitDamage ?? 0) + n(e.amount)
        if (by) machine(st, by.side, by.slot).unitDamage += n(e.amount)
        if (src && isSide(src.side) && n(e.amount) > (st.bigHit?.amount ?? 0)) st.bigHit = { tick: n(e.tick), side: src.side, amount: n(e.amount), weapon: typeof e.weapon === 'string' ? e.weapon : '' }
        break
      }
      case 'structureHit': {
        const t = e.target as { side?: unknown } | undefined
        if (t && isSide(t.side)) st[foe(t.side)].structureDamage += n(e.amount)
        const by = sortieRef(e.source)
        if (by && t && isSide(t.side) && by.side !== t.side) machine(st, by.side, by.slot).structureDamage += n(e.amount)
        break
      }
    }
  }
  return st
}

/** The machine that did the most for its side: most damage dealt (to Sorties and structures together), ties to the lower slot. */
export function mvp(st: MatchStats, side: Side): { slot: number; stats: MachineStats } | null {
  let best: { slot: number; stats: MachineStats } | null = null
  for (const [k, m] of Object.entries(st[side].machines ?? {})) {
    const slot = Number(k), total = m.unitDamage + m.structureDamage
    if (total <= 0) continue
    const bt = best ? best.stats.unitDamage + best.stats.structureDamage : -1
    if (total > bt || (total === bt && best && slot < best.slot)) best = { slot, stats: m }
  }
  return best
}
