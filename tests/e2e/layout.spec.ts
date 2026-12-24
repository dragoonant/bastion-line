// Display checks: every screen at every supported window size, held to the rules in tests/e2e/layout.ts.
// A new screen is covered by one more `at(...)` line in the journey. With SHOTS=1 or LAYOUT_SHOTS=1 each screen is also written to
// docs/status/client/layout/<screen>-<window>.jpg.
// The online screens need the match server: it is started here on BL_LAYOUT_PORT (default: BL_ONLINE_PORT + 1, or
// 5297) and serves the built client from BL_DIST (default dist), as tests/e2e/client-online.spec.ts does.
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { layoutProblems, TOUCH_VIEWPORTS, VIEWPORTS, type LayoutCase } from './layout'

const SHOTS = process.env.SHOTS === '1' || process.env.LAYOUT_SHOTS === '1'
const DIR = 'docs/status/client/layout'
const PORT = Number(process.env.BL_LAYOUT_PORT ?? (process.env.BL_ONLINE_PORT ? Number(process.env.BL_ONLINE_PORT) + 1 : 5297))
const DIST = resolve(process.env.BL_DIST ?? 'dist')
type Vp = { name: string; width: number; height: number }
type Blc = { advance(s: number): number; autopilot(on: boolean): void; freeze(on: boolean): void; go(s: string): void; screen(): string; state(): { ended: unknown; hold: unknown } | null }
const blc = <T>(page: Page, f: (b: Blc) => T): Promise<T> => page.evaluate(`(${f.toString()})(window.__blc)`) as Promise<T>

/** lists and reading matter that may scroll on the launch orders: the ladder, and the two plates beside the deck (never the deck plate) */
const SETUP_SCROLLS = ['[data-testid="ladder"]', '.setup-grid .plate:not(:first-child)']
/** the match HUD's panels: none may lie over another */
const HUD = ['.side', '[data-testid="clock"]', '[data-testid="pause"]', '.tacs', '[data-testid="feed"]', '[data-testid="joint-panel"]', '[data-testid="hand"]', '[data-testid="supply"]', '[data-testid="strike-gauge"]']

/** check the screen that is up at each window size; every finding is reported, none stops the run */
async function at(page: Page, vps: Vp[], screen: string, c: LayoutCase = {}): Promise<void> {
  for (const vp of vps) {
    await page.setViewportSize({ width: vp.width, height: vp.height })
    await page.waitForTimeout(350)
    // the settled screen: entry animations are run to their end (a frozen match draws no frames to carry them there)
    await page.evaluate(() => { for (const a of document.getAnimations()) { try { a.finish() } catch { /* an endless animation has no end to jump to */ } } })
    const found = await layoutProblems(page, c)
    if (SHOTS) await page.screenshot({ path: `${DIR}/${screen}-${vp.name}.jpg`, type: 'jpeg', quality: 60 })
    if (process.env.LAYOUT_LOG) for (const f of found) console.log(`LAYOUT ${screen}@${vp.name} ${f}`)
    expect.soft(found, `${screen} at ${vp.name}`).toEqual([])
  }
}

/** the whole offline game, screen by screen */
async function journey(page: Page, vps: Vp[]): Promise<void> {
  const first = vps[0]!
  await page.setViewportSize({ width: first.width, height: first.height })
  await page.goto('/?quality=low&coach=0&seed=7')
  await expect(page.getByTestId('title')).toBeVisible()
  await at(page, vps, 'name-prompt', { primary: '[data-testid="name-ok"]' })
  await page.getByTestId('name-input').fill('Tester')
  await page.getByTestId('name-ok').click()
  await at(page, vps, 'title-first-visit', { primary: '[data-testid="tutorial-entry"]' })
  await page.getByTestId('online-addr').click()
  await at(page, vps, 'title-server-address', { primary: '[data-testid="addr-ok"]' })
  await page.getByTestId('addr-form').getByRole('button', { name: 'Close' }).click()
  await page.getByTestId('new-game').click()
  await page.getByTestId('starter-concord').click()
  await at(page, vps, 'starter', { primary: '[data-testid="starter-confirm"]' })
  await page.getByTestId('starter-confirm').click()
  await expect(page.getByTestId('setup')).toBeVisible()
  await expect(page.getByTestId('launch-match')).toBeEnabled({ timeout: 60_000 })
  await at(page, vps, 'setup-ladder', { primary: '[data-testid="launch-match"]', scrolls: SETUP_SCROLLS })
  await page.getByTestId('mode-skirmish').click()
  await page.getByTestId('level-easy').click()
  await at(page, vps, 'setup-skirmish', { primary: '[data-testid="launch-match"]', scrolls: SETUP_SCROLLS })

  for (const [id, c] of [
    ['deck', { primary: '[data-testid="back"]', scrolls: ['[data-testid="grid"]', '[data-testid="deckpanel"]'] }],
    ['collection', { primary: '[data-testid="back"]', scrolls: ['[data-testid="binder-grid"]'] }],
    ['missions', { primary: '[data-testid="missions-back"]', scrolls: ['.ms-list', '.ms-cols'] }],
    ['settings', { primary: '[data-testid="back"]' }], ['howto', { primary: '[data-testid="back"]', scrolls: ['.howto'] }],
  ] as [string, LayoutCase][]) {
    await blc(page, (b) => b.go('title'))
    await page.evaluate(`window.__blc.go(${JSON.stringify(id)})`)
    await page.waitForTimeout(300)
    await at(page, vps, id, c)
  }
  await blc(page, (b) => b.go('title'))
  await at(page, vps, 'title-with-save', { primary: '[data-testid="continue"]' })
  await page.getByTestId('new-game').click()
  await at(page, vps, 'title-start-over', { primary: '[data-testid="new-confirm"]' })
  await page.getByRole('button', { name: 'Keep my game' }).click()

  // the match: at the start, with machines fighting, the menu, then the sheets after it
  await page.getByTestId('continue').click()
  await page.getByTestId('mode-skirmish').click()
  await page.getByTestId('level-easy').click()
  await page.getByTestId('launch-match').click()
  await expect(page.getByTestId('hand')).toBeVisible({ timeout: 90_000 })
  await expect(page.getByTestId('match-loading')).toHaveCount(0, { timeout: 90_000 })
  await blc(page, (b) => { b.advance(12); b.freeze(true) })
  await at(page, vps, 'match-start', { primary: '[data-testid="hand-0"]', apart: HUD })
  await blc(page, (b) => { b.freeze(false); b.autopilot(true); for (let i = 0; i < 400 && !b.state()!.ended; i++) { b.advance(0.1); if (i > 250 && !b.state()!.hold) break } b.autopilot(false); b.freeze(true) })
  await expect(page.getByTestId('match')).not.toHaveClass(/\b(held|cut|aiming)\b/, { timeout: 60_000 })
  await at(page, vps, 'match-fighting', { primary: '[data-testid="hand"]', apart: HUD })
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('pause-menu')).toBeVisible()
  await at(page, vps, 'match-menu', { primary: '[data-testid="resume"]' })
  await page.getByTestId('resume').click()
  await blc(page, (b) => { b.freeze(false); b.autopilot(true); for (let i = 0; i < 4000 && !b.state()?.ended; i++) b.advance(0.5) })
  await expect(page.getByTestId('after-action')).toBeVisible({ timeout: 150_000 })
  await at(page, vps, 'after-action', { primary: '[data-testid="aa-continue"]', scrolls: ['[data-testid="after-action"]'] })
  await page.getByTestId('aa-continue').click()
  await expect(page.getByTestId('result')).toBeVisible()
  await at(page, vps, 'result', { primary: '[data-testid="rematch"]', scrolls: ['.clipboard.report'] })
}

