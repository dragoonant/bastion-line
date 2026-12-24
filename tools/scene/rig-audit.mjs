// Joint audit of every rigged chassis through every clip: hip swing, knee flexion, sideways splay and how far apart the
// two thighs get (the "scissor"), all in degrees, from the bone positions. Prints a table and flags what leaves a plausible range.
//   node tools/scene/rig-audit.mjs --url http://localhost:5310 [--json out.json]
import { createRequire } from 'node:module'
import { readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const a = process.argv.slice(2)
const arg = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d }
const base = arg('url', 'http://localhost:5310')
const ids = readdirSync(resolve(import.meta.dirname, '../../public/models')).filter((f) => f.endsWith('.glb')).map((f) => f.slice(0, -4))
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage()
page.on('pageerror', (e) => console.log('pageerror', e.message))
await page.goto(`${base}/tools/scene/rig-audit.html`, { timeout: 180000 })
await page.waitForFunction(() => window.__auditReady === true, null, { timeout: 120000 })
const all = {}, bad = []
for (const id of ids) {
  all[id] = await page.evaluate((i) => window.__audit(i), id)
  for (const [clip, r] of Object.entries(all[id])) {
    const why = []
    if (r.hip[0] < -62) why.push(`hip back ${r.hip[0]}`)
    if (r.hip[1] > 78) why.push(`hip fwd ${r.hip[1]}`)
    if (r.knee[0] < -5) why.push(`knee hyperextends ${r.knee[0]}`)
    if (r.knee[1] > 125) why.push(`knee ${r.knee[1]}`)
    if (r.side > 40) why.push(`hip splay ${r.side}`)
    if (r.scissor > 95) why.push(`scissor ${r.scissor}`)
    if (why.length) bad.push(`${id}/${clip}: ${why.join(', ')}`)
  }
}
console.log('clip ranges (deg) per chassis: hip[min,max] knee[min,max] splay scissor')
for (const id of ids) console.log(id.padEnd(13) + Object.entries(all[id]).map(([c, r]) => `${c} h${r.hip} k${r.knee} s${r.side} x${r.scissor}`).join(' | '))
console.log(bad.length ? `\nOUT OF RANGE (${bad.length}):\n` + bad.join('\n') : '\nall clips inside the limits')
if (arg('json')) writeFileSync(arg('json'), JSON.stringify(all, null, 1))
await browser.close()
