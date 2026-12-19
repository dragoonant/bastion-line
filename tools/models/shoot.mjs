// Screenshot every clip of a rigged machine GLB through tools/models/preview.html.
//
//   node tools/models/shoot.mjs <chassis>
//
// Uses the Vite dev server on port 5290 if one is answering, otherwise starts its own on 5297 and stops it again.
// Uses the Playwright already installed in the repo (no browser download). Writes
// docs/status/models/<chassis>-<clip>.png (two moments of the clip, each from the front quarter, the side and the
// rear quarter) and docs/status/models/<chassis>-turnaround.png (front, side, back at rest).
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from '@playwright/test'

const id = process.argv[2]
if (!id) { console.error('usage: shoot.mjs <chassis>'); process.exit(2) }
const out = path.join('docs', 'status', 'models')
fs.mkdirSync(out, { recursive: true })

// seconds into each clip worth looking at (frame n of the bake is at n / 30 s)
const MOMENTS = {
  idle: [0.033, 1.0], walk: [0.033, 0.433], jump: [0.2, 0.533], fly: [0.033, 0.333],
  melee: [0.3, 0.467], shoot: [0.233, 0.333], hit: [0.133, 0.3], destroyed: [0.4, 1.2],
}

let base = 'http://localhost:5290'
let own = null
const up = await fetch(base + '/tools/models/preview.html').then((r) => r.ok, () => false)
if (!up) {
  const { createServer } = await import('vite')
  own = await createServer({ server: { port: 5297, strictPort: true }, logLevel: 'error' })
  await own.listen()
  base = 'http://localhost:5297'
}
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
  const errors = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(`${base}/tools/models/preview.html?id=${id}&shots`)
  await page.waitForFunction(() => window.__preview?.ready, null, { timeout: 60000 }).catch((e) => { console.error(errors.join('\n')); throw e })
  const info = await page.evaluate(() => window.__preview.info)
  console.log(JSON.stringify(info))
  for (const { name } of info.clips) {
    await page.evaluate(([n, t]) => window.__preview.sheet(n, t, [35, 90, 145]), [name, MOMENTS[name] ?? [0, 0.3]])
    await page.screenshot({ path: path.join(out, `${id}-${name}.png`) })
    console.log(`${id}-${name}.png`)
  }
  await page.evaluate(() => window.__preview.sheet('none', [0], [0, 90, 180], 2))
  await page.screenshot({ path: path.join(out, `${id}-turnaround.png`), clip: { x: 0, y: 0, width: 1500, height: 500 } })
  console.log(`${id}-turnaround.png`)
  fs.writeFileSync(path.join(out, `${id}-info.json`), JSON.stringify(info, null, 1) + '\n')
  if (errors.length) console.error('page errors:\n' + errors.join('\n'))
} finally {
  await browser.close()
  if (own) await own.close()
}
