// Deterministic screenshots of the battlefield prototype.
// Usage: node tools/scene/shots.mjs [--url http://localhost:5290/battlefield.html] [--only name,name] [--quality high]
// Time is driven through window.__bl.seek(seconds) + window.__bl.renderNow(); never wall-clock waits.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const args = process.argv.slice(2)
const arg = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d }
const only = arg('only', '')?.split(',').filter(Boolean)
const quality = arg('quality', 'high')
const root = resolve(import.meta.dirname, '../..')
const outDir = resolve(root, 'docs/status/scene', arg('out', ''))
mkdirSync(outDir, { recursive: true })

let url = arg('url', 'http://localhost:5290/battlefield.html')
let server = null
async function reachable(u) { try { const r = await fetch(u); return r.ok } catch { return false } }
if (!(await reachable(url))) {
  const port = 5297
  server = spawn('npx', ['vite', '--port', String(port), '--strictPort'], { cwd: root, shell: true, stdio: 'ignore' })
  url = `http://localhost:${port}/battlefield.html`
  for (let i = 0; i < 60 && !(await reachable(url)); i++) await new Promise((r) => setTimeout(r, 500))
}

// name, script time, environment, camera preset, [options { w, h, quality }]
const PLACE = { side: 'A', ranges: [{ min: 0.08, max: 0.55 }, { min: 0.08, max: 0.62 }], ghost: { chassis: 'mistral', faction: 'concord', class: 'brawler' }, engageRadius: 18, label: 'LANDS IN 1.8 S' }
const SHOTS = [
  ['01-overview-orbit', 26, 'orbit', 'overview'],
  ['02-overview-ground', 26, 'ground', 'overview'],
  ['03-overview-storm', 26, 'storm', 'overview'],
  ['04-launch-catapult', 3.3, 'orbit', 'lane1'],
  ['05-close-duel', 11, 'orbit', 'lane0'],
  ['06-ability-beam', 14.5, 'orbit', 'lane1'],
  ['07-shield-heal', 17.25, 'orbit', 'lane1'],
  ['08-stun-and-blast', 22.0, 'orbit', 'follow'],
  ['09-strike-hold-two-sided', 34.85, 'orbit', 'overview'],
  ['10-strike-impact', 35.12, 'orbit', 'overview'],
  ['11-bastion-explosion', 48.0, 'ground', 'follow'],
  ['12-surge', 53.5, 'orbit', 'overview'],
  ['13-braced-strike', 62.12, 'storm', 'overview'],
  ['14-carrier-destruction', 87.0, 'orbit', 'overview'],
  ['15-carrier-final-blast', 89.2, 'orbit', 'overview'],
  ['16-carrier-aftermath', 91.8, 'orbit', 'overview'],
  ['17-guarded-bastion-deflect', 41.05, 'orbit', 'lane1'],
  ['18-taunt-lines', 52.6, 'orbit', 'lane1'],
  ['19-mark-reticle', 11.2, 'orbit', 'lane1'],
  ['20-stealth-shimmer', 12, 'orbit', 'lane1'],
  ['21-leap', 24.5, 'orbit', 'overview'],
  ['22-deployed-drone-turret', 28, 'orbit', 'lane1'],
  ['23-pierce-line', 57.5, 'orbit', 'lane1'],
  ['24-cone', 64.25, 'orbit', 'lane1'],
  ['25-strike-gauge-overview', 30, 'orbit', 'overview'],
  ['26-deep-overview', 26, 'deep', 'overview'],
  ['27-deep-lane', 14.5, 'deep', 'lane1'],
  ['28-ground-horizon', 26, 'ground', 'horizon'],
  ['29-storm-lightning', 45.35, 'storm', 'horizon'],
  ['30-overview-4x3', 26, 'orbit', 'overview', { w: 1200, h: 900 }],
  ['31-medium-quality', 26, 'orbit', 'overview', { quality: 'medium' }],
  ['32-low-quality', 26, 'orbit', 'overview', { quality: 'low' }],
  ['33-strike-hold-braced', 61.8, 'orbit', 'overview'],
  ['34-glb-overview', 20, 'orbit', 'overview'],
  ['35-glb-strike-closeup-kestrel', 34.3, 'orbit', 'overview'],
  // all nine real chassis (no stand-in boxes): a three-versus-three overview per demo variant, one close-up per chassis
  ['36-cast-dominion-overview', 29, 'orbit', 'overview'],
  ['37-cast-league-overview', 29, 'orbit', 'overview', { match: 'league' }],
  ['38-chassis-kestrel', 14.3, 'orbit', 'unit', { unit: 'A-kestrel' }],
  ['39-chassis-mistral', 12, 'orbit', 'unit', { unit: 'A-mistral' }],
  ['40-chassis-gannet', 17.2, 'orbit', 'unit', { unit: 'A-swift' }],
  ['41-chassis-rampart-guard', 55, 'orbit', 'unit', { unit: 'B-bulwark' }],
  ['42-chassis-barbican', 14, 'orbit', 'unit', { unit: 'B-rampart' }],
  ['43-chassis-flint', 15, 'orbit', 'unit', { unit: 'B-basalt' }],
  ['44-chassis-auger-drill', 56, 'orbit', 'unit', { unit: 'B-bulwark', match: 'league' }],
  ['45-chassis-jackal', 30.2, 'orbit', 'unit', { unit: 'B-jackal', match: 'league' }],
  ['46-chassis-gimlet', 15, 'orbit', 'unit', { unit: 'B-basalt', match: 'league' }],
  ['47-strike-hold-real-models', 34.4, 'orbit', 'overview'],
  ['48-strike-hold-league', 60.9, 'orbit', 'overview', { match: 'league' }],
  // wide lanes: launch-depth zone bands while placing a card, lateral spread of a fight, the lane preset
  ['49-placement-ghost', 8, 'orbit', 'overview', { place: { spec: PLACE, at: [0, 0.4, 0.25] } }],
  ['50-placement-clamped-ground', 8, 'ground', 'overview', { place: { spec: { ...PLACE, label: 'OUT OF RANGE' }, at: [0, 0.9, 0.5] } }],
  ['51-lateral-spread-follow', 30, 'orbit', 'follow'],
  ['52-wide-lane-ground', 26, 'ground', 'lane1'],
  // real-match checks: ten machines along one lane, a fight passing behind them, the HUD insets at three window sizes
  ['58-stress-ten-overview', 26, 'orbit', 'overview', { stress: true }],
  ['59-stress-ten-lane', 26, 'orbit', 'lane1', { stress: true }],
  ['60-stress-fight-behind', 26, 'orbit', 'follow', { stress: 'behind' }],
  ['61-insets-16x9', 26, 'orbit', 'overview', { insets: { top: 56, right: 0, bottom: 270, left: 0 } }],
  ['62-insets-720p', 26, 'ground', 'overview', { w: 1280, h: 720, insets: { top: 48, right: 0, bottom: 216, left: 0 } }],
  ['63-insets-4x3', 26, 'storm', 'overview', { w: 1200, h: 900, insets: { top: 56, right: 0, bottom: 270, left: 0 } }],
  ['53-overview-storm-4x3', 26, 'storm', 'overview', { w: 1200, h: 900 }],
  // placed launches: inbound markers (both sides see them), the deep drop being punished, the interception
  ['54-inbound-marker-flight', 4.9, 'orbit', 'overview'],
  ['55-deep-drop-punished', 8.6, 'orbit', 'overview'],
  ['56-interception-landing', 46.0, 'orbit', 'overview'],
  ['57-interception-holds', 49.5, 'orbit', 'follow'],
]

