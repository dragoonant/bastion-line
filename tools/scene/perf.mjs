// Frame cost on real hardware GL (headless Chromium over ANGLE/D3D11). Usage: node tools/scene/perf.mjs [--url ...]
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const i = process.argv.indexOf('--url')
const url = i >= 0 ? process.argv[i + 1] : 'http://localhost:5297/battlefield.html'
const qi = process.argv.indexOf('--q')
const extra = qi >= 0 ? '&' + process.argv[qi + 1] : ''
const b = await chromium.launch({ headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] })
const p = await b.newPage({ viewport: { width: 1600, height: 900 } })
await p.goto(`${url}?autoplay=0&quality=high&models=glb&match=dominion2${extra}`)
await p.waitForFunction(() => window.__blReady === true, null, { timeout: 120000 })
console.log('renderer', await p.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2'); return c.getParameter(c.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL) }))
for (const n of [0, 10, 20]) {
  await p.evaluate((n) => { window.__bl.seek(30); if (n) window.__bl.stress(n, 0) }, n)
  const rate = await p.evaluate(async () => { const t0 = performance.now(); let f = 0; await new Promise((res) => { const l = () => { f++; if (performance.now() - t0 > 3000) res(undefined); else requestAnimationFrame(l) }; requestAnimationFrame(l) }); return f / ((performance.now() - t0) / 1000) })
  const bn = await p.evaluate(() => window.__bl.bench(120))
  console.log(`units ${n || 'demo'}: rAF ${rate.toFixed(1)} fps, update ${bn.updateMs.toFixed(2)} ms, render+GPU finish ${bn.renderMs.toFixed(2)} ms`)
}
await b.close()
