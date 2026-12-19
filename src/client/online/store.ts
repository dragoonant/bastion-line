// Online play: finding a server, the account, the lobby and the result of a network match. The server owns the
// online profile (collection, Parts, decks, level, rating); nothing of it is written to the local save, and the
// passphrase is handed straight to the net client and never kept here. The net client is injected (`setNetFactory`)
// so the store is tested against a fake. Offline play never waits on any of this.
import { create } from 'zustand'
import { deckErrors } from '../../engine'
import type { Deck, Env } from '../../engine'
import { NetClient, NetError } from '../../net/client'
import type { NetStatus } from '../../net/client'
import type { DeckEntry, LeaderRow, MatchMode, Profile, PublicPlayer, QueueMode, RewardResult, ServerInfo } from '../../net/protocol'
import { db } from '../data'
import { deckFromDraft, type MatchMeta, type SaveData } from '../save'
import { OnlineDriver, type NetMatchLike } from './onlineDriver'

/** What the store uses of the net client (`NetClient` satisfies it; tests pass a fake). */
export interface NetMatchInfo extends NetMatchLike { readonly matchId: string; readonly mode: MatchMode; readonly you: PublicPlayer; readonly opponent: PublicPlayer }
export interface MatchEndInfo { matchId: string; mode: MatchMode; outcome: 'win' | 'loss' | 'draw'; result: { winner: string; reason: string; seconds: number }; rating: { before: number; after: number; tier: string; step: number } | null; reward: RewardResult; profile: Profile }
export interface OnlineNet {
  status: NetStatus
  profile: Profile | null
  info: ServerInfo | null
  latencyMs: number
  match: NetMatchInfo | null
  closedWhy: string | null
  on(type: string, fn: (m: never) => void): () => void
  connect(): Promise<void>
  close(): void
  register(name: string, pass: string): Promise<Profile>
  login(name: string, pass: string): Promise<Profile>
  guest(name?: string): Promise<Profile>
  logout(): Promise<void>
  chooseStarter(id: string): Promise<Profile>
  importSave(save: unknown): Promise<Profile>
  saveDeck(deck: DeckEntry, select?: boolean): Promise<Profile>
  claimReward(id: string): Promise<Profile>
  leaderboard(): Promise<LeaderRow[]>
  queue(mode: QueueMode, deck: Deck, fillAi?: boolean): Promise<void>
  cancelQueue(): void
  createRoom(deck: Deck): Promise<string>
  joinRoom(code: string, deck: Deck): Promise<void>
  leaveRoom(): void
}
type NetFactory = (wsUrl: string) => OnlineNet
let makeNet: NetFactory = (url) => new NetClient({ url, storage: typeof localStorage !== 'undefined' ? localStorage : null }) as unknown as OnlineNet
export const setNetFactory = (f: NetFactory): void => { makeNet = f }

// ---- finding a server -------------------------------------------------------------------------------------------
export const SERVER_KEY = 'bl-server'
export const DEFAULT_PORT = 5295
/** `host`, `host:port` or a full address, as an http base (no trailing slash); null when it is not an address. */
export function serverBase(text: string): string | null {
  const t = text.trim()
  if (!t) return null
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(t) ? t.replace(/^ws/i, 'http') : `http://${t}`)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    return `${u.protocol}//${u.hostname}:${u.port || (u.protocol === 'https:' ? '443' : String(DEFAULT_PORT))}`
  } catch { return null }
}
export const wsUrl = (base: string): string => `${base.replace(/^http/, 'ws')}/ws`
/** Where a server may be: the manual address, the page's own origin (the server serves the built game), and the default port on this machine. */
export function candidates(loc: { protocol: string; hostname: string; port: string; origin: string }, manual: string | null): string[] {
  const out: string[] = []
  const add = (b: string | null): void => { if (b && !out.includes(b)) out.push(b) }
  add(manual ? serverBase(manual) : null)
  if (loc.protocol === 'http:' || loc.protocol === 'https:') add(serverBase(loc.origin))
  add(`http://localhost:${DEFAULT_PORT}`)
  return out
}
type Fetch = (url: string, init?: { mode?: 'cors' | 'no-cors'; signal?: AbortSignal }) => Promise<{ ok: boolean; type?: string; json(): Promise<unknown> }>
/** True when a match server answers `/health` there. A server on another origin answers without CORS headers, so an opaque answer counts. */
export async function probeServer(base: string, fetchImpl: Fetch, timeoutMs = 1500): Promise<boolean> {
  const once = async (mode: 'cors' | 'no-cors'): Promise<boolean> => {
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null
    const t = setTimeout(() => ac?.abort(), timeoutMs)
    try {
      const r = await fetchImpl(`${base}/health`, { mode, ...(ac ? { signal: ac.signal } : {}) })
      if (mode === 'no-cors') return r.type === 'opaque'
      if (!r.ok) return false
      const j = (await r.json()) as { ok?: unknown; protocol?: unknown }
      return j.ok === true && typeof j.protocol === 'number'
    } catch { return false } finally { clearTimeout(t) }
  }
  return (await once('cors')) || (await once('no-cors'))
}

