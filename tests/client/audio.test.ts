// Audio: the manifest only names files that exist, every cue the client calls is in the manifest, and the
// player is a no-op without an AudioContext.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { cue, duck, loop, music, played, say, setAudioBackend, setMuted, setVolumes, type AudioBackend } from '../../src/client/audio'
import { loadManifest, pickTake, type AudioManifest } from '../../src/client/audio/manifest'
import { MusicDirector } from '../../src/client/audio/musicDirector'
import { createWebAudioBackend } from '../../src/client/audio/webAudio'

const ROOT = path.resolve(__dirname, '..', '..')
const AUDIO = path.join(ROOT, 'public', 'audio')
const manifest = JSON.parse(readFileSync(path.join(AUDIO, 'manifest.json'), 'utf8')) as AudioManifest
const announcer = JSON.parse(readFileSync(path.join(ROOT, 'src', 'client', 'data', 'announcer.json'), 'utf8')) as { events: Record<string, { lines: Record<string, string[]> }> }
/** The bridge announcer's line ids: their text lives with the client, the tool reads it from there. */
const bridgeIds = new Set(Object.entries(announcer.events).flatMap(([event, e]) => Object.entries(e.lines).flatMap(([voice, lines]) => lines.map((_, i) => (voice === 'intercept' ? `vo.intercept.${event}.${i + 1}` : `vo.bridge.${voice}.${event}.${i + 1}`)))))
const prompts = JSON.parse(readFileSync(path.join(ROOT, 'tools', 'audio', 'prompts.json'), 'utf8')) as { sfx: Record<string, unknown>; music: Record<string, unknown>; lines: Record<string, unknown> }

function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) { const p = path.join(dir, f); if (statSync(p).isDirectory()) walk(p, out); else out.push(p) }
  return out
}

describe('audio manifest', () => {
  it('references only files that exist, and every shipped file is referenced', () => {
    const named = new Set<string>()
    for (const [name, c] of Object.entries(manifest.cues)) {
      expect(c.files.length, name).toBeGreaterThan(0)
      for (const f of c.files) { named.add(f); expect(existsSync(path.join(AUDIO, f)), `${name}: ${f}`).toBe(true) }
    }
    for (const [id, t] of Object.entries(manifest.music)) { named.add(t.file); expect(existsSync(path.join(AUDIO, t.file)), `${id}: ${t.file}`).toBe(true) }
    const onDisk = walk(AUDIO).filter((p) => p.endsWith('.mp3')).map((p) => path.relative(AUDIO, p).replace(/\\/g, '/'))
    expect(onDisk.filter((f) => !named.has(f))).toEqual([])
  })

  it('has sane entries: volumes, loop points inside the file, linked cues and state tracks that exist', () => {
    for (const [name, c] of Object.entries(manifest.cues)) {
      expect(c.volume, name).toBeGreaterThan(0)
      expect(c.volume, name).toBeLessThanOrEqual(1)
      expect(['ui', 'sfx', 'voice'], name).toContain(c.category)
      for (const a of c.also ?? []) expect(manifest.cues[a], `${name} also ${a}`).toBeDefined()
    }
    for (const [id, t] of Object.entries(manifest.music)) {
      if (t.sting) continue
      expect(t.loopStart, id).toBeGreaterThanOrEqual(0)
      expect(t.loopEnd!, id).toBeGreaterThan(t.loopStart! + 10)
      expect(t.loopEnd!, id).toBeLessThanOrEqual(t.duration + 0.01)
      expect(t.beat, id).toBeGreaterThan(0.2)
    }
    for (const [s, def] of Object.entries(manifest.states)) {
      for (const id of [...def.loops, def.intro, ...Object.values(def.stings ?? {})]) if (id) expect(manifest.music[id], `${s}: ${id}`).toBeDefined()
    }
    for (const s of ['title', 'deck', 'match', 'surge', 'result']) expect(manifest.states[s]?.loops.length, s).toBeGreaterThan(0)
  })

  it('carries the prompt for every cue and track, and every cue comes from prompts.json', () => {
    for (const [name, c] of Object.entries(manifest.cues)) {
      expect(c.prompt, name).toBeTruthy()
      expect(name in prompts.sfx || name in prompts.lines || bridgeIds.has(name), name).toBe(true)
    }
    for (const [id, t] of Object.entries(manifest.music)) { expect(t.prompt, id).toBeTruthy(); expect(id in prompts.music, id).toBe(true) }
  })

  it('ships under the size budget with no tags that could carry a name', () => {
    const files = walk(AUDIO).filter((p) => p.endsWith('.mp3'))
    const total = files.reduce((s, p) => s + statSync(p).size, 0)
    expect(total).toBeLessThan(40 * 1024 * 1024)
    for (const p of files) {
      const b = readFileSync(p)
      expect(b.subarray(0, 3).toString('latin1'), p).not.toBe('ID3')
      expect(b.subarray(b.length - 128, b.length - 125).toString('latin1'), p).not.toBe('TAG')
    }
  })
})

