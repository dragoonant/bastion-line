// Audio seam (D15). Named cues the client calls from the right places; every cue is a no-op until sound
// files exist. When they do, register a player with `setAudioBackend` and nothing else has to change.
export type Cue =
  | 'ui.click' | 'ui.back' | 'ui.arm' | 'ui.deny' | 'ui.confirm' | 'ui.inspect'
  | 'launch.own' | 'launch.enemy' | 'hit.light' | 'hit.crit' | 'hit.structure' | 'downed'
  | 'ability' | 'tactic' | 'strike.windup' | 'strike.perfect' | 'strike.good' | 'strike.miss' | 'brace.prompt' | 'brace.perfect' | 'brace.good' | 'brace.miss'
  | 'supply.tick' | 'bastion.fallen' | 'carrier.exposed' | 'surge' | 'match.win' | 'match.loss' | 'match.draw'
export type MusicState = 'title' | 'deck' | 'match' | 'surge' | 'result' | 'silent'
export interface Volumes { master: number; music: number; effects: number }
export interface AudioBackend {
  play(cue: Cue): void
  music(state: MusicState): void
  duck(on: boolean): void
  volumes(v: Volumes): void
}

let backend: AudioBackend | null = null
let musicState: MusicState = 'silent'
let vol: Volumes = { master: 0.8, music: 0.6, effects: 0.8 }
/** Rule 34: several cues can land in one tick; a frequent cue is rate-limited so it never stacks. */
const last = new Map<Cue, number>()
const MIN_GAP_MS: Partial<Record<Cue, number>> = { 'hit.light': 90, 'hit.crit': 120, 'hit.structure': 120, 'supply.tick': 400 }
export const played: Cue[] = [] // the last cues, for tests and the debug hook

export function setAudioBackend(b: AudioBackend | null): void { backend = b; b?.volumes(vol); b?.music(musicState) }
export function cue(c: Cue): void {
  const now = typeof performance !== 'undefined' ? performance.now() : 0
  const gap = MIN_GAP_MS[c]
  if (gap !== undefined) { const t = last.get(c); if (t !== undefined && now - t < gap) return; last.set(c, now) }
  played.push(c); if (played.length > 64) played.shift()
  backend?.play(c)
}
export function music(state: MusicState): void { if (state === musicState) return; musicState = state; backend?.music(state) }
export function duck(on: boolean): void { backend?.duck(on) }
export function setVolumes(v: Volumes): void { vol = { ...v }; backend?.volumes(vol) }
export const currentMusic = (): MusicState => musicState