const custom = arg('shot', '')
if (custom) for (const c of custom.split(',')) { const [n, t, e, cm, sd] = c.split(':'); SHOTS.push([n, Number(t), e, cm, sd ? (sd.includes('-') ? { sides: sd } : { match: sd }) : undefined]) }
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
const metric = await browser.newPage()
/** share of pixels with luminance above 240 (of 255) */
async function overShare(buf) {
  return metric.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode()
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
    const g = c.getContext('2d'); g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, c.width, c.height).data
    let n = 0
    for (let i = 0; i < d.length; i += 4) if (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2] > 240) n++
    return n / (d.length / 4)
  }, buf.toString('base64'))
}
const LIMIT = 0.12
const bright = []
if (args.includes('--measure')) {
  const { readdirSync, readFileSync } = await import('node:fs')
  for (const f of readdirSync(outDir).filter((x) => x.endsWith('.png')).sort()) console.log(f, (100 * await overShare(readFileSync(resolve(outDir, f)))).toFixed(1) + '%')
  await browser.close(); if (server) { try { process.kill(server.pid) } catch {} } process.exit(0)
}
let curQ = quality
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message))
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console', m.type(), m.text().slice(0, 300)) })
const pages = { dominion: page }
const extra = new Map()
async function openPage(pg, match, sides = '') {
  pg.on('pageerror', (e) => console.log('PAGE ERROR', e.message))
  pg.on('console', (m) => { if (m.type() === 'error') console.log('console', m.type(), m.text().slice(0, 300)) })
  await pg.goto(`${url}?autoplay=0&quality=${quality}&models=${arg('models', 'glb')}&match=${match}${sides ? `&sides=${sides}` : ''}`)
  await pg.waitForFunction(() => window.__blReady === true, null, { timeout: 180000 })
  await pg.addStyleTag({ content: '.ui,.hud{display:none!important}' })
  await pg.evaluate(() => document.fonts.ready)
}
await openPage(page, 'dominion')
const t0 = Date.now()
for (const [name, t, env, cam, opt] of SHOTS) {
  if (only?.length && !only.some((o) => name.includes(o))) continue
  const s = Date.now()
  const w = opt?.w ?? 1600, h = opt?.h ?? 900, q = opt?.quality ?? quality
  let pg = page
  { const key = `${opt?.match ?? 'dominion'}|${opt?.sides ?? ''}`; if (key !== 'dominion|') { if (!extra.has(key)) { const np = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 }); await openPage(np, opt?.match ?? 'dominion', opt?.sides ?? ''); extra.set(key, np) } pg = extra.get(key) } }
  await pg.setViewportSize({ width: w, height: h })
  if (q !== curQ) { await pg.evaluate((qq) => window.__bl.setQuality(qq), q); curQ = q }
  await pg.evaluate(([e, c]) => { window.__bl.setEnv(e); window.__bl.setCamera(c) }, [env, cam])
  await pg.evaluate((i) => window.__bl.setInsets(i), opt?.insets ?? null)
  await pg.evaluate((tt) => window.__bl.seek(tt), t)
  if (opt?.stress) await pg.evaluate((m) => { window.__bl.stress(10, 1); if (m === 'behind') window.__bl.stressBehind() }, opt.stress)
  if (opt?.unit) await pg.evaluate(([id, f, s]) => window.__bl.focusUnit(id, f, s ?? undefined), [opt.unit, opt.flip ?? 1, opt.side ?? null])
  await pg.evaluate((pl) => { window.__bl.setPlacement(pl ? pl.spec : null); if (pl) window.__bl.placeAt(pl.at[0], pl.at[1], pl.at[2]) }, opt?.place ?? null)
  await pg.evaluate(() => window.__bl.renderNow())
  await pg.evaluate(() => window.__bl.renderNow())
  const png = await pg.screenshot({ path: resolve(outDir, `${name}.png`) })
  const share = await overShare(png)
  if (share > LIMIT) bright.push(name)
  console.log(`${name} t=${t} ${env}/${cam} ${(Date.now() - s) / 1000}s over240=${(share * 100).toFixed(1)}%${share > LIMIT ? '  FAIL' : ''}`)
}
const info = await page.evaluate(() => window.__bl.info())
const bench = await page.evaluate(() => window.__bl.bench(30))
console.log('bench (software GL; update ms is real CPU)', JSON.stringify(bench))
console.log('renderer info', JSON.stringify(info), `total ${(Date.now() - t0) / 1000}s`)
await browser.close()
if (bright.length) console.log('OVER-BRIGHT (>12% of pixels above 240):', bright.join(', '))
if (server) { try { process.kill(server.pid) } catch { /* shell wrapper may already be gone */ } }
if (bright.length) process.exitCode = 1
