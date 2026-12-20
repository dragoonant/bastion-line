// The Web Audio player behind the seam in ../audio.ts. One AudioContext, created on the first input (browsers refuse
// sound before that; iOS only honours touchend / pointerup / click, so the listeners stay for the session).
// Everything here is a no-op when there is no AudioContext, no manifest or a file is missing.
import type { AudioBackend, MusicState, Volumes } from '../audio'
import { EMPTY_MANIFEST, loadManifest, pickTake, type AudioManifest, type CueEntry } from './manifest'
import { MusicDirector } from './musicDirector'

const DUCK_LEVEL = 0.32
const LATE_MS = 250 // a sound whose file arrives later than this after it was asked for is dropped, not played late
const DEFAULT_MAX_VOICES = 4
const VOICE_QUEUE = 2
const OUTCOMES = new Set(['match.win', 'match.loss', 'match.draw'])

type Ctor = new () => AudioContext
export interface WebAudioOptions {
  /** Folder that holds manifest.json, with a trailing slash. */
  base?: string
  fetch?: typeof fetch
  AudioContext?: Ctor
  /** Event target for the unlock listeners (the window). */
  target?: Pick<EventTarget, 'addEventListener'> | null
  now?: () => number
}
export interface WebAudioBackend extends AudioBackend {
  loop(cue: string, on: boolean): void
  preload(state: MusicState): void
  /** True once a context exists and is running. */
  unlocked(): boolean
  manifest(): AudioManifest
  /** What is going on right now, for the debug hook and e2e. */
  debug(): { context: string; state: MusicState; tracks: string[]; fired: number; muted: boolean }
  ready: Promise<void>
}

