// The wire protocol of the local match server (M4). Shared by the server (`server/`), the browser network client
// (`src/net/client.ts`) and the headless bot. Versioned: the first client message is `hello { v }` and a server that
// speaks another version answers `error { code: 'version' }` and closes. Every message is one JSON object with a
// string tag `t`. No React, no DOM, no Node imports here.
import type { Command, Deck, Ended, Env, GameEvent, Lane, Side, State, Timing } from '../engine'
import type { MatchStats } from '../client/stats'
import type { MissionReward, MissionsState, Progressed } from '../client/missions'

export const PROTOCOL_VERSION = 1

/** Hard bounds every incoming client message is checked against before anything else looks at it. */
export const LIMITS = {
  /** bytes; the WebSocket layer closes a connection that sends more (close code 1009) */
  maxMessageBytes: 262144,
  /** bytes for every message except `importSave` */
  maxOrdinaryBytes: 16384,
  nameMin: 3,
  nameMax: 24,
  passMin: 8,
  passMax: 128,
  deckNameMax: 32,
  decksMax: 12,
  roomCodeLength: 6,
} as const

export type QueueMode = 'casual' | 'ranked'
export type MatchMode = QueueMode | 'room' | 'ai'

/** What a client may see of a match: the engine's `view(state, side)` (VIEW-1), which carries no command log and no
 * RNG state (`log` and `rng` are `[]`), hides the opponent's pending brace and shows the opponent's pending Strike
 * timing only as set or not set. The shape stays `State` so `query.*` and `checkCommand` work on it. */
export type NetView = State

/** The timing ring, as a share of the ring's run (0..1): where it meets the mark and how wide each band is. */
export interface Ring { sweet: number; perfect: number; good: number }

export interface RankInfo { rating: number; games: number; wins: number; losses: number; draws: number; streak: number; placed: boolean; tier: string; step: number }
export interface DeckEntry { id: string; name: string; deck: Deck }
export interface PendingReward { options: string[]; at: number; enemy: string }
export interface HistoryRow { at: number; mode: MatchMode; result: 'win' | 'loss' | 'draw'; reason: string; enemy: string; matchId: string; ratingDelta: number }
/** The account as its owner sees it. Never contains passphrase material or session tokens. */
export interface Profile {
  id: string
  name: string
  guest: boolean
  starter: string | null
  collection: Record<string, number>
  parts: number
  xp: number
  level: number
  title: string
  decks: DeckEntry[]
  selectedDeck: string | null
  pendingReward: PendingReward | null
  ranked: RankInfo
  history: HistoryRow[]
  imported: boolean
  /** mission progress (PROG-5), already rolled to the server's current week: show it with `board(missions, serverNow)` */
  missions: MissionsState
}
/** What a claimed mission paid: Parts from `reward.parts`, and `card` when the reward rolled one (`converted` Parts if it was over the copy cap). */
export interface MissionPaid { id: string; title: string; reward: MissionReward; card: string | null; converted: number }
export interface PublicPlayer { name: string; tier: string; step: number; rating: number | null; level: number; ai: boolean }
export interface LeaderRow { rank: number; name: string; rating: number; tier: string; step: number; games: number; wins: number }

export interface RewardResult {
  outcome: 'win' | 'loss' | 'draw'
  xp: number
  levelBefore: number
  levelAfter: number
  /** a card granted outright (loss, draw) and the Parts it became when it was a duplicate */
  granted: { id: string; converted: number } | null
  /** a win: the faces to pick one from with `claimReward` */
  options: string[] | null
  /** why no card was given, else null */
  noCard: string | null
}
export interface MatchResult { winner: Side | 'draw'; reason: Ended['reason'] | 'concede' | 'forfeit' | 'abandoned'; gauges: { A: number; B: number }; ticks: number; seconds: number }

