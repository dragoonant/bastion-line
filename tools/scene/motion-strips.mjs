// Frame strips of the base motions (idle, run, melee, shoot, hit, guard, jump, destroyed) of one chassis, close up.
//   node tools/scene/motion-strips.mjs --chassis kestrel,redoubt,rampart,flint,albatross,mistral [--url http://localhost:5310/battlefield.html]
// Writes docs/status/scene/animation/motion-<chassis>-<clip>-<n>.png frames (480x400 crops); tools/scene/montage.py joins them.
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const a = process.argv.slice(2)
const arg = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d }
const url = arg('url', 'http://localhost:5310/battlefield.html')
const FLIP = +arg('flip', 1), SIDE = arg('side', '') === '' ? undefined : +arg('side', 0)
const chassis = arg('chassis', 'kestrel,redoubt,rampart,flint,albatross,mistral').split(',')
const out = resolve(import.meta.dirname, '../../docs/status/scene/animation'); mkdirSync(out, { recursive: true })
const clips = { guard: [0, 3, 6, 10, 16, 24], melee: [0, 3, 5, 7, 9, 10, 12, 15, 22], shoot: [0, 1, 2, 4, 6, 9, 14], hit: [0, 2, 4, 6, 9, 14, 20], run: [0, 5, 10, 15, 20, 25], idle: [0, 12, 24, 36, 48, 60], dash: [0, 4, 8, 12, 16, 20], jump: [0, 4, 8, 12, 17, 22], launch: [0, 3, 5, 8, 12, 18, 26], land: [0, 2, 4, 7, 11, 16], down: [0, 3, 6, 10, 15, 22, 30] }
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 })
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message))
for (const c of chassis) {
  await page.goto(`${url}?sig=${c}&loop=0&cam=commander&quality=high`, { timeout: 180000 })
  await page.waitForFunction(() => window.__blReady === true, null, { timeout: 240000 })
  await page.addStyleTag({ content: '.ui,.hud{display:none!important}' })
  await page.evaluate(([s, f, sd]) => { window.__bl.pauseLoop(true); window.__bl.sigStep(6, 1 / 30); const u = [...window.__bl.rt.unitsDebug()].find((x) => x.chassis === s); window.__bl.focusUnit(u.id, f, sd ?? undefined) }, [c, FLIP, SIDE ?? null])
  for (const [clip, frames] of Object.entries(clips)) {
    await page.evaluate(([cl]) => { const u = [...window.__bl.rt.unitsDebug()].find((x) => x.chassis === window.__c); void u }, [clip])
    await page.evaluate(([s, cl]) => {
      const u = [...window.__bl.rt.unitsDebug()].find((x) => x.chassis === s)
      u.model.setAnime?.(0); u.model.setAnime?.(1)
      u.model.setDash?.(cl === 'dash'); if (cl === 'run' || cl === 'dash') u.model.setLocomotion?.(true); else u.model.setLocomotion?.(false)
      for (let i = 0; i < 20; i++) u.model.update(1 / 30)
      if (cl === 'down') u.model.play('destroyed'); else if (cl !== 'run' && cl !== 'idle' && cl !== 'dash') u.model.play(cl)
    }, [c, clip])
    let at = 0
    for (let n = 0; n < frames.length; n++) {
      const target = frames[n]
      await page.evaluate(([s, k]) => { const u = [...window.__bl.rt.unitsDebug()].find((x) => x.chassis === s); for (let i = 0; i < k; i++) { u.model.update(1 / 30); u.model.finish?.() } window.__bl.renderNow() }, [c, target - at])
      at = target
      await page.screenshot({ path: resolve(out, `motion-${c}-${clip}-${n}.png`), clip: { x: 240, y: 70, width: 480, height: 400 } })
    }
  }
}
await browser.close()
