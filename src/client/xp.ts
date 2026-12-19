// Match XP by outcome (spec PROG-1), behind one function. The rules name the tuning keys `xp.win`, `xp.draw` and
// `xp.loss`: when the engine's tuning file carries them they are used; until then the client's own table is.
import tuningJson from '../data/tuning.json'
import progressionJson from './data/progression.json'

const tuning = tuningJson as Record<string, unknown>
const own: Record<string, number> = progressionJson.xp
export function matchXp(outcome: string): number {
  const v = tuning[`xp.${outcome}`]
  return typeof v === 'number' && Number.isFinite(v) ? v : own[outcome] ?? 0
}