// ---------------------------------------------------------------------------------------------------- client -> server
export type ClientMsg =
  /** `films`: this client plays Strike films and will answer every `film` with `filmDone` */
  | { t: 'hello'; v: number; token?: string; films?: boolean }
  | { t: 'register'; name: string; pass: string }
  | { t: 'login'; name: string; pass: string }
  | { t: 'guest'; name?: string }
  /** a guest takes a name and a passphrase and keeps its cards; answered with `profile` */
  | { t: 'upgrade'; name: string; pass: string }
  | { t: 'logout' }
  | { t: 'getProfile' }
  | { t: 'chooseStarter'; id: string }
  | { t: 'importSave'; save: unknown }
  | { t: 'saveDeck'; deck: DeckEntry; select?: boolean }
  | { t: 'deleteDeck'; id: string }
  /** makes a stored deck the one the lobby offers first */
  | { t: 'selectDeck'; id: string }
  | { t: 'claimReward'; id: string }
  /** take a finished mission's reward; answered with `missionPaid`, then `profile` */
  | { t: 'claimMission'; id: string }
  | { t: 'craft'; id: string }
  | { t: 'queue'; mode: QueueMode; deck: Deck; fillAi?: boolean }
  | { t: 'queueCancel' }
  /** answers `fillOffer`: play the engine's AI now (unrated), or keep waiting for a person */
  | { t: 'fillAnswer'; accept: boolean }
  | { t: 'roomCreate'; deck: Deck }
  | { t: 'roomJoin'; code: string; deck: Deck }
  | { t: 'roomLeave' }
  /** after a room match: ask for (or agree to) another with the same decks, or decline */
  | { t: 'rematch'; accept: boolean }
  | { t: 'leaderboard' }
  /** any command except `strike`, `jointStrike` and `brace`, which go through `strikeIntent` and `promptAnswer` */
  | { t: 'cmd'; seq: number; c: Command }
  /** `partner`: the second Sortie of a joint Strike (JOINT-1); `slot` leads */
  | { t: 'strikeIntent'; seq: number; slot: number; partner?: number }
  /** "I pressed now": the server judges the timing on its own clock */
  | { t: 'promptAnswer'; id: number }
  /** the film `id` has finished on this screen, or (`skip`) the player tapped past it after the hit */
  | { t: 'filmDone'; id: number; skip: boolean }
  | { t: 'concede' }
  | { t: 'resync' }
  | { t: 'ping'; c: number }
  | { t: 'ack'; n: number }

// ---------------------------------------------------------------------------------------------------- server -> client
export interface ServerInfo { reconnectMs: number; aiFillMs: number; strikeMs: number; ring: Ring; lan: boolean }
export type ErrorCode = 'version' | 'malformed' | 'tooLarge' | 'rate' | 'auth' | 'locked' | 'name' | 'pass' | 'state' | 'deck' | 'room' | 'reward' | 'unknown'
export interface Prompt {
  id: number
  kind: 'strike' | 'brace'
  /** the Sortie that Strikes (the player's own for `strike`, the enemy's for `brace`) */
  slot: number
  name: string
  /** set when the Strike is a joint Strike (JOINT-1): the second Sortie's slot, on the same side as `slot` */
  partner?: number
  /** the ring's run in ms, counted from when this message was sent */
  durationMs: number
  ring: Ring
}
/** `maxMs`: the server resumes by then whatever the clients say. `skipAfterMs`: a skip sent earlier takes effect then. */
export interface FilmInfo { id: number; side: Side; slot: number; /** the second Sortie of a joint Strike */ partner?: number; maxMs: number; skipAfterMs: number }
export type ServerMsg =
  | { t: 'welcome'; v: number; now: number; info: ServerInfo; profile: Profile | null; inMatch: boolean }
  | { t: 'auth'; token: string; expires: number; profile: Profile }
  | { t: 'loggedOut' }
  | { t: 'profile'; profile: Profile }
  | ({ t: 'missionPaid' } & MissionPaid)
  | { t: 'error'; code: ErrorCode; msg: string; re?: string }
  | { t: 'queued'; mode: QueueMode; fillAi: boolean }
  | { t: 'queueLeft' }
  /** nobody was found in `waitedMs`: answer with `fillAnswer` (asked again every `aiFillMs` while declined) */
  | { t: 'fillOffer'; mode: QueueMode; waitedMs: number }
  | { t: 'room'; code: string }
  | { t: 'roomClosed' }
  /** the room pairing after a match. `waiting`: you asked, they have not answered. `offered`: they asked (`by`).
   * `declined` / `expired`: over (they said no, left, went elsewhere, or the offer ran out). A start arrives as `matchStart`. */
  | { t: 'rematch'; state: 'waiting' | 'offered' | 'declined' | 'expired'; by: string }
  | { t: 'leaderboard'; rows: LeaderRow[] }
  | { t: 'matchStart'; matchId: string; mode: MatchMode; side: Side; env: Env; hz: number; tick: number; state: NetView; you: PublicPlayer; opponent: PublicPlayer; resumed: boolean; frozen: boolean; prompt: Prompt | null; film: FilmInfo | null }
  /** one engine tick: `d` patches the previous view (see `delta.ts`), `ev` are this side's events, `h` (now and then) the hash of the patched view */
  | { t: 'tick'; tick: number; d: unknown; ev: GameEvent[]; h?: string }
  | { t: 'snap'; tick: number; state: NetView }
  | { t: 'reject'; seq: number; reason: string }
  | { t: 'prompt'; prompt: Prompt }
  | { t: 'promptResult'; id: number; kind: 'strike' | 'brace'; timing: Timing; late: boolean }
  /** not sent since the two-phase Strike (the engine's own hold is the only pause); kept so older clients still compile */
  | { t: 'freeze'; on: boolean; side: Side; slot: number; ms: number }
  /** The Strike by `side`'s Sortie `slot` landed in the tick just sent and its film plays now: the server holds the
   * match clock for both players until `filmEnd`. Answer with `filmDone` when the film is over on this screen. */
  | ({ t: 'film' } & FilmInfo)
  /** the clock runs again: every screen was done, a player skipped (`by`), the cap was reached, or the match ended */
  | { t: 'filmEnd'; id: number; why: 'done' | 'skip' | 'cap' | 'ended'; by?: Side }
  | { t: 'opp'; connected: boolean; graceMs: number }
  | { t: 'matchEnd'; matchId: string; mode: MatchMode; result: MatchResult; outcome: 'win' | 'loss' | 'draw'; hash: string; rating: { before: number; after: number; tier: string; step: number } | null; reward: RewardResult; profile: Profile; stats: MatchStats; rematch: boolean; missions: Progressed[] }
  | { t: 'pong'; c: number; now: number; n: number }
  | { t: 'kicked'; msg: string }

