// Every rules number is read through tn(); nothing in the engine hard-codes one.
import tuningJson from '../data/tuning.json'
import type { State, Tuning } from './types'

export const DEFAULT_TUNING: Tuning = tuningJson as Tuning

export function mergeTuning(over?: Partial<Tuning>): Tuning {
  const out: Tuning = { ...DEFAULT_TUNING }
  if (over) for (const k of Object.keys(over)) { const v = over[k]; if (v !== undefined) out[k] = v }
  return out
}

export function tn(s: { tuning: Tuning }, key: string): number {
  const v = s.tuning[key]
  if (v === undefined) throw new Error(`unknown tuning key ${key}`)
  return v
}

export const secToTicks = (s: State, seconds: number): number => Math.round(seconds * tn(s, 'tick.hz'))
