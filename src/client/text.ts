// Words for the player: engine rejection reasons, deck problems, launch-officer callouts, small formatters.
import type { CardDb, GameEvent, Side, State } from '../engine'

const WHY: Record<string, string> = {
  'match over': 'The match is over.',
  'match held': 'The field is held for a Strike.',
  'sortie not ready': 'That Sortie is not ready to launch.',
  'no bastion to launch forward of': 'No Bastion stands in that lane, so you cannot launch that far forward.',
  'no launch point': 'There is nowhere to launch on that lane right now.',
  'not enough supply': 'Not enough Supply.',
  'sortie not on field': 'That Sortie is not on the field.',
  'no ability': 'This Rig has no ability.',
  'ability fires on launch': 'This ability fires by itself on launch.',
  'stunned': 'That Sortie is stunned.',
  'ability cooling down': 'The ability is still cooling down.',
  'no lock': 'No target locked yet.',
  'lock out of range': 'The locked target is out of range.',
  'point out of range': 'That point is out of range.',
  'bad point': 'Pick a point on the field.',
  'bad lane': 'Pick a lane.',
  'not enough segments': 'Not enough Strike segments.',
  'strike already pending': 'That Strike is already under way.',
  'no target': 'No target in Strike reach.',
  'nothing to brace': 'Nothing to brace against.',
  'tactic used': 'That Tactic has been used.',
  'no tactic in that slot': 'No Tactic in that slot.',
  'not a warden on the field': 'Only a Warden on the field can relocate.',
  'different lanes': 'A Joint Strike needs both machines in the same lane.',
  'not linked': 'Those two machines share no active link.',
  'too far apart': 'Those two machines are too far apart for a Joint Strike.',
  'same sortie': 'A Joint Strike needs two machines.',
  'bad slot': 'No such Sortie.',
  'recovering': 'That Sortie is still recovering.',
  'already used': 'Overdrive is spent for this match.',
  'not unlocked': 'Overdrive unlocks at Surge.',
}
export const whyNot = (reason: string): string => WHY[reason] ?? reason.charAt(0).toUpperCase() + reason.slice(1) + '.'

/** Engine deck problems with ids swapped for names. */
export function deckProblem(db: CardDb, e: string): string {
  if (e === 'deck shape') return 'The deck is not readable.'
  const charName = (id: string): string | undefined => Object.values(db.operators).find((o) => o.character === id)?.name.split(',')[0]
  const words = e.replace(/^[A-Z]+-\d+:\s*/, '').split(' ').map((w) => db.rigs[w]?.name ?? db.operators[w]?.name ?? db.tactics[w]?.name ?? db.links.tags[w]?.name ?? db.links.counts.find((c) => c.id === w)?.name ?? charName(w) ?? w)
  const s = words.join(' ')
  return s.charAt(0).toUpperCase() + s.slice(1) + '.'
}

export const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)
export const shortName = (opName: string): string => opName.split(',')[0]!.trim()
export function callsign(opName: string): string {
  const q = /["“]([^"”]+)["”]/.exec(opName)
  if (q) return q[1]!
  const parts = shortName(opName).split(' ')
  return parts[parts.length - 1] ?? opName
}

const SHAPE: Record<string, [string, string]> = {
  single: ['Single', 'one target'], line: ['Line', 'everything in a line ahead'], cone: ['Cone', 'a cone ahead'],
  areaTarget: ['Blast', 'a blast at the target'], areaSelf: ['Burst', 'a burst around the machine'],
}
/** A Strike's shape in one word (for a button) and in a phrase (for reading). */
export const strikeShape = (shape: string): { word: string; phrase: string } => { const x = SHAPE[shape]; return x ? { word: x[0], phrase: x[1] } : { word: cap(shape), phrase: shape } }
/** One readable line for a Strike: "Falling Feather: hits one target, power 860, 2 segments". */
export const strikeLine = (k: { name: string; shape: string; power: number; cost: number }): string => `${k.name}: hits ${strikeShape(k.shape).phrase}, power ${k.power}, ${k.cost} segment${k.cost === 1 ? '' : 's'}`

export interface Callout { text: string; side: Side | null; big: boolean }
const isSide = (v: unknown): v is Side => v === 'A' || v === 'B'

/** One short launch-officer line per notable event, from the player's (side A) point of view. */
export function callout(s: State, e: GameEvent): Callout | null {
  const side = isSide(e.side) ? e.side : null
  const mine = side === 'A'
  const u = side && typeof e.slot === 'number' && e.slot >= 0 ? s.sides[side].sorties[e.slot] : undefined
  const rig = u?.def.rigName ?? 'Sortie'
  const lane = typeof e.lane === 'number' ? e.lane + 1 : 0
  const say = (text: string, big = false): Callout => ({ text, side, big })
  switch (e.type) {
    case 'launch': return say(mine ? `Rail ${(e.slot as number) + 1} away: ${rig}` : `Contact lane ${lane}: ${rig}`)
    case 'downed': return say(mine ? `${rig} down. Repair crew moving` : `Splash one: ${rig}`)
    case 'repaired': return mine ? say(`${rig} ready on rail ${(e.slot as number) + 1}`) : null
    case 'ability': return say(`${rig}: ${String(e.name)}`)
    case 'skill': return mine && u ? say(`${callsign(u.def.opName)}: ${String(e.name)}`) : null
    case 'tactic': return say(mine ? `Tactic away: ${nameOfTactic(s, side, e)}` : `Enemy Tactic: ${nameOfTactic(s, side, e)}`, true)
    case 'hold': return e.joint === true ? say(mine ? `Joint Strike: ${String(e.name)}` : `Brace! Joint Strike incoming`, true) : say(mine ? `Strike: ${String(e.name)}` : `Brace! ${String(e.name)} incoming`, true)
    case 'overdrive': return say(mine ? 'Overdrive: every machine at full burn' : 'Enemy Overdrive: their machines surge', true)
    case 'strikeWasted': return say(mine ? 'Strike wasted: half the segments returned' : 'Enemy Strike wasted')
    case 'relocate': return say(`${rig} relocating to lane ${typeof e.to === 'number' ? e.to + 1 : '?'}`)
    case 'bastionFallen': return say(mine ? `Bastion ${lane} lost` : `Enemy Bastion ${lane} breached`, true)
    case 'carrierExposed': return say(mine ? 'Our Carrier is exposed' : 'Enemy Carrier exposed', true)
    case 'surge': return { text: 'Surge: all rails hot', side: null, big: true }
    case 'fieldEvent': return { text: `Field report: lane ${lane} Bastions start damaged`, side: null, big: false }
    case 'supply': return mine && e.reason === 'hotLaunch' ? say(`Hot launch: +${String(e.amount)} Supply`) : null
    default: return null
  }
}
function nameOfTactic(s: State, side: Side | null, e: GameEvent): string {
  const id = String(e.id ?? '')
  const text = s.texts[id]
  if (text) return text.split(' (')[0]!
  return side ? id : 'Tactic'
}
