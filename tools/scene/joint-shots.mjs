// Joint Strike, Overdrive and field length 130 shots on the demo page. Hardware GL.
//   node tools/scene/joint-shots.mjs --url http://localhost:5312/battlefield.html [--out docs/status/scene/joint]
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const a = process.argv.slice(2)
const opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d }
const base = opt('--url', 'http://localhost:5312/battlefield.html')
const out = resolve(import.meta.dirname, '../..', opt('--out', 'docs/status/scene/joint'))
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] })
const SHOTS = [
  // name, query, time, camera
  ['joint-1-overdrive-lane', '', 54.6, 'lane1'],
  ['joint-2-overdrive-overview', '', 55.2, 'overview'],
  ['joint-2b-overdrive-commander', '', 54.4, 'commander'],
  ['joint-3-hold', '', 56.3, 'overview'],
  ['joint-4-hold-late', '', 57.0, 'overview'],
  ['joint-5-impact', '', 57.65, 'overview'],
  ['joint-6-impact-late', '', 57.95, 'overview'],
  ['field130-overview', 'fieldLength=130', 30, 'overview'],
  ['field130-commander', 'fieldLength=130', 30, 'commander'],
  ['field130-strike', 'fieldLength=130', 35.12, 'overview'],
  ['field130-joint-hold', 'fieldLength=130', 56.3, 'overview'],
]
const pages = new Map()
for (const [name, q, t, cam] of SHOTS) {
  let pg = pages.get(q)
  if (!pg) {
    pg = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
    pg.on('pageerror', (e) => console.log('pageerror', e.message))
    await pg.goto(`${base}?autoplay=0&quality=high&models=glb${q ? '&' + q : ''}`, { timeout: 180000 })
    await pg.waitForFunction(() => window.__blReady === true, null, { timeout: 240000 })
    await pg.addStyleTag({ content: '.ui,.hud{display:none!important}' })
    pages.set(q, pg)
  }
  await pg.evaluate(([c]) => { window.__bl.setEnv('orbit'); window.__bl.setCamera(c) }, [cam])
  await pg.evaluate((tt) => window.__bl.seek(tt), t)
  await pg.evaluate(() => { window.__bl.renderNow(); window.__bl.renderNow() })
  await pg.screenshot({ path: resolve(out, `${name}.png`) })
  console.log(name)
}
await browser.close()
