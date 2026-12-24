// Server settings. Everything here is the server's own (network, accounts, matchmaking, the timing ring's feel);
// rules numbers stay in `src/data/tuning.json` and reward numbers in `src/client/data/*.json`.
import type { Ring } from '../src/net/protocol'

export interface Config {
  port: number
  /** bind address: 127.0.0.1 unless `--lan` */
  host: string
  lan: boolean
  dataDir: string
  /** the built client, served when it exists */
  distDir: string
  /** extra allowed browser origins (dev servers) besides the served origin */
  devPorts: number[]
  /** extra page origins (scheme://host[:port]) allowed to open a socket and read `/health` (`--allow-origin`) */
  allowOrigins: string[]
  /** behind a reverse proxy that sets `X-Forwarded-For` (a host's HTTPS front): use its last entry as the client address for the sign-in throttles. Never on without such a proxy. */
  trustProxy: boolean
  /** a dropped player may rejoin for this long, then forfeits */
  reconnectMs: number
  /** a queued player who asked for it gets an AI opponent after this long */
  aiFillMs: number
  aiDifficulty: 'easy' | 'normal' | 'hard'
  /** how often the queues are looked at */
  matchmakeMs: number
  /** ranked pairing: allowed rating gap at once, and how fast it widens per second waited */
  pairBase: number
  pairWidenPerSec: number
  roomTtlMs: number
  /** the Strike timing ring: its run in ms and its bands (the client's ring feel, kept in step by hand) */
  strikeMs: number
  ring: Ring
  /** slack after a ring's run before a missing answer counts as a miss */
  promptGraceMs: number
  /** the hold stops this many ticks before its end (plus the last) while a brace ring is still open */
  braceMarginTicks: number
  /** the most latency compensation a timing judgement will grant */
  maxLatencyCompMs: number
  /** Strike films (D31): the longest the clock is held for one film (0 turns the pause off), and the earliest a skip takes effect */
  filmMaxMs: number
  filmSkipAfterMs: number
  /** send a view hash every this many ticks */
  hashEveryTicks: number
  sessionTtlMs: number
  /** login throttling: failures allowed per window, per address and per name */
  loginMaxFails: number
  loginWindowMs: number
  /** new accounts (registered or guest) allowed per window from one address */
  signupMax: number
  /** whether a guest may play ranked. Off: a guest is free to make, so a guest's rating could be reset at will. */
  guestRanked: boolean
  /** how many finished matches are kept on disk (the oldest are removed past this; 0 keeps all) */
  matchesKeep: number
  /** per-connection message rate: burst and refill per second */
  rateBurst: number
  ratePerSec: number
  /** scrypt cost (N); lower only in tests */
  scryptN: number
  /** print connection and match lines (never passphrases or tokens) */
  log: boolean
  /** ms per engine tick; null means 1000 / tick.hz. Tests and the soak run faster than real time with it */
  tickMs: number | null
  /** ticks one loop pass may run when behind; 1 in real time */
  maxCatchUp: number
  /** ranked: no rating loss in this many lowest tiers (spec PROG-4) */
  protectTiers: number
  /** Elo */
  ratingStart: number
  ratingK: number
  ratingKEarly: number
  ratingEarlyGames: number
  streakFrom: number
  streakBonus: number
  /** import of a local save: what the server grants beyond the starter deck */
  importExtraCards: number
  importRarities: string[]
  importMaxParts: number
  importMaxLevel: number
}