// ---- decks ---------------------------------------------------------------------------------------------------------
/** Why a deck cannot be flown online with this profile's collection (null when it can). */
export function deckProblem(deck: Deck, collection: Record<string, number>): string | null {
  const errs = deckErrors(db, deck)
  if (errs.length) return errs[0]!
  const ids = [...deck.sorties.flatMap((s) => [s.rig, s.operator]), ...(deck.tactics.main ? [deck.tactics.main] : []), ...(deck.tactics.sub ? [deck.tactics.sub] : [])]
  const missing = ids.filter((id) => (collection[id] ?? 0) < 1)
  return missing.length ? `${missing.length} card${missing.length === 1 ? '' : 's'} not in your online collection` : null
}
export const usableDecks = (p: Profile): DeckEntry[] => p.decks.filter((d) => deckProblem(d.deck, p.collection) === null)

// ---- the store -----------------------------------------------------------------------------------------------------
export type OnlineView = 'account' | 'starter' | 'lobby'
export interface Waiting { kind: 'casual' | 'ranked' | 'room'; since: number; fillAi: boolean; code?: string }
export interface LastMatch { end: MatchEndInfo; you: PublicPlayer; opponent: PublicPlayer; mode: MatchMode; claimed: string | null }
export interface OnlineState {
  /** is a server reachable: not yet looked, looking, yes (at `server`), no */
  reach: 'unknown' | 'probing' | 'yes' | 'no'
  server: string | null
  manual: string
  status: NetStatus
  closedWhy: string | null
  profile: Profile | null
  info: ServerInfo | null
  latency: number
  view: OnlineView
  busy: boolean
  error: string | null
  waiting: Waiting | null
  deckId: string | null
  leaders: LeaderRow[] | null
  last: LastMatch | null
  inMatch: boolean
  probe(): Promise<void>
  setManual(text: string): Promise<void>
  open(): Promise<void>
  leave(): void
  register(name: string, pass: string): Promise<void>
  login(name: string, pass: string): Promise<void>
  guest(name?: string): Promise<void>
  logout(): Promise<void>
  chooseStarter(id: string): Promise<void>
  importLocal(save: SaveData): Promise<void>
  sendDeck(name: string, deck: Deck): Promise<void>
  pickDeck(id: string): void
  queue(mode: QueueMode, fillAi?: boolean): Promise<void>
  cancel(): void
  createRoom(): Promise<void>
  joinRoom(code: string): Promise<void>
  loadLeaders(): Promise<void>
  claim(id: string): Promise<void>
  clearError(): void
  /** the match screen calls this when the server has closed the match */
  finishMatch(): void
  toLobby(): void
}
export interface OnlineHost {
  /** show the match screen for this network match */
  enterMatch(meta: MatchMeta): void
  /** show a screen of the online flow */
  show(screen: 'online' | 'onlineResult' | 'title'): void
  location(): { protocol: string; hostname: string; port: string; origin: string } | null
  fetch: Fetch | null
  storage: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } | null
  now(): number
}
const nullHost: OnlineHost = { enterMatch: () => {}, show: () => {}, location: () => null, fetch: null, storage: null, now: () => Date.now() }
let host: OnlineHost = nullHost
export const setOnlineHost = (h: Partial<OnlineHost>): void => { host = { ...nullHost, ...h } }

