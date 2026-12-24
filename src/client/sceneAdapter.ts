// The thin seam between the engine and the 3D scene: engine state -> SceneFrame, engine events -> SceneEvent.
// The scene never imports the engine and the engine never knows about the scene; this file is the only bridge.
import { query, tn } from '../engine'
import { operatorArt } from './art'
import type { CardDb, Effect, GameEvent, Side, Sortie, State, TargetRef } from '../engine'
import type { AbilityKind, Faction, SceneDeployable, SceneEvent, SceneFrame, SceneSortie, SceneStructure, SortieState, Timing } from '../scene/types'

export const sortieId = (side: Side, slot: number): string => `${side}-${slot}`
export const summonId = (side: Side, id: number): string => `${side}-summon-${id}`
export const bastionId = (side: Side, lane: number): string => `${side}-bastion-${lane}`
export const carrierId = (side: Side): string => `${side}-carrier`
export function refId(r: TargetRef): string {
  switch (r.kind) {
    case 'sortie': return sortieId(r.side, r.slot)
    case 'summon': return summonId(r.side, r.id)
    case 'bastion': return bastionId(r.side, r.lane)
    case 'carrier': return carrierId(r.side)
  }
}
const SIDES: Side[] = ['A', 'B']
const pct = (a: number, b: number): number => (b > 0 ? Math.max(0, Math.min(100, (a / b) * 100)) : 0)

function sortieState(s: State, side: Side, u: Sortie): SortieState {
  if (s.hold && s.hold.side === side && s.hold.slot === u.slot) return 'strikeWindup'
  if (u.transit > 0 && u.transitKind === 'reloc') return 'relocating'
  if (u.stun > 0) return 'stunned'
  if (u.lock && u.atkCd > 0) return 'attacking'
  return 'moving'
}

/** The structure a side's guns fire from, for a hit in `lane` whose source is not a Sortie. */
function gunId(s: State, side: Side, lane: number): string {
  const b = s.sides[side].bastions[lane === 1 ? 1 : 0]
  return b.fallen ? carrierId(side) : bastionId(side, lane === 1 ? 1 : 0)
}
function laneOf(s: State, r: TargetRef): number {
  if (r.kind === 'sortie') return s.sides[r.side].sorties[r.slot]?.lane ?? 0
  if (r.kind === 'summon') return s.sides[r.side].summons.find((m) => m.id === r.id)?.lane ?? 0
  if (r.kind === 'bastion') return r.lane
  return 0
}

/** The structure's fire range in field units, for the scene's range rings (the scene reads `range` when it has it). */
function withRange(st: SceneStructure, range: number | undefined): void { if (typeof range === 'number') Object.assign(st, { range }) }

