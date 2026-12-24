// Sound for a match, driven only by the engine: given the state before a tick, the state after it and that
// tick's events, `soundsFor` returns what to play. Pure (no audio calls, no DOM), so it is tested directly;
// the controller plays the result. The player is side A. Mapping tables live in data/audio.json.
import { query, tn } from '../../engine'
import type { GameEvent, Side, State, TargetRef } from '../../engine'
import type { Cue, LoopCue, MusicState, VoiceCue } from '../audio'
import audioJson from '../data/audio.json'

export type Sound = { cue: Cue } | { say: VoiceCue } | { music: MusicState } | { loop: LoopCue; on: boolean } | { duck: boolean }
/** What must be remembered between ticks of one match. */
export interface AudioMemo { strikeCost: Record<number, number>; alarmed: boolean; lastSaid: Record<string, number>; thruster: boolean }
export const newAudioMemo = (): AudioMemo => ({ strikeCost: {}, alarmed: false, lastSaid: {}, thruster: false })

const WEAPON = audioJson.weapon as Record<string, Record<string, string>>
const STATUS = audioJson.status as Record<string, string>
export const OPERATOR_VOICES: readonly { key: string; character: string }[] = audioJson.operatorVoices
/** Every cue name the tables can produce (for the manifest test). */
export const TABLE_CUES: string[] = [...Object.values(WEAPON).flatMap((m) => Object.values(m)), ...Object.values(STATUS), ...audioJson.strikeImpact.map((x) => x.cue)]

const ME: Side = 'A'
const isSide = (v: unknown): v is Side => v === 'A' || v === 'B'
const num = (v: unknown): number | null => (typeof v === 'number' ? v : null)
const ref = (v: unknown): TargetRef | null => (v && typeof v === 'object' && 'kind' in v && isSide((v as { side?: unknown }).side) ? (v as TargetRef) : null)
const srcOf = (v: unknown): { side: Side; slot: number } | null => {
  const o = v as { side?: unknown; slot?: unknown } | null
  return o && isSide(o.side) && typeof o.slot === 'number' && o.slot >= 0 ? { side: o.side, slot: o.slot } : null
}
/** An Operator line for the unit in that slot, when that Operator has recorded lines. */
function operatorLine(s: State, side: Side, slot: number, line: 'launch' | 'attack' | 'skill'): VoiceCue | null {
  const ch = s.sides[side].sorties[slot]?.def.character
  const v = OPERATOR_VOICES.find((x) => x.character === ch)
  return v ? `vo.${v.key}.${line}` : null
}
const weaponCue = (s: State, kind: unknown, source: unknown): Cue | null => {
  const table = typeof kind === 'string' ? WEAPON[kind] : undefined
  if (!table) return null
  const src = srcOf(source)
  const cls = src ? s.sides[src.side].sorties[src.slot]?.def.class : undefined
  return ((cls && table[cls]) ?? table['*'] ?? null) as Cue | null
}