export type ServerMsgOf<T extends ServerMsg['t']> = Extract<ServerMsg, { t: T }>

// ---------------------------------------------------------------------------------------------------- validation
type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown, max: number, min = 0): v is string => typeof v === 'string' && v.length >= min && v.length <= max
const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi
const isNum = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi
const isLane = (v: unknown): v is Lane => v === 0 || v === 1
const ID = /^[A-Za-z0-9_.:-]{1,48}$/
const isId = (v: unknown): v is string => typeof v === 'string' && ID.test(v)
const onlyKeys = (o: Obj, keys: string[]): boolean => Object.keys(o).every((k) => keys.includes(k))

/** A structurally sound engine Deck (ids are strings of sane length); legality and ownership are checked by the server. */
export function isDeckShape(v: unknown): v is Deck {
  if (!isObj(v) || !onlyKeys(v, ['sorties', 'tactics'])) return false
  if (!Array.isArray(v.sorties) || v.sorties.length > 8) return false
  for (const s of v.sorties) if (!isObj(s) || !onlyKeys(s, ['rig', 'operator']) || !isId(s.rig) || !isId(s.operator)) return false
  if (!isObj(v.tactics) || !onlyKeys(v.tactics, ['main', 'sub'])) return false
  for (const k of ['main', 'sub']) if (v.tactics[k] !== undefined && !isId(v.tactics[k])) return false
  return true
}

/** A command a client may send in `cmd`. Rebuilt field by field, so nothing else rides along into the engine. */
export function cleanCommand(v: unknown): Command | null {
  if (!isObj(v)) return null
  // unknown fields (a `side`, for one) make the whole command malformed: the side is the seat's, never the message's
  if (!onlyKeys(v, ['type', 'slot', 'lane', 'pos', 'lat', 'point'])) return null
  switch (v.type) {
    case 'launch': {
      if (!isInt(v.slot, 0, 15) || !isLane(v.lane) || !isNum(v.pos, 0, 1000)) return null
      if (v.lat !== undefined && !isNum(v.lat, -1, 1)) return null
      return { type: 'launch', slot: v.slot, lane: v.lane, pos: v.pos, ...(v.lat !== undefined ? { lat: v.lat as number } : {}) }
    }
    case 'ability': {
      if (!isInt(v.slot, 0, 15)) return null
      if (v.point !== undefined && !isNum(v.point, 0, 1000)) return null
      if (v.lane !== undefined && !isLane(v.lane)) return null
      return { type: 'ability', slot: v.slot, ...(v.point !== undefined ? { point: v.point as number } : {}), ...(v.lane !== undefined ? { lane: v.lane as Lane } : {}) }
    }
    case 'tactic': {
      if (v.slot !== 'main' && v.slot !== 'sub') return null
      if (v.point !== undefined && !isNum(v.point, 0, 1000)) return null
      if (v.lane !== undefined && !isLane(v.lane)) return null
      return { type: 'tactic', slot: v.slot, ...(v.lane !== undefined ? { lane: v.lane as Lane } : {}), ...(v.point !== undefined ? { point: v.point as number } : {}) }
    }
    case 'relocate': return isInt(v.slot, 0, 15) ? { type: 'relocate', slot: v.slot } : null
    case 'overdrive': return onlyKeys(v, ['type']) ? { type: 'overdrive' } : null
    default: return null
  }
}

