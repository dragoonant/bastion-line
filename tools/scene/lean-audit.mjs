// Visible lean of every chassis in run and dash: the major axis of the skinned vertex cloud (x-y plane, model frame) measured from vertical,
// plus the spine (pelvis to head) angle. Usage: node tools/scene/lean-audit.mjs [--url http://localhost:5310/battlefield.html] [--chassis a,b]
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const a = process.argv.slice(2)
const arg = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d }
const url = arg('url', 'http://localhost:5310/battlefield.html')
const only = arg('chassis', '')
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 640, height: 360 } })
page.on('pageerror', (e) => console.log('pageerror', e.message))
await page.goto(`${url}?sig=kestrel&loop=0&quality=low`, { timeout: 180000 })
await page.waitForFunction(() => window.__blReady === true, null, { timeout: 240000 })
const ids = only ? only.split(',') : null
const rows = await page.evaluate(async (ids) => {
  const { rootPos } = await import('/src/scene/rigs/limits.ts')
  const prov = window.__bl.rt.provider
  const list = ids ?? [...new Set([...window.__bl.rt.unitsDebug()].map((u) => u.chassis))]
  const all = ids ?? ['albatross','auger','barbican','basalt','cutworm','deepbore','flint','gannet','gimlet','granite','harrier','jackal','kestrel-zero','kestrel','mattock','mistral','rampart','redoubt','rivet','scarp','tarn-wall','tern','weasel','zephyr']
  void list
  const out = []
  const V = new (window.__bl.rt.camera.position.constructor)()
  for (const id of all) {
    await prov.ensure([id])
    for (const mode of ['run', 'dash']) {
      const m = prov.create(id, 'concord', 'brawler')
      m.setLocomotion(true); m.setDash(mode === 'dash')
      for (let i = 0; i < 40; i++) { m.update(1 / 30); m.finish() }
      m.root.updateMatrixWorld(true)
      const pts = []
      m.root.traverse((o) => { if (o.isSkinnedMesh && o.visible) { o.skeleton.update(); const n = o.geometry.attributes.position.count; for (let k = 0; k < n; k += 7) { o.getVertexPosition(k, V); V.applyMatrix4(o.matrixWorld); pts.push(V.x, V.y) } } })
      let mx = 0, my = 0; const n = pts.length / 2
      for (let k = 0; k < pts.length; k += 2) { mx += pts[k]; my += pts[k + 1] }
      mx /= n; my /= n
      let sxx = 0, syy = 0, sxy = 0
      for (let k = 0; k < pts.length; k += 2) { const dx = pts[k] - mx, dy = pts[k + 1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy }
      const th = 0.5 * Math.atan2(2 * sxy, sxx - syy) // major axis angle from +X
      const fromVert = Math.round(90 - Math.abs(th * 180 / Math.PI))
      const p = rootPos(m.root.getObjectByName('pelvis'), m.root, V).clone(), h = rootPos(m.root.getObjectByName('head'), m.root, V)
      out.push({ id, mode, cloud: fromVert, spine: Math.round(Math.atan2(h.x - p.x, h.y - p.y) * 180 / Math.PI) })
      m.dispose()
    }
  }
  return out
}, ids)
for (const id of [...new Set(rows.map((r) => r.id))]) { const r = rows.find((x) => x.id === id && x.mode === 'run'), d = rows.find((x) => x.id === id && x.mode === 'dash'); console.log(id.padEnd(13), `run cloud ${r.cloud} spine ${r.spine} | dash cloud ${d.cloud} spine ${d.spine}`) }
await browser.close()
