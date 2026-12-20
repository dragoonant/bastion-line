// Strike cut-in strips: wind-up, timing, brace, impact for a set of chassis, with and without a hand-sized bottom inset.
// Usage: node tools/scene/strikes.mjs [--url http://localhost:5297/battlefield.html] [--only tarn-wall,tern] [--kill]
import { createRequire } from 'node:module'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const args = process.argv.slice(2)
const arg = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d }
const url = arg('url', 'http://localhost:5297/battlefield.html')
const only = arg('only', '')?.split(',').filter(Boolean)
const out = resolve(import.meta.dirname, '../../docs/status/scene/strikes')
mkdirSync(out, { recursive: true })
const SETS = {
  dominion: ['barbican'], league: ['auger', 'gimlet'],
  dominion2: ['kestrel-zero', 'albatross', 'tern', 'zephyr', 'tarn-wall', 'granite', 'scarp'],
  league2: ['deepbore', 'weasel', 'cutworm'],
}
const INSET = { top: 56, right: 0, bottom: 230, left: 0 }
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] })
const metric = await browser.newPage()
async function strip(files, name) {
  const imgs = files.map((f) => readFileSync(f).toString('base64'))
  const b64 = await metric.evaluate(async (list) => {
    const W = 640, H = 360, c = document.createElement('canvas'); c.width = W * list.length; c.height = H
    const g = c.getContext('2d')
    for (let i = 0; i < list.length; i++) { const im = new Image(); im.src = 'data:image/png;base64,' + list[i]; await im.decode(); g.drawImage(im, i * W, 0, W, H) }
    return c.toDataURL('image/png').split(',')[1]
  }, imgs)
  writeFileSync(resolve(out, name), Buffer.from(b64, 'base64'))
}
const seen = new Set()
for (const [m, list] of Object.entries(SETS)) {
  const todo = list.filter((c) => !only?.length || only.includes(c))
  if (!todo.length) continue
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message))
  await page.goto(`${url}?autoplay=0&quality=high&models=glb&match=${m}`)
  await page.waitForFunction(() => window.__blReady === true, null, { timeout: 240000 })
  await page.addStyleTag({ content: '.ui,.hud{display:none!important}' })
  const plan = await page.evaluate(() => window.__bl.demoPlan())
  for (const chassis of todo) {
    const p = plan.find((x) => x.chassis === chassis); if (!p) { console.log('no plan for', chassis); continue }
    for (const inset of [false, true]) {
      await page.evaluate(([t, ins, i]) => { window.__bl.seek(t); window.__bl.setInsets(ins ? i : null); window.__bl.setCamera('overview'); window.__bl.stepRender(40) }, [p.attack + 1.2, inset, INSET])
      const pair = await page.evaluate((c) => window.__bl.cutPair(c), chassis)
      if (!pair) { console.log('no pair', chassis); continue }
      const kill = args.includes('--kill')
      await page.evaluate(([pr]) => window.__bl.rt.play([{ type: 'strikeStart', t: 0, source: pr.src, target: pr.tgt, name: 'Halo Lance', shape: 'single', hold: 2, operator: 'Ilya Varen' }]), [pair])
      const shots = []
      const snap = async (label, secs) => {
        await page.evaluate((n) => window.__bl.stepRender(n), Math.max(1, Math.round(secs * 30)))
        const f = resolve(out, `${chassis}${inset ? '-inset' : ''}-${label}.png`)
        await page.screenshot({ path: f }); shots.push(f)
      }
      await snap('1-windup', 0.8)
      await snap('2-timing', 0.2)
      await page.evaluate(([pr]) => window.__bl.rt.play([{ type: 'brace', t: 0, target: pr.tgt, timing: 'good' }]), [pair])
      await snap('3-brace', 0.8)
      await page.evaluate(([pr, k]) => window.__bl.rt.play([{ type: 'strike', t: 0, source: pr.src, target: pr.tgt, timing: 'perfect', brace: 'miss', amount: 420, kill: k }]), [pair, kill])
      await snap('4-impact', 0.2)
      if (kill) { await page.evaluate(([pr]) => window.__bl.rt.play([{ type: 'downed', t: 0, id: pr.tgt }]), [pair]); await snap('5-kill', 0.9) }
      await strip(shots, `${chassis}${inset ? '-inset' : ''}-strip.png`)
      console.log(m, chassis, inset ? 'inset' : 'full', 'anchors', JSON.stringify(await page.evaluate(() => window.__bl.anchors())).slice(0, 120))
      await page.evaluate(() => { for (let i = 0; i < 90; i++) window.__bl.rt.update(1 / 30) })
    }
  }
  await page.close()
}
await browser.close()
