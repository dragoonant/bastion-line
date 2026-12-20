// Shape of public/audio/manifest.json (written by tools/audio/gen-audio.mjs) and its loader.
export type Category = 'ui' | 'sfx' | 'voice'
export interface CueEntry {
  category: Category
  /** Preload group: which screens fetch this cue ahead of time (see `preload`). */
  group: string
  volume: number
  /** Shortest time between two plays of this cue. */
  minGapMs?: number
  /** Most copies of this cue sounding at once. */
  maxVoices?: number
  /** Takes; one is picked at random, never the same twice running. Paths are relative to the manifest. */
  files: string[]
  /** For a sustained bed played with `loop(cue, true)`. Seconds inside the file. */
  loop?: { start: number; end: number }
  /** Cues played with this one (an announcer line with an event sound). */
  also?: string[]
  voice?: string
  text?: string
  prompt?: string
}
export interface TrackEntry {
  file: string
  volume: number
  duration: number
  bpm: number
  key?: string
  /** A one-shot: plays once, then the state's loop takes over. */
  sting?: boolean
  /** Loop points in seconds inside the file. The file carries a little pre- and post-roll around them. */
  loopStart?: number
  loopEnd?: number
  /** Measured beat length in seconds; lets a change of state land on a beat. */
  beat?: number
  prompt?: string
}
export interface StateEntry {
  loops: string[]
  intro?: string
  /** Entering this state waits for the playing track's next beat (same tempo and key by design). */
  onBeat?: boolean
  /** A cue played on entering this state from another screen (the launch signal at match start). */
  enterCue?: string
  /** Cue name -> sting played first when that cue was the last outcome (victory, defeat). */
  stings?: Record<string, string>
}
export interface AudioManifest {
  version: number
  preload: Record<string, string[]>
  states: Record<string, StateEntry>
  music: Record<string, TrackEntry>
  cues: Record<string, CueEntry>
}

export const EMPTY_MANIFEST: AudioManifest = { version: 1, preload: {}, states: {}, music: {}, cues: {} }

/** Never rejects: a missing or broken manifest gives an empty one, and every cue becomes a no-op. */
export async function loadManifest(base: string, fetcher: typeof fetch | undefined = globalThis.fetch): Promise<AudioManifest> {
  if (!fetcher) return EMPTY_MANIFEST
  try {
    const r = await fetcher(base + 'manifest.json')
    if (!r.ok) return EMPTY_MANIFEST
    const m = (await r.json()) as Partial<AudioManifest>
    return { version: m.version ?? 1, preload: m.preload ?? {}, states: m.states ?? {}, music: m.music ?? {}, cues: m.cues ?? {} }
  } catch {
    return EMPTY_MANIFEST
  }
}

/** Random take that is not the one played last (when there is a choice). */
export function pickTake(count: number, last: number | undefined, rnd: () => number = Math.random): number {
  if (count <= 1) return 0
  if (last === undefined || last < 0 || last >= count) return Math.min(count - 1, Math.floor(rnd() * count))
  const i = Math.min(count - 2, Math.floor(rnd() * (count - 1)))
  return i >= last ? i + 1 : i
}
