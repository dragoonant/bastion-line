// Signature showcase for the battlefield page: `battlefield.html?sig=<chassis>` (any chassis in the card data) stages one duel on an
// otherwise empty field and plays the whole Strike in a loop: wind-up with its timing ring, the press, the
// signature attack, the hand-back. `&timing=good|miss`, `&brace=good|perfect` and `&kill=1` change the outcome.
import type { SceneRuntime } from '../runtime'
import type { Faction, RigClass, SceneFrame, SceneSortie, StrikeShape } from '../types'
import { frameAt } from './script'

import RIGS from '../../data/cards/rigs.json'
import OPERATORS from '../../data/cards/operators.json'
import { SIGNATURES } from '../signature'

export interface DuelSpec { chassis: string; faction: Faction; cls: RigClass; target: string; targetFaction: Faction; targetCls: RigClass; gap: number; name: string; shape: StrikeShape; operator: string; portrait: string }

interface RigCard { chassis: string; faction: Faction; class: RigClass; weapons: { main: { kind: string } }; strike: { name: string; shape: StrikeShape } }
interface OperatorCard { name: string; character: string; faction: Faction; signature?: string }
const rigs = RIGS as unknown as RigCard[]
const operators = OPERATORS as unknown as OperatorCard[]
/** the showcase pilot for a chassis: the Operator whose signature machine it is, else one of its faction */
const PILOT: Record<string, string> = { kestrel: 'ilya-varen' }
/** who stands on the other end: a brawler of another faction (a big, readable target) */
const FOE: Record<Faction, string> = { concord: 'basalt', dominion: 'gannet', league: 'rampart' }

function duelFor(chassis: string): DuelSpec | null {
  const card = rigs.find((r) => r.chassis === chassis)
  if (!card) return null
  const op = operators.find((o) => o.character === PILOT[chassis]) ?? operators.find((o) => o.signature === chassis) ?? operators.find((o) => o.faction === card.faction)
  const target = SIGNATURES[chassis]?.duel?.target ?? FOE[card.faction]
  const foe = rigs.find((r) => r.chassis === target) ?? card
  return {
    chassis, faction: card.faction, cls: card.class, target, targetFaction: foe.faction, targetCls: foe.class,
    gap: SIGNATURES[chassis]?.duel?.gap ?? (card.weapons.main.kind === 'melee' ? 16 : 24),
    name: card.strike.name, shape: card.strike.shape,
    operator: (op?.name ?? '').split(',')[0]!.trim(), portrait: op ? `${op.character}.png` : '',
  }
}

/** a staged duel for every chassis in the card data (a chassis without a signature shows the standard impact cut) */
export const DUELS: Record<string, DuelSpec> = Object.fromEntries(
  [...new Set(rigs.map((r) => r.chassis))].map((c) => [c, duelFor(c)] as const).filter((e): e is readonly [string, DuelSpec] => !!e[1]),
)

export interface ShowOpts { timing: 'perfect' | 'good' | 'miss'; brace: 'none' | 'good' | 'perfect'; kill: boolean; amount: number; loop: boolean }

/** Drives one staged duel by script time (call `tick` every frame). */
export class Showcase {
  t = 0
  private step = 0
  private frame: SceneFrame
  private last = -1
  done = false
  constructor(private rt: SceneRuntime, readonly spec: DuelSpec, private o: ShowOpts, env: SceneFrame['env']) {
    const base = frameAt(26, env)
    const a: SceneSortie = { id: 'SA', side: 'A', lane: 0, x: 42, hullPct: 100, shieldPct: 0, gaugePct: 100, class: spec.cls, doctrine: 'hunter', faction: spec.faction, chassis: spec.chassis, state: 'attacking', targetId: 'SB' }
    const b: SceneSortie = { id: 'SB', side: 'B', lane: 0, x: 42 + spec.gap, hullPct: 85, shieldPct: 0, gaugePct: 40, class: spec.targetCls, doctrine: 'hunter', faction: spec.targetFaction, chassis: spec.target, state: 'attacking', targetId: 'SA' }
    this.frame = { ...base, sorties: [a, b], deployables: [], factions: { A: spec.faction, B: spec.targetFaction } }
    rt.reset()
    rt.pushFrame(this.frame)
  }
  /** script beats: settle, open the Strike (ring), press, the signature, a breath, then again */
  tick(dt: number): void {
    if (this.done) return
    this.t += dt
    const t = this.t
    // a frame every tenth of a second keeps the two machines where they stand
    const k = Math.floor(t * 10)
    if (k !== this.last) { this.last = k; this.rt.pushFrame({ ...this.frame, time: 26 + t }) }
    if (this.step === 0 && t > 1.0) {
      this.step = 1
      this.rt.play([{ type: 'strikeStart', t: 0, source: 'SA', target: 'SB', name: this.spec.name, shape: this.spec.shape, targets: ['SB'], hold: 2, operator: this.spec.operator, portrait: this.spec.portrait ? `${import.meta.env?.BASE_URL ?? '/'}art/operators/${this.spec.portrait}` : undefined }])
    }
    // the press lands on the mark (the client ring's sweet spot is 78% of its run)
    if (this.step === 1 && t > 1.0 + 1.5) {
      this.step = 2
      if (this.o.brace !== 'none') this.rt.play([{ type: 'brace', t: 0, target: 'SB', timing: this.o.brace }])
      this.rt.play([{ type: 'strike', t: 0, source: 'SA', target: 'SB', timing: this.o.timing, brace: this.o.brace, amount: this.o.amount, kill: this.o.kill }])
      if (this.o.kill) this.rt.play([{ type: 'downed', t: 0, id: 'SB' }])
    }
    if (this.step === 2 && !this.rt.sigInfo()) { this.step = 3; this.t = t; this.endAt = t + 1.6 }
    if (this.step === 3 && t > this.endAt) {
      if (!this.o.loop) { this.done = true; return }
      this.t = 0; this.step = 0; this.last = -1
      this.rt.reset(); this.rt.pushFrame(this.frame)
    }
  }
  private endAt = 0
}
