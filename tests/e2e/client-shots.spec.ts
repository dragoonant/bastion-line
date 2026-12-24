// Status screenshots for docs/status/client (1600x900). Skipped unless SHOTS=1: `SHOTS=1 npx playwright test client-shots --trace off`.
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

interface Ui { aim: { kind: string } | null }
interface St { tick: number; ended: unknown; sides: Record<'A' | 'B', { gauge: number; bastions: { hp: number }[]; sorties: { status: string }[] }> }
interface Blc { state(): St | null; advance(sec: number): number; autopilot(on: boolean): void; screen(): string; ui(): Ui; freeze(on: boolean): void }
const W = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env
const dir = 'docs/status/client/'
const size = { width: Number(W.SHOT_W ?? 1600), height: Number(W.SHOT_H ?? 900) }
const tag = size.width === 1600 ? '' : `-${size.width}`

test.skip(!W.SHOTS, 'screenshots only on request')
test.use({ viewport: size, deviceScaleFactor: 1 })

const run = <T,>(page: Page, body: string) => page.evaluate(`(() => { const b = window.__blc; ${body} })()`) as Promise<T>
// `hold` freezes the simulation while the scene catches up, so the picture shows the moment that was asked for
const shot = async (page: Page, name: string, hold = false) => {
  if (hold) {
    // not in the middle of a Strike cut-in: play on until no hold is running, let the camera come back, then stop the clock
    for (let i = 0; i < 40; i++) {
      await run(page, 'for (let n = 0; n < 60 && b.state() && b.state().hold; n++) { b.autopilot(true); b.advance(0.1); b.autopilot(false) }')
      await page.waitForTimeout(1800)
      if (!(await run<boolean>(page, 'return !!(b.state() && b.state().hold)'))) break
    }
    await run(page, 'b.freeze(true)')
  }
  // the scene caps its frame step, so under software rendering a camera beat needs many frames to play out
  await page.waitForTimeout(hold ? 30_000 : 2500)
  await page.screenshot({ path: `${dir}${name}${tag}.png` })
}

