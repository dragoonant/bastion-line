// Signature attack films: steps the battlefield page's signature showcase frame by frame (so the film runs at full
// speed whatever the GPU), grabs every frame with the overlay, and encodes an MP4 per chassis.
// Usage: npx vite --port 5297 (in another shell), then
//   node tools/scene/signature-video.mjs [--url http://localhost:5297/battlefield.html] [--only kestrel,tern] [--timing perfect|good|miss] [--kill]
// Records every signature by default. Writes docs/status/scene/signatures/<chassis>.mp4 and a contact sheet
// <chassis>-sheet.png (needs ffmpeg on PATH); a miss, good or kill take is <chassis>-miss.mp4 and so on.
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const args = process.argv.slice(2)
if (args.includes('--help') || args.includes('-h')) {
  console.log('node tools/scene/signature-video.mjs [--url <battlefield.html>] [--only a,b] [--timing perfect|good|miss] [--kill] [--soft]\nWith no --only it records every signature.')
  process.exit(0)
}
const arg = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d }
const url = arg('url', 'http://localhost:5297/battlefield.html')
// every chassis with a signature file, unless --only names some
const SHARED = new Set(['index', 'kit', 'comms', 'types', 'rig'])
const all = readdirSync(resolve(import.meta.dirname, '../../src/scene/signature')).filter((f) => f.endsWith('.ts')).map((f) => f.slice(0, -3)).filter((f) => !SHARED.has(f))
const only = arg('only', all.join(',')).split(',').filter(Boolean)
const timing = arg('timing', 'perfect')
const kill = args.includes('--kill')
// the default (perfect, no kill) film is <chassis>.mp4; other outcomes get a suffix so they never overwrite it
const suffix = (timing !== 'perfect' ? `-${timing}` : '') + (kill ? '-kill' : '')
const FPS = 30, W = 1280, H = 720
const out = resolve(import.meta.dirname, '../../docs/status/scene/signatures')
mkdirSync(out, { recursive: true })

const gl = args.includes('--soft') ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=d3d11']
const browser = await chromium.launch({ args: [...gl, '--ignore-gpu-blocklist', '--enable-webgl'] })
for (const chassis of only) {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message))
  await page.goto(`${url}?sig=${chassis}&loop=0&cam=commander&quality=high&timing=${timing}${kill ? '&kill=1' : ''}`)
  await page.waitForFunction(() => window.__blReady === true, null, { timeout: 240000 })
  await page.addStyleTag({ content: '.ui,.hud{display:none!important}' })
  // restart the duel from its first frame with the loop stopped: every frame below is one 1/30 s step
  await page.evaluate(([t, k]) => { window.__bl.pauseLoop(true); window.__bl.signature(window.__blSig ?? location.search.match(/sig=([a-z-]+)/)[1], { timing: t, kill: k }); window.__bl.sigStep(18, 1 / 30) }, [timing, kill])
  const dir = resolve(tmpdir(), `bl-sig-${chassis}-${Date.now()}`)
  mkdirSync(dir, { recursive: true })
  let n = 0, after = -1
  for (; n < 720; n++) {
    await page.screenshot({ path: resolve(dir, `f${String(n).padStart(4, '0')}.png`) })
    const s = await page.evaluate(() => { window.__bl.sigStep(1, 1 / 30); return window.__bl.showcase })
    if (s.sig) after = -1
    else if (s.t > 3 && after < 0) after = n
    if (after >= 0 && n - after > 36) break
  }
  const mp4 = resolve(out, `${chassis}${suffix}.mp4`)
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', resolve(dir, 'f%04d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-preset', 'slow', '-movflags', '+faststart', mp4])
  // contact sheet: 24 evenly spaced frames, 6 x 4
  const sheet = resolve(out, `${chassis}${suffix}-sheet.png`)
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', mp4, '-vf', `select='not(mod(n\\,${Math.max(1, Math.floor(n / 24))}))',scale=400:-1,tile=6x4`, '-frames:v', '1', sheet])
  rmSync(dir, { recursive: true, force: true })
  writeFileSync(resolve(out, `${chassis}${suffix}.txt`), `${chassis}: ${n} frames at ${FPS} fps (${(n / FPS).toFixed(1)} s), timing ${timing}${kill ? ', kill' : ''}\n`)
  console.log(chassis, n, 'frames ->', mp4)
  await page.close()
}
await browser.close()