/** Schema check of one decoded client message. Returns the message rebuilt from known fields only, or null. */
export function parseClientMsg(v: unknown): ClientMsg | null {
  if (!isObj(v) || typeof v.t !== 'string') return null
  switch (v.t) {
    case 'hello': return isInt(v.v, 0, 1e6) && (v.token === undefined || isStr(v.token, 128, 16)) ? { t: 'hello', v: v.v, ...(v.token !== undefined ? { token: v.token as string } : {}), ...(v.films === true ? { films: true } : {}) } : null
    case 'register': case 'login': case 'upgrade': return isStr(v.name, 64) && isStr(v.pass, 256) ? { t: v.t, name: v.name, pass: v.pass } : null
    case 'guest': return v.name === undefined || isStr(v.name, 64) ? { t: 'guest', ...(v.name !== undefined ? { name: v.name as string } : {}) } : null
    case 'logout': case 'getProfile': case 'queueCancel': case 'roomLeave': case 'leaderboard': case 'concede': case 'resync': return { t: v.t }
    case 'chooseStarter': case 'deleteDeck': case 'selectDeck': case 'claimReward': case 'claimMission': case 'craft': return isId(v.id) ? { t: v.t, id: v.id } : null
    case 'importSave': return isObj(v.save) ? { t: 'importSave', save: v.save } : null
    case 'saveDeck': {
      const d = v.deck
      if (!isObj(d) || !isId(d.id) || !isStr(d.name, LIMITS.deckNameMax) || !isDeckShape(d.deck)) return null
      return { t: 'saveDeck', deck: { id: d.id, name: d.name, deck: d.deck }, ...(v.select === true ? { select: true } : {}) }
    }
    case 'queue': return (v.mode === 'casual' || v.mode === 'ranked') && isDeckShape(v.deck) ? { t: 'queue', mode: v.mode, deck: v.deck, ...(v.fillAi === true ? { fillAi: true } : {}) } : null
    case 'fillAnswer': case 'rematch': return typeof v.accept === 'boolean' ? { t: v.t, accept: v.accept } : null
    case 'roomCreate': return isDeckShape(v.deck) ? { t: 'roomCreate', deck: v.deck } : null
    case 'roomJoin': return isStr(v.code, 12, 1) && isDeckShape(v.deck) ? { t: 'roomJoin', code: v.code, deck: v.deck } : null
    case 'cmd': { const c = cleanCommand(v.c); return isInt(v.seq, 0, 2 ** 31) && c ? { t: 'cmd', seq: v.seq, c } : null }
    case 'strikeIntent': return isInt(v.seq, 0, 2 ** 31) && isInt(v.slot, 0, 15) && (v.partner === undefined || isInt(v.partner, 0, 15)) ? { t: 'strikeIntent', seq: v.seq, slot: v.slot, ...(v.partner !== undefined ? { partner: v.partner as number } : {}) } : null
    case 'filmDone': return isInt(v.id, 0, 2 ** 31) && typeof v.skip === 'boolean' ? { t: 'filmDone', id: v.id, skip: v.skip } : null
    case 'promptAnswer': return isInt(v.id, 0, 2 ** 31) ? { t: 'promptAnswer', id: v.id } : null
    case 'ping': return isNum(v.c, 0, 1e16) ? { t: 'ping', c: v.c } : null
    case 'ack': return isInt(v.n, 0, 2 ** 31) ? { t: 'ack', n: v.n } : null
    default: return null
  }
}

/** The timing a press at `elapsedMs` into a ring of `durationMs` earns. */
export function judgeTiming(elapsedMs: number, durationMs: number, ring: Ring): Timing {
  if (!(durationMs > 0) || elapsedMs < 0 || elapsedMs > durationMs) return 'miss'
  const d = Math.abs(elapsedMs / durationMs - ring.sweet)
  return d <= ring.perfect ? 'perfect' : d <= ring.good ? 'good' : 'miss'
}
/** Where in the ring's run (ms) a press should land to earn `timing` (used by bots and tests). */
export function pressAtFor(timing: Timing, durationMs: number, ring: Ring): number {
  if (timing === 'perfect') return durationMs * ring.sweet
  if (timing === 'good') return durationMs * (ring.sweet - (ring.perfect + ring.good) / 2)
  return durationMs * Math.max(0, ring.sweet - ring.good - 0.2)
}