export const defaultConfig = (): Config => ({
  port: 5295,
  host: '127.0.0.1',
  lan: false,
  dataDir: 'server/data',
  distDir: 'dist',
  devPorts: [5290, 5173, 4173],
  allowOrigins: [],
  trustProxy: false,
  reconnectMs: 30000,
  aiFillMs: 20000,
  aiDifficulty: 'normal',
  matchmakeMs: 500,
  pairBase: 100,
  pairWidenPerSec: 40,
  roomTtlMs: 600000,
  strikeMs: 1300,
  ring: { sweet: 0.78, perfect: 0.07, good: 0.17 },
  promptGraceMs: 150,
  braceMarginTicks: 0,
  maxLatencyCompMs: 200,
  filmMaxMs: 12000,
  filmSkipAfterMs: 1000,
  hashEveryTicks: 50,
  sessionTtlMs: 7 * 24 * 3600 * 1000,
  loginMaxFails: 5,
  loginWindowMs: 5 * 60 * 1000,
  signupMax: 40,
  guestRanked: false,
  matchesKeep: 2000,
  rateBurst: 80,
  ratePerSec: 40,
  scryptN: 16384,
  log: true,
  tickMs: null,
  maxCatchUp: 1,
  protectTiers: 2,
  ratingStart: 1000,
  ratingK: 32,
  ratingKEarly: 48,
  ratingEarlyGames: 5,
  streakFrom: 3,
  streakBonus: 5,
  importExtraCards: 10,
  importRarities: ['line', 'veteran'],
  importMaxParts: 200,
  importMaxLevel: 5,
})

/** Settings from the command line and environment: `--port N`, `--lan`, `--data DIR`, `--dist DIR`, `--reconnect MS`, `--ai-fill MS`, `--tick-ms MS`, `--allow-origin ORIGIN`, `--quiet`; `BL_PORT` (or `PORT`), `BL_HOST`, `BL_DATA`, `BL_DIST`, `BL_ALLOW_ORIGINS` (comma-separated), `BL_TRUST_PROXY=1`, `BL_QUIET=1`. */
export function configFromArgs(argv: string[], env: Record<string, string | undefined> = {}): Config {
  const c = defaultConfig()
  // environment (a container or a host sets these; the command line wins). PORT is what most hosts hand a container.
  const port = env.BL_PORT ?? env.PORT
  if (port && Number.isInteger(Number(port)) && Number(port) >= 0 && Number(port) < 65536) c.port = Number(port)
  if (env.BL_DATA) c.dataDir = env.BL_DATA
  if (env.BL_DIST) c.distDir = env.BL_DIST
  if (env.BL_HOST) { c.host = env.BL_HOST; c.lan = env.BL_HOST !== '127.0.0.1' && env.BL_HOST !== 'localhost' && env.BL_HOST !== '::1' }
  for (const o of (env.BL_ALLOW_ORIGINS ?? '').split(',')) { const t = o.trim(); if (t) { try { c.allowOrigins.push(new URL(t).origin) } catch { /* not an origin: ignored */ } } }
  if (env.BL_TRUST_PROXY === '1' || env.BL_TRUST_PROXY === 'true') c.trustProxy = true
  if (env.BL_QUIET === '1') c.log = false
  const num = (i: number): number | null => { const n = Number(argv[i]); return Number.isFinite(n) && n >= 0 ? n : null }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--lan') { c.lan = true; c.host = '0.0.0.0' }
    else if (a === '--quiet') c.log = false
    else if (a === '--port') { const n = num(++i); if (n !== null) c.port = Math.floor(n) }
    else if (a === '--data' && argv[i + 1]) c.dataDir = argv[++i]!
    else if (a === '--dist' && argv[i + 1]) c.distDir = argv[++i]!
    else if (a === '--reconnect') { const n = num(++i); if (n !== null) c.reconnectMs = n }
    else if (a === '--ai-fill') { const n = num(++i); if (n !== null) c.aiFillMs = n }
    // fast matches for tests: the engine tick every N ms instead of its real rate; the timing rings shrink with it
    else if (a === '--tick-ms') { const n = num(++i); if (n !== null && n >= 1) { c.tickMs = n; c.maxCatchUp = Math.max(1, Math.ceil(10 / n)) } }
    else if (a === '--allow-origin' && argv[i + 1]) { try { c.allowOrigins.push(new URL(argv[++i]!).origin) } catch { /* not an origin: ignored */ } }
  }
  return c
}
