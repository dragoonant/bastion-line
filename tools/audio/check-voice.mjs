#!/usr/bin/env node
// Speech-to-text check of the voice lines: transcribes each raw ElevenLabs take and compares the words with the script.
//   node --env-file=.env.local tools/audio/check-voice.mjs [--only <text in a line id>] [--all]
// Lines that already passed (art/audio/voice-check.json) are skipped unless --all or their raw file changed.
// The SDK reads ELEVENLABS_API_KEY from the environment; this script never prints it. Exit code 1 if a line differs.
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ElevenLabsClient } from '@elevenlabs/elevenlabs-js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const OUT = path.join(ROOT, 'art', 'audio', 'voice-check.json')
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'public', 'audio', 'manifest.json'), 'utf8'))
const argv = process.argv.slice(2)
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1] : null
const slug = (cue) => cue.replace(/^vo\./, '').replace(/\./g, '_')
const NUM = { 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five' }
const words = (t) => t.toLowerCase().replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).map((w) => NUM[w] ?? w).map((w) => w.replace(/is(e|ed|ing)$/, 'iz$1'))
// Names of our own that a transcriber cannot spell: a line whose only differences are these words passes with a note,
// and how the name is said is left to the ear.
const prompts = JSON.parse(readFileSync(path.join(ROOT, 'tools', 'audio', 'prompts.json'), 'utf8'))
const NAMES = new Set(['bastion', ...Object.keys(prompts.voices), ...Object.values(prompts.voices).flatMap((v) => (v.character ?? '').split('-'))].filter(Boolean))
function compare(script, heard) {
  const a = words(script), b = words(heard)
  if (a.join(' ') === b.join(' ')) return { ok: true }
  if (a.length !== b.length) return { ok: false }
  const diff = a.map((w, i) => (w === b[i] ? null : [w, b[i]])).filter(Boolean)
  return diff.every(([w]) => NAMES.has(w)) ? { ok: true, name: diff.map(([w, h]) => `${w} heard as ${h}`).join(', ') } : { ok: false }
}
const done = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {}
const client = new ElevenLabsClient()
let spent = 0, checked = 0
for (const [cue, c] of Object.entries(manifest.cues)) {
  if (c.category !== 'voice' || (only && !cue.includes(only))) continue
  const raw = path.join(ROOT, 'art', 'audio', 'raw', 'el', 'voice', 'lines', `${slug(cue)}.mp3`)
  if (!existsSync(raw)) { done[cue] = { ok: false, heard: '', note: 'no raw file' }; continue }
  const stamp = statSync(raw).mtimeMs
  if (!argv.includes('--all') && done[cue]?.ok && done[cue].stamp === stamp && done[cue].text === c.text) continue
  const res = await client.speechToText.convert({ file: createReadStream(raw), modelId: 'scribe_v3', languageCode: 'en', tagAudioEvents: false }).withRawResponse()
  spent += Number(res.rawResponse.headers.get('character-cost')) || 0
  const heard = String(res.data.text ?? '').trim()
  const { ok, name } = compare(c.text, heard)
  done[cue] = { ok, text: c.text, heard, stamp, ...(name ? { name } : {}) }
  checked++
  if (name) console.log(`name  ${cue}: ${name}`)
  if (!ok) console.log(`DIFF ${cue}\n  script: ${c.text}\n  heard:  ${heard}`)
}
writeFileSync(OUT, JSON.stringify(done, null, 1) + '\n')
const bad = Object.entries(done).filter(([cue, d]) => manifest.cues[cue] && !d.ok)
console.log(`${checked} checked now, ${Object.keys(done).length} on record, ${bad.length} differ; ${spent} credits (by the cost header)`)
process.exit(bad.length ? 1 : 0)
