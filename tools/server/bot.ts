// A headless player: signs in, picks a starter, queues and plays with the engine's own AI on the view the server
// sends. It goes through the same network client and the same timing prompts as a person, so it cannot do anything
// a browser cannot.  npx tsx tools/server/bot.ts --url ws://localhost:5295/ws --mode casual --matches 1 [--fill-ai]
import { randomBytes } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import WebSocket from 'ws'
import { aiCommands, seedRng } from '../../src/engine'
import type { Deck, Difficulty, GameEvent, State, Timing } from '../../src/engine'
import { NetClient, type NetMatch, type SocketLike } from '../../src/net/client'
import { pressAtFor } from '../../src/net/protocol'
import type { Prompt, QueueMode, ServerMsgOf } from '../../src/net/protocol'

export interface BotOptions {
  url: string
  name?: string
  /** register with this passphrase instead of playing as a guest */
  pass?: string
  mode?: QueueMode
  /** join (or, with `host`, create) a private room instead of queueing */
  room?: string
  fillAi?: boolean
  difficulty?: Difficulty
  seed?: number
  starter?: string
  /** send Strikes the way the local match screen does (`submit({ type: 'strike', slot, timing })`) instead of `strike()` then `press()` */
  legacyStrike?: boolean
  /** play Strike films: 'watch' reports the end after `filmMs` (default 300), 'skip' skips at once, 'stall' never answers */
  films?: 'watch' | 'skip' | 'stall'
  filmMs?: number
  /** take the card a win offers (default true) */
  claim?: boolean
  log?: (line: string) => void
}
export type BotResult = ServerMsgOf<'matchEnd'>

export class Bot {
  readonly client: NetClient
  match: NetMatch | null = null
  /** every event the server sent this bot during matches */
  events: GameEvent[] = []
  private rng: number[]
  private wantStrike: Timing | null = null
  private wantBrace: Timing | null = null
  private strikeAsked = false
  private timers = new Set<ReturnType<typeof setTimeout>>()
  /** set false to stop sending commands (tests use it to hold a bot still) */
  active = true

  constructor(readonly opts: BotOptions) {
    this.client = new NetClient({ url: opts.url, socket: WebSocket as unknown as new (url: string) => SocketLike, storage: null, pingMs: 250, ...(opts.films ? { films: true } : {}) })
    this.rng = seedRng(opts.seed ?? Math.floor(Math.random() * 2 ** 32))
  }
  private log(line: string): void { this.opts.log?.(`[bot ${this.client.profile?.name ?? this.opts.name ?? '?'}] ${line}`) }

  /** Connects, signs in (guest unless a passphrase is given) and makes sure the Commander has a first deck. */
  async signIn(): Promise<void> {
    await this.client.connect()
    if (!this.client.profile) {
      if (this.opts.pass && this.opts.name) { try { await this.client.login(this.opts.name, this.opts.pass) } catch { await this.client.register(this.opts.name, this.opts.pass) } }
      else await this.client.guest(this.opts.name)
    }
    if (!this.client.profile!.starter) {
      const pick = this.opts.starter ?? ['concord', 'dominion', 'league'][Math.floor(Math.random() * 3)]!
      try { await this.client.chooseStarter(pick) } catch { await this.client.chooseStarter('concord') }
    }
  }
  get deck(): Deck {
    const p = this.client.profile!
    return (p.decks.find((d) => d.id === p.selectedDeck) ?? p.decks[0])!.deck
  }

  /** Finds a match the way the options say and plays it to the end. */
  async playOne(): Promise<BotResult> {
    const c = this.client
    if (c.profile?.pendingReward) await c.claimReward(c.profile.pendingReward.options[0]!)
    if (!c.match || c.match.end) {
      if (this.opts.room !== undefined) await c.joinRoom(this.opts.room, this.deck)
      else await c.queue(this.opts.mode ?? 'casual', this.deck, this.opts.fillAi === true)
    }
    const m = await c.nextMatch()
    return this.play(m)
  }

