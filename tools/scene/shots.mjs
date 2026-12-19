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
const outDir = resolve(root, 'docs/status/scene')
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
]

const custom = arg('shot', '')
if (custom) for (const c of custom.split(',')) { const [n, t, e, cm] = c.split(':'); SHOTS.push([n, Number(t), e, cm]) }
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
let curQ = quality
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message))
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console', m.type(), m.text().slice(0, 300)) })
await page.goto(`${url}?autoplay=0&quality=${quality}&models=${arg('models', 'glb')}`)
await page.waitForFunction(() => window.__blReady === true, null, { timeout: 180000 })
await page.addStyleTag({ content: '.ui,.hud{display:none!important}' })
const t0 = Date.now()
await page.evaluate(() => document.fonts.ready)
for (const [name, t, env, cam, opt] of SHOTS) {
  if (only?.length && !only.some((o) => name.includes(o))) continue
  const s = Date.now()
  const w = opt?.w ?? 1600, h = opt?.h ?? 900, q = opt?.quality ?? quality
  await page.setViewportSize({ width: w, height: h })
  if (q !== curQ) { await page.evaluate((qq) => window.__bl.setQuality(qq), q); curQ = q }
  await page.evaluate(([e, c]) => { window.__bl.setEnv(e); window.__bl.setCamera(c) }, [env, cam])
  await page.evaluate((tt) => window.__bl.seek(tt), t)
  await page.evaluate(() => window.__bl.renderNow())
  await page.evaluate(() => window.__bl.renderNow())
  await page.screenshot({ path: resolve(outDir, `${name}.png`) })
  console.log(`${name} t=${t} ${env}/${cam} ${(Date.now() - s) / 1000}s`)
}
const info = await page.evaluate(() => window.__bl.info())
console.log('renderer info', JSON.stringify(info), `total ${(Date.now() - t0) / 1000}s`)
await browser.close()
if (server) { try { process.kill(server.pid) } catch { /* shell wrapper may already be gone */ } }
