// Leg joint angles (degrees) of the striking machine through a signature film: hip, sideways splay and knee for each leg.
//   node tools/scene/film-legs.mjs --sig redoubt [--url http://localhost:5310/battlefield.html] [--step 6] [--max 9]
// Flags every sample where a hip leaves -62..78, a knee leaves 0..135 (the limiter holds the shin at 125 plus the thigh fold), or the legs scissor wider than 110 degrees.
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const a = process.argv.slice(2)
const arg = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d }
const url = arg('url', 'http://localhost:5310/battlefield.html'), sig = arg('sig', 'redoubt'), step = +arg('step', 6), max = +arg('max', 9.6)
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 640, height: 360 } })
await page.goto(`${url}?sig=${sig}&loop=0&cam=commander&quality=low&timing=perfect`, { timeout: 180000 })
await page.waitForFunction(() => window.__blReady === true, null, { timeout: 240000 })
await page.evaluate((s) => { window.__bl.pauseLoop(true); window.__bl.signature(s, { timing: 'perfect', kill: false }); window.__bl.sigStep(18, 1 / 30) }, sig)
const read = () => page.evaluate(async (s) => {
  const { measureLeg } = await import('/src/scene/rigs/limits.ts')
  const u = [...window.__bl.rt.unitsDebug()].find((x) => x.chassis === s)
  if (!u) return null
  u.model.root.updateMatrixWorld(true)
  const D = 180 / Math.PI, f = (m) => m && [Math.round(m.hip * D), Math.round(m.hipSide * D), Math.round(m.knee * D)]
  return { L: f(measureLeg(u.model.root, 'L')), R: f(measureLeg(u.model.root, 'R')), t: window.__bl.showcase?.sig?.t }
}, sig)
let n = 0, bad = 0
for (let i = 0; i < 700; i++) {
  const sh = await page.evaluate(() => window.__bl.showcase?.sig)
  if (sh && sh.t > max) break
  if (sh && i % step === 0) {
    const r = await read()
    if (r?.L && r?.R) {
      const why = []
      for (const [s, m] of [['L', r.L], ['R', r.R]]) { if (m[0] < -62 || m[0] > 78) why.push(`${s} hip ${m[0]}`); if (m[2] < -5 || m[2] > 135) why.push(`${s} knee ${m[2]}`) }
      if (Math.abs(r.L[0] - r.R[0]) > 110) why.push(`scissor ${Math.abs(r.L[0] - r.R[0])}`)
      if (why.length) bad++
      console.log(`t=${sh.t.toFixed(2)} L hip/splay/knee ${r.L}  R ${r.R}  ${why.join(', ')}`)
    }
  }
  await page.evaluate(() => window.__bl.sigStep(1, 1 / 30)); n++
}
console.log(`${sig}: ${bad} flagged samples`)
await browser.close()