test.describe.configure({ timeout: 900_000 })

test('layout: every offline screen at every desktop and tablet window', async ({ page }) => {
  if (SHOTS) mkdirSync(DIR, { recursive: true })
  await journey(page, VIEWPORTS)
})

test('layout: every offline screen on a touch tablet', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: TOUCH_VIEWPORTS[0]!, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  await journey(page, TOUCH_VIEWPORTS)
  await ctx.close()
})

test.describe('online', () => {
  let server: ChildProcess | null = null
  let dataDir = ''
  test.beforeAll(async () => {
    dataDir = mkdtempSync(join(tmpdir(), 'bl-layout-'))
    server = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'tests/e2e/client-online-server.ts', String(PORT), dataDir, DIST, '60', '20000'], { stdio: ['ignore', 'pipe', 'inherit'] })
    await new Promise<void>((res, rej) => {
      const t = setTimeout(() => rej(new Error('the match server did not start')), 60_000)
      server!.stdout!.on('data', (b: Buffer) => { if (String(b).includes('ready')) { clearTimeout(t); res() } })
      server!.on('exit', (code) => { clearTimeout(t); rej(new Error(`the match server exited (${code})`)) })
    })
  })
  test.afterAll(() => {
    server?.kill() // only the process this file started
    try { rmSync(dataDir, { recursive: true, force: true }) } catch { /* the folder is in the temp dir */ }
  })
  const online = async (browser: Browser, vps: Vp[], touch: boolean): Promise<void> => {
    const ctx = await browser.newContext({ viewport: vps[0]!, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 })
    const page = await ctx.newPage()
    await page.goto(`http://localhost:${PORT}/?quality=low`)
    await page.getByTestId('name-input').fill('Tester')
    await page.getByTestId('name-ok').click()
    await expect(page.getByTestId('online-entry')).toHaveAttribute('data-reach', 'yes')
    await at(page, vps, 'title-server-found', { primary: '[data-testid="online-entry"]' })
    await page.getByTestId('online-entry').click()
    await expect(page.getByTestId('account')).toBeVisible()
    await at(page, vps, 'online-account', { primary: '[data-testid="acct-guest"]' })
    await page.getByTestId('acct-guest').click()
    await page.getByTestId('acct-name').fill('Vale')
    await at(page, vps, 'online-guest', { primary: '[data-testid="acct-go"]' })
    await page.getByTestId('acct-go').click()
    await expect(page.getByTestId('online-starter')).toBeVisible()
    await page.getByTestId('ostarter-concord').click()
    await at(page, vps, 'online-first-deck', { primary: '[data-testid="ostarter-confirm"]', scrolls: ['.on-firstbody'] })
    await page.getByTestId('ostarter-confirm').click()
    await expect(page.getByTestId('lobby')).toBeVisible()
    await at(page, vps, 'online-lobby', { primary: '[data-testid="queue-casual"]', scrolls: ['[data-testid="lobby"]', '.on-col'] })
    await ctx.close()
  }
  test('layout: the online screens at every desktop and tablet window', async ({ browser }) => { await online(browser, VIEWPORTS, false) })
  test('layout: the online screens on a touch tablet', async ({ browser }) => { await online(browser, TOUCH_VIEWPORTS, true) })
})
