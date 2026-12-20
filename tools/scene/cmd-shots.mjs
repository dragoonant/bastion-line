// Commander-view shots of the demo page: node tools/scene/cmd-shots.mjs --url http://localhost:5298/battlefield.html
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const a = process.argv.slice(2)
const opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d }
const url = opt('--url', 'http://localhost:5290/battlefield.html')
const out = opt('--out', 'docs/status/scene/field-scale')
const only = opt('--only', '')
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
page.on('pageerror', (e) => console.log('pageerror', e.message))
await page.goto(`${url}?autoplay=0&quality=${opt('--quality', 'high')}&cam=commander&minimap=1`)
await page.waitForFunction(() => window.__bl && window.__bl.rt, null, { timeout: 120000 })
const shots = [
  ['cmd-orbit-default', 26, 'orbit', 'A', 1, null],
  ['cmd-orbit-out', 26, 'orbit', 'A', 0.4, null],
  ['cmd-orbit-in', 26, 'orbit', 'A', 1, [58, 30]],
  ['cmd-ground-default', 26, 'ground', 'A', 1, null],
  ['cmd-storm-default', 26, 'storm', 'A', 1, null],
  ['cmd-orbit-sideB', 26, 'orbit', 'B', 1, null],
]
for (const [name, t, env, side, zoom, pan] of shots) {
  if (only && !only.split(',').includes(name)) continue
  await page.evaluate(([t, env, side, zoom, pan]) => { const b = window.__bl; b.setEnv(env); b.setViewSide(side); b.resetView(); b.zoomView(zoom); if (pan) b.panView(pan[0], pan[1]); b.seek(t); for (let i = 0; i < 40; i++) b.rt.update(1 / 30); b.renderNow() }, [t, env, side, zoom, pan])
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/${name}.png` })
  console.log(name, JSON.stringify(await page.evaluate(() => window.__bl.viewState())))
}
await browser.close()
