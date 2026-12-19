// Music director: one state at a time (title, deck, match, surge, result), crossfades between them, optional intro
// and outcome stings, loop points from the manifest, and beat-aligned entry for states marked `onBeat` (the Surge
// track shares tempo and key with the battle loops, so the change lands in time).
import type { AudioManifest, TrackEntry } from './manifest'

interface Voice { id: string; track: TrackEntry; src: AudioBufferSourceNode; gain: GainNode; startedAt: number; looping: boolean }
export type BufferLoader = (file: string) => Promise<AudioBuffer | null>

const FADE = 1.2
const VARIANT_AFTER_LOOPS = 2

export class MusicDirector {
  private voices: Voice[] = []
  private token = 0
  private state = 'silent'
  private lastLoop = new Map<string, string>()
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(private ctx: AudioContext, private out: AudioNode, private manifest: AudioManifest, private load: BufferLoader) {}

  current(): string { return this.state }
  playing(): string[] { return this.voices.map((v) => v.id) }

  /** `outcome` is the last result cue (`match.win` ...), used to choose a sting for the result state. */
  set(state: string, outcome?: string): void {
    if (state === this.state) return
    const from = this.state
    this.state = state
    const my = ++this.token
    if (this.timer) { clearTimeout(this.timer); this.timer = null }
    const def = this.manifest.states[state]
    if (!def || (!def.loops.length && !def.intro)) { this.fadeOutAll(FADE); return }
    const loopId = this.nextLoop(state, def.loops)
    const stingId = (outcome && def.stings?.[outcome]) || (from !== 'surge' ? def.intro : undefined)
    const beatSync = def.onBeat === true || this.manifest.states[from]?.onBeat === true
    void this.enter(my, state, loopId, stingId, beatSync)
  }

  stop(): void { this.token++; this.state = 'silent'; if (this.timer) clearTimeout(this.timer); this.timer = null; this.fadeOutAll(0.3) }

  private nextLoop(state: string, loops: string[]): string | undefined {
    if (!loops.length) return undefined
    const last = this.lastLoop.get(state)
    const i = last === undefined ? Math.floor(Math.random() * loops.length) : (loops.indexOf(last) + 1) % loops.length
    const id = loops[i]!
    this.lastLoop.set(state, id)
    return id
  }

  private async enter(my: number, state: string, loopId: string | undefined, stingId: string | undefined, beatSync: boolean): Promise<void> {
    const loopT = loopId ? this.manifest.music[loopId] : undefined
    const stingT = stingId ? this.manifest.music[stingId] : undefined
    const [loopB, stingB] = await Promise.all([loopT ? this.load(loopT.file) : null, stingT ? this.load(stingT.file) : null])
    if (my !== this.token) return
    const now = this.ctx.currentTime
    if (stingT && stingB) {
      this.fadeOutAll(0.6)
      this.start('sting:' + stingId, stingT, stingB, now + 0.05, 0.05, false)
      if (loopT && loopB && loopId) {
        const at = now + Math.max(0.5, stingB.duration - 1.5)
        this.start(loopId, loopT, loopB, at, 1.5, true)
        this.scheduleVariant(my, state, loopT, loopB, at)
      }
      return
    }
    if (!loopT || !loopB || !loopId) { this.fadeOutAll(FADE); return }
    let at = now + 0.03
    let fadeIn = FADE, fadeOut = FADE
    const cur = [...this.voices].reverse().find((v) => v.looping && v.track.beat) // the newest loop, not one that is fading out
    if (beatSync && cur && loopT.beat) {
      const beat = cur.track.beat!
      const into = (((now - cur.startedAt) % beat) + beat) % beat
      let wait = beat - into
      if (wait < 0.06) wait += beat
      at = now + wait
      fadeIn = 0.25
      fadeOut = 1
    }
    this.fadeOutAll(fadeOut, at)
    this.start(loopId, loopT, loopB, at, fadeIn, true)
    this.scheduleVariant(my, state, loopT, loopB, at)
  }

  /** After a couple of passes, move to the state's next loop variant (if it has one) so a long match does not repeat. */
  private scheduleVariant(my: number, state: string, t: TrackEntry, b: AudioBuffer, startAt: number): void {
    const def = this.manifest.states[state]
    if (!def || def.loops.length < 2) return
    const len = (t.loopEnd ?? b.duration) - (t.loopStart ?? 0)
    const ms = (startAt - this.ctx.currentTime + len * VARIANT_AFTER_LOOPS) * 1000 - 400
    this.timer = setTimeout(() => {
      if (my !== this.token) return
      const next = this.nextLoop(state, def.loops)
      void this.enter(my, state, next, undefined, true)
    }, Math.max(1000, ms))
  }

  private start(id: string, t: TrackEntry, b: AudioBuffer, at: number, fadeIn: number, loop: boolean): void {
    try {
      const src = this.ctx.createBufferSource()
      src.buffer = b
      const gain = this.ctx.createGain()
      gain.gain.setValueAtTime(0, at)
      gain.gain.linearRampToValueAtTime(t.volume, at + Math.max(0.01, fadeIn))
      src.connect(gain); gain.connect(this.out)
      const offset = loop ? Math.min(t.loopStart ?? 0, b.duration) : 0
      if (loop) { src.loop = true; src.loopStart = t.loopStart ?? 0; src.loopEnd = Math.min(t.loopEnd ?? b.duration, b.duration) }
      src.start(at, offset)
      const v: Voice = { id, track: t, src, gain, startedAt: at, looping: loop }
      this.voices.push(v)
      src.onended = () => { this.voices = this.voices.filter((x) => x !== v); try { gain.disconnect() } catch { /* gone */ } }
    } catch { /* a bad buffer is not worth a crash */ }
  }

  private fadeOutAll(seconds: number, at: number = this.ctx.currentTime): void {
    for (const v of this.voices) {
      try {
        v.gain.gain.cancelScheduledValues(at)
        v.gain.gain.setValueAtTime(v.startedAt > at ? 0 : v.gain.gain.value, at)
        v.gain.gain.linearRampToValueAtTime(0, at + seconds)
        v.src.stop(at + seconds + 0.05)
      } catch { /* already stopped */ }
    }
  }
}
