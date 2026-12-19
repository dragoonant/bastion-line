// ARCH-9: replay and a stable state hash.
import { advance } from './advance'
import { createMatch } from './create'
import type { InputCommand, LoggedCommand, Setup, State } from './types'

export function replay(setup: Setup, log: LoggedCommand[], toTick?: number): State {
  let s = createMatch(setup)
  const byTick = new Map<number, InputCommand[]>()
  for (const c of log) {
    const { tick, ...rest } = c
    const l = byTick.get(tick) ?? []
    l.push(rest as InputCommand)
    byTick.set(tick, l)
  }
  const limit = toTick ?? Infinity
  while (!s.ended && s.tick < limit) s = advance(s, byTick.get(s.tick) ?? []).state
  return s
}

function stable(v: unknown): string {
  if (v === null || v === undefined) return 'null'
  if (typeof v === 'number') return String(Math.round(v * 10000) / 10000)
  if (typeof v === 'string') return JSON.stringify(v)
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']'
  const o = v as Record<string, unknown>
  return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ':' + stable(o[k])).join(',') + '}'
}

export function hashState(s: State): string {
  const str = stable(s)
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')
}