export function toFrame(db: CardDb, s: State): SceneFrame {
  // the engine's own field layout: where each structure stands and how far its guns reach
  const layout = query.fieldLayout(s)
  const sorties: SceneSortie[] = []
  const deployables: SceneDeployable[] = []
  const structures: SceneStructure[] = []
  const g = query.guard(s)
  for (const side of SIDES) {
    const sd = s.sides[side]
    const gauge = query.strikeGauge(s, side)
    for (const u of sd.sorties) {
      if (u.status !== 'field') continue
      const flying = u.transit > 0 && u.transitKind !== 'reloc'
      const o: SceneSortie = {
        id: sortieId(side, u.slot), side,
        lane: flying ? u.dest.lane : u.lane, x: flying ? u.dest.x : u.x,
        hullPct: pct(u.hp, u.def.maxHp), shieldPct: pct(u.barrier, u.def.maxHp),
        gaugePct: pct(gauge.segments, u.def.strike.cost),
        class: u.def.class, doctrine: u.def.doctrine,
        faction: db.rigs[u.def.rigId]?.faction ?? (side === 'A' ? 'concord' : 'dominion'),
        chassis: u.def.chassis, state: sortieState(s, side, u),
      }
      if (u.lock) o.targetId = refId(u.lock)
      if (u.stealth > 0) o.stealth = true
      if (u.markUntil > s.clock) o.marked = true
      if (typeof u.lat === 'number') o.lat = u.lat
      // the Operator flying it, for the retreat card when it goes down (name without the card's epithet)
      if (u.def.opName) o.pilot = u.def.opName.split(',')[0]!.trim()
      const op = db.operators[u.def.opId]
      const art = op ? operatorArt(op) : undefined
      if (art) o.portrait = art
      sorties.push(o)
    }
    for (const m of sd.summons) deployables.push({ id: summonId(side, m.id), owner: sortieId(side, m.owner), side, lane: m.lane, x: m.x, kind: m.unit, hullPct: pct(m.hp, m.maxHp) })
    const warden = (lane: number | null): string | undefined => {
      const w = sd.sorties.find((u) => u.status === 'field' && u.transit === 0 && u.def.doctrine === 'warden' && (lane === null ? sd.bastions[u.lane].fallen : u.lane === lane))
      return w ? sortieId(side, w.slot) : undefined
    }
    for (const lane of [0, 1] as const) {
      const b = sd.bastions[lane]
      const st: SceneStructure = { id: bastionId(side, lane), side, kind: 'bastion', lane, hullPct: pct(b.hp, b.max), fallen: b.fallen }
      withRange(st, layout[side].bastions.find((x) => x.lane === lane)?.range)
      if (g[side].bastions[lane]) { st.guarded = true; const w = warden(lane); if (w) st.guardedBy = w }
      structures.push(st)
    }
    const c: SceneStructure = { id: carrierId(side), side, kind: 'carrier', hullPct: pct(sd.carrier.hp, sd.carrier.max), fallen: sd.carrier.hp <= 0 }
    withRange(c, layout[side].carrier.range)
    if (g[side].carrier) { c.guarded = true; const w = warden(null); if (w) c.guardedBy = w }
    structures.push(c)
  }
  return { time: s.tick / tn(s, 'tick.hz'), env: s.env, sorties, structures, surge: s.surge, overdrive: { A: query.overdrive(s, 'A').secondsLeft, B: query.overdrive(s, 'B').secondsLeft }, fieldLength: tn(s, 'field.length'), deployables, factions: { A: deckFaction(db, s, 'A'), B: deckFaction(db, s, 'B') } }
}

/** The faction whose Carrier and Bastions a side fields: the most common faction among its deck's Rigs (ties go to the first slot's). */
export function deckFaction(db: CardDb, s: State, side: 'A' | 'B'): Faction {
  const count = new Map<Faction, number>()
  let first: Faction | null = null
  for (const u of s.sides[side].sorties) {
    const f = db.rigs[u.def.rigId]?.faction
    if (!f) continue
    if (!first) first = f
    count.set(f, (count.get(f) ?? 0) + 1)
  }
  let best: Faction = first ?? (side === 'A' ? 'concord' : 'dominion')
  for (const [f, n] of count) if (n > (count.get(best) ?? 0)) best = f
  return best
}

const KIND: Partial<Record<Effect['type'], AbilityKind>> = {
  strikeHit: 'beam', blast: 'blast', shell: 'blast', barrage: 'blast', cone: 'cone', line: 'pierce', salvo: 'pierce',
  leap: 'leap', ram: 'dash', push: 'dash', taunt: 'taunt', mark: 'mark', duel: 'mark', stealth: 'stealth', summon: 'deploy',
  heal: 'heal', cleanse: 'heal', barrier: 'shield', structureShield: 'shield', undying: 'shield', poise: 'shield',
  stun: 'stun', weaponBreak: 'stun', slowField: 'stun', strip: 'stun', buff: 'buff',
}
export function abilityKind(effects: readonly Effect[], targeting: string): AbilityKind {
  const first = effects[0]
  if (!first) return 'buff'
  if (first.type === 'damage') return targeting === 'lock' ? 'beam' : 'blast'
  if (first.type === 'buff' && first.kind === 'hex') return 'stun'
  return KIND[first.type] ?? 'buff'
}

type Src = { side?: unknown; slot?: unknown }
const isSide = (v: unknown): v is Side => v === 'A' || v === 'B'
const isRef = (v: unknown): v is TargetRef => typeof v === 'object' && v !== null && typeof (v as { kind?: unknown }).kind === 'string' && isSide((v as { side?: unknown }).side)
const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const timing = (v: unknown): Timing => (v === 'perfect' || v === 'good' ? v : 'miss')

