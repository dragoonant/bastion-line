// What the match HUD renders from. The controller writes here once per engine tick; React reads it.
import { create } from 'zustand'
import type { Lane, Side, State, Timing } from '../../engine'

export interface FeedItem { id: number; text: string; side: Side | null; big: boolean }
export type Targeting =
  | { kind: 'launch'; slot: number }
  | { kind: 'ability'; slot: number; mode: 'point' | 'anywhere' }
  | { kind: 'tactic'; slot: 'main' | 'sub'; mode: 'lane' | 'point' }
/** A timing ring on screen: the player's Strike wind-up, or a brace against the AI's Strike. */
export interface Aim { kind: 'strike' | 'brace'; slot: number; name: string; startedAt: number; duration: number; result: Timing | null }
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
  aim: Aim | null
  held: boolean
  paused: boolean
  over: boolean
  ready: boolean
  coach: string | null
  flash: { id: number; text: string; tone: 'good' | 'bad' | 'warn' } | null
}
export const initialUi = (): MatchUi => ({
  state: null, feed: [], toast: null, targeting: null, cursor: { lane: 0, x: 30, lat: 0, live: false }, inbound: [], selected: null, aim: null, held: false, paused: false, over: false, ready: false, coach: null, flash: null,
})
export const useMatch = create<MatchUi>(() => initialUi())