describe('cue names used by the client', () => {
  const src = walk(path.join(ROOT, 'src', 'client')).filter((p) => /\.tsx?$/.test(p))
  const seam = readFileSync(path.join(ROOT, 'src', 'client', 'audio.ts'), 'utf8')
  const union = [...seam.slice(seam.indexOf('export type Cue ='), seam.indexOf('/** A voice line')).matchAll(/'([a-z][\w.]*)'/g)].map((m) => m[1]!)
  const TIMINGS = ['perfect', 'good', 'miss']
  const CUE_LIKE = /^[a-z][a-z0-9]*(\.([a-z0-9_]+|\$\{[^}]+\}))+$/

  it('every member of the Cue type is in the manifest', () => {
    expect(union.length).toBeGreaterThan(25)
    expect(union.filter((c) => !manifest.cues[c])).toEqual([])
  })

  it('every cue(...) call in src/client names a cue in the manifest', () => {
    const used = new Set<string>()
    for (const file of src) {
      const text = readFileSync(file, 'utf8')
      for (const call of text.matchAll(/\bcue\(([^;\n]*?)\)(?=[\s;,})]|$)/gm)) {
        for (const lit of call[1]!.matchAll(/(['"`])((?:(?!\1).)+)\1/g)) {
          const s = lit[2]!
          if (!CUE_LIKE.test(s) && !union.includes(s)) continue
          if (s.includes('${')) for (const t of TIMINGS) used.add(s.replace(/\$\{[^}]+\}/, t))
          else used.add(s)
        }
      }
    }
    expect(used.size).toBeGreaterThan(15)
    expect([...used].filter((c) => !manifest.cues[c]).sort()).toEqual([])
  })
})

describe('audio player without an AudioContext', () => {
  it('is a no-op: nothing throws, nothing is fetched twice, nothing unlocks', async () => {
    const calls: string[] = []
    const fetcher = (async (url: string) => { calls.push(url); return { ok: true, json: async () => manifest, arrayBuffer: async () => new ArrayBuffer(8) } }) as unknown as typeof fetch
    const b = createWebAudioBackend({ base: 'audio/', fetch: fetcher, target: null })
    await b.ready
    expect(Object.keys(b.manifest().cues).length).toBeGreaterThan(50)
    expect(() => {
      b.volumes({ master: 1, music: 1, effects: 1 })
      b.music('title'); b.music('match'); b.music('surge'); b.music('result'); b.music('silent')
      b.play('ui.click'); b.play('hit.light'); b.play('match.win'); b.play('vo.officer.surge')
      b.duck(true); b.duck(false)
      b.loop('move.thruster', true); b.loop('move.thruster', false)
      b.volumes({ master: 1, music: 1, effects: 1, muted: true })
    }).not.toThrow()
    expect(b.unlocked()).toBe(false)
    expect(new Set(calls).size).toBe(calls.length) // preloading fetches each file once
  })

  it('survives a missing manifest and a failing network', async () => {
    const down = (async () => { throw new Error('offline') }) as unknown as typeof fetch
    expect(await loadManifest('audio/', down)).toEqual({ version: 1, preload: {}, states: {}, music: {}, cues: {} })
    const b = createWebAudioBackend({ fetch: down, target: null })
    await b.ready
    expect(() => { b.music('match'); b.play('downed'); b.duck(true) }).not.toThrow()
  })

  it('the seam forwards to a backend and stays silent without one', () => {
    setAudioBackend(null)
    expect(() => { cue('ui.click'); say('vo.officer.surge'); music('deck'); duck(true); loop('move.thruster', true); setMuted(true); setMuted(false) }).not.toThrow()
    const got: string[] = []
    const fake: AudioBackend = { play: (c) => got.push(`play ${c}`), music: (s) => got.push(`music ${s}`), duck: (on) => got.push(`duck ${on}`), volumes: (v) => got.push(`vol ${v.master} ${v.muted === true}`) }
    setAudioBackend(fake)
    cue('ui.confirm'); music('title'); setVolumes({ master: 0.5, music: 0.5, effects: 0.5 }); setMuted(true); setVolumes({ master: 0.4, music: 0.5, effects: 0.5 })
    expect(got).toContain('play ui.confirm')
    expect(got).toContain('music title')
    expect(got.at(-1)).toBe('vol 0.4 true') // a mute outlives a settings write
    expect(played.at(-1)).toBe('ui.confirm')
    setMuted(false); setAudioBackend(null)
  })
})