let net: OnlineNet | null = null
let driver: OnlineDriver | null = null
let offs: (() => void)[] = []
let pulse: ReturnType<typeof setInterval> | null = null
/** The driver of the network match being played (the match screen takes it). */
export const onlineDriver = (): OnlineDriver | null => driver
export const onlineNet = (): OnlineNet | null => net
const why = (e: unknown): string => (e instanceof NetError || e instanceof Error ? e.message : 'The server did not answer.')
const viewFor = (p: Profile | null): OnlineView => (!p ? 'account' : p.starter === null ? 'starter' : 'lobby')
const firstDeck = (p: Profile | null, cur: string | null): string | null => {
  if (!p) return null
  const ok = usableDecks(p)
  return ok.find((d) => d.id === cur)?.id ?? ok.find((d) => d.id === p.selectedDeck)?.id ?? ok[0]?.id ?? null
}

export const useOnline = create<OnlineState>((set, get) => {
  const setProfile = (p: Profile | null): void => set({ profile: p, view: viewFor(p), deckId: firstDeck(p, get().deckId) })
  /** Runs one server call with the busy flag and the error line. */
  const call = async (fn: (n: OnlineNet) => Promise<void>): Promise<void> => {
    if (!net) { set({ error: 'Not connected to a server.' }); return }
    set({ busy: true, error: null })
    try { await fn(net) } catch (e) { set({ error: why(e) }) } finally { set({ busy: false }) }
  }
  const deck = (): Deck | null => { const p = get().profile; return p?.decks.find((d) => d.id === get().deckId)?.deck ?? null }
  const startMatch = (): void => {
    const m = net?.match
    if (!net || !m || m.end) return
    if (driver && driver.net === m) { set({ inMatch: true }); return } // the same match after a reconnect
    driver = new OnlineDriver(m)
    const mine = get().profile?.decks.find((d) => d.id === get().deckId)
    const s = m.state
    const meta: MatchMeta = {
      seed: 0, env: s.env as Env, level: 'normal', deckId: mine?.id ?? '', deckName: mine?.name ?? 'Online deck',
      deckA: mine?.deck ?? { sorties: [], tactics: {} }, deckB: { sorties: [], tactics: {} }, enemyName: m.opponent.name,
      online: { you: m.you.name, opponent: m.opponent.name, mode: m.mode, ai: m.opponent.ai },
    }
    set({ waiting: null, inMatch: true, last: null, error: null })
    host.enterMatch(meta)
  }
  const listen = (n: OnlineNet): void => {
    for (const off of offs) off()
    offs = [
      n.on('status', ((s: NetStatus) => {
        set({ status: s, closedWhy: n.closedWhy })
        if (s === 'online') { set({ info: n.info }); setProfile(n.profile); if (!n.match || n.match.end) set({ waiting: null }) }
      }) as (m: never) => void),
      n.on('matchStart', (() => startMatch()) as (m: never) => void),
      n.on('profile', (() => setProfile(n.profile)) as (m: never) => void),
      n.on('queueLeft', (() => { if (get().waiting?.kind !== 'room') set({ waiting: null }) }) as (m: never) => void),
      n.on('roomClosed', (() => { if (get().waiting?.kind === 'room') set({ waiting: null, error: 'The room closed.' }) }) as (m: never) => void),
      n.on('kicked', (() => set({ closedWhy: n.closedWhy, profile: null, view: 'account', waiting: null })) as (m: never) => void),
    ]
    if (pulse) clearInterval(pulse)
    pulse = setInterval(() => { if (net === n && Math.round(n.latencyMs) !== get().latency) set({ latency: Math.round(n.latencyMs) }) }, 1000)
  }
  return {
    reach: 'unknown', server: null, manual: '', status: 'idle', closedWhy: null, profile: null, info: null, latency: 0,
    view: 'account', busy: false, error: null, waiting: null, deckId: null, leaders: null, last: null, inMatch: false,

    probe: async () => {
      const loc = host.location()
      if (!loc || !host.fetch) { set({ reach: 'no' }); return }
      const manual = host.storage?.getItem(SERVER_KEY) ?? null
      set({ reach: 'probing', manual: manual ?? get().manual })
      for (const base of candidates(loc, manual)) {
        if (await probeServer(base, host.fetch)) { set({ reach: 'yes', server: base }); return }
      }
      set({ reach: 'no', server: null })
    },
    setManual: async (text) => {
      const base = serverBase(text)
      set({ manual: text })
      if (!base) { host.storage?.removeItem(SERVER_KEY); set({ error: text.trim() ? 'That is not a server address. Try something like 192.168.1.20:5295.' : null }); if (!text.trim()) await get().probe(); return }
      host.storage?.setItem(SERVER_KEY, base)
      set({ error: null })
      await get().probe()
      if (get().server !== base) set({ error: `No match server answered at ${base}.` })
    },
    open: async () => {
      const base = get().server
      if (!base) return
      host.show('online')
      if (net && get().status === 'online') return
      net?.close()
      net = makeNet(wsUrl(base))
      listen(net)
      set({ busy: true, error: null, status: 'connecting' })
      try { await net.connect(); set({ status: net.status, info: net.info }); setProfile(net.profile); if (net.match && !net.match.end) startMatch() }
      catch (e) { set({ error: why(e), status: 'offline' }) } finally { set({ busy: false }) }
    },
    leave: () => { host.show('title') },
    register: (name, pass) => call(async (n) => setProfile(await n.register(name, pass))),
    login: (name, pass) => call(async (n) => setProfile(await n.login(name, pass))),
    guest: (name) => call(async (n) => setProfile(await n.guest(name))),
    logout: () => call(async (n) => { await n.logout(); set({ waiting: null, last: null, leaders: null }); setProfile(null) }),
    chooseStarter: (id) => call(async (n) => setProfile(await n.chooseStarter(id))),
    importLocal: (save) => call(async (n) => {
      // the save is a claim the server caps; a match in progress and the generator state stay on this device
      const { match: _m, rewardRng: _r, ...claim } = save
      setProfile(await n.importSave(claim))
    }),
    sendDeck: (name, d) => call(async (n) => {
      const p = await n.saveDeck({ id: `d${host.now().toString(36)}`, name: name.slice(0, 32), deck: d }, true)
      setProfile(p)
      set({ deckId: p.selectedDeck ?? get().deckId })
    }),
    pickDeck: (id) => set({ deckId: id }),
    queue: (mode, fillAi = false) => call(async (n) => {
      const d = deck()
      if (!d) throw new Error('Choose a deck first.')
      await n.queue(mode, d, fillAi)
      const w = get().waiting
      set({ waiting: { kind: mode, since: w && w.kind === mode ? w.since : host.now(), fillAi } })
    }),
    cancel: () => {
      const w = get().waiting
      if (!w || !net) return
      if (w.kind === 'room') net.leaveRoom(); else net.cancelQueue()
      set({ waiting: null })
    },
    createRoom: () => call(async (n) => {
      const d = deck()
      if (!d) throw new Error('Choose a deck first.')
      const code = await n.createRoom(d)
      set({ waiting: { kind: 'room', since: host.now(), fillAi: false, code } })
    }),
    joinRoom: (code) => call(async (n) => {
      const d = deck()
      if (!d) throw new Error('Choose a deck first.')
      await n.joinRoom(code.trim().toUpperCase(), d)
    }),
    loadLeaders: () => call(async (n) => set({ leaders: await n.leaderboard() })),
    claim: (id) => call(async (n) => {
      const p = await n.claimReward(id)
      setProfile(p)
      const last = get().last
      if (last) set({ last: { ...last, claimed: id } })
    }),
    clearError: () => set({ error: null }),
    finishMatch: () => {
      const m = net?.match
      const end = m?.end as MatchEndInfo | null | undefined
      driver = null
      set({ inMatch: false })
      if (m && end) { set({ last: { end, you: m.you, opponent: m.opponent, mode: m.mode, claimed: null } }); setProfile(end.profile); host.show('onlineResult') }
      else host.show('online')
    },
    toLobby: () => { set({ last: null, error: null }); setProfile(net?.profile ?? get().profile); host.show('online') },
  }
})
/** Tests: forget the connection and the state. */
export function resetOnline(): void {
  for (const off of offs) off()
  offs = []
  if (pulse) { clearInterval(pulse); pulse = null }
  net?.close(); net = null; driver = null
  useOnline.setState({ reach: 'unknown', server: null, manual: '', status: 'idle', closedWhy: null, profile: null, info: null, latency: 0, view: 'account', busy: false, error: null, waiting: null, deckId: null, leaders: null, last: null, inMatch: false })
}
export { deckFromDraft }
