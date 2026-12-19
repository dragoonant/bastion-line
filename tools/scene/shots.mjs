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

// name, script time, environment, camera preset
const SHOTS = [
  ['01-overview-orbit', 26, 'orbit', 'overview'],
  ['02-overview-ground', 26, 'ground', 'overview'],
  ['03-overview-storm', 26, 'storm', 'overview'],
  ['04-launch-catapult', 3.3, 'orbit', 'lane1'],
  ['05-close-duel', 11, 'orbit', 'lane0'],
  ['06-ability-beam', 14.5, 'orbit', 'lane1'],
  ['07-shield-heal', 17.25, 'orbit', 'lane1'],
  ['08-stun-and-blast', 22.0, 'orbit', 'follow'],
  ['09-strike-cutin-windup', 34.0, 'orbit', 'overview'],
  ['10-strike-impact', 34.62, 'orbit', 'overview'],
  ['11-bastion-explosion', 48.0, 'ground', 'follow'],
  ['12-surge', 53.5, 'orbit', 'overview'],
  ['13-braced-strike', 61.7, 'storm', 'overview'],
  ['14-carrier-destruction', 87.0, 'orbit', 'overview'],
  ['15-carrier-final-blast', 89.2, 'orbit', 'overview'],
  ['16-carrier-aftermath', 91.8, 'orbit', 'overview'],
]

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message))
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('console', m.type(), m.text().slice(0, 300)) })
await page.goto(`${url}?autoplay=0&quality=${quality}`)
await page.waitForFunction(() => window.__blReady === true, null, { timeout: 180000 })
await page.addStyleTag({ content: '.ui,.hud{display:none!important}' })
const t0 = Date.now()
for (const [name, t, env, cam] of SHOTS) {
  if (only?.length && !only.some((o) => name.includes(o))) continue
  const s = Date.now()
  await page.evaluate(([e, c]) => { window.__bl.setEnv(e); window.__bl.setCamera(c) }, [env, cam])
  await page.evaluate((tt) => window.__bl.seek(tt), t)
  await page.evaluate(() => window.__bl.renderNow())
  await page.screenshot({ path: resolve(outDir, `${name}.png`) })
  console.log(`${name} t=${t} ${env}/${cam} ${(Date.now() - s) / 1000}s`)
}
const info = await page.evaluate(() => window.__bl.info())
console.log('renderer info', JSON.stringify(info), `total ${(Date.now() - t0) / 1000}s`)
await browser.close()
if (server) { try { process.kill(server.pid) } catch { /* shell wrapper may already be gone */ } }