// the cut-in sweeps a striped panel across the screen at its start: wait it out
async function wipeGone(page: Page): Promise<void> {
  await page.waitForFunction(() => { const w = document.querySelector('.bl-wipe'); return !w || getComputedStyle(w).display === 'none' }, undefined, { polling: 'raf', timeout: 15_000 })
  await page.waitForTimeout(350)
}
test('client screenshots', async ({ page }) => {
  test.setTimeout(900_000)
  await page.goto('/?quality=medium&seed=11&unlock=all')
  await page.getByTestId('name-input').fill('evilgouki')
  await page.getByTestId('name-ok').click()
  await shot(page, '01-title')
  await page.getByTestId('new-game').click()
  await page.getByTestId('starter-dominion').click()
  await shot(page, '02-starter-pick')
  await page.getByTestId('starter-confirm').click()
  await shot(page, '03-setup')
  await page.getByTestId('edit-deck').click()
  await shot(page, '04-deck-builder')
  await page.locator('.gc.free').first().click({ button: 'right' })
  await shot(page, '04b-inspect')
  await page.keyboard.press('Escape')
  await page.mouse.click(5, 5)
  await page.getByTestId('back').click()
  await expect(page.getByTestId('launch-match')).toBeEnabled({ timeout: 60_000 })
  await page.getByTestId('launch-match').click()
  await expect(page.getByTestId('match-loading')).toHaveCount(0, { timeout: 120_000 })
  // from here the match only moves when this test steps it, so every run sees the same match
  await run(page, 'b.freeze(true)')
  await shot(page, '05-match-start')

  // arm a card: launch zones
  await run(page, 'b.advance(10)')
  await page.locator('[data-testid^="hand-"][data-status="ready"]:not(.cant)').first().click()
  const zb = (await page.locator('[data-testid^="zone-"]:not(.no) polygon').first().boundingBox())!
  await page.mouse.move(zb.x + zb.width * 0.62, zb.y + zb.height / 2)
  await shot(page, '06-launch-placement')
  await page.keyboard.press('Escape')

  // mid-match: let the autopilot fight for a while (the bridge caption of the last line is kept up for one picture)
  await run(page, 'b.bridgeSticky(true); b.autopilot(true); b.advance(25); b.autopilot(false)')
  await expect(page.getByTestId('bridge-line')).toBeVisible()
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${dir}06b-bridge-line${tag}.png` })
  await run(page, 'b.bridgeSticky(false)')
  await shot(page, '07-mid-match', true)

  // brace: step in short slices until the enemy starts a Strike hold
  let kind: string | null = null
  for (let i = 0; i < 2300; i++) {
    // the player's side flies itself (an idle side is beaten before the easy AI ever Strikes); the brace is left to the ring
    kind = await run<string | null>(page, `b.autopilot(true); b.advance(0.1); b.autopilot(false); const k = b.ui().aim ? b.ui().aim.kind : null; return !b.state() || b.state().ended ? 'ended' : k`)
    if (kind === 'brace' || kind === 'ended') break
  }
  expect(kind, 'the enemy started a Strike before the match ended').toBe('brace')
  // the timing window is one steady shot (no cut to the defender before the press): the brace ring stays put
  await expect(page.getByTestId('timing-ring')).toHaveAttribute('data-stage', 'attacker', { timeout: 15_000 })
  await wipeGone(page)
  await page.screenshot({ path: `${dir}09-brace${tag}.png` })
  await page.keyboard.press('Space')
  await run(page, 'b.advance(3)')

  // Strike timing: the autopilot flies the player's side one tick at a time, and the moment a Strike may be declared
  // (before the autopilot spends the gauge itself) the test presses the unit's Strike button
  let ringOpen = false
  for (let i = 0; i < 2300 && !ringOpen; i++) {
    const st = await run<string>(page, "const s = b.state(); if (!s || s.ended) return 'ended'; const d = b.ctl().driver; if (!s.hold && (!b.ui().aim || b.ui().aim.result) && s.sides.A.sorties.some((u) => d.check({ type: 'strike', slot: u.slot }) === null)) return 'ready'; b.autopilot(true); b.advance(0.1); b.autopilot(false); return 'no'")
    if (st === 'ended') break
    if (st !== 'ready') continue
    const btn = page.locator('[data-testid^="strike-"].on').first()
    await expect(btn).toBeVisible({ timeout: 5000 })
    // two-phase: the ring opens on the engine's hold, one tick after the declaration
    await btn.click()
    await run(page, 'b.advance(0.1)')
    ringOpen = (await run<string | null>(page, 'return b.ui().aim && !b.ui().aim.result ? b.ui().aim.kind : null')) === 'strike'
  }
  expect(ringOpen, 'the Strike ring opened').toBe(true)
  // held on the attacker's beat, after the opening wipe; the ring sits where the cut-in leaves room for it
  await expect(page.getByTestId('timing-ring')).toHaveAttribute('data-stage', 'attacker', { timeout: 15_000 })
  await wipeGone(page)
  await page.screenshot({ path: `${dir}08-strike-timing${tag}.png` })
  await page.keyboard.press('Space')
  await run(page, 'b.advance(3)')

  // a Bastion down, with the field in view (no Strike cut-in running)
  let down = false
  for (let i = 0; i < 200 && !down; i++) {
    down = await run<boolean>(page, 'const d = () => { const s = b.state(); return !!s && !s.ended && !s.hold && [...s.sides.A.bastions, ...s.sides.B.bastions].some((x) => x.hp <= 0) }; if (d()) return true; b.autopilot(true); b.advance(1); b.autopilot(false); return d()')
    if (await run<boolean>(page, 'return !b.state() || !!b.state().ended')) break
  }
  expect(down, 'a Bastion fell while the match was still running').toBe(true)
  await shot(page, '10-bastion-down', true)

  await run(page, 'b.freeze(false)')
  await page.keyboard.press('Space')

  await run(page, 'b.autopilot(true)')
  for (let i = 0; i < 100; i++) {
    const done = await run<boolean>(page, "if (b.screen() !== 'match') return true; b.advance(10); return false")
    if (done) break
    await page.waitForTimeout(200)
  }
  await expect(page.getByTestId('after-action')).toBeVisible({ timeout: 60_000 })
  await shot(page, '10b-after-action')
  await page.getByTestId('aa-continue').click()
  await expect(page.getByTestId('result')).toBeVisible()
  await shot(page, '11-result')
  // A win leaves a card to pick, and the other doors stay shut until it is taken.
  if (await page.getByTestId('reward-0').count()) {
    await page.getByTestId('reward-0').click()
    await page.getByTestId('reward-confirm').click()
  }
  await expect(page.getByTestId('to-missions')).toBeEnabled()
  await page.getByTestId('to-missions').click()
  await expect(page.getByTestId('missions')).toBeVisible()
  await shot(page, '11b-missions')
  await page.getByTestId('claim-b-first-sortie').click()
  await expect(page.getByTestId('mission-paid')).toBeVisible()
  await shot(page, '11c-mission-collected')
})

// The reward loop (M3): ladder, win and pick, reload with the pick waiting, reveal, binder, workshop, and a loss.
test('reward loop screenshots', async ({ page }) => {
  test.setTimeout(900_000)
  const q = `/?quality=low&coach=0&autoplay=1&speed=20&seed=${W.M3_SEED ?? '5'}`
  const snap = async (name: string, wait = 900) => { await page.waitForTimeout(wait); await page.screenshot({ path: `${dir}${name}${tag}.png` }) }
  await page.goto(q)
  await page.getByTestId('name-input').fill('evilgouki')
  await page.getByTestId('name-ok').click()
  await page.getByTestId('new-game').click()
  await page.getByTestId('starter-dominion').click()
  await page.getByTestId('starter-confirm').click()
  await snap('12-ladder')
  await expect(page.getByTestId('launch-match')).toBeEnabled({ timeout: 60_000 })
  await page.getByTestId('launch-match').click()
  await expect(page.getByTestId('after-action')).toBeVisible({ timeout: 240_000 })
  await snap('12b-after-action-win')
  await page.getByTestId('aa-continue').click()
  await expect(page.getByTestId('result')).toBeVisible()
  await expect(page.getByTestId('result-word')).toHaveText('Victory')
  await page.getByTestId('reward-1').click()
  await snap('13-result-reward-pick')
  // the pick survives a reload
  await page.goto(q)
  await page.getByTestId('continue').click()
  await expect(page.getByTestId('reward-screen')).toBeVisible()
  await snap('14-reward-waiting')
  await page.getByTestId('reward-1').click()
  await page.getByTestId('reward-confirm').click()
  await snap('15-reward-reveal', 2800)
  await page.getByTestId('to-collection').click()
  await snap('16-collection-binder')
  await page.getByTestId('view-workshop').click()
  await page.locator('[data-testid^="bc-"]').first().click()
  await snap('17-workshop')
  await page.getByTestId('craft-build').click()
  await snap('18-workshop-order', 400)
  await page.getByTestId('craft-confirm').click()
  await snap('19-workshop-built', 1800)
  // a lost match still gives one card
  await page.getByTestId('back').click()
  await page.getByTestId('continue').click()
  await page.getByTestId('rung-2').click()
  await snap('20-ladder-second-rung')
  await page.getByTestId('launch-match').click()
  await expect(page.getByTestId('match-loading')).toHaveCount(0, { timeout: 120_000 })
  await run(page, 'b.autopilot(false); b.advance(60); b.ctl().concede()')
  await expect(page.getByTestId('after-action')).toBeVisible({ timeout: 60_000 })
  await page.getByTestId('aa-continue').click()
  await expect(page.getByTestId('result')).toBeVisible()
  await snap('21-result-loss', 2800)
})

// The painted card frames, one per rarity: the binder at each rarity, an inspected card, the reward faces use the same face.
test('card frame screenshots', async ({ page }) => {
  test.setTimeout(240_000)
  const failed: string[] = []
  page.on('requestfailed', (r) => { if (r.url().includes('/art/frames/')) failed.push(r.url()) })
  await page.goto('/?quality=low&coach=0&unlock=all')
  await page.getByTestId('name-input').fill('evilgouki')
  await page.getByTestId('name-ok').click()
  await page.getByTestId('new-game').click()
  await page.getByTestId('starter-concord').click()
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${dir}22-frames-starter-pick${tag}.png` })
  await page.getByTestId('starter-confirm').click()
  await page.goto('/?quality=low&coach=0&unlock=all')
  await page.getByTestId('collection').click()
  await expect(page.getByTestId('collection')).toBeVisible()
  for (const r of ['line', 'veteran', 'elite', 'ace', 'legend']) {
    await page.getByTestId('cf-rarity').selectOption(r)
    const cards = page.locator(`[data-testid^="bc-"] .card`)
    await expect(cards.first()).toHaveAttribute('data-frame', r)
    // every frame image of this page has loaded: no card fell back to the drawn plate
    await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>('img.card-frame')].every((i) => i.complete && i.naturalWidth > 0))
    await page.waitForTimeout(900)
    await page.screenshot({ path: `${dir}23-frames-binder-${r}${tag}.png` })
  }
  await page.locator('[data-testid^="bc-"]').first().click({ button: 'right' })
  await page.waitForTimeout(700)
  await page.screenshot({ path: `${dir}24-frames-inspect-legend${tag}.png` })
  // the hand: one Rig of each rarity in the deck (the first Concord Rig of each, read from the card data)
  const rigs = (JSON.parse(readFileSync('src/data/cards/rigs.json', 'utf8')) as { id: string; rarity: string; faction: string }[])
  const pick = ['line', 'veteran', 'elite', 'ace', 'legend'].map((r) => rigs.find((x) => x.rarity === r && x.faction === 'concord')!.id)
  await page.evaluate((ids) => {
    const sv = JSON.parse(localStorage.getItem('bl-save')!) as { selectedDeck: string; decks: { id: string; draft: { sorties: { rig?: string }[] } }[] }
    const d = sv.decks.find((x) => x.id === sv.selectedDeck)!
    ids.forEach((id, i) => { d.draft.sorties[i]!.rig = id })
    localStorage.setItem('bl-save', JSON.stringify(sv))
  }, pick)
  await page.goto('/?quality=low&coach=0&unlock=all')
  await page.getByTestId('continue').click()
  await expect(page.getByTestId('launch-match')).toBeEnabled({ timeout: 60_000 })
  await page.getByTestId('launch-match').click()
  await expect(page.getByTestId('hand')).toBeVisible({ timeout: 90_000 })
  await expect(page.getByTestId('match-loading')).toHaveCount(0, { timeout: 90_000 })
  await expect(page.locator('.hc.framed')).toHaveCount(5)
  await page.waitForTimeout(2500)
  await page.screenshot({ path: `${dir}25-frames-hand${tag}.png` })
  await page.screenshot({ path: `${dir}25b-frames-hand-close${tag}.png`, clip: { x: 200, y: 600, width: 1200, height: 300 } })
  expect(failed).toEqual([])
})
