// Screenshots of the REAL game client (not the demo page): default commander view, zoomed out, zoomed in (with a drag pan) and the
// minimap, per environment, plus a side-B mirror view and a drag-to-place check.
//   node tools/scene/client-shots.mjs --url http://localhost:5298 [--out docs/status/scene/field-scale] [--envs orbit,ground,storm]
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const a = process.argv.slice(2)
const opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d }
const base = opt('--url', 'http://localhost:5290')
const out = opt('--out', 'docs/status/scene/field-scale')
const envs = opt('--envs', 'orbit,ground,storm').split(',')
const hw = a.includes('--hw')
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ args: hw ? ['--use-angle=d3d11', '--ignore-gpu-blocklist'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })

async function toMatch(page, query, env) {
  await page.goto(base + '/?' + query)
  await page.getByTestId('name-input').fill('Tester'); await page.getByTestId('name-ok').click()
  await page.getByTestId('new-game').click()
  await page.getByTestId('starter-concord').click(); await page.getByTestId('starter-confirm').click()
  await page.getByTestId('mode-skirmish').click(); await page.getByTestId('level-easy').click()
  await page.getByTestId(`env-${env}`).click()
  await page.getByTestId('launch-match').waitFor({ state: 'visible' })
  await page.waitForFunction(() => !document.querySelector('[data-testid=launch-match]')?.hasAttribute('disabled'), null, { timeout: 120000 })
  await page.getByTestId('launch-match').click()
  await page.getByTestId('hand').waitFor({ timeout: 120000 })
  await page.waitForFunction(() => !document.querySelector('[data-testid=match-loading]'), null, { timeout: 120000 })
}
const adv = (page, s) => page.evaluate((s) => window.__blc.advance(s), s)
const settle = (page, ms = 1200) => page.waitForTimeout(ms)
// no cut-in or slow-motion beat on screen (the minimap fades out while one plays)
const calm = async (page) => { await page.waitForFunction(() => document.querySelector('[data-testid=minimap]')?.style.opacity === '1', null, { timeout: 60000 }).catch(() => {}); await page.waitForTimeout(700) }
const snap = async (page, file) => { await calm(page); await page.screenshot({ path: file }) }

for (const env of envs) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('pageerror', e.message))
  await toMatch(page, 'quality=high&coach=0&seed=7', env)
  await page.evaluate(() => window.__blc.autopilot(true))
  await adv(page, 44)
  await page.evaluate(() => window.__blc.autopilot(false))
  await settle(page, 2500)
  await snap(page, `${out}/client-${env}-default.png`)
  console.log(env, 'default', JSON.stringify(await page.evaluate(() => (() => { const r = window.__blc.ctl().handle.rt; return { v: r.viewState, p: r.rig.preset, pos: r.rig.pos.toArray(), insets: r.insets } })())))
  await page.mouse.move(800, 450)
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, 300)
  await settle(page, 1800)
  await snap(page, `${out}/client-${env}-zoomed-out.png`)
  for (let i = 0; i < 14; i++) await page.mouse.wheel(0, -300)
  await settle(page, 1500)
  // right-drag pan: grab the ground and pull it down-left
  await page.mouse.move(900, 400); await page.mouse.down({ button: 'right' }); await page.mouse.move(700, 600, { steps: 8 }); await page.mouse.up({ button: 'right' })
  await settle(page, 1800)
  await snap(page, `${out}/client-${env}-zoomed-in.png`)
  await ctx.close()
}
if (envs.includes('orbit')) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('pageerror', e.message))
  await toMatch(page, 'quality=high&coach=0&seed=7&view=b', 'orbit')
  await page.evaluate(() => window.__blc.autopilot(true))
  await adv(page, 44)
  await page.evaluate(() => window.__blc.autopilot(false))
  await settle(page, 2500)
  await snap(page, `${out}/client-orbit-sideB-mirror.png`)
  await ctx.close()
}
await browser.close()
