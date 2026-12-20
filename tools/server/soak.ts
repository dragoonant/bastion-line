// Soak: N concurrent bot-versus-bot matches against one in-process server at real tick rate (or faster with --tick-ms),
// then a report of tick time, loop lateness and memory, and a replay check of every stored match.
//   npx tsx tools/server/soak.ts [--matches 20] [--seconds 60] [--tick-ms 100]
// `--seconds` ends the run early by conceding (a full match is 240 s of match time plus Strike holds).
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defaultConfig } from '../../server/config'
import { GameServer, verifyRecord } from '../../server/server'
import { Bot } from './bot'

const arg = (k: string, d: number): number => { const i = process.argv.indexOf(k); const n = i >= 0 ? Number(process.argv[i + 1]) : NaN; return Number.isFinite(n) && n > 0 ? n : d }
const matches = Math.floor(arg('--matches', 20))
const seconds = arg('--seconds', 0)
const tickMs = arg('--tick-ms', 0)
const mb = (n: number): string => (n / 1048576).toFixed(1)

async function main(): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'bl-soak-'))
  const cfg = { ...defaultConfig(), port: 0, dataDir: dir, distDir: join(dir, 'no-dist'), log: false, scryptN: 1024, signupMax: 100000, matchmakeMs: 50, ...(tickMs ? { tickMs, maxCatchUp: tickMs < 20 ? 4 : 1, strikeMs: Math.max(40, tickMs * 13), promptGraceMs: Math.max(30, tickMs) } : {}) }
  const server = new GameServer(cfg)
  const port = await server.listen()
  const url = `ws://127.0.0.1:${port}/ws`
  const bots = Array.from({ length: matches * 2 }, (_, i) => new Bot({ url, mode: 'casual', seed: i + 1, starter: ['concord', 'dominion', 'league'][i % 3]! }))
  const mem0 = process.memoryUsage()
  const t0 = Date.now()
  await Promise.all(bots.map((b) => b.signIn()))
  let peakRss = mem0.rss, peakHeap = mem0.heapUsed, peakMatches = 0, sentBytes = 0
  const sampler = setInterval(() => {
    const m = process.memoryUsage()
    peakRss = Math.max(peakRss, m.rss); peakHeap = Math.max(peakHeap, m.heapUsed); peakMatches = Math.max(peakMatches, server.matches.size)
  }, 500)
  for (const b of bots) b.client.on('tick', (m) => { sentBytes += JSON.stringify(m).length })
  const plays = bots.map((b) => b.playOne())
  if (seconds) setTimeout(() => { for (const b of bots) if (b.match && !b.match.end && b.match.side === 'A') b.match.concede() }, seconds * 1000)
  const ends = await Promise.all(plays)
  clearInterval(sampler)
  const wall = (Date.now() - t0) / 1000
  const st = server.stepStats
  const lat = bots.map((b) => b.client.latencyMs).sort((x, y) => x - y)
  const desyncs = bots.reduce((a, b) => a + (b.match?.desyncs ?? 0), 0)
  let bad = 0
  for (const id of server.finishedIds) if (!verifyRecord(server.store, id)?.ok) bad++
  const reasons: Record<string, number> = {}
  for (const e of ends) reasons[e.result.reason] = (reasons[e.result.reason] ?? 0) + 0.5
  const ticksTotal = st.steps
  console.log(`soak: ${matches} concurrent matches, ${bots.length} bots, tick ${cfg.tickMs ?? 100} ms, ${wall.toFixed(1)} s wall`)
  console.log(`  matches finished: ${server.finished} (${Object.entries(reasons).map(([k, v]) => `${k} ${v}`).join(', ')}); peak concurrent ${peakMatches}`)
  console.log(`  engine ticks: ${ticksTotal}; step time mean ${(st.totalMs / Math.max(1, st.steps)).toFixed(3)} ms, max ${st.maxMs.toFixed(2)} ms (advance + two views + two deltas + send)`)
  console.log(`  server loop: worst gap between passes ${server.loopLagMs.toFixed(1)} ms`)
  console.log(`  bot round trip: median ${lat[Math.floor(lat.length / 2)]!.toFixed(1)} ms, worst ${lat[lat.length - 1]!.toFixed(1)} ms`)
  console.log(`  tick messages: ${(sentBytes / Math.max(1, ticksTotal * 2)).toFixed(0)} bytes mean per player per tick`)
  console.log(`  memory: rss ${mb(mem0.rss)} -> peak ${mb(peakRss)} MB; heap ${mb(mem0.heapUsed)} -> peak ${mb(peakHeap)} MB`)
  // Strikes as the bots on side A saw them land (each match counted once): how many had no timing or no brace
  let landed = 0, untimed = 0, unbraced = 0
  for (const b of bots) if (b.match?.side === 'A') for (const e of b.events) if (e.type === 'strike') { landed++; if (e.timed === false) untimed++; if (e.braced === false) unbraced++ }
  console.log(`  Strikes landed: ${landed}; without a timing ${untimed}, without a brace ${unbraced}`)
  console.log(`  view hash mismatches: ${desyncs}; replays that do not reproduce their hash: ${bad} of ${server.finishedIds.length}`)
  for (const b of bots) b.close()
  await server.close()
  rmSync(dir, { recursive: true, force: true })
  if (bad || desyncs || server.finished !== matches) process.exitCode = 1
}
main().catch((e: unknown) => { console.error(e instanceof Error ? e.stack : e); process.exit(1) })
