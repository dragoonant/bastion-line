// Re-runs stored matches and lists every Strike hold: who struck, when the attacker's timing and the defender's
// brace reached the engine (ticks after the hold opened), and how it resolved. For reading a playtest.
//   npx tsx tools/server/strike-report.ts [--data server/data]
import { resolve } from 'node:path'
import { advance, createMatch } from '../../src/engine'
import type { InputCommand } from '../../src/engine'
import { loadRecord } from '../../server/server'
import { JsonStore } from '../../server/store'

const i = process.argv.indexOf('--data')
const store = new JsonStore(resolve(i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : 'server/data'))
for (const f of store.list('matches')) {
  if (!f.endsWith('.json')) continue
  const r = loadRecord(store, f.slice(0, -5))
  if (!r) continue
  const byTick = new Map<number, InputCommand[]>()
  for (const c of r.record.log) { const { tick, ...rest } = c; byTick.set(tick, [...(byTick.get(tick) ?? []), rest as InputCommand]) }
  let s = createMatch(r.setup)
  const open = new Map<number, { at: number; side: string; t: number | null; b: number | null }>()
  let holds = 0, noTiming = 0, noBrace = 0, wasted = 0
  console.log(`${r.record.id} (${r.record.mode}, ${r.record.players.A.name} vs ${r.record.players.B.name})`)
  while (!s.ended && s.tick < r.record.finalTick) {
    const res = advance(s, byTick.get(s.tick) ?? [])
    for (const e of res.events) {
      const id = typeof e.id === 'number' ? e.id : -1
      if (e.type === 'hold') { holds++; open.set(id, { at: s.tick, side: String(e.side), t: null, b: null }) }
      else if (e.type === 'strikeTiming') { const h = open.get(id); if (h) h.t = s.tick - h.at }
      else if (e.type === 'brace') { const h = open.get(id); if (h) h.b = s.tick - h.at }
      else if (e.type === 'strikeWasted') { wasted++; console.log(`  tick ${s.tick}: side ${String(e.side)} Strike wasted (no target when its turn came)`) }
      else if (e.type === 'strike') {
        const h = open.get(id)
        if (!h) continue
        if (e.timed === false) noTiming++
        if (e.braced === false) noBrace++
        console.log(`  tick ${h.at}: side ${h.side} hold ${id}, timing ${h.t === null ? 'none' : `+${h.t} ticks`} (${String(e.timing)}), brace ${h.b === null ? 'none' : `+${h.b} ticks`} (${String(e.brace)}), landed +${s.tick - h.at}`)
      }
    }
    s = res.state
  }
  console.log(`  ${r.record.log.filter((c) => c.type === 'strike').length} strike commands: ${holds} holds, ${wasted} wasted, ${noTiming} without a timing, ${noBrace} without a brace`)
}
