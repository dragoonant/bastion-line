// Strike cut-ins in the REAL client (angled commander view, real HUD insets): wind-up, ring, impact. Hardware GL.
//   node tools/scene/client-strike.mjs --url http://localhost:5312 [--env ground] [--out docs/status/scene/client-strike] [--tag x]
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const a = process.argv.slice(2)
const opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d }
const base = opt('--url', 'http://localhost:5312'), out = opt('--out', 'docs/status/scene/client-strike'), env = opt('--env', 'ground'), tag = opt('--tag', env)
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] })
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log('pageerror', e.message))
await page.goto(base + '/?quality=high&coach=0&seed=7')
await page.getByTestId('name-input').fill('Tester'); await page.getByTestId('name-ok').click()
await page.getByTestId('new-game').click()
await page.getByTestId('starter-concord').click(); await page.getByTestId('starter-confirm').click()
await page.getByTestId('mode-skirmish').click(); await page.getByTestId('level-easy').click()
await page.getByTestId(`env-${env}`).click()
await page.waitForFunction(() => !document.querySelector('[data-testid=launch-match]')?.hasAttribute('disabled'), null, { timeout: 120000 })
await page.getByTestId('launch-match').click()
await page.getByTestId('hand').waitFor({ timeout: 120000 })
await page.waitForFunction(() => !document.querySelector('[data-testid=match-loading]'), null, { timeout: 120000 })
// fight until a Strike is legal for one of the player's machines
const slot = await page.evaluate(() => {
  const b = window.__blc; b.autopilot(true)
  for (let i = 0; i < 40; i++) {
    b.advance(5)
    const c = b.ctl(), s = c.driver.state
    for (const u of s.sides.A.sorties) if (u.status === 'field' && u.transit === 0 && c.driver.check({ type: 'strike', slot: u.slot }) === null) { b.autopilot(false); return u.slot }
  }
  return -1
})
console.log('strike slot', slot)
if (slot < 0) process.exit(1)
await page.waitForTimeout(1500)
await page.screenshot({ path: `${out}/${tag}-0-before.png` })
await page.evaluate((s) => window.__blc.ctl().beginStrike(s), slot)
for (const [name, ms] of [['1-wipe', 450], ['2-windup', 1200], ['3-ring', 900]]) { await page.waitForTimeout(ms); await page.screenshot({ path: `${out}/${tag}-${name}.png` }) }
await page.evaluate(() => window.__blc.ctl().press())
for (const [name, ms] of [['4-hit', 500], ['5-after', 1300]]) { await page.waitForTimeout(ms); await page.screenshot({ path: `${out}/${tag}-${name}.png` }) }
await page.waitForTimeout(4000)
await page.screenshot({ path: `${out}/${tag}-6-return.png` })
await browser.close()
