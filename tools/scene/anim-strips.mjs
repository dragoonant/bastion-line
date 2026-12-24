// Frame strips of a signature film: steps the showcase by hand and grabs the frame at each film time.
//   node tools/scene/anim-strips.mjs --url http://localhost:5310/battlefield.html --sig redoubt --times 1.1,1.4,1.7 [--out name]
// Writes docs/status/scene/animation/<name>-<t>.png (1280x720), the raw frames for a strip montage.
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const a = process.argv.slice(2)
const arg = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d }
const url = arg('url', 'http://localhost:5310/battlefield.html'), sig = arg('sig', 'redoubt')
const times = arg('times', '1.2,1.5,2.0').split(',').map(Number)
const out = resolve(import.meta.dirname, '../../docs/status/scene/animation'); mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message))
await page.goto(`${url}?sig=${sig}&loop=0&cam=commander&quality=high&timing=perfect`, { timeout: 180000 })
await page.waitForFunction(() => window.__blReady === true, null, { timeout: 240000 })
await page.addStyleTag({ content: '.ui,.hud{display:none!important}' })
await page.evaluate((s) => { window.__bl.pauseLoop(true); window.__bl.signature(s, { timing: 'perfect', kill: false }); window.__bl.sigStep(18, 1 / 30) }, sig)
// run into the film
let guard = 0
while (guard++ < 400) { const s = await page.evaluate(() => { window.__bl.sigStep(1, 1 / 30); return window.__bl.showcase?.sig }); if (s) break }
for (const t of times) {
  for (let i = 0; i < 900; i++) {
    const s = await page.evaluate(() => window.__bl.showcase?.sig)
    if (!s || s.t >= t) break
    await page.evaluate(() => window.__bl.sigStep(1, 1 / 30))
  }
  await page.screenshot({ path: resolve(out, `${arg('out', sig)}-${t}.png`) })
}
await browser.close()