/** Stateful only to remember what each Strike hold was aimed at (the `brace` and `strike` events name the hold by id). */
export class SceneAdapter {
  private holds = new Map<number, { source: string; target: string; partner?: string }>()
  constructor(private db: CardDb) {}
  reset(): void { this.holds.clear() }
  frame(s: State): SceneFrame { return toFrame(this.db, s) }

  private srcId(s: State, src: unknown, target: TargetRef | null): string {
    const o = (src ?? {}) as Src
    const side: Side = isSide(o.side) ? o.side : 'A'
    if (typeof o.slot === 'number' && o.slot >= 0) return sortieId(side, o.slot)
    return gunId(s, side, target ? laneOf(s, target) : 0)
  }

  /** `s` is the state after the tick that produced `events`. */
  events(s: State, events: readonly GameEvent[]): SceneEvent[] {
    const hz = tn(s, 'tick.hz')
    const out: SceneEvent[] = []
    events.forEach((e, i) => {
      const t = e.tick / hz
      const side: Side | null = isSide(e.side) ? e.side : null
      const slot = typeof e.slot === 'number' ? e.slot : -1
      switch (e.type) {
        case 'launch': {
          if (!side) break
          // placed launch: landing point as a share of the lane from the owner's Carrier line, and the flight in seconds
          const placed = typeof e.pos === 'number' && typeof e.delay === 'number'
          out.push({ t, type: 'launch', id: sortieId(side, slot), side, lane: e.lane === 1 ? 1 : 0, ...(placed ? { pos: (e.pos as number) / tn(s, 'field.length'), lat: typeof e.lat === 'number' ? e.lat : 0, eta: (e.delay as number) / tn(s, 'tick.hz') } : {}) })
          break
        }
        case 'hit': {
          if (!isRef(e.target)) break
          out.push({ t, type: 'hit', source: this.srcId(s, e.source, e.target), target: refId(e.target), amount: num(e.amount), crit: e.crit === true, weapon: e.weapon === 'melee' ? 'melee' : 'ranged' })
          break
        }
        case 'structureHit': {
          if (!isRef(e.target)) break
          out.push({ t, type: 'structureHit', source: this.srcId(s, e.source, e.target), target: refId(e.target), amount: num(e.amount), deflected: e.guarded === true })
          break
        }
        case 'downed': {
          if (!side) break
          // the engine names the last attacker: the kill-cam frames the shot from it
          const by = e.by as { side?: unknown; slot?: unknown } | null | undefined
          const ev: Extract<SceneEvent, { type: 'downed' }> = { t, type: 'downed', id: sortieId(side, slot) }
          if (by && isSide(by.side) && typeof by.slot === 'number') ev.by = sortieId(by.side, by.slot)
          out.push(ev)
          break
        }
        case 'summonDowned': if (side) out.push({ t, type: 'downed', id: summonId(side, num(e.id)) }); break
        case 'ability': {
          if (!side) break
          const u = s.sides[side].sorties[slot]
          const ab = u?.def.ability
          const kind = ab ? abilityKind(ab.effects, ab.targeting) : 'buff'
          const ev: Extract<SceneEvent, { type: 'ability' }> = { t, type: 'ability', source: sortieId(side, slot), name: String(e.name ?? ''), kind }
          if (typeof e.point === 'number') ev.point = e.point
          const targets = new Set<string>()
          for (let j = i + 1; j < events.length; j++) {
            const n = events[j]!
            if (n.type === 'ability' || n.type === 'skill' || n.type === 'tactic') break
            if (n.type === 'hit' && isRef(n.target) && (n.source as Src | undefined)?.side === side && (n.source as Src | undefined)?.slot === slot) targets.add(refId(n.target))
            if (n.type === 'status' && isSide(n.side) && typeof n.slot === 'number' && n.by === slot && (n.status === 'taunt' || n.status === 'mark')) targets.add(sortieId(n.side, n.slot))
            if (n.type === 'leap' && n.side === side && n.slot === slot) { const to = n.to as { lane?: unknown; x?: unknown } | undefined; if (to) { ev.to = num(to.x); ev.toLane = to.lane === 1 ? 1 : 0 } }
            if (n.type === 'summon' && n.side === side && n.slot === slot) ev.deploy = n.unit === 'turret' ? 'turret' : 'drone'
          }
          if (targets.size) ev.targets = [...targets]
          const secs = ab?.effects.find((x) => x.type === 'taunt' || x.type === 'mark' || x.type === 'stealth')?.seconds
          if (secs !== undefined) ev.seconds = secs
          out.push(ev)
          break
        }
        case 'skill': if (side) out.push({ t, type: 'skill', source: sortieId(side, slot), name: String(e.name ?? '') }); break
        case 'tactic': {
          if (!side) break
          const ev: Extract<SceneEvent, { type: 'tactic' }> = { t, type: 'tactic', side, name: this.db.tactics[String(e.id)]?.name ?? String(e.id ?? 'Tactic') }
          if (e.lane === 0 || e.lane === 1) ev.lane = e.lane
          if (typeof e.point === 'number') ev.point = e.point
          out.push(ev)
          break
        }
        case 'hold': {
          if (!side) break
          const refs = Array.isArray(e.targets) ? e.targets.filter(isRef) : []
          const lock = isRef(e.target) ? e.target : refs[0]
          const source = sortieId(side, slot)
          const target = lock ? refId(lock) : source
          const partner = typeof e.partner === 'number' && s.sides[side].sorties[e.partner] ? sortieId(side, e.partner) : undefined
          this.holds.set(num(e.id), { source, target, ...(partner ? { partner } : {}) })
          const shape = e.shape
          const u = s.sides[side].sorties[slot]
          const op = u ? this.db.operators[u.def.opId] : undefined
          const portrait = op ? operatorArt(op) : undefined
          out.push({
            t, type: 'strikeStart', source, target, name: String(e.name ?? 'Strike'), targets: refs.map(refId), hold: num(e.ticks, hz * 2) / hz,
            ...(shape === 'single' || shape === 'line' || shape === 'areaTarget' || shape === 'areaSelf' || shape === 'cone' ? { shape } : {}),
            // the staged cut-in: who is striking, their portrait, and which wind-up clip fits the main weapon
            ...(u ? { operator: u.def.opName, kind: u.def.weapons.main.kind === 'melee' || u.def.class === 'brawler' ? 'melee' as const : 'ranged' as const } : {}),
            ...(portrait ? { portrait } : {}),
            ...(partner ? { partner, joint: true } : {}),
          })
          break
        }
        case 'brace': {
          const h = this.holds.get(num(e.id))
          if (h) out.push({ t, type: 'brace', target: h.target, timing: timing(e.timing) })
          break
        }
        case 'strike': {
          if (!side) break
          const h = this.holds.get(num(e.id))
          this.holds.delete(num(e.id))
          const res = Array.isArray(e.targets) ? (e.targets as { target?: unknown }[]) : []
          const first = res.find((r) => isRef(r.target))
          const target = h?.target ?? (first && isRef(first.target) ? refId(first.target) : sortieId(side, slot))
          const b = e.brace
          out.push({ t, type: 'strike', source: sortieId(side, slot), target, timing: timing(e.timing), brace: b === 'perfect' || b === 'good' || b === 'miss' ? b : 'none', amount: num(e.amount), ...(h?.partner ? { partner: h.partner, joint: true } : {}) })
          break
        }
        case 'strikeWasted': this.holds.delete(num(e.id)); break
        case 'bastionFallen': if (side) out.push({ t, type: 'bastionFallen', id: bastionId(side, e.lane === 1 ? 1 : 0) }); break
        case 'carrierExposed': if (side) out.push({ t, type: 'carrierExposed', id: carrierId(side) }); break
        case 'surge': out.push({ t, type: 'surge' }); break
        case 'overdrive': if (side) out.push({ t, type: 'overdrive', side, seconds: num(e.seconds) }); break
        case 'end': out.push({ t, type: 'end', winner: e.winner === 'A' || e.winner === 'B' ? e.winner : 'draw' }); break
      }
    })
    return out
  }
}
