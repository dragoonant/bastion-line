// Concept image -> textured GLB through the local Hunyuan Studio (http://127.0.0.1:7860).
//
//   node tools/models/gen-model.mjs <chassis> [--faces 16000] [--tex 1024] [--seed 1234] [--no-cut-base]
//
// Reads art/concepts/<chassis>.png, runs cutout -> 2.1 shape -> 2.0 paint as ONE studio job (the studio queues GPU
// work one job at a time), and saves every job file to art/models/raw/<chassis>/ (git-ignored).
// The studio must already be running; see docs/status/models.md for how to start and stop it.
import fs from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
const id = args[0]
if (!id) { console.error('usage: gen-model.mjs <chassis>'); process.exit(2) }
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def }
const BASE = process.env.HUNYUAN_STUDIO || 'http://127.0.0.1:7860'
const src = path.join('art', 'concepts', `${id}.png`)
const outDir = path.join('art', 'models', 'raw', id)
fs.mkdirSync(outDir, { recursive: true })

const params = {
  texture: true,
  removeBg: true,
  cutBase: !args.includes('--no-cut-base'),
  octree: 384, // "Standard" preset
  steps: 50,
  faceCount: +opt('faces', 16000),
  texRes: +opt('tex', 1024),
  seed: +opt('seed', 1234),
}

const j = async (url, init) => {
  const r = await fetch(url, init)
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status} ${await r.text()}`)
  return r.json()
}

const t0 = Date.now()
const made = await j(`${BASE}/api/jobs`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ mode: 'image', name: path.basename(id), image: fs.readFileSync(src).toString('base64'), params }),
})
const jobId = made.id ?? made.job?.id
console.log(`job ${jobId} params ${JSON.stringify(params)}`)

let last = ''
const stageStart = {}
const stageTime = {}
for (;;) {
  await new Promise((r) => setTimeout(r, 3000))
  const got = await j(`${BASE}/api/jobs/${jobId}`)
  const job = got.job ?? got
  const running = (job.plan ?? []).find((s) => s.state === 'running')?.name ?? job.status
  if (running !== last) {
    const now = Date.now()
    if (last && stageStart[last]) stageTime[last] = Math.round((now - stageStart[last]) / 1000)
    stageStart[running] = now
    console.log(`[${Math.round((now - t0) / 1000)} s] ${running}`)
    last = running
  }
  if (job.status === 'completed' || job.status === 'failed') {
    fs.writeFileSync(path.join(outDir, 'job-log.txt'), (job.log ?? []).map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n'))
    if (job.status === 'failed') { console.error('FAILED:', job.error); process.exit(1) }
    for (const f of job.files ?? []) {
      const name = typeof f === 'string' ? f : f.name
      const r = await fetch(`${BASE}/api/jobs/${jobId}/files/${name}`)
      if (r.ok) fs.writeFileSync(path.join(outDir, name), Buffer.from(await r.arrayBuffer()))
      console.log(`saved ${path.join(outDir, name)} (${r.status})`)
    }
    break
  }
}
console.log(`done in ${Math.round((Date.now() - t0) / 1000)} s; stage seconds ${JSON.stringify(stageTime)}`)
