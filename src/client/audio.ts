// Audio seam (D15). Named cues the client calls from the right places. In a browser the Web Audio player in
// ./audio/webAudio.ts is installed behind it and plays the files listed in public/audio/manifest.json; with no
// AudioContext (tests, server) or no files every call is a no-op. Cue names are the manifest's keys.
import { createWebAudioBackend, type WebAudioBackend } from './audio/webAudio'

export type Cue =
  | 'ui.click' | 'ui.back' | 'ui.arm' | 'ui.deny' | 'ui.confirm' | 'ui.inspect' | 'ui.hover' | 'ui.drop' | 'ui.save'
  | 'launch.own' | 'launch.enemy' | 'launch.whoosh' | 'launch.land' | 'move.steps'
  | 'hit.light' | 'hit.crit' | 'hit.structure' | 'hit.dodge' | 'hit.flinch' | 'downed'
  | 'weapon.beam' | 'weapon.autocannon' | 'weapon.howitzer' | 'weapon.howitzer.impact' | 'weapon.missile' | 'weapon.blade.swing' | 'weapon.blade.hit'
  | 'weapon.drill' | 'weapon.lance' | 'weapon.shield' | 'weapon.deflect'
  | 'status.stun' | 'status.slow' | 'status.mark' | 'status.stealth' | 'status.taunt' | 'status.heal' | 'barrier.up' | 'barrier.down' | 'summon.deploy' | 'repair.done'
  | 'ability' | 'tactic' | 'strike.joint' | 'overdrive' | 'lock.on' | 'strike.segment' | 'strike.windup' | 'strike.perfect' | 'strike.good' | 'strike.miss' | 'strike.impact.small' | 'strike.impact.medium' | 'strike.impact.large'
  | 'brace.prompt' | 'brace.perfect' | 'brace.good' | 'brace.miss'
  | 'supply.tick' | 'supply.ready' | 'bastion.hit' | 'bastion.fallen' | 'carrier.hit' | 'carrier.alarm' | 'carrier.exposed' | 'carrier.destroyed'
  | 'surge' | 'match.start' | 'match.win' | 'match.loss' | 'match.draw'
  | 'reward.line' | 'reward.veteran' | 'reward.elite' | 'reward.ace' | 'reward.legend' | 'progress.levelup' | 'progress.parts' | 'progress.craft'
/** A voice line: `vo.officer.<line>` for the launch officer, `vo.<operator>.<line>` for an Operator. */
export type VoiceCue = `vo.${string}`
/** Sustained beds started and stopped with `loop`. */
export type LoopCue = 'move.thruster'
export type MusicState = 'title' | 'deck' | 'match' | 'surge' | 'result' | 'silent'
/** `voice` falls back to `effects`; `muted` silences everything without losing the levels. */
export interface Volumes { master: number; music: number; effects: number; voice?: number; muted?: boolean }
export interface AudioBackend {
  play(cue: Cue | VoiceCue): void
  music(state: MusicState): void
  duck(on: boolean): void
  volumes(v: Volumes): void
  loop?(cue: LoopCue, on: boolean): void
}

let backend: AudioBackend | null = null
let musicState: MusicState = 'silent'
let vol: Volumes = { master: 0.8, music: 0.6, effects: 0.8 }
let mutedFlag = false
/** Rule 34: several cues can land in one tick; a frequent cue is rate-limited so it never stacks. */
const last = new Map<string, number>()
const MIN_GAP_MS: Partial<Record<Cue, number>> = { 'hit.light': 90, 'hit.crit': 120, 'hit.structure': 120, 'supply.tick': 400 }
export const played: (Cue | VoiceCue)[] = [] // the last cues, for tests and the debug hook

export function setAudioBackend(b: AudioBackend | null): void { backend = b; b?.volumes(vol); b?.music(musicState) }
export function cue(c: Cue | VoiceCue): void {
  const now = typeof performance !== 'undefined' ? performance.now() : 0
  const gap = MIN_GAP_MS[c as Cue]
  if (gap !== undefined) { const t = last.get(c); if (t !== undefined && now - t < gap) return; last.set(c, now) }
  played.push(c); if (played.length > 64) played.shift()
  backend?.play(c)
}
/** A launch-officer or Operator line. Lines queue behind each other and duck the music while they play. */
export const say = (line: VoiceCue): void => cue(line)
export function music(state: MusicState): void { if (state === musicState) return; musicState = state; backend?.music(state) }
export function duck(on: boolean): void { backend?.duck(on) }
export function loop(c: LoopCue, on: boolean): void { backend?.loop?.(c, on) }
export function setVolumes(v: Volumes): void { vol = { master: v.master, music: v.music, effects: v.effects, voice: v.voice, muted: v.muted ?? mutedFlag }; backend?.volumes(vol) }
/** A mute that survives later `setVolumes` calls from a settings object that has no `muted` field. */
export function setMuted(muted: boolean): void { mutedFlag = muted; setVolumes({ ...vol, muted }) }
export const currentMusic = (): MusicState => musicState

/** The installed Web Audio player, if any (debugging). */
export let webAudio: WebAudioBackend | null = null
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const env = (import.meta as { env?: { BASE_URL?: string } }).env
  webAudio = createWebAudioBackend({ base: `${env?.BASE_URL ?? '/'}audio/` })
  setAudioBackend(webAudio)
  ;(window as { __bastionAudio?: WebAudioBackend }).__bastionAudio = webAudio // debug and e2e hook
}
