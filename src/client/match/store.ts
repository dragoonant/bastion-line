// What the match HUD renders from. The controller writes here once per engine tick; React reads it.
import type { TutorView } from '../tutorial/script'
import type { Hint } from './hints'
import { create } from 'zustand'
import type { Lane, Side, State, Timing } from '../../engine'
import type { CameraPreset } from '../../scene/types'

export interface FeedItem { id: number; text: string; side: Side | null; big: boolean }
export type Targeting =
  | { kind: 'launch'; slot: number }
  | { kind: 'ability'; slot: number; mode: 'point' | 'anywhere' }
  | { kind: 'tactic'; slot: 'main' | 'sub'; mode: 'lane' | 'point' }
/** A timing ring on screen: the player's Strike wind-up, or a brace against the AI's Strike. */
export interface Aim { kind: 'strike' | 'brace'; slot: number; name: string; startedAt: number; duration: number; result: Timing | null; /** network play: the press went to the server, which judges it */ pressed?: boolean; /** JOINT-1: a Joint Strike's ring; `partner` is the second machine's slot */ joint?: boolean; partner?: number }
export interface RingAnchors { /** which beat of the cut-in is on screen */ stage: 'attacker' | 'defender' | 'impact'; strike: { x: number; y: number; r: number }; brace: { x: number; y: number; r: number } }
/** Network play: the opponent's connection (`until` = local time their return window ends). */
export interface OppState { connected: boolean; until: number }
/** The point being aimed at: lane, position along it, sideways offset (-1..1 across the lane, display only); `live` while a pointer drives it. */
export interface Cursor { lane: Lane; x: number; lat: number; live: boolean }
export interface InboundMark { id: number; side: Side; lane: Lane; x: number; landsAtTick: number }

export interface MatchUi {
  state: State | null
  feed: FeedItem[]
  toast: { id: number; text: string } | null
  targeting: Targeting | null
  cursor: Cursor
  inbound: InboundMark[]
  selected: number | null
  /** camera follow: the slot of the machine the view tracks (null = the player's own view) */
  following: number | null
  /** whose machine `following` names: a tap on the field can follow an enemy too */
  followSide: Side
  /** the camera shot on screen: 'commander' is the player's own view; the rest are the View buttons' fixed shots */
  cam: CameraPreset
  aim: Aim | null
  held: boolean
  paused: boolean
  /** a kill-cam has the screen (the match clock is held in local play) */
  killCam: boolean
  over: boolean
  /** network play only: null in a local match */
  opp: OppState | null
  /** where the scene's Strike cut-in wants the timing rings (CSS pixels of the scene host); null when no cut-in plays */
  anchors: RingAnchors | null
  /** network play: how the server closed the match (it may end without the engine's own end: concede, forfeit) */
  verdict: 'win' | 'loss' | 'draw' | null
  /** true when the clock runs on a server: no pause, concede asks first */
  remote: boolean
  ready: boolean
  coach: string | null
  /** the live coach tip on screen (matches against the AI only) */
  hint: Hint | null
  /** the guided first match's current step (null in every other match) */
  tutor: TutorView | null
  flash: { id: number; text: string; tone: 'good' | 'bad' | 'warn' } | null
}
export const initialUi = (): MatchUi => ({
  hint: null, tutor: null,
  state: null, feed: [], toast: null, targeting: null, cursor: { lane: 0, x: 30, lat: 0, live: false }, inbound: [], selected: null, following: null, followSide: 'A', cam: 'commander', aim: null, held: false, paused: false, killCam: false, over: false, opp: null, anchors: null, verdict: null, remote: false, ready: false, coach: null, flash: null,
})
export const useMatch = create<MatchUi>(() => initialUi())
