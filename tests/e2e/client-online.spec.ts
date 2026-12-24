// M4 client: two browsers against the real match server. Both enter as guests, take a starter deck, meet in a
// private room and fly the match to its end (the joiner flies on the debug autopilot); both see the server's result
// and the winner picks a card. With SHOTS=1 the same run also writes the online screenshots from both sides.
// The server serves the built client: BL_DIST names the build folder (default dist), BL_ONLINE_PORT the port (5296).
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test, type Browser, type Page, type WebSocketRoute } from '@playwright/test'

const PORT = Number(process.env.BL_ONLINE_PORT ?? 5296)
const DIST = resolve(process.env.BL_DIST ?? 'dist')
const SHOTS = process.env.SHOTS === '1'
const ORIGIN = `http://localhost:${PORT}`
const shot = async (page: Page, name: string): Promise<void> => { if (SHOTS) await page.screenshot({ path: `docs/status/client/online/${name}.png` }) }

let server: ChildProcess | null = null
let dataDir = ''
test.beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'bl-online-'))
  // a 60 ms tick (1.7x) in the test run; real time for the screenshots
  server = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'tests/e2e/client-online-server.ts', String(PORT), dataDir, DIST, SHOTS ? '0' : '60', '20000'], { stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise<void>((res, rej) => {
    const t = setTimeout(() => rej(new Error('the match server did not start')), 60_000)
    server!.stdout!.on('data', (b: Buffer) => { if (String(b).includes('ready')) { clearTimeout(t); res() } })
    server!.on('exit', (c) => { clearTimeout(t); rej(new Error(`the match server exited (${c})`)) })
  })
})
test.afterAll(() => {
  server?.kill() // only the process this file started
  try { rmSync(dataDir, { recursive: true, force: true }) } catch { /* the folder is in the temp dir */ }
})

