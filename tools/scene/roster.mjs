// Roster shots: every chassis in a launch, an attack and a Strike close-up, from the four demo matches.
// Usage: node tools/scene/roster.mjs --url http://localhost:5297/battlefield.html [--only kestrel,tern]
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const args = process.argv.slice(2)
const arg = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d }
const only = arg('only', '')?.split(',').filter(Boolean)
const url = arg('url', 'http://localhost:5297/battlefield.html')
const out = resolve(import.meta.dirname, '../../docs/status/scene/roster')
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const MATCHES = ['dominion', 'league', 'dominion2', 'league2']
const seen = new Set()
for (const m of MATCHES) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message))
  await page.goto(`${url}?autoplay=0&quality=high&models=glb&match=${m}`)
  await page.waitForFunction(() => window.__blReady === true, null, { timeout: 240000 })
  await page.addStyleTag({ content: '.ui,.hud{display:none!important}' })
  const plan = await page.evaluate(() => window.__bl.demoPlan())
  for (const p of plan) {
    if (seen.has(p.chassis) || (only?.length && !only.includes(p.chassis))) continue
    seen.add(p.chassis)
    const shot = async (kind, t, strike) => {
      await page.evaluate(([tt]) => { window.__bl.setCamera('unit'); window.__bl.seek(tt) }, [t])
      await page.evaluate(([id]) => window.__bl.focusUnit(id, 1), [p.id])
      if (strike) await page.evaluate(([id]) => window.__bl.strikeNow(id, null, 1.3), [p.id])
      await page.evaluate(() => { window.__bl.renderNow(); window.__bl.renderNow() })
      await page.screenshot({ path: resolve(out, `${p.chassis}-${kind}.png`) })
    }
    await shot('launch', p.launch + 0.45, false)
    await shot('attack', p.attack + 1.2, false)
    await shot('strike', p.attack + 1.2, true)
    console.log(m, p.chassis, p.id)
  }
  await page.close()
}
await browser.close()
console.log('roster chassis', seen.size)