export function createWebAudioBackend(o: WebAudioOptions = {}): WebAudioBackend {
  const g = globalThis as { AudioContext?: Ctor; webkitAudioContext?: Ctor; window?: EventTarget; document?: Document }
  const Ctx = o.AudioContext ?? g.AudioContext ?? g.webkitAudioContext
  const fetcher = o.fetch ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined)
  const base = o.base ?? 'audio/'
  const now = o.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()))
  const target = o.target === undefined ? g.window ?? null : o.target

  let manifest: AudioManifest = EMPTY_MANIFEST
  let ctx: AudioContext | null = null
  let master: GainNode | null = null, musicBus: GainNode | null = null, duckBus: GainNode | null = null, fxBus: GainNode | null = null, voiceBus: GainNode | null = null
  let director: MusicDirector | null = null
  let vol: Volumes = { master: 0.8, music: 0.6, effects: 0.8 }
  let state: MusicState = 'silent'
  let outcome: string | undefined
  let held = false, speaking = 0, fired = 0
  const bytes = new Map<string, Promise<ArrayBuffer | null>>()
  const buffers = new Map<string, Promise<AudioBuffer | null>>()
  const lastPlayed = new Map<string, number>()
  const lastTake = new Map<string, number>()
  const active = new Map<string, number>()
  const loops = new Map<string, { src: AudioBufferSourceNode; gain: GainNode }>()
  const wanted = new Set<string>()
  const voiceQueue: { cue: string; at: number }[] = []

  const fetchBytes = (file: string): Promise<ArrayBuffer | null> => {
    let p = bytes.get(file)
    if (!p) {
      p = !fetcher ? Promise.resolve(null) : fetcher(base + file).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null)
      bytes.set(file, p)
    }
    return p
  }
  const buffer = (file: string): Promise<AudioBuffer | null> => {
    if (!ctx) return Promise.resolve(null)
    let p = buffers.get(file)
    if (!p) {
      const c = ctx
      p = fetchBytes(file).then((b) => (b ? c.decodeAudioData(b.slice(0)) : null)).catch(() => null)
      buffers.set(file, p)
    }
    return p
  }

  const applyVolumes = (): void => {
    if (!ctx || !master || !musicBus || !fxBus || !voiceBus) return
    const t = ctx.currentTime
    const clamp = (x: number | undefined, d: number) => Math.min(1, Math.max(0, typeof x === 'number' && Number.isFinite(x) ? x : d))
    master.gain.setTargetAtTime(vol.muted ? 0 : clamp(vol.master, 0.8), t, 0.03)
    musicBus.gain.setTargetAtTime(clamp(vol.music, 0.6), t, 0.03)
    fxBus.gain.setTargetAtTime(clamp(vol.effects, 0.8), t, 0.03)
    voiceBus.gain.setTargetAtTime(clamp(vol.voice, clamp(vol.effects, 0.8)), t, 0.03)
  }
  const applyDuck = (): void => {
    if (!ctx || !duckBus) return
    const on = held || speaking > 0
    duckBus.gain.setTargetAtTime(on ? DUCK_LEVEL : 1, ctx.currentTime, on ? 0.05 : 0.25)
  }

  const unlock = (): void => {
    if (!Ctx) return
    try {
      if (!ctx) {
        ctx = new Ctx()
        master = ctx.createGain(); musicBus = ctx.createGain(); duckBus = ctx.createGain(); fxBus = ctx.createGain(); voiceBus = ctx.createGain()
        musicBus.connect(duckBus); duckBus.connect(master); fxBus.connect(master); voiceBus.connect(master); master.connect(ctx.destination)
        applyVolumes()
        director = new MusicDirector(ctx, musicBus, manifest, buffer)
        director.set(state, outcome)
        for (const c of wanted) startLoop(c)
        api.preload(state)
      }
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
    } catch { ctx = null; director = null }
  }
  if (target && Ctx) for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) target.addEventListener(ev, unlock, { passive: true, capture: true } as AddEventListenerOptions)
  g.document?.addEventListener?.('visibilitychange', () => {
    if (!ctx) return
    if (g.document!.hidden) void ctx.suspend().catch(() => {})
    else void ctx.resume().catch(() => {})
  })

  const fire = (cue: string, e: CueEntry, b: AudioBuffer): void => {
    if (!ctx || !fxBus || !voiceBus) return
    try {
      const src = ctx.createBufferSource()
      src.buffer = b
      if (e.category === 'sfx' && !e.loop) src.playbackRate.value = 0.97 + Math.random() * 0.06
      const gain = ctx.createGain()
      gain.gain.value = e.volume
      src.connect(gain); gain.connect(e.category === 'voice' ? voiceBus : fxBus)
      active.set(cue, (active.get(cue) ?? 0) + 1)
      if (e.category === 'voice') { speaking++; applyDuck() }
      src.onended = () => {
        active.set(cue, Math.max(0, (active.get(cue) ?? 1) - 1))
        try { gain.disconnect() } catch { /* gone */ }
        if (e.category === 'voice') { speaking = Math.max(0, speaking - 1); applyDuck(); nextVoice() }
      }
      src.start()
      fired++
    } catch { /* never let a sound break the game */ }
  }
  const nextVoice = (): void => {
    while (voiceQueue.length && speaking === 0) {
      const q = voiceQueue.shift()!
      if (now() - q.at < 4000) { play(q.cue, true); break }
    }
  }
  const play = (cue: string, fromQueue = false): void => {
    const e = manifest.cues[cue]
    if (!e || !e.files.length) return
    if (!fromQueue && e.also) for (const a of e.also) if (a !== cue) setTimeout(() => play(a), manifest.cues[a]?.category === 'voice' ? 350 : 0)
    if (!ctx || ctx.state !== 'running' || vol.muted) return
    const t = now()
    if (e.category === 'voice' && speaking > 0) {
      if (!voiceQueue.some((q) => q.cue === cue)) { voiceQueue.push({ cue, at: t }); while (voiceQueue.length > VOICE_QUEUE) voiceQueue.shift() }
      return
    }
    const last = lastPlayed.get(cue)
    if (!fromQueue && e.minGapMs && last !== undefined && t - last < e.minGapMs) return
    if ((active.get(cue) ?? 0) >= (e.maxVoices ?? DEFAULT_MAX_VOICES)) return
    lastPlayed.set(cue, t)
    const take = pickTake(e.files.length, lastTake.get(cue))
    lastTake.set(cue, take)
    void buffer(e.files[take]!).then((b) => { if (b && now() - t <= LATE_MS) fire(cue, e, b) })
  }

  const startLoop = (cue: string): void => {
    const e = manifest.cues[cue]
    if (!ctx || !fxBus || !e || !e.files.length || loops.has(cue)) return
    const c = ctx, bus = fxBus
    void buffer(e.files[0]!).then((b) => {
      if (!b || !wanted.has(cue) || loops.has(cue)) return
      try {
        const src = c.createBufferSource(); src.buffer = b; src.loop = true
        if (e.loop) { src.loopStart = e.loop.start; src.loopEnd = Math.min(e.loop.end, b.duration) }
        const gain = c.createGain(); gain.gain.setValueAtTime(0, c.currentTime); gain.gain.linearRampToValueAtTime(e.volume, c.currentTime + 0.15)
        src.connect(gain); gain.connect(bus); src.start(c.currentTime, e.loop?.start ?? 0)
        loops.set(cue, { src, gain })
      } catch { /* skip */ }
    })
  }

  const api: WebAudioBackend = {
    play(cue) {
      if (OUTCOMES.has(cue)) outcome = cue
      play(cue)
    },
    music(s) {
      const prev = state
      state = s
      if (s === 'match') outcome = undefined
      const enter = manifest.states[s]?.enterCue
      if (enter && prev !== 'surge' && prev !== s) play(enter)
      api.preload(s)
      director?.set(s, outcome)
    },
    duck(on) { held = on; applyDuck() },
    volumes(v) { vol = { ...v }; applyVolumes(); if (vol.muted) for (const c of [...loops.keys()]) api.loop(c, false) },
    loop(cue, on) {
      if (on) { wanted.add(cue); startLoop(cue); return }
      wanted.delete(cue)
      const l = loops.get(cue)
      if (!l || !ctx) return
      loops.delete(cue)
      try { l.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.06); l.src.stop(ctx.currentTime + 0.4) } catch { /* stopped */ }
    },
    preload(s) {
      const groups = new Set(manifest.preload[s] ?? [])
      for (const e of Object.values(manifest.cues)) if (groups.has(e.group)) for (const f of e.files) void fetchBytes(f)
      const def = manifest.states[s]
      if (def) for (const id of [...def.loops, def.intro, ...Object.values(def.stings ?? {})]) { const t = id ? manifest.music[id] : undefined; if (t) void fetchBytes(t.file) }
    },
    unlocked: () => ctx !== null && ctx.state === 'running',
    manifest: () => manifest,
    debug: () => ({ context: ctx?.state ?? 'none', state, tracks: director?.playing() ?? [], fired, muted: vol.muted === true }),
    ready: Promise.resolve(),
  }
  api.ready = loadManifest(base, fetcher).then((m) => {
    manifest = m
    if (ctx && musicBus) { director?.stop(); director = new MusicDirector(ctx, musicBus, manifest, buffer); director.set(state, outcome) }
    api.preload(state)
  })
  return api
}