/** The page's link to the server goes through the test, so the test can cut it and let it come back. */
interface Link { blocked: boolean; live: { page: WebSocketRoute; server: WebSocketRoute }[]; cut(): Promise<void>; restore(): void }
async function open(browser: Browser, query: string): Promise<{ page: Page; errors: string[]; link: Link }> {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
  const link: Link = {
    blocked: false, live: [],
    async cut() { link.blocked = true; for (const l of link.live.splice(0)) { await l.server.close().catch(() => {}); await l.page.close().catch(() => {}) } },
    restore() { link.blocked = false },
  }
  await ctx.routeWebSocket(/\/ws$/, (ws) => {
    if (link.blocked) { void ws.close(); return }
    link.live.push({ page: ws, server: ws.connectToServer() })
  })
  const page = await ctx.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${ORIGIN}/?${query}`)
  await expect(page.getByTestId('title')).toBeVisible()
  await page.getByTestId('name-input').fill('Local hand')
  await page.getByTestId('name-ok').click()
  await expect(page.getByTestId('online-entry')).toHaveAttribute('data-reach', 'yes')
  return { page, errors, link }
}
async function guestToLobby(page: Page, name: string, starter: string, tag: string): Promise<void> {
  await page.getByTestId('online-entry').click()
  await expect(page.getByTestId('account')).toBeVisible()
  await shot(page, `02-account-signin-${tag}`)
  await page.getByTestId('acct-guest').click()
  await page.getByTestId('acct-name').fill(name)
  await shot(page, `03-account-guest-${tag}`)
  await page.getByTestId('acct-go').click()
  await expect(page.getByTestId('online-starter')).toBeVisible()
  await page.getByTestId(`ostarter-${starter}`).click()
  await shot(page, `04-first-deck-${tag}`)
  await page.getByTestId('ostarter-confirm').click()
  await expect(page.getByTestId('lobby')).toBeVisible()
  await expect(page.getByTestId('online-name')).toContainText(name)
  await expect(page.getByTestId('profile-kind')).toHaveText('Online profile')
  await expect(page.getByTestId('latency')).toContainText('ms')
}
/** Screenshots: wait until no Strike has been held for three seconds, so the field is shown and not a cut-in. */
async function calm(page: Page): Promise<void> {
  let quiet = 0
  for (let i = 0; i < 60 && quiet < 6; i++) {
    const held = await page.evaluate(() => { const b = (window as unknown as { __blc: { state(): { hold: unknown } | null; ui(): { aim: unknown } } }).__blc; return !!b.state()?.hold || !!b.ui().aim })
    quiet = held ? 0 : quiet + 1
    await page.waitForTimeout(500)
  }
}
const seat = (page: Page): Promise<string | null> => page.evaluate(() => (window as unknown as { __blc: { seat(): string | null } }).__blc.seat())

test('two guests meet in a private room, fly the match to the end, and both get the server result', async ({ browser }) => {
  test.setTimeout(480_000)
  const a = await open(browser, 'quality=low&coach=0')
  const b = await open(browser, 'quality=low&coach=0&autoplay=1')
  await shot(a.page, '01-title-online-found-a')
  await guestToLobby(a.page, 'Vale', 'concord', 'a')
  await guestToLobby(b.page, 'Okoro', 'dominion', 'b')
  await shot(a.page, '05-lobby-a')

  // a queue with nobody in it: the timer runs, the fill-in AI is offered after a wait, and leaving works
  if (SHOTS) {
    await b.page.getByTestId('queue-casual').click()
    await expect(b.page.getByTestId('ai-offer')).toBeVisible({ timeout: 20_000 })
    await shot(b.page, '06-queue-ai-offer-b')
    await b.page.getByTestId('wait-cancel').click()
    await expect(b.page.getByTestId('queue-casual')).toBeVisible()
  }

  // the online deck editor works on the server's decks: a rename is saved there and shows in the lobby
  await a.page.getByTestId('online-edit-decks').click()
  await expect(a.page.getByTestId('online-deck')).toBeVisible()
  await expect(a.page.getByTestId('profile-kind')).toContainText('Online profile')
  await a.page.getByTestId('deck-name').fill('Night watch')
  await expect(a.page.getByTestId('deck-note')).toContainText('Saved to the server', { timeout: 10_000 })
  await shot(a.page, '20-online-deck-editor-a')
  await a.page.getByTestId('back').click()
  await expect(a.page.getByTestId('online-decks')).toContainText('Night watch')

  // a wrong code says so; the right one starts the match for both
  await a.page.getByTestId('room-create').click()
  const code = (await a.page.getByTestId('room-code').innerText()).trim()
  expect(code).toMatch(/^[A-Z0-9]{6}$/)
  await shot(a.page, '07-room-waiting-a')
  await b.page.getByTestId('room-code-input').fill(code === 'AAAAAA' ? 'BBBBBB' : 'AAAAAA')
  await b.page.getByTestId('room-join').click()
  await expect(b.page.getByTestId('online-error')).toBeVisible()
  await b.page.getByTestId('room-code-input').fill(code)
  await shot(b.page, '08-lobby-join-code-b')
  await b.page.getByTestId('room-join').click()
  await expect(a.page.getByTestId('hand')).toBeVisible({ timeout: 90_000 })
  await expect(a.page.getByTestId('match-loading')).toHaveCount(0, { timeout: 90_000 })
  // The room's owner plays by hand: every brace ring the server opens on that screen is watched from inside the page
  // (is it drawn, is it the thing under the pointer) and answered with Space, as a player would.
  await a.page.evaluate(() => {
    interface Seen { n: number; drawn: number; onTop: number; title: string; pressedAt: number; sent: boolean; result: string | null; killCam: number }
    const w = window as unknown as { __braces: Seen[]; __blc: { ui(): { aim: { kind: string; startedAt: number; duration: number; pressed?: boolean; result?: string | null } | null; killCam: boolean } } }
    w.__braces = []
    let cur: Seen | null = null
    setInterval(() => {
      const ui = w.__blc.ui(), aim = ui.aim
      if (!aim || aim.kind !== 'brace') { if (cur) { w.__braces.push(cur); cur = null } return }
      const r = document.querySelector<HTMLElement>('[data-testid=timing-ring]')
      const bx = r?.getBoundingClientRect()
      const top = bx ? document.elementFromPoint(bx.x + bx.width / 2, bx.y + bx.height / 2) : null
      cur ??= { n: 0, drawn: 0, onTop: 0, title: r?.querySelector('.ring-title')?.textContent ?? '', pressedAt: -1, sent: false, result: null, killCam: 0 }
      cur.n++
      if (r && bx && bx.width > 100 && getComputedStyle(r).opacity === '1' && bx.x >= 0 && bx.y >= 0 && bx.right <= innerWidth && bx.bottom <= innerHeight) cur.drawn++
      if (top?.closest('.ringwrap, .presscatch')) cur.onTop++
      if (ui.killCam) cur.killCam++
      const p = (performance.now() - aim.startedAt) / aim.duration
      if (cur.pressedAt < 0 && !aim.result && p >= 0.3) { cur.pressedAt = p; window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true })) }
      if (aim.pressed) cur.sent = true
      if (aim.result) cur.result = aim.result
    }, 40)
  })

  // the room's owner launches one unit by click-to-arm on their own side of the field (the server's clock is already running)
  // While a Strike's cut-in or film has the camera the lit stretch is not where a click can reach it: the launch is
  // tried again until the commander view is back.
  let launched = false
  let slot = -1
  for (let i = 0; i < 25 && !launched; i++) {
    const card = a.page.locator('[data-testid^="hand-"][data-status="ready"]:not(.cant)').first()
    await expect(card).toBeVisible({ timeout: 60_000 })
    slot = Number((await card.getAttribute('data-testid'))!.replace('hand-', ''))
    await card.click()
    const zone = a.page.locator('[data-testid^="zone-"]:not(.no) polygon').first()
    if (!(await zone.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false))) continue
    // the lit stretch can reach past the window while the camera moves: take a point of it that is on screen
    const box = await a.page.evaluate(() => {
      const poly = document.querySelector<SVGPolygonElement>('[data-testid^="zone-"]:not(.no) polygon')
      const m = poly?.getScreenCTM()?.inverse()
      if (!poly || !m) return null
      for (let y = 560; y >= 140; y -= 30) for (let x = 200; x <= 1400; x += 40) {
        if (poly.isPointInFill(new DOMPoint(x, y).matrixTransform(m))) return { x, y, width: 0, height: 0 }
      }
      return null
    })
    if (!box) { await a.page.keyboard.press('Escape'); await a.page.waitForTimeout(1200); continue }
    await a.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    launched = await expect(a.page.getByTestId(`hand-${slot}`)).not.toHaveAttribute('data-status', 'ready', { timeout: 8_000 }).then(() => true, () => false)
  }
  expect(launched, 'the room owner launched a unit by click-to-arm').toBe(true)

  await expect(b.page.getByTestId('hand')).toBeVisible({ timeout: 90_000 })
  await expect(b.page.getByTestId('match-loading')).toHaveCount(0, { timeout: 90_000 })
  // one of them sits on side B, and each sees their own name on the left
  expect([await seat(a.page), await seat(b.page)].sort()).toEqual(['A', 'B'])
  await expect(a.page.getByTestId('side-A')).toContainText('Vale')
  await expect(b.page.getByTestId('side-A')).toContainText('Okoro')
  await expect(a.page.getByTestId('side-B')).toContainText('Okoro')
  // both seats see the same composition: own Carrier line at the bottom, the enemy's above, lane 1 left of lane 2,
  // and the same four points of the field at the same pixels (the camera is the same commander view for both)
  const layout = (p: Page): Promise<number[][]> => p.evaluate(() => {
    const rt = (window as unknown as { __blc: { ctl(): { handle: { rt: { projectLane(side: string, lane: number, pos: number): { x: number; y: number } } } } } }).__blc.ctl().handle.rt
    return (['A', 'B'] as const).flatMap((sd) => [0, 1].map((ln) => { const q = rt.projectLane(sd, ln, 0.1); return [Math.round(q.x), Math.round(q.y)] }))
  })
  // (a Strike film or a close-up has the camera for a while, and for longer on a slow machine: compare when neither plays)
  const filming = (p: Page): Promise<boolean> => p.evaluate(() => (window as unknown as { __blc: { ctl(): { cinematic: boolean } } }).__blc.ctl().cinematic)
  await expect.poll(async () => { if (await filming(a.page) || await filming(b.page)) return 9999; const [la, lb] = [await layout(a.page), await layout(b.page)]; return Math.max(...la.flatMap((q, i) => [Math.abs(q[0]! - lb[i]![0]!), Math.abs(q[1]! - lb[i]![1]!)])) }, { timeout: 60_000 }).toBeLessThanOrEqual(6)
  for (const p of [a.page, b.page]) {
    const [a0, a1, b0, b1] = await layout(p)
    // commander view: own Carrier line at the bottom (larger y), the enemy's above it; lane 1 left of lane 2
    expect(a0![1]!).toBeGreaterThan(b0![1]!); expect(a1![1]!).toBeGreaterThan(b1![1]!)
    expect(a0![0]!).toBeLessThan(a1![0]!); expect(b0![0]!).toBeLessThan(b1![0]!)
  }
  if (SHOTS) { await a.page.waitForTimeout(2500); await shot(a.page, '10-match-a'); await shot(b.page, '11-match-b') }
  // the launched unit is an enemy unit on the other player's screen
  await expect.poll(() => b.page.evaluate((s) => (window as unknown as { __blc: { state(): { sides: { B: { sorties: { status: string }[] } } } } }).__blc.state().sides.B.sorties[s]!.status, slot)).not.toBe('ready')

  // a stray Esc with nothing armed opens the match menu (never over an open ring, so it may take a moment); the
  // field is live behind it, so the next play key closes the menu instead of being lost in it
  for (let i = 0; i < 40 && !(await a.page.getByTestId('pause-menu').count()); i++) { await a.page.keyboard.press('Escape'); await a.page.waitForTimeout(250) }
  await expect(a.page.getByTestId('pause-menu')).toBeVisible()
  await a.page.keyboard.press('q')
  await expect(a.page.getByTestId('pause-menu')).toHaveCount(0)
  // no pause online: the menu says so and the clock keeps running behind it
  await a.page.getByTestId('pause').click()
  await expect(a.page.getByTestId('pause-note')).toContainText('cannot be paused')
  const t0 = await a.page.evaluate(() => (window as unknown as { __blc: { state(): { tick: number } } }).__blc.state().tick)
  // (a Strike film may be holding the clock for both players at this moment: it runs on when the film is over)
  await expect.poll(() => a.page.evaluate(() => (window as unknown as { __blc: { state(): { tick: number } } }).__blc.state().tick), { timeout: 30_000 }).toBeGreaterThan(t0)
  await shot(a.page, '09-match-menu-no-pause-a')
  await a.page.getByTestId('resume').click()
  if (SHOTS) {
    await a.page.waitForTimeout(8000)
    // the field between two cut-ins, from both seats
    const noCut = (p: Page): Promise<boolean> => p.evaluate(() => { const u = (window as unknown as { __blc: { ui(): { aim: unknown; anchors: unknown } } }).__blc.ui(); return !u.aim && !u.anchors })
    for (let i = 0, quiet = 0; i < 40 && quiet < 4; i++) { quiet = (await noCut(a.page)) && (await noCut(b.page)) ? quiet + 1 : 0; await a.page.waitForTimeout(400) }
    await shot(a.page, '10b-mid-match-a')
    await shot(b.page, '11b-mid-match-b')
  }

  // the joiner's link drops: the other side sees the banner and the countdown, the joiner the reconnecting overlay;
  // the link comes back inside the window and the match goes on
  await b.link.cut()
  await expect(a.page.getByTestId('opp-away')).toBeVisible({ timeout: 15_000 })
  await expect(a.page.getByTestId('opp-away')).toContainText(/forfeit in \d+ s/)
  await expect(b.page.getByTestId('reconnecting')).toBeVisible({ timeout: 15_000 })
  await shot(a.page, '13-opponent-disconnected-a')
  await shot(b.page, '14-reconnecting-b')
  b.link.restore()
  await expect(a.page.getByTestId('opp-away')).toHaveCount(0, { timeout: 30_000 })
  await expect(b.page.getByTestId('reconnecting')).toHaveCount(0, { timeout: 30_000 })
  await expect(b.page.getByTestId('hand')).toBeVisible({ timeout: 60_000 })
  if (SHOTS) {
    // the server's brace ring on the screen of the Commander who is not on the autopilot (it stays until its time is up)
    const ring = a.page.getByTestId('timing-ring')
    if (await ring.waitFor({ timeout: 60_000 }).then(() => true, () => false)) await shot(a.page, '12-server-timed-ring-a')
  }

  // D31: while a Strike film plays the server holds the clock for both seats: each page notes the ticks it saw while a
  // film had its screen
  for (const p of [a.page, b.page]) await p.evaluate(() => {
    const w = window as unknown as { __blc: { state(): { tick: number } | null; films(): { playing: boolean } | null }; __films: { ms: number; ticks: number }[] }
    w.__films = []
    let at = 0, from = 0
    setInterval(() => {
      const f = w.__blc.films(), t = w.__blc.state()?.tick ?? 0
      if (f?.playing && !at) { at = performance.now(); from = t }
      if (!f?.playing && at) { w.__films.push({ ms: Math.round(performance.now() - at), ticks: t - from }); at = 0 }
    }, 50)
  })
  // to the end: the autopilot wins against a side that launched once
  // the after-action sheet first (the server's statistics, in each reader's own terms), then the verdict
  for (const p of [a.page, b.page]) await expect(p.getByTestId('online-after-action')).toBeVisible({ timeout: 300_000 })
  // the defender's rings: each one the server opened was drawn inside the window and on top, no kill-cam ever had the
  // field of this network match, and a Space press on a ring reached the server
  const braces = await a.page.evaluate(() => (window as unknown as { __braces: { n: number; drawn: number; onTop: number; title: string; pressedAt: number; sent: boolean; killCam: number }[] }).__braces)
  expect(braces.length, 'the hand-played seat was sent at least one brace ring').toBeGreaterThan(0)
  for (const r of braces) { expect(r.drawn, JSON.stringify(r)).toBeGreaterThan(0); expect(r.onTop, JSON.stringify(r)).toBeGreaterThan(0); expect(r.killCam).toBe(0); expect(r.title).toContain('Brace!') }
  expect(braces.some((r) => r.sent), JSON.stringify(braces)).toBe(true)
  expect(await a.page.evaluate(() => (window as unknown as { __blc: { ui(): { killCam: boolean } } }).__blc.ui().killCam)).toBe(false)
  const held = await Promise.all([a.page, b.page].map((p) => p.evaluate(() => (window as unknown as { __films: { ms: number; ticks: number }[] }).__films)))
  // both screens were shown films, and the match stood still for each one that ran a second or more (10 ticks otherwise)
  for (const h of held) {
    expect(h.length, 'Strike films were announced to this screen').toBeGreaterThan(0)
    for (const f of h.filter((x) => x.ms >= 1000)) expect(f.ticks, `a film of ${f.ms} ms held the clock`).toBeLessThanOrEqual(2)
  }
  expect(held.flat().some((f) => f.ms >= 1000), 'at least one film was long enough to prove the hold').toBe(true)
  await shot(a.page, '15a-after-action-a')
  // the other player's best machine is named from the match itself (their deck is not on this device)
  for (const p of [a.page, b.page]) for (const n of await p.locator('[data-testid^="aa-mvp-name-"]').allInnerTexts()) expect(n).not.toMatch(/^Rail \d/)
  for (const p of [a.page, b.page]) { await expect(p.getByTestId('aa-row-launches')).toBeVisible(); await p.getByTestId('aa-continue').click() }
  for (const p of [a.page, b.page]) await expect(p.getByTestId('online-result')).toBeVisible()
  await expect(a.page.getByTestId('online-outcome')).toHaveText(/Victory|Defeat|Stand-off/)
  const oa = await a.page.getByTestId('online-result').getAttribute('data-outcome')
  const ob = await b.page.getByTestId('online-result').getAttribute('data-outcome')
  expect([oa, ob].sort()).toEqual(oa === 'draw' ? ['draw', 'draw'] : ['loss', 'win'])
  for (const p of [a.page, b.page]) {
    await expect(p.getByTestId('online-cause')).not.toBeEmpty()
    await expect(p.getByTestId('rating-change')).toContainText('Unrated')
    await expect(p.getByTestId('xp-gain')).toContainText('+')
    // the timeline and the table are there, each in the reader's own terms
    await expect(p.getByTestId('online-timeline').locator('li').first()).toBeVisible()
    await expect(p.getByTestId('online-stats')).toContainText('Sorties launched')
    // the rematch offer waits until a won card is picked
    if (await p.getByTestId('online-reward-pick').count() === 0) await expect(p.getByTestId('online-rematch')).toBeVisible()
  }
  await shot(a.page, '15-result-a')
  await shot(b.page, '16-result-b')

  // the winner picks one of three faces; the pick goes to the server and the lobby opens again
  const win = oa === 'win' ? a.page : ob === 'win' ? b.page : null
  if (win) {
    await expect(win.getByTestId('online-reward-pick')).toBeVisible()
    await expect(win.getByTestId('online-lobby')).toBeDisabled()
    await expect(win.locator('[data-testid^="oreward-"][data-card]')).toHaveCount(3)
    const cards0 = await win.evaluate(() => Object.keys((window as unknown as { __blc: { online(): { profile: { collection: Record<string, number> } } } }).__blc.online().profile.collection).length)
    await expect(win.getByTestId('online-lobby')).toHaveText('Choose a card above first')
    await win.getByTestId('oreward-1').click()
    // the pick registers: the face is marked, its own button names it, and the sheet's main button can keep it too
    await expect(win.getByTestId('oreward-1')).toHaveAttribute('aria-pressed', 'true')
    await expect(win.getByTestId('oreward-confirm')).toBeEnabled()
    await expect(win.getByTestId('oreward-confirm')).toContainText('Keep ')
    await expect(win.getByTestId('online-lobby')).toBeEnabled()
    await expect(win.getByTestId('online-lobby')).toContainText('and go to the lobby')
    await shot(win, '17-reward-pick-winner')
    await win.getByTestId('oreward-confirm').click()
    await expect(win.getByTestId('claimed-card')).toBeVisible()
    await expect(win.getByTestId('online-lobby')).toBeEnabled()
    await expect(win.getByTestId('online-rematch')).toBeVisible()
    const cards1 = await win.evaluate(() => Object.keys((window as unknown as { __blc: { online(): { profile: { collection: Record<string, number> } } } }).__blc.online().profile.collection).length)
    expect(cards1).toBeGreaterThanOrEqual(cards0)
    await shot(win, '18-reward-claimed-winner')
    // rematch in the room: the loser asks, the winner is asked by name and declines, and the asker is told
    const lose = win === a.page ? b.page : a.page
    await expect(lose.getByTestId('online-rematch')).toContainText('in this room')
    await lose.getByTestId('online-rematch').click()
    await expect(lose.getByTestId('rematch-state')).toHaveAttribute('data-state', 'waiting')
    await expect(win.getByTestId('rematch-state')).toHaveAttribute('data-state', 'offered', { timeout: 10_000 })
    await expect(win.getByTestId('rematch-state')).toContainText(/(Vale|Okoro).* asks for a rematch/)
    await shot(win, '21-rematch-offered-winner')
    await win.getByTestId('rematch-decline').click()
    await expect(lose.getByTestId('rematch-state')).toHaveAttribute('data-state', /declined|expired/, { timeout: 10_000 })
    await win.getByTestId('online-lobby').click()
    await expect(win.getByTestId('lobby')).toBeVisible()
    await expect(win.getByTestId('online-history')).toContainText(/Vale|Okoro/)
    // a guest finds Ranked closed, with the reason, and becomes a Commander without losing anything
    await expect(win.getByTestId('queue-ranked')).toBeDisabled()
    await expect(win.getByTestId('ranked-note')).toContainText('guest')
    if (SHOTS) await win.waitForTimeout(1200)
    await shot(win, '19-lobby-after-winner')
    const cards = await win.getByTestId('online-cards').innerText()
    await win.getByTestId('guest-upgrade-open').click()
    const callsign = `${win === a.page ? 'Vale' : 'Okoro'} ${Date.now() % 100000}`
    await win.getByTestId('upg-name').fill(callsign)
    await win.getByTestId('upg-pass').fill(`e2e-${Math.random().toString(36).slice(2)}-${Date.now()}`)
    await shot(win, '22-guest-becomes-commander')
    await win.getByTestId('upg-go').click()
    await expect(win.getByTestId('online-name')).toHaveText(callsign, { timeout: 10_000 })
    await expect(win.getByTestId('queue-ranked')).toBeEnabled()
    await expect(win.getByTestId('online-cards')).toHaveText(cards)
    await shot(win, '23-lobby-commander-ranked-open')
  }
  // a reload keeps the Commander signed in (the net client holds the token); the local save is untouched by all of this
  await a.page.reload()
  await a.page.getByTestId('online-entry').click()
  await expect(a.page.getByTestId('online-name')).toContainText('Vale', { timeout: 20_000 })
  const save = await a.page.evaluate(() => localStorage.getItem('bl-save') ?? '')
  expect(save).not.toContain('Vale')
  await a.page.getByTestId('sign-out').click()
  await expect(a.page.getByTestId('account')).toBeVisible()
  expect(a.errors).toEqual([]); expect(b.errors).toEqual([])
})

test('screenshots: the title with no match server, and the server address form', async ({ page }) => {
  test.skip(!SHOTS, 'screenshots only')
  // the page comes from a plain file server here, so no match server answers on its origin
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto('/?coach=0')
  await page.getByTestId('name-input').fill('Local hand')
  await page.getByTestId('name-ok').click()
  await expect(page.getByTestId('online-entry')).toHaveAttribute('data-reach', /no|yes/, { timeout: 20_000 })
  await shot(page, '00-title-online-not-found')
  await page.getByTestId('online-addr').click()
  await page.getByTestId('addr-input').fill('192.168.1.20')
  await page.getByTestId('addr-ok').click()
  await expect(page.getByTestId('addr-error')).toBeVisible({ timeout: 20_000 })
  await shot(page, '00b-server-address')
})