export function soundsFor(prev: State, state: State, events: readonly GameEvent[], memo: AudioMemo): Sound[] {
  const out: Sound[] = []
  const hz = tn(state, 'tick.hz')
  const play = (c: Cue | null | undefined): void => { if (c) out.push({ cue: c }) }
  /** A launch-officer line; routine lines are not repeated within `officerGapTicks`. */
  const officer = (line: string, routine = true): void => {
    const last = memo.lastSaid[line]
    if (routine && last !== undefined && state.tick - last < audioJson.officerGapTicks) return
    memo.lastSaid[line] = state.tick
    out.push({ say: `vo.officer.${line}` })
  }
  const operator = (side: Side, slot: unknown, line: 'launch' | 'attack' | 'skill'): boolean => {
    const v = side === ME && typeof slot === 'number' ? operatorLine(state, side, slot, line) : null
    if (v) out.push({ say: v })
    return v !== null
  }
  let surged = false
  for (const e of events) {
    const side = isSide(e.side) ? e.side : null
    const mine = side === ME
    switch (e.type) {
      case 'launch': play(mine ? 'launch.own' : 'launch.enemy'); if (mine && !operator(ME, e.slot, 'launch')) officer('rail_away'); break
      case 'launchInbound': play('launch.whoosh'); if (side && !mine) officer(e.lane === 1 ? 'inbound_lane2' : 'inbound_lane1'); break
      case 'arrive': play(e.how === 'launch' ? 'launch.land' : 'move.steps'); if (side && !mine && e.how === 'launch') officer('contact'); break
      case 'relocate': play('move.steps'); break
      case 'hit': {
        play(weaponCue(state, e.weapon, e.source))
        if (e.weapon === 'melee') play('weapon.blade.hit')
        play(e.crit === true ? 'hit.crit' : 'hit.light')
        if (e.guard === true) play('weapon.deflect')
        break
      }
      case 'dodge': play(weaponCue(state, e.weapon, e.source)); play('hit.dodge'); break
      case 'guard': play('weapon.deflect'); break
      case 'flinch': play('hit.flinch'); break
      case 'heal': play('status.heal'); break
      case 'status': play(typeof e.status === 'string' ? (STATUS[e.status] as Cue | undefined) : null); break
      case 'summon': play('summon.deploy'); break
      case 'summonDowned': play('barrier.down'); break
      case 'shell': case 'volley': play('weapon.howitzer'); break
      case 'shellLanded': case 'barrage': case 'blast': play('weapon.howitzer.impact'); break
      case 'leap': play('weapon.lance'); break
      case 'downed': play('downed'); if (side) officer(mine ? 'sortie_down' : 'splash'); break
      case 'repaired': if (mine) { play('repair.done'); officer('sortie_ready') } break
      case 'ability': case 'skill': play('ability'); if (e.type === 'ability' && side) operator(side, e.slot, 'skill'); break
      case 'tactic': play('tactic'); if (mine) officer('tactic_away', false); break
      case 'structureHit': {
        const t = ref(e.target)
        play('hit.structure')
        if (t?.kind === 'carrier') { play('carrier.hit'); if (t.side === ME) officer('carrier_hit') } else if (t?.kind === 'bastion') play('bastion.hit')
        break
      }
      // bastion.fallen, carrier.exposed, surge and the result cues carry their launch-officer line in the manifest
      case 'bastionFallen': play('bastion.fallen'); break
      case 'carrierExposed': play('carrier.exposed'); break
      case 'surge': surged = true; play('surge'); out.push({ music: 'surge' }); break
      case 'hold': {
        const id = num(e.id), cost = num(e.cost)
        if (id !== null && cost !== null) memo.strikeCost[id] = cost
        play('strike.windup'); out.push({ duck: true })
        if (side && !mine) { play('brace.prompt'); officer('brace', false) } else if (side && !operator(side, e.slot, 'attack')) officer('strike_away', false)
        break
      }
      case 'strike': {
        const t = e.timing === 'perfect' || e.timing === 'good' ? e.timing : 'miss'
        play(`strike.${t}`)
        if (e.joint === true) play('strike.joint') // JOINT-1: two machines land one Strike
        const cost = memo.strikeCost[num(e.id) ?? -1] ?? 0
        play(audioJson.strikeImpact.find((x) => cost <= x.maxCost)?.cue as Cue | undefined)
        out.push({ duck: false })
        break
      }
      case 'overdrive': play('overdrive'); break
      // a player unit took a new target: one tick of the lock tone, never a stream of them
      case 'lock': {
        const last = memo.lastSaid['lock.on']
        if (mine && (last === undefined || state.tick - last >= audioJson.lockOnGapTicks)) { memo.lastSaid['lock.on'] = state.tick; play('lock.on') }
        break
      }
      case 'strikeWasted': play('strike.miss'); out.push({ duck: false }); break
      case 'end': {
        const w = state.ended?.winner
        if (state.ended?.reason === 'carrier') play('carrier.destroyed')
        play(w === 'draw' ? 'match.draw' : w === ME ? 'match.win' : 'match.loss')
        out.push({ loop: 'move.thruster', on: false }, { music: 'result' })
        memo.thruster = false
        break
      }
      default: break
    }
  }
  // changes read from state: Supply and Strike gauge steps, the Carrier alarm, the clock, units in flight
  const a = state.sides[ME], b = prev.sides[ME]
  if (Math.floor(a.supply) > Math.floor(b.supply)) play(a.supply >= tn(state, 'supply.max') ? 'supply.ready' : 'supply.tick')
  if (Math.floor(a.strike / 1000) > Math.floor(b.strike / 1000)) {
    play('strike.segment')
    const ready = (st: State): boolean => st.sides[ME].sorties.some((u) => u.status === 'field' && query.strikePreview(st, ME, u.slot, 'good').legal)
    if (ready(state) && !ready(prev)) officer('strike_ready')
  }
  if (!memo.alarmed && !state.ended && a.carrier.hp * 100 <= a.carrier.max * audioJson.carrierAlarmPct) { memo.alarmed = true; play('carrier.alarm'); officer('hull_critical', false) }
  const left = (st: State): number => tn(st, 'match.seconds') * hz - st.clock
  if (!surged && !state.ended && left(prev) > 60 * hz && left(state) <= 60 * hz) officer('one_minute', false)
  const flying = !state.ended && a.sorties.some((u) => u.status === 'field' && u.transit > 0)
  if (flying !== memo.thruster) { memo.thruster = flying; out.push({ loop: 'move.thruster', on: flying }) }
  return out
}
