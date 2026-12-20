// Drag-to-place on the REAL client (run it against `vite preview` of a build): drag a ready card onto a lane, in the default view and
// after a zoom-out and a pan, and check that the unit lands where it was dropped.
//   node tools/scene/client-drag.mjs --url http://localhost:5299 [--out docs/status/scene/field-scale]
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const a = process.argv.slice(2)
const opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d }
const base = opt('--url', 'http://localhost:5299'), out = opt('--out', 'docs/status/scene/field-scale')
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
const errs = []
page.on('pageerror', (e) => { errs.push(e.message); console.log('pageerror', e.message) })
await page.goto(base + '/?quality=medium&coach=0&seed=7')
await page.getByTestId('name-input').fill('Tester'); await page.getByTestId('name-ok').click()
await page.getByTestId('new-game').click()
await page.getByTestId('starter-concord').click(); await page.getByTestId('starter-confirm').click()
await page.getByTestId('mode-skirmish').click(); await page.getByTestId('level-easy').click()
await page.waitForFunction(() => !document.querySelector('[data-testid=launch-match]')?.hasAttribute('disabled'), null, { timeout: 120000 })
await page.getByTestId('launch-match').click()
await page.getByTestId('hand').waitFor({ timeout: 120000 })
await page.waitForFunction(() => !document.querySelector('[data-testid=match-loading]'), null, { timeout: 120000 })
const rtEval = (fn, arg) => page.evaluate(fn, arg)
let failed = 0
async function dragOnce(label, tx, ty) {
  await page.evaluate(() => window.__blc.advance(10))
  const card = page.locator('[data-testid^="hand-"][data-status="ready"]:not(.cant)').first()
  await card.waitFor({ timeout: 30000 })
  const slot = Number((await card.getAttribute('data-testid')).replace('hand-', ''))
  const b = await card.boundingBox()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, b.y - 120, { steps: 6 })
  await page.mouse.move(tx, ty, { steps: 12 })
  await page.waitForTimeout(500)
  // what the scene says is under the pointer (the field is the whole window)
  await page.screenshot({ path: `${out}/drag-${label}-aiming.png` })
  const want = await rtEval(([x, y]) => window.__blc.ctl().handle.unprojectScreen('A', x, y), [tx, ty])
  await page.mouse.up()
  await page.waitForTimeout(400)
  const got = await rtEval((s) => { const u = window.__blc.state().sides.A.sorties[s]; return { status: u.status, lane: u.dest.lane, x: u.dest.x, lat: u.lat ?? null } }, slot)
  const len = await rtEval(() => window.__blc.state().tuning?.['field.length'] ?? 100)
  const wantX = want.pos * 100
  const dx = Math.abs(got.x - wantX), laneOk = got.lane === want.lane
  // the landing marker the scene draws: project the landed point back to the screen
  const back = await rtEval(([l, x, lat]) => window.__blc.ctl().handle.projectLane('A', l, x / 100, lat ?? 0), [got.lane, got.x, got.lat])
  const px = Math.hypot(back.x - tx, back.y - ty)
  const ok = got.status !== 'ready' && laneOk && dx <= 2.5 && px < 70
  if (!ok) failed++
  console.log(label, JSON.stringify({ drop: [tx, ty], wantLane: want.lane, wantX: +wantX.toFixed(1), got, dx: +dx.toFixed(2), screenOff: Math.round(px), ok }))
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${out}/drag-${label}-landed.png` })
}
await dragOnce('default-lane1', 520, 330)
await dragOnce('default-lane2', 1050, 300)
await page.mouse.move(800, 400)
for (let i = 0; i < 7; i++) await page.mouse.wheel(0, 300)
await page.waitForTimeout(1500)
await dragOnce('zoomed-out-lane2', 880, 300)
for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -300)
await page.mouse.move(700, 300); await page.mouse.down({ button: 'right' }); await page.mouse.move(820, 380, { steps: 6 }); await page.mouse.up({ button: 'right' })
await page.waitForTimeout(3000)
await dragOnce('zoomed-panned-lane1', 640, 450)
console.log(failed ? `FAILED ${failed}` : 'all drops landed where dropped', errs.length ? `errors: ${errs.length}` : '')
await browser.close()
process.exit(failed || errs.length ? 1 : 0)