  /** Plays an already started match. */
  play(m: NetMatch): Promise<BotResult> {
    this.match = m
    this.wantStrike = null; this.wantBrace = null; this.strikeAsked = false
    this.log(`match ${m.matchId} as side ${m.side} against ${m.opponent.name}`)
    m.onTick = (state, events) => { this.events.push(...events); if (this.active) this.think(m, state) }
    m.onPrompt = (p) => this.onPrompt(m, p)
    m.onFilm = () => {
      if (this.opts.films === 'skip') m.filmDone(true)
      else if (this.opts.films === 'watch') { const t = setTimeout(() => { this.timers.delete(t); m.filmDone(false) }, this.opts.filmMs ?? 300); this.timers.add(t) }
    }
    m.onPromptResult = (r) => { if (r.kind === 'strike') { this.strikeAsked = false; this.wantStrike = null } else this.wantBrace = null }
    m.onReject = (r) => { if (r.command === null) { this.strikeAsked = false; this.wantStrike = null } }
    return new Promise((resolve) => {
      const done = (e: BotResult): void => {
        for (const t of this.timers) clearTimeout(t)
        this.timers.clear()
        this.log(`${e.outcome} by ${e.result.reason}`)
        const pick = e.reward.options?.[0]
        if (pick && this.opts.claim !== false) this.client.claimReward(pick).then(() => resolve(e), () => resolve(e))
        else resolve(e)
      }
      if (m.end) done(m.end); else m.onEnd = done
    })
  }

  private think(m: NetMatch, state: State): void {
    if (m.ended) return
    const r = aiCommands(state, m.side, this.opts.difficulty ?? 'normal', this.rng)
    this.rng = r.rngState
    for (const c of r.commands) {
      if (c.type === 'strike' || c.type === 'jointStrike') {
        // the AI's chosen timing becomes a press at the matching moment of the server's ring
        if (this.strikeAsked) continue
        if (this.opts.legacyStrike) { if (m.submit(c) === null) this.strikeAsked = true }
        else if ((c.type === 'strike' ? m.strike(c.slot) : m.strike(c.a, c.b)) === null) { this.strikeAsked = true; this.wantStrike = c.timing ?? null }
      } else if (c.type === 'strikeTiming') {
        // two-phase (STRIKE-10): the AI names its timing once the hold is open; press the server's ring at that moment
        if (this.wantStrike === null && !this.opts.legacyStrike) { this.wantStrike = c.timing; const p = m.prompts.find((x) => x.kind === 'strike'); if (p) this.schedule(m, p, c.timing, p.at) }
      } else if (c.type === 'concede') { m.concede() } else if (c.type === 'brace') {
        if (this.wantBrace === null) { this.wantBrace = c.timing; const p = m.prompts.find((x) => x.kind === 'brace'); if (p) this.schedule(m, p, c.timing, p.at) }
      } else m.submit(c)
    }
  }
  private onPrompt(m: NetMatch, p: Prompt): void {
    const at = performance.now()
    if (p.kind === 'strike') { if (!this.opts.legacyStrike && this.wantStrike !== null) this.schedule(m, p, this.wantStrike, at) }
    else if (this.wantBrace !== null) this.schedule(m, p, this.wantBrace, at)
  }
  private schedule(m: NetMatch, p: Prompt, timing: Timing, arrivedAt: number): void {
    const wait = Math.max(0, pressAtFor(timing, p.durationMs, p.ring) - (performance.now() - arrivedAt))
    const t = setTimeout(() => { this.timers.delete(t); if (m.prompts.some((x) => x.id === p.id)) m.press(p.kind) }, wait)
    this.timers.add(t)
  }
  close(): void { for (const t of this.timers) clearTimeout(t); this.timers.clear(); this.client.close() }
}

async function main(argv: string[]): Promise<void> {
  const arg = (k: string): string | undefined => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined }
  const mode = arg('--mode') === 'ranked' ? 'ranked' : 'casual'
  const d = arg('--difficulty')
  const bot = new Bot({
    url: arg('--url') ?? 'ws://localhost:5295/ws', mode, fillAi: argv.includes('--fill-ai'), log: (l) => console.log(l),
    // ranked is closed to guests: a ranked bot signs up under a throwaway name with a random passphrase (never shown)
    ...(mode === 'ranked' ? { name: arg('--name') ?? `Bot ${randomBytes(3).toString('hex')}`, pass: randomBytes(18).toString('base64url') } : arg('--name') ? { name: arg('--name')! } : {}), ...(arg('--room') ? { room: arg('--room')! } : {}),
    ...(d === 'easy' || d === 'normal' || d === 'hard' ? { difficulty: d } : {}),
    // --films watch|skip: ask the server for Strike films and answer them (a film is 'watched' for --film-ms, default 300)
    ...(arg('--films') === 'watch' || arg('--films') === 'skip' ? { films: arg('--films') as 'watch' | 'skip' } : {}), ...(Number(arg('--film-ms')) > 0 ? { filmMs: Number(arg('--film-ms')) } : {}),
  })
  await bot.signIn()
  const n = Math.max(1, Number(arg('--matches') ?? 1) || 1)
  for (let i = 0; i < n; i++) await bot.playOne()
  bot.close()
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
}
