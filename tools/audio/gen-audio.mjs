#!/usr/bin/env node
// Generate, level and package the game's audio from tools/audio/prompts.json.
// Two sources: ElevenLabs (the final pass, PLAN D33; default) and the local Audio Studio on port 7890 (the
// placeholders). A cue ships from ElevenLabs when its raw files exist under art/audio/raw/el, else from the studio.
//
//   node --env-file=.env.local tools/audio/gen-audio.mjs [--kind sfx|music|voice] [--only cue,cue] [--force]
//                                  [--max-credits n] [--dry-run]            ElevenLabs
//   node tools/audio/gen-audio.mjs --provider local [--only ...] [--force] [--reroll n] [--base url]   local studio
//   node tools/audio/gen-audio.mjs --process-only                           no generation: re-level and rebuild
//
//   --only <cue,...>   cue names (effect cue, track id, voice line id or voice key)
//                      ("surge" is both an effect and a track: add --kind sfx or --kind music)
//   --force            regenerate even if raw takes exist
//   --max-credits <n>  ElevenLabs: stop before this run has spent more than n credits (default 1500)
//   --reroll <n>       local studio, with --force: add n to every seed for another take
//   --dry-run          print the jobs that would be sent, with a credit estimate
//
// The ElevenLabs key is read by the SDK from ELEVENLABS_API_KEY (the gitignored .env.local); this tool never reads,
// prints or stores it. Raw output: art/audio/raw (gitignored). Shipped files: public/audio/{sfx,music,voice}/*.mp3
// with no metadata tags. public/audio/manifest.json and art/audio/report.json are rewritten on every run.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const RAW = path.join(ROOT, 'art', 'audio', 'raw')
const EL = path.join(RAW, 'el')
const PUB = path.join(ROOT, 'public', 'audio')
const REPORT = path.join(ROOT, 'art', 'audio', 'report.json')
const TMP = path.join(os.tmpdir(), 'bastion-audio')
const SR = 44100
const P = JSON.parse(readFileSync(path.join(ROOT, 'tools', 'audio', 'prompts.json'), 'utf8'))
/** Voice lines: the ones written in prompts.json plus the bridge announcer's, whose text lives with the client. */
const LINES = { ...P.lines }
if (P.announcer?.from && existsSync(path.join(ROOT, P.announcer.from))) {
  const A = JSON.parse(readFileSync(path.join(ROOT, P.announcer.from), 'utf8'))
  for (const [event, e] of Object.entries(A.events)) for (const [voice, lines] of Object.entries(e.lines)) lines.forEach((text, i) => {
    const key = voice === 'intercept' ? 'intercept' : `bridge.${voice}`
    if (!P.voices[key]) return
    P.voices[key].direction ??= A.voices[voice]?.direction
    P.voices[key].speaker ??= A.voices[voice]?.name
    LINES[voice === 'intercept' ? `vo.intercept.${event}.${i + 1}` : `vo.bridge.${voice}.${event}.${i + 1}`] = { voice: key, text }
  })
}