describe('take selection and the music director', () => {
  it('never repeats the take it played last', () => {
    for (const n of [2, 3, 4]) {
      let last: number | undefined
      for (let i = 0; i < 200; i++) { const t = pickTake(n, last); expect(t).toBeGreaterThanOrEqual(0); expect(t).toBeLessThan(n); if (last !== undefined) expect(t).not.toBe(last); last = t }
    }
    expect(pickTake(1, 0)).toBe(0)
  })

  it('walks title, deck, match, surge and result on a fake context, with a sting first where one is set', async () => {
    const started: { file: string; at: number; offset: number; loop: boolean }[] = []
    let t = 0
    const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} })
    const ctx = {
      get currentTime() { return t },
      createGain: () => ({ gain: param(), connect() {}, disconnect() {} }),
      createBufferSource: () => {
        const s = { buffer: null as { file: string } | null, loop: false, loopStart: 0, loopEnd: 0, onended: null, connect() {}, stop() {}, start(at: number, offset: number) { started.push({ file: s.buffer!.file, at, offset, loop: s.loop }) } }
        return s
      },
    } as unknown as AudioContext
    const load = async (file: string) => ({ file, duration: Object.values(manifest.music).find((m) => m.file === file)!.duration }) as unknown as AudioBuffer
    const d = new MusicDirector(ctx, {} as AudioNode, manifest, load)
    const settle = () => new Promise((r) => setTimeout(r, 0))
    d.set('title'); await settle()
    expect(started.at(-1)).toMatchObject({ file: manifest.music.title!.file, loop: true, offset: manifest.music.title!.loopStart })
    d.set('deck'); await settle()
    expect(started.at(-1)!.file).toBe(manifest.music.hangar!.file)
    t = 10
    d.set('match'); await settle()
    const battle = started.at(-1)!
    expect(manifest.states.match!.loops.map((id) => manifest.music[id]!.file)).toContain(battle.file)
    if (manifest.states.match!.intro) expect(started.at(-2)).toMatchObject({ file: manifest.music[manifest.states.match!.intro]!.file, loop: false })
    t = battle.at + 20.123
    d.set('surge'); await settle()
    const surge = started.at(-1)!
    expect(surge.file).toBe(manifest.music.surge!.file)
    const beat = Object.values(manifest.music).find((m) => m.file === battle.file)!.beat!
    const beats = (surge.at - battle.at) / beat
    expect(Math.abs(beats - Math.round(beats))).toBeLessThan(1e-6) // the Surge track enters on the battle loop's beat
    d.set('result', 'match.win'); await settle()
    expect(started.at(-2)).toMatchObject({ file: manifest.music.victory!.file, loop: false })
    expect(started.at(-1)).toMatchObject({ file: manifest.music.reward!.file, loop: true })
    d.stop()
    expect(d.current()).toBe('silent')
  })
})
