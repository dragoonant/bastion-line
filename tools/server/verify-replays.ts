// Re-runs every stored match with the engine's replay() and compares the final state hash.
//   npx tsx tools/server/verify-replays.ts [--data server/data]
import { resolve } from 'node:path'
import { verifyRecord } from '../../server/server'
import { JsonStore } from '../../server/store'

const i = process.argv.indexOf('--data')
const store = new JsonStore(resolve(i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : 'server/data'))
let ok = 0, bad = 0
for (const f of store.list('matches')) {
  if (!f.endsWith('.json')) continue
  const id = f.slice(0, -5)
  const v = verifyRecord(store, id)
  if (v?.ok) ok++
  else { bad++; console.log(`${id}: ${v ? `hash ${v.hash}, stored ${v.expected}` : 'unreadable (or its card file is missing)'}`) }
}
console.log(`${ok} match${ok === 1 ? '' : 'es'} reproduce their stored hash; ${bad} do not`)
if (bad) process.exitCode = 1