// ---------------------------------------------------------------- args
const argv = process.argv.slice(2)
const flag = (n) => argv.includes(`--${n}`)
const opt = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined }
const ONLY = opt('only') ? new Set(opt('only').split(',').map((s) => s.trim()).filter(Boolean)) : null
const KIND = opt('kind') ?? null
const FORCE = flag('force')
const REROLL = Number(opt('reroll') ?? 0) || 0
const PROCESS_ONLY = flag('process-only')
const PROVIDER = opt('provider') ?? 'el'
const MAX_CREDITS = Number(opt('max-credits') ?? 1500)
const DRY = flag('dry-run')
const BASE = String(opt('base') ?? process.env.AUDIO_STUDIO_URL ?? P.studio).replace(/\/+$/, '')
if (flag('help') || flag('h')) { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 20).join('\n')); process.exit(0) }
if (ONLY) {
  const known = new Set([...Object.keys(P.sfx), ...Object.keys(P.music), ...Object.keys(LINES), ...Object.keys(P.voices)])
  const bad = [...ONLY].filter((c) => !known.has(c))
  if (bad.length) { console.error(`unknown cue(s): ${bad.join(', ')}`); process.exit(2) }
}
const want = (kind, id) => (!KIND || KIND === kind) && (!ONLY || ONLY.has(id))
const slug = (cue) => cue.replace(/^vo\./, '').replace(/\./g, '_')
const log = (...a) => console.log(...a)
/** Error text from the studio can carry a home path; never write one to a tracked file. */
const scrub = (t) => t.replace(/(\\\\\?\\)?[A-Za-z]:[\\/]+Users[\\/]+[^\\/'"\s]+/g, '%USERPROFILE%')

// ---------------------------------------------------------------- studio
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function api(method, url, body) {
  const r = await fetch(BASE + url, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  if (!r.ok) throw new Error(`${method} ${url}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`)
  return r.json()
}
async function waitIdle() {
  for (let i = 0; i < 600; i++) {
    const s = await api('GET', '/api/status')
    if (!s.running && !s.queued && !(s.busyWith ?? []).length) return
    if (i % 15 === 0) log(`  studio or GPU busy (${s.running ?? ''} ${JSON.stringify(s.busyWith ?? [])}); waiting`)
    await sleep(2000)
  }
  throw new Error('the GPU stayed busy for 20 minutes')
}
/** Post one job, wait for it, return its files as Buffers. */
async function runJob(body, fallback) {
  await waitIdle()
  const t0 = Date.now()
  const j = await api('POST', '/api/jobs', body)
  for (;;) {
    await sleep(1000)
    const s = await api('GET', `/api/jobs/${j.id}`)
    if (s.status === 'done') {
      const names = s.audios?.length ? s.audios.map((a) => (typeof a === 'string' ? a : a.file ?? a.name)) : fallback
      const files = []
      for (const n of names) {
        const r = await fetch(`${BASE}/files/${j.id}/${n}`)
        if (!r.ok) throw new Error(`download ${n}: HTTP ${r.status}`)
        files.push({ name: n, data: Buffer.from(await r.arrayBuffer()) })
      }
      return { files, seconds: (Date.now() - t0) / 1000 }
    }
    if (s.status === 'failed' || s.status === 'cancelled') throw new Error(`job ${s.status}: ${s.error ?? (s.log ?? []).slice(-2).join(' | ')}`)
    if (Date.now() - t0 > 15 * 60 * 1000) { await api('POST', `/api/jobs/${j.id}/cancel`).catch(() => {}); throw new Error('job timed out') }
  }
}

// ---------------------------------------------------------------- pcm helpers
function ff(args, opts = {}) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostdin', ...args], { maxBuffer: 1 << 30, ...opts })
  if (r.error) throw r.error
  return r
}
/** Decode any file to interleaved stereo float32 at 44.1 kHz. */
function decode(file) {
  const r = ff(['-v', 'error', '-i', file, '-f', 'f32le', '-ac', '2', '-ar', String(SR), '-'])
  if (r.status !== 0) throw new Error(`decode ${file}: ${r.stderr}`)
  const b = r.stdout
  return new Float32Array(b.buffer, b.byteOffset, Math.floor(b.byteLength / 4)).slice()
}
function writeWav(file, data, ch = 2) {
  const head = Buffer.alloc(44)
  const bytes = data.length * 4
  head.write('RIFF', 0); head.writeUInt32LE(36 + bytes, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16)
  head.writeUInt16LE(3, 20); head.writeUInt16LE(ch, 22); head.writeUInt32LE(SR, 24); head.writeUInt32LE(SR * ch * 4, 28)
  head.writeUInt16LE(ch * 4, 32); head.writeUInt16LE(32, 34); head.write('data', 36); head.writeUInt32LE(bytes, 40)
  writeFileSync(file, Buffer.concat([head, Buffer.from(data.buffer, data.byteOffset, bytes)]))
}
const frames = (d) => d.length / 2
const db = (x) => 20 * Math.log10(Math.max(x, 1e-9))
function peakOf(d, a = 0, b = d.length) { let p = 0; for (let i = a; i < b; i++) { const v = Math.abs(d[i]); if (v > p) p = v } return p }
function rmsOf(d, a = 0, b = d.length) { let s = 0; for (let i = a; i < b; i++) s += d[i] * d[i]; return Math.sqrt(s / Math.max(1, b - a)) }
/** Per-hop RMS envelope of the mono mix. */
function envelope(d, hop) {
  const n = Math.floor(frames(d) / hop)
  const e = new Float32Array(n)
  for (let i = 0; i < n; i++) { let s = 0; for (let k = i * hop * 2; k < (i + 1) * hop * 2; k += 2) { const m = (d[k] + d[k + 1]) / 2; s += m * m } e[i] = Math.sqrt(s / hop) }
  return e
}
function slice(d, f0, f1) { return d.slice(Math.max(0, f0) * 2, Math.min(frames(d), f1) * 2) }
function fade(d, inS, outS) {
  const n = frames(d), fi = Math.min(n, Math.round(inS * SR)), fo = Math.min(n, Math.round(outS * SR))
  for (let i = 0; i < fi; i++) { const g = i / fi; d[i * 2] *= g; d[i * 2 + 1] *= g }
  for (let i = 0; i < fo; i++) { const g = Math.cos((i / fo) * Math.PI / 2), k = n - fo + i; d[k * 2] *= g; d[k * 2 + 1] *= g }
  return d
}
function toMono(d) { for (let i = 0; i < d.length; i += 2) { const m = (d[i] + d[i + 1]) / 2; d[i] = m; d[i + 1] = m } return d }
/** Trim leading and trailing silence relative to the take's own peak. Returns the trimmed copy. */
function trim(d, startDb = -40, endDb = -50, pre = 0.004, post = 0.03) {
  const hop = 64, e = envelope(d, hop), pk = Math.max(...e)
  if (pk <= 0) return d.slice(0, 0)
  const ts = pk * 10 ** (startDb / 20), te = pk * 10 ** (endDb / 20)
  let a = 0; while (a < e.length && e[a] < ts) a++
  let b = e.length - 1; while (b > a && e[b] < te) b--
  return slice(d, a * hop - Math.round(pre * SR), (b + 1) * hop + Math.round(post * SR))
}
/** Keep only the first sound event: cut where the level stays 30 dB under the peak for 25 ms. */
function isolateFirst(d) {
  const hop = 64, e = envelope(d, hop), pk = Math.max(...e), th = pk * 10 ** (-36 / 20), hold = Math.ceil(0.04 * SR / hop)
  let i = 0; while (i < e.length && e[i] < pk * 0.5) i++
  let quiet = 0
  for (; i < e.length; i++) { quiet = e[i] < th ? quiet + 1 : 0; if (quiet >= hold) return slice(d, 0, (i - hold + 2) * hop) }
  return d
}
/** EBU R128 numbers from ffmpeg: integrated, max momentary, max short-term, true peak. */
function loudness(file) {
  const r = ff(['-i', file, '-af', 'apad=pad_dur=0.6,ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' })
  const t = r.stderr ?? ''
  let M = -120, S = -120
  for (const m of t.matchAll(/M:\s*(-?[\d.]+)\s+S:\s*(-?[\d.]+)/g)) { M = Math.max(M, Number(m[1])); S = Math.max(S, Number(m[2])) }
  const sum = t.slice(t.lastIndexOf('Summary:'))
  const I = Number(/I:\s*(-?[\d.]+) LUFS/.exec(sum)?.[1] ?? -120)
  const TP = Number(/Peak:\s*(-?[\d.]+) dBFS/.exec(sum)?.[1] ?? 0)
  return { I, M, S, TP }
}
/** Level a float WAV to a loudness target, limit, encode to tag-free mp3, and verify the result. */
function encode(wav, out, { target, measure = 'M', mono = false, q = 5, pre = '', maxLimit = 3 }) {
  mkdirSync(path.dirname(out), { recursive: true })
  let src = wav
  if (pre) { src = wav.replace(/\.wav$/, '.fx.wav'); const cx = pre.startsWith('complex:'); const r = ff(['-v', 'error', '-y', '-i', wav, ...(cx ? ['-filter_complex', pre.slice(8), '-map', '[out]'] : ['-af', pre]), '-c:a', 'pcm_f32le', src], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(`fx: ${r.stderr}`) }
  const l0 = loudness(src)
  let gain = target - l0[measure]
  gain = Math.min(gain, -1.5 - l0.TP + maxLimit)
  let final = null, post = 0 // post: trim after the limiter, so an mp3 overshoot is taken off linearly
  for (let pass = 0; pass < 4; pass++) {
    const af = `volume=${gain.toFixed(2)}dB,alimiter=limit=0.794:level=false:attack=2:release=40,volume=${post.toFixed(2)}dB`
    const r = ff(['-v', 'error', '-y', '-i', src, '-af', af, '-ac', mono ? '1' : '2', '-ar', String(SR), '-c:a', 'libmp3lame', '-q:a', String(q),
      '-map_metadata', '-1', '-map_chapters', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', '-id3v2_version', '0', '-write_id3v1', '0', out], { encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`encode ${out}: ${r.stderr}`)
    final = loudness(out)
    if (final.TP <= -1) break
    post -= final.TP + 1.3
  }
  return { before: l0, after: final, gain: Math.round((gain + post) * 10) / 10 }
}

// ---------------------------------------------------------------- sfx
function analyseSfx(d) {
  const pk = peakOf(d), rms = rmsOf(d), hop = 64, e = envelope(d, hop)
  let at = 0; for (let i = 1; i < e.length; i++) if (e[i] > e[at]) at = i
  return { dur: frames(d) / SR, peakDb: db(pk), rmsDb: db(rms), crest: pk / Math.max(rms, 1e-9), peakAt: e.length ? at / e.length : 0 }
}
function prepSfx(raw, c) {
  const src = decode(raw)
  const rawPeak = peakOf(src)
  let d = trim(src)
  if (c.loop) return { d: makeNoiseLoop(d), rawPeak }
  const maxLen = c.maxLen ?? c.seconds
  if ((c.isolate ?? maxLen <= 0.4) && frames(d) > 0) d = trim(isolateFirst(d), -40, -45, 0.002, 0.012)
  if (frames(d) / SR > maxLen) { d = slice(d, 0, Math.round(maxLen * SR)); fade(d, 0.002, Math.min(0.3, maxLen * 0.35)) } else fade(d, 0.002, Math.min(0.03, frames(d) / SR / 3))
  if (c.category === 'ui') toMono(d)
  return { d, rawPeak }
}
function scoreSfx(m, c, rawPeak) {
  if (rawPeak < 0.03 || m.dur < 0.03) return -100
  const expected = (c.maxLen ?? c.seconds) * 0.8
  let s = -Math.abs(Math.log(m.dur / expected))
  if (c.transient) s += Math.min(m.crest, 12) / 6 - m.peakAt * 2
  else s += Math.min(m.crest, 8) / 16
  return s
}
/** A steady bed looped on itself with an equal-power crossfade; the file carries pre- and post-roll. */
function makeNoiseLoop(d) {
  const n = frames(d), edge = Math.round(0.4 * SR), x = Math.round(0.5 * SR)
  const a = edge + x, L = n - edge - a
  return buildLoop(d, a, L, x)
}
const ROLL = 0.25
/** Core = src[a, a+L) whose last x frames fade into src[a-x, a). Output = last ROLL of core + core + first ROLL of core. */
function buildLoop(src, a, L, x) {
  const core = slice(src, a, a + L)
  for (let k = 0; k < x; k++) {
    const t = k / x, go = Math.cos(t * Math.PI / 2), gi = Math.sin(t * Math.PI / 2)
    const i = (L - x + k) * 2, j = (a - x + k) * 2
    core[i] = core[i] * go + src[j] * gi; core[i + 1] = core[i + 1] * go + src[j + 1] * gi
  }
  const r = Math.round(ROLL * SR)
  const out = new Float32Array((L + 2 * r) * 2)
  out.set(core.subarray((L - r) * 2), 0); out.set(core, r * 2); out.set(core.subarray(0, r * 2), (r + L) * 2)
  return Object.assign(out, { loopStart: r / SR, loopEnd: (r + L) / SR })
}

// ---------------------------------------------------------------- music loops
/** Find the real beat period, a loop length of whole bars and a start on the beat grid whose surroundings match. */
function findLoop(d, bpm, bars) {
  const hop = 220, fps = SR / hop, e = envelope(d, hop), n = e.length
  const le = new Float32Array(n), o = new Float32Array(n)
  for (let i = 0; i < n; i++) { le[i] = Math.log(1e-5 + e[i]); if (i) o[i] = Math.max(0, le[i] - le[i - 1]) }
  const acf = (lag) => { const l0 = Math.floor(lag), fr = lag - l0; let s = 0; for (let i = 0; i + l0 + 1 < n; i++) s += o[i] * (o[i + l0] * (1 - fr) + o[i + l0 + 1] * fr); return s / (n - l0) }
  // beat period: comb over 1..24 bars around the nominal tempo
  const nominal = (60 / bpm) * fps
  let bestT = nominal, bestS = -1
  for (let T = nominal * 0.97; T <= nominal * 1.03; T += nominal * 0.0002) {
    let s = 0; for (const k of [1, 2, 4, 8, 12, 16, 24]) s += acf(k * 4 * T)
    if (s > bestS) { bestS = s; bestT = T }
  }
  const guardEnd = 6 * fps, guardStart = 3 * fps, ctxPre = 2 * fps, ctxPost = 4 * fps
  while (bars > 8 && bars * 4 * bestT + guardStart + ctxPre + ctxPost + guardEnd + 4 * bestT > n) bars -= 4
  const L = bars * 4 * bestT
  // beat phase
  let phase = 0, ps = -1
  for (let ph = 0; ph < bestT; ph++) { let s = 0; for (let t = ph; t < n; t += bestT) s += o[Math.round(t)] ?? 0; if (s > ps) { ps = s; phase = ph } }
  const corr = (a) => {
    const i0 = Math.round(a - ctxPre), i1 = Math.round(a + ctxPost), sh = Math.round(L)
    let ma = 0, mb = 0; const m = i1 - i0
    for (let i = i0; i < i1; i++) { ma += le[i]; mb += le[i + sh] } ma /= m; mb /= m
    let sab = 0, saa = 0, sbb = 0
    for (let i = i0; i < i1; i++) { const x = le[i] - ma, y = le[i + sh] - mb; sab += x * y; saa += x * x; sbb += y * y }
    return sab / Math.sqrt(saa * sbb + 1e-9)
  }
  let best = null
  for (let a = phase; a + L + ctxPost + guardEnd < n; a += bestT) {
    if (a < guardStart + ctxPre) continue
    const c = corr(a)
    if (!best || c > best.c) best = { a, c }
  }
  if (!best) return null
  const lead = 0.012 // start just before the beat so its attack stays whole
  return { a: Math.round((best.a / fps - lead) * SR), L: Math.round((L / fps) * SR), beat: bestT / fps, bars, corr: best.c, bpm: 60 / (bestT / fps) }
}

// ---------------------------------------------------------------- stages
const report = existsSync(REPORT) ? JSON.parse(readFileSync(REPORT, 'utf8')) : { files: {}, cues: {}, jobs: [] }
report.files ??= {}; report.cues ??= {}; report.jobs ??= []
const rawDir = (kind, id) => path.join(RAW, kind, id)
const takesIn = (dir, re) => (existsSync(dir) ? readdirSync(dir).filter((f) => re.test(f)).sort() : [])
const TAKE = /^take_\d+\.(flac|mp3|wav)$/
/** Raw takes for a cue: the ElevenLabs ones when they exist, else the local studio's. */
function pickRaw(kind, id) {
  const el = path.join(EL, kind, id), elTakes = takesIn(el, TAKE)
  if (elTakes.length) return { dir: el, takes: elTakes, source: 'elevenlabs' }
  const dir = rawDir(kind, id)
  return { dir, takes: takesIn(dir, TAKE), source: 'local' }
}
const sfxDef = (cue) => ({ ...P.defaults.sfx, ...P.sfx[cue] })
const musicDef = (id) => ({ ...P.defaults.music, ...P.music[id] })
const voiceDef = (cue) => { const l = LINES[cue]; return { ...P.defaults.voice, ...P.voices[l.voice], ...l } }

async function generate() {
  const jobs = []
  for (const cue of Object.keys(P.sfx)) {
    if (!want('sfx', cue)) continue
    const c = sfxDef(cue), dir = rawDir('sfx', cue)
    if (!FORCE && takesIn(dir, /^take_\d+\.flac$/).length >= c.batch) continue
    jobs.push({ kind: 'sfx', id: cue, dir, body: { mode: 'sfx', prompt: c.prompt, negative: c.negative, seconds: c.seconds, steps: c.steps, guidance: c.guidance, batch: c.batch, seed: c.seed + REROLL }, name: (i) => `take_${i}.flac`, fallback: Array.from({ length: c.batch }, (_, i) => `audio_${i}.flac`) })
  }
  for (const id of Object.keys(P.music)) {
    if (!want('music', id)) continue
    const c = musicDef(id), dir = rawDir('music', id)
    if (!FORCE && takesIn(dir, /^take_\d+\.flac$/).length >= c.batch) continue
    jobs.push({ kind: 'music', id, dir, body: { mode: 'music', prompt: c.prompt, lyrics: c.lyrics, duration: c.duration, steps: c.steps, guidance: c.guidance, shift: c.shift, bpm: c.bpm, key: c.key, timesig: c.timesig, batch: c.batch, seed: c.seed + REROLL }, name: (i) => `take_${i}.flac`, fallback: Array.from({ length: c.batch }, (_, i) => `audio_${i}.flac`) })
  }
  const voicesNeeded = new Set()
  const lineJobs = []
  Object.keys(P.lines).filter((cue) => P.voices[P.lines[cue].voice].instruct).forEach((cue, idx) => {
    const l = P.lines[cue]
    if (!(want('voice', cue) || (ONLY?.has(l.voice) && (!KIND || KIND === 'voice')))) return
    const dir = rawDir('voice', 'lines')
    if (!FORCE && existsSync(path.join(dir, `${slug(cue)}.wav`))) return
    voicesNeeded.add(l.voice)
    lineJobs.push({ kind: 'voice', id: cue, dir, voice: l.voice, body: { mode: 'voice', model: 'qwen-clone', text: l.text, language: P.defaults.voice.language, temperature: P.defaults.voice.temperature, refText: P.voices[l.voice].refText, seed: P.voices[l.voice].seed + 1 + idx + REROLL }, name: () => `${slug(cue)}.wav`, fallback: ['voice.wav'] })
  })
  for (const v of voicesNeeded) {
    const dir = rawDir('voice', v)
    if (existsSync(path.join(dir, 'ref.wav')) && !(FORCE && ONLY?.has(v))) continue
    const d = P.voices[v]
    jobs.push({ kind: 'voice', id: `${v} (voice design)`, dir, body: { mode: 'voice', model: 'qwen-design', text: d.refText, instruct: d.instruct, language: P.defaults.voice.language, temperature: P.defaults.voice.temperature, seed: d.seed + (ONLY?.has(v) ? REROLL : 0) }, name: () => 'ref.wav', fallback: ['voice.wav'] })
  }
  jobs.push(...lineJobs)
  log(`${jobs.length} studio job(s)`)
  if (DRY) { for (const j of jobs) log(`  ${j.kind.padEnd(5)} ${j.id}\n      ${JSON.stringify(j.body)}`); return }
  if (!jobs.length) return
  const st = await api('GET', '/api/status').catch((e) => { throw new Error(`the Audio Studio is not answering at ${BASE} (${e.message}); start it first (KB local-ai-studios.md)`) })
  log(`studio up; GPU ${st.gpu?.usedMB}/${st.gpu?.totalMB} MB`)
  let failed = 0
  for (const [n, j] of jobs.entries()) {
    try {
      const body = { ...j.body }
      if (j.voice) body.ref = `data:audio/wav;base64,${readFileSync(path.join(rawDir('voice', j.voice), 'ref.wav')).toString('base64')}`
      const r = await runJob(body, j.fallback)
      mkdirSync(j.dir, { recursive: true })
      r.files.forEach((f, i) => writeFileSync(path.join(j.dir, j.name(i)), f.data))
      writeFileSync(path.join(j.dir, `${j.kind === 'voice' ? path.basename(j.name(0), '.wav') : 'job'}.json`), JSON.stringify(j.body, null, 1))
      report.jobs.push({ kind: j.kind, id: j.id, seconds: Math.round(r.seconds * 10) / 10 })
      log(`[${n + 1}/${jobs.length}] ${j.kind} ${j.id}: ${r.files.length} file(s) in ${r.seconds.toFixed(1)} s`)
      failed = 0
    } catch (e) {
      failed++
      console.error(`[${n + 1}/${jobs.length}] FAILED ${j.kind} ${j.id}: ${e.message}`)
      report.jobs.push({ kind: j.kind, id: j.id, error: scrub(String(e.message)).slice(0, 160) })
      if (failed >= 3) { console.error('three failures in a row: stopping'); break }
    }
  }
}

// ---------------------------------------------------------------- ElevenLabs
const collect = async (stream) => { const chunks = []; for await (const ch of stream) chunks.push(Buffer.from(ch)); return Buffer.concat(chunks) }
/** Voice lines in the order they matter if the credits run out: starter Operators, bridge, launch officer, the rest. */
function voiceOrder(cue) {
  const v = P.voices[LINES[cue].voice]
  if (v.group === 'operator') return (P.elevenlabs.voice.first ?? []).includes(v.character) ? 0 : 3
  return v.group === 'bridge' ? 1 : 2
}
async function generateEl() {
  const E = P.elevenlabs, jobs = []
  for (const id of Object.keys(P.music)) {
    const c = musicDef(id)
    if (!want('music', id) || !c.el) continue
    if (!FORCE && takesIn(path.join(EL, 'music', id), TAKE).length) continue
    const body = { prompt: c.el.prompt, musicLengthMs: c.el.lengthMs, modelId: E.music.modelId, forceInstrumental: E.music.forceInstrumental }
    jobs.push({ kind: 'music', id, file: path.join(EL, 'music', id, 'take_0.mp3'), body, est: Math.round((c.el.lengthMs / 1000) * E.cost.musicPerSecond), run: (cl) => cl.music.compose(body) })
  }
  for (const cue of Object.keys(LINES).sort((a, b) => voiceOrder(a) - voiceOrder(b))) {
    const c = voiceDef(cue)
    if (!(want('voice', cue) || (ONLY?.has(c.voice) && (!KIND || KIND === 'voice'))) || !c.el) continue
    const file = path.join(EL, 'voice', 'lines', `${slug(cue)}.mp3`)
    if (!FORCE && existsSync(file)) continue
    const body = { text: c.text, modelId: E.voice.modelId, voiceSettings: { stability: c.el.stability ?? E.voice.stability, similarityBoost: c.el.similarityBoost ?? E.voice.similarityBoost } }
    jobs.push({ kind: 'voice', id: cue, file, body: { voiceId: c.el.voiceId, ...body }, est: Math.ceil(c.text.length * E.cost.voicePerChar), run: (cl) => cl.textToSpeech.convert(c.el.voiceId, body) })
  }
  for (const cue of Object.keys(P.sfx)) {
    const c = sfxDef(cue), el = { ...E.sfx, ...c.el }
    if (!want('sfx', cue)) continue
    const dir = path.join(EL, 'sfx', cue), have = FORCE ? 0 : takesIn(dir, TAKE).length
    const seconds = el.duration ?? Math.min(30, Math.max(0.5, Math.ceil((c.maxLen ?? c.seconds) * 10) / 10))
    const body = { text: el.text ?? c.prompt, modelId: el.modelId, durationSeconds: seconds, promptInfluence: el.promptInfluence, ...(el.loop ? { loop: true } : {}) }
    for (let i = have; i < el.takes; i++) jobs.push({ kind: 'sfx', id: cue, file: path.join(dir, `take_${i}.mp3`), body, est: Math.ceil(seconds * E.cost.sfxPerSecond), run: (cl) => cl.textToSoundEffects.convert(body) })
  }
  const est = jobs.reduce((n, j) => n + j.est, 0)
  log(`${jobs.length} ElevenLabs request(s), about ${est} credits (music ${jobs.filter((j) => j.kind === 'music').reduce((n, j) => n + j.est, 0)}, voice ${jobs.filter((j) => j.kind === 'voice').reduce((n, j) => n + j.est, 0)}, effects ${jobs.filter((j) => j.kind === 'sfx').reduce((n, j) => n + j.est, 0)}); this run may spend up to ${MAX_CREDITS}`)
  if (DRY) { for (const j of jobs) log(`  ${j.kind.padEnd(5)} ${j.id.padEnd(36)} ~${j.est}`); return }
  if (!jobs.length) return
  const { ElevenLabsClient } = await import('@elevenlabs/elevenlabs-js')
  const client = new ElevenLabsClient()
  const used = async () => { const sub = await client.user.subscription.get(); return { used: sub.characterCount ?? 0, limit: sub.characterLimit ?? 0 } }
  const start = await used()
  let now = start, failed = 0
  log(`credits: ${start.limit - start.used} left of ${start.limit}`)
  for (const [n, j] of jobs.entries()) {
    const spent = now.used - start.used
    if (spent + j.est > MAX_CREDITS || now.limit - now.used < j.est) { log(`stopping before ${j.kind} ${j.id}: ${spent} spent in this run, ${now.limit - now.used} left, next needs about ${j.est}`); break }
    try {
      const res = await j.run(client).withRawResponse()
      const buf = await collect(res.data)
      const cost = Number(res.rawResponse.headers.get('character-cost')) || j.est // the account total lags, the header does not
      if (buf.length < 500) throw new Error(`only ${buf.length} bytes came back`)
      mkdirSync(path.dirname(j.file), { recursive: true })
      writeFileSync(j.file, buf)
      writeFileSync(j.file.replace(/\.mp3$/, '.json'), JSON.stringify(j.body, null, 1))
      now = { used: now.used + cost, limit: now.limit }; failed = 0
      report.jobs.push({ provider: 'elevenlabs', kind: j.kind, id: j.id, credits: cost })
      log(`[${n + 1}/${jobs.length}] ${j.kind} ${j.id}: ${cost} credits, ${now.used - start.used} in this run`)
    } catch (e) {
      failed++
      const msg = scrub(String(e?.body ? JSON.stringify(e.body) : e?.message ?? e)).slice(0, 300)
      console.error(`[${n + 1}/${jobs.length}] FAILED ${j.kind} ${j.id}: ${e?.statusCode ?? ''} ${msg}`)
      report.jobs.push({ provider: 'elevenlabs', kind: j.kind, id: j.id, error: msg.slice(0, 160) })
      if (failed >= 2) { console.error('two failures in a row: stopping'); break }
    }
  }
  log(`this run spent ${now.used - start.used} credits (per-request cost headers); about ${now.limit - now.used} left`)
}

function clean(dir, prefix) { if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.startsWith(prefix)) rmSync(path.join(dir, f)) }

function processSfx(cue) {
  const c = sfxDef(cue), { dir, takes, source } = pickRaw('sfx', cue)
  if (!takes.length) return
  const cands = takes.map((t) => {
    const { d, rawPeak } = prepSfx(path.join(dir, t), c)
    const m = frames(d) ? analyseSfx(d) : { dur: 0, peakDb: -120, rmsDb: -120, crest: 0, peakAt: 0 }
    return { t, d, m, score: scoreSfx(m, c, rawPeak) }
  }).sort((a, b) => b.score - a.score)
  const keep = cands.filter((x) => x.score > -50).slice(0, c.keep)
  clean(path.join(PUB, 'sfx'), `${slug(cue)}_`)
  const files = []
  keep.forEach((x, i) => {
    const rel = `sfx/${slug(cue)}_${i + 1}.mp3`, wav = path.join(TMP, `${slug(cue)}_${i}.wav`)
    writeWav(wav, x.d)
    const lv = encode(wav, path.join(PUB, rel), { target: c.targetLufs, measure: 'M', mono: c.category === 'ui', q: c.category === 'ui' ? 6 : 5 })
    files.push(rel)
    report.files[rel] = { cue, source, take: x.t, dur: +x.m.dur.toFixed(3), crest: +x.m.crest.toFixed(1), lufsM: lv.after.M, tp: lv.after.TP, gain: lv.gain, bytes: statSync(path.join(PUB, rel)).size, ...(x.d.loopStart !== undefined ? { loopStart: +x.d.loopStart.toFixed(4), loopEnd: +x.d.loopEnd.toFixed(4) } : {}) }
  })
  report.cues[cue] = { kind: 'sfx', source, files, rejected: cands.length - keep.length, usable: cands.filter((x) => x.score > -50).length }
}

function processMusic(id) {
  const c = musicDef(id), { dir, takes, source } = pickRaw('music', id)
  if (!takes.length) return
  if (source === 'elevenlabs' && c.el?.maxLen) c.maxLen = c.el.maxLen
  const cands = takes.map((t) => {
    const src = decode(path.join(dir, t))
    if (c.sting) {
      let d = trim(src, -45, -50, 0.01, 0.2)
      const tail = source === 'elevenlabs' ? c.el?.tail : 0
      if (tail && frames(d) / SR > tail) { d = slice(d, frames(d) - Math.round(tail * SR), frames(d)); fade(d, 0.06, 0.2) }
      if (frames(d) / SR > c.maxLen) { d = slice(d, 0, Math.round(c.maxLen * SR)); fade(d, 0.005, 2) } else fade(d, 0.005, 0.2)
      return { t, d, info: { sting: true }, score: rmsOf(d) > 0.005 ? frames(d) / SR : -100 }
    }
    // try the longest loop that fits and shorter ones (whole 4-bar phrases); a clearly better join wins over length
    const lens = source === 'elevenlabs' ? [0, 4, 8, 12, 16] : [0]
    let f = null
    for (const less of lens) {
      if (c.loop.bars - less < 12) break
      const g = findLoop(src, c.bpm, c.loop.bars - less)
      if (g && (!f || (g.bars < f.bars && g.corr - 0.004 * (f.bars - g.bars) > f.corr))) f = f && g.bars >= f.bars ? f : g
    }
    if (!f) return { t, score: -100 }
    const d = buildLoop(src, f.a, f.L, Math.round((c.el?.xfade ?? 0.25) * SR))
    return { t, d, info: { loopStart: +d.loopStart.toFixed(4), loopEnd: +d.loopEnd.toFixed(4), beat: +f.beat.toFixed(5), bars: f.bars, bpmFound: +f.bpm.toFixed(2), loopCorr: +f.corr.toFixed(3), from: +(f.a / SR).toFixed(2) }, score: f.corr }
  }).sort((a, b) => b.score - a.score)
  const pickIdx = c.take !== undefined ? cands.findIndex((x) => x.t.startsWith(`take_${c.take}.`)) : 0
  const x = cands[Math.max(0, pickIdx)]
  if (!x || x.score <= -50) return
  const rel = `music/${id}.mp3`, wav = path.join(TMP, `music_${id}.wav`)
  writeWav(wav, x.d)
  const lv = encode(wav, path.join(PUB, rel), { target: c.targetLufs, measure: 'I', q: 4, maxLimit: 2 })
  report.files[rel] = { cue: id, source, take: x.t, dur: +(frames(x.d) / SR).toFixed(2), lufsI: lv.after.I, tp: lv.after.TP, gain: lv.gain, bytes: statSync(path.join(PUB, rel)).size, ...x.info, otherTakes: cands.filter((y) => y !== x).map((y) => ({ take: y.t, score: +Number(y.score).toFixed(3) })) }
  report.cues[id] = { kind: 'music', source, files: [rel] }
}

const FX = {
  intercom: 'highpass=f=180,lowpass=f=5200,acompressor=threshold=-20dB:ratio=3:attack=5:release=90:makeup=2',
  radio: 'highpass=f=340,lowpass=f=3300,acompressor=threshold=-22dB:ratio=4:attack=4:release=80:makeup=3',
  // a decoded enemy channel: narrow band, a little grit, light static under the voice
  intercept: 'complex:[0:a]highpass=f=420,lowpass=f=2800,acompressor=threshold=-24dB:ratio=5:attack=3:release=70:makeup=3,acrusher=bits=10:mix=0.25[v];anoisesrc=color=white:amplitude=0.012:sample_rate=44100,highpass=f=900,lowpass=f=3600[n];[v][n]amix=inputs=2:duration=first:normalize=0[out]',
}
function processVoice(cue) {
  const c = voiceDef(cue), elRaw = path.join(EL, 'voice', 'lines', `${slug(cue)}.mp3`)
  const source = existsSync(elRaw) ? 'elevenlabs' : 'local', raw = source === 'elevenlabs' ? elRaw : path.join(rawDir('voice', 'lines'), `${slug(cue)}.wav`)
  if (!existsSync(raw)) return
  const d = trim(decode(raw), -38, -42, 0.02, 0.08)
  fade(toMono(d), 0.005, 0.04)
  const rel = `voice/${slug(cue)}.mp3`
  let wav = path.join(TMP, `vo_${slug(cue)}.wav`)
  writeWav(wav, d)
  let dur = frames(d) / SR, tempo = 1
  // a line with a time limit (the bridge channel holds 3.5 s) is tightened a little rather than cut
  if (c.maxSeconds && dur > c.maxSeconds) {
    tempo = Math.min(c.maxTempo ?? 1.15, dur / c.maxSeconds)
    const fast = wav.replace(/\.wav$/, '.t.wav')
    const r = ff(['-v', 'error', '-y', '-i', wav, '-af', `atempo=${tempo.toFixed(3)}`, '-c:a', 'pcm_f32le', fast], { encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`tempo: ${r.stderr}`)
    wav = fast; dur /= tempo
  }
  const lv = encode(wav, path.join(PUB, rel), { target: c.targetLufs, measure: dur > 1.2 ? 'I' : 'M', mono: true, q: 6, pre: FX[c.fx] ?? '', maxLimit: 4 })
  const expected = 0.35 + c.text.length / 15
  report.files[rel] = { cue, source, dur: +dur.toFixed(2), ...(tempo > 1 ? { tempo: +tempo.toFixed(3) } : {}), expected: +expected.toFixed(2), lufsI: lv.after.I, lufsM: lv.after.M, tp: lv.after.TP, gain: lv.gain, bytes: statSync(path.join(PUB, rel)).size }
  report.cues[cue] = { kind: 'voice', source, files: [rel] }
}

function processAll() {
  mkdirSync(TMP, { recursive: true })
  for (const cue of Object.keys(P.sfx)) if (want('sfx', cue)) { processSfx(cue); process.stdout.write('.') }
  for (const id of Object.keys(P.music)) if (want('music', id)) { processMusic(id); process.stdout.write('m') }
  for (const cue of Object.keys(LINES)) if (want('voice', cue) || (ONLY?.has(LINES[cue].voice) && (!KIND || KIND === 'voice'))) { processVoice(cue); process.stdout.write('v') }
  process.stdout.write('\n')
  rmSync(TMP, { recursive: true, force: true })
}

/** The manifest lists only files that are on disk. */
function writeManifest() {
  const has = (rel) => existsSync(path.join(PUB, rel))
  const cues = {}
  for (const cue of Object.keys(P.sfx)) {
    const c = sfxDef(cue)
    const files = takesIn(path.join(PUB, 'sfx'), new RegExp(`^${slug(cue)}_\\d+\\.mp3$`)).map((f) => `sfx/${f}`)
    if (!files.length) continue
    const lp = report.files[files[0]]
    cues[cue] = { category: c.category, group: c.group, volume: c.volume, ...(c.minGapMs ? { minGapMs: c.minGapMs } : {}), ...(c.maxVoices ? { maxVoices: c.maxVoices } : {}), files, ...(c.loop && lp?.loopStart !== undefined ? { loop: { start: lp.loopStart, end: lp.loopEnd } } : {}), ...(c.also ? { also: c.also } : {}), source: lp?.source ?? 'local', prompt: lp?.source === 'elevenlabs' ? c.el?.text ?? c.prompt : c.prompt }
  }
  for (const cue of Object.keys(LINES)) {
    const c = voiceDef(cue), rel = `voice/${slug(cue)}.mp3`
    if (!has(rel)) continue
    const src = report.files[rel]?.source ?? 'local'
    cues[cue] = { category: 'voice', group: c.group, volume: c.volume, minGapMs: 1500, files: [rel], voice: c.voice, text: c.text, source: src, prompt: src === 'elevenlabs' ? `ElevenLabs voice "${c.el.voiceName}". ${c.direction ?? c.instruct ?? ''}`.trim() : c.instruct }
  }
  for (const c of Object.values(cues)) if (c.also) { c.also = c.also.filter((a) => cues[a]); if (!c.also.length) delete c.also }
  const music = {}
  for (const id of Object.keys(P.music)) {
    const c = musicDef(id), rel = `music/${id}.mp3`, r = report.files[rel]
    if (!has(rel) || !r) continue
    music[id] = { file: rel, volume: c.volume, duration: r.dur, bpm: c.bpm, key: c.key, ...(c.sting ? { sting: true } : { loopStart: r.loopStart, loopEnd: r.loopEnd, beat: r.beat }), source: r.source ?? 'local', prompt: r.source === 'elevenlabs' ? c.el.prompt : c.prompt }
  }
  const states = {}
  for (const [s, def] of Object.entries(P.states)) {
    const d = { ...def, loops: (def.loops ?? []).filter((m) => music[m]) }
    if (d.intro && !music[d.intro]) delete d.intro
    if (d.enterCue && !cues[d.enterCue]) delete d.enterCue
    if (d.stings) { d.stings = Object.fromEntries(Object.entries(d.stings).filter(([, m]) => music[m])); if (!Object.keys(d.stings).length) delete d.stings }
    states[s] = d
  }
  const manifest = { version: 1, note: 'Written by tools/audio/gen-audio.mjs from tools/audio/prompts.json. Each entry says its source: elevenlabs (final pass) or local (studio placeholder). Not verified by ear until the owner listens on sounds.html.', preload: P.preload, states, music, cues }
  mkdirSync(PUB, { recursive: true })
  writeFileSync(path.join(PUB, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n')
  for (const rel of Object.keys(report.files)) if (!has(rel)) delete report.files[rel]
  mkdirSync(path.dirname(REPORT), { recursive: true })
  writeFileSync(REPORT, JSON.stringify(report, null, 1) + '\n')
  const total = Object.values(report.files).reduce((s, f) => s + f.bytes, 0)
  log(`manifest: ${Object.keys(cues).length} cues, ${Object.keys(music).length} tracks, ${Object.keys(report.files).length} files, ${(total / 1048576).toFixed(1)} MB`)
}

if (ff(['-version']).status !== 0) { console.error('ffmpeg is not on PATH (winget install Gyan.FFmpeg)'); process.exit(2) }
try {
  if (!PROCESS_ONLY) await (PROVIDER === 'local' ? generate() : generateEl())
  if (!DRY) { processAll(); writeManifest() }
} catch (e) {
  console.error(`error: ${e.message}`)
  if (!DRY) writeManifest()
  process.exit(1)
}
