// The documented two-window playtest, driven through two real browser contexts against a running match server that
// serves the built client (`npm run build`, `npm run server`). Nothing here talks to the server directly: it clicks
// the same screens a person does, with the debug autopilot (?autoplay=1) flying both seats.
//
//   npx tsx tools/server/playtest.ts play   --url http://localhost:5295 --work <dir>   sign up, ranked match, reconnect, reward
//   npx tsx tools/server/playtest.ts verify --url http://localhost:5295 --work <dir>   after a server restart: still there
//
// `--work` is a scratch folder for the browser sessions, the generated test passphrase and screenshots (never the repo).
// The passphrase is random, made here, and is never printed.
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test'

const arg = (name: string, dflt: string): string => { const i = process.argv.indexOf(`--${name}`); return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : dflt }
const phase = process.argv[2] ?? 'play'
const URL_ = arg('url', 'http://localhost:5295').replace(/\/$/, '')
const WORK = arg('work', '')
if (!WORK) { console.error('give --work <scratch folder>'); process.exit(2) }
mkdirSync(WORK, { recursive: true })
const QUERY = 'quality=low&coach=0&autoplay=1'
const T = { timeout: 30_000 }
const say = (s: string): void => console.log(`[playtest] ${s}`)
const shot = async (p: Page, name: string): Promise<void> => { await p.screenshot({ path: join(WORK, `${name}.png`) }).catch(() => {}) }
const health = async (): Promise<Record<string, unknown>> => (await fetch(`${URL_}/health`)).json() as Promise<Record<string, unknown>>
type Blc = { state(): { tick: number; ended: unknown } | null; seat(): string | null; online(): { profile: { name: string; collection: Record<string, number>; ranked: { rating: number; tier: string; games: number; placed: boolean }; decks: unknown[]; guest: boolean } | null } }
const blc = <R>(p: Page, fn: (b: Blc) => R): Promise<R> => p.evaluate(`(${fn.toString()})(window.__blc)`) as Promise<R>

async function context(browser: Browser, file: string): Promise<BrowserContext> {
  return browser.newContext({ viewport: { width: 1400, height: 800 }, deviceScaleFactor: 1, ...(existsSync(file) ? { storageState: file } : {}) })
}
async function title(ctx: BrowserContext, errors: string[]): Promise<Page> {
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  // how late this page's timers run (a 50 ms timer's worst and long gaps): a ring pressed by a timer is only as punctual as this
  await page.addInitScript(`(() => { const w = window; w.__stall = { worst: 0, over300: 0, n: 0 }; let last = performance.now(); setInterval(() => { const now = performance.now(), late = now - last - 50; last = now; w.__stall.n++; if (late > w.__stall.worst) w.__stall.worst = Math.round(late); if (late > 300) w.__stall.over300++ }, 50) })()`)
  await page.goto(`${URL_}/?${QUERY}`)
  await page.getByTestId('title').waitFor(T)
  const name = page.getByTestId('name-input')
  if (await name.isVisible().catch(() => false)) { await name.fill('Local hand'); await page.getByTestId('name-ok').click() }
  await page.locator('[data-testid="online-entry"][data-reach="yes"]').waitFor(T)
  return page
}
async function starter(page: Page, id: string): Promise<void> {
  await page.getByTestId('online-starter').waitFor(T)
  await page.getByTestId(`ostarter-${id}`).click()
  await page.getByTestId('ostarter-confirm').click()
  await page.getByTestId('lobby').waitFor(T)
}
const summary = (p: Page): Promise<{ name: string; cards: number; copies: number; rating: number; tier: string; games: number; decks: number; guest: boolean } | null> =>
  blc(p, (b) => { const q = b.online().profile; return q ? { name: q.name, cards: Object.keys(q.collection).length, copies: Object.values(q.collection).reduce((a, n) => a + n, 0), rating: q.ranked.rating, tier: q.ranked.tier, games: q.ranked.games, decks: q.decks.length, guest: q.guest } : null })

async function play(): Promise<void> {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
  const errors: string[] = []
  const pass = randomBytes(12).toString('base64url')
  const nameA = `Tester${randomBytes(2).toString('hex')}`, nameB = `Second${randomBytes(2).toString('hex')}`
  const passB = randomBytes(12).toString('base64url')
  writeFileSync(join(WORK, 'account.json'), JSON.stringify({ name: nameA, pass, guest: nameB }))
  say(`server before: ${JSON.stringify(await health())}`)
  const ca = await context(browser, ''), cb = await context(browser, '')

  // window 1: a passphrase account
  const a = await title(ca, errors)
  await a.getByTestId('online-entry').click()
  await a.getByTestId('account').waitFor(T)
  await a.getByTestId('acct-new').click()
  await a.getByTestId('acct-name').fill(nameA)
  await a.getByTestId('acct-pass').fill(pass)
  await a.getByTestId('acct-go').click()
  await starter(a, 'concord')
  say(`window 1 signed up with a passphrase as ${nameA}: ${JSON.stringify(await summary(a))}`)
  // window 2: a second passphrase account (ranked is closed to guests: a new guest would reset the rating)
  let b = await title(cb, errors)
  await b.getByTestId('online-entry').click()
  await b.getByTestId('account').waitFor(T)
  await b.getByTestId('acct-new').click()
  await b.getByTestId('acct-name').fill(nameB)
  await b.getByTestId('acct-pass').fill(passB)
  await b.getByTestId('acct-go').click()
  await starter(b, 'dominion')
  say(`window 2 signed up with a passphrase as ${nameB}: ${JSON.stringify(await summary(b))}`)
  await shot(a, '01-lobby-a')

  // both queue ranked: with two players online they are paired
  await a.getByTestId('queue-ranked').click()
  await b.getByTestId('queue-ranked').click()
  for (const p of [a, b]) { await p.getByTestId('hand').waitFor({ timeout: 90_000 }); await p.getByTestId('match-loading').waitFor({ state: 'detached', timeout: 90_000 }).catch(() => {}) }
  say(`ranked match started: window 1 sits on ${await blc(a, (x) => x.seat())}, window 2 on ${await blc(b, (x) => x.seat())}; ${JSON.stringify(await health())}`)
  await a.waitForTimeout(20_000)
  await shot(a, '02-match-a'); await shot(b, '03-match-b')
  const tickBefore = await blc(a, (x) => x.state()?.tick ?? -1)

  // window 2's tab is closed mid-match and opened again: the same match comes back
  await b.close()
  const away = await a.getByTestId('opp-away').waitFor({ timeout: 15_000 }).then(() => true, () => false)
  say(`window 2 closed its tab at tick ${tickBefore}; window 1 shows the opponent-away banner: ${away}${away ? ` ("${(await a.getByTestId('opp-away').innerText()).replace(/\s+/g, ' ').trim()}")` : ''}`)
  await shot(a, '04-opponent-away-a')
  await a.waitForTimeout(4000)
  b = await title(cb, errors)
  await b.getByTestId('online-entry').click()
  await b.getByTestId('hand').waitFor({ timeout: 60_000 })
  const back = await a.getByTestId('opp-away').waitFor({ state: 'detached', timeout: 30_000 }).then(() => true, () => false)
  const tickAfter = await blc(b, (x) => x.state()?.tick ?? -1)
  say(`window 2 reopened and is back in the match at tick ${tickAfter} (seat ${await blc(b, (x) => x.seat())}); banner gone in window 1: ${back}`)
  await shot(b, '05-rejoined-b')

  // to the end, in real time
  for (const [k, p] of [['1', a], ['2', b]] as const) {
    // the after-action report comes first; its button leads to the server's result
    await p.getByTestId('online-after-action').waitFor({ timeout: 420_000 }).then(() => p.getByTestId('aa-continue').click(), () => {})
    await p.getByTestId('online-result').waitFor({ timeout: 30_000 }).catch(async (e: unknown) => {
      // say what the window shows instead, so a hang is not a bare timeout
      await shot(p, `xx-no-result-${k}`).catch(() => {})
      const ids = await p.evaluate(() => [...document.querySelectorAll('[data-testid]')].slice(0, 40).map((x) => x.getAttribute('data-testid')).join(' ')).catch(() => '?')
      say(`window ${k} never showed the result. On screen: ${ids}. Page errors: ${errors.join(' | ') || 'none'}`)
      throw e
    })
  }
  const out: Record<string, string> = {}
  for (const [k, p] of [['1', a], ['2', b]] as const) {
    const outcome = (await p.getByTestId('online-result').getAttribute('data-outcome')) ?? '?'
    out[k] = outcome
    say(`window ${k} result: ${outcome}; cause "${(await p.getByTestId('online-cause').innerText()).trim()}"; rating "${(await p.getByTestId('rating-change').innerText()).replace(/\s+/g, ' ').trim()}"; xp "${(await p.getByTestId('xp-gain').innerText()).replace(/\s+/g, ' ').trim()}"`)
  }
  await shot(a, '06-result-a'); await shot(b, '07-result-b')
  for (const [k, p] of [['1', a], ['2', b]] as const) say(`window ${k} timers (50 ms interval, this page load): ${JSON.stringify(await p.evaluate('window.__stall'))}`)
  // the winner picks one of three; a loser (or a draw) is handed one card
  for (const [k, p] of [['1', a], ['2', b]] as const) {
    const before = await summary(p)
    if (await p.getByTestId('online-reward-pick').count()) {
      const n = await p.locator('[data-testid^="oreward-"][data-card]').count()
      await p.getByTestId('oreward-1').click()
      await p.getByTestId('oreward-confirm').click()
      await p.getByTestId('claimed-card').waitFor(T)
      const after = await summary(p)
      say(`window ${k} was offered ${n} cards and picked one: copies ${before?.copies} -> ${after?.copies}`)
    } else say(`window ${k} had no pick; copies ${before?.copies}`)
    await p.getByTestId('online-lobby').click()
    await p.getByTestId('lobby').waitFor(T)
    say(`window ${k} lobby: rank "${(await p.getByTestId('online-rank').innerText()).replace(/\s+/g, ' ').trim()}"; ${JSON.stringify(await summary(p))}`)
  }
  await shot(a, '08-lobby-after-a')
  writeFileSync(join(WORK, 'expected.json'), JSON.stringify({ a: await summary(a), b: await summary(b), out }))
  await ca.storageState({ path: join(WORK, 'window1.json') })
  await cb.storageState({ path: join(WORK, 'window2.json') })
  say(`server after: ${JSON.stringify(await health())}`)
  say(`page errors: ${errors.length ? errors.join(' | ') : 'none'}`)
  await browser.close()
}

async function verify(): Promise<void> {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
  const errors: string[] = []
  const acct = JSON.parse(readFileSync(join(WORK, 'account.json'), 'utf8')) as { name: string; pass: string; guest: string }
  const want = JSON.parse(readFileSync(join(WORK, 'expected.json'), 'utf8')) as { a: unknown; b: unknown }
  say(`server after restart: ${JSON.stringify(await health())}`)
  let ok = true
  // the two windows as they were left: the stored sessions still open the same Commanders
  for (const [k, file, exp] of [['1', 'window1.json', want.a], ['2', 'window2.json', want.b]] as const) {
    const p = await title(await context(browser, join(WORK, file)), errors)
    await p.getByTestId('online-entry').click()
    await p.getByTestId('lobby').waitFor(T)
    const got = await summary(p)
    const same = JSON.stringify(got) === JSON.stringify(exp)
    ok &&= same
    say(`window ${k} after restart (stored session): ${JSON.stringify(got)}; same as before the restart: ${same}`)
  }
  // a browser that has never been here: the passphrase signs in to the same account
  const fresh = await title(await context(browser, ''), errors)
  await fresh.getByTestId('online-entry').click()
  await fresh.getByTestId('account').waitFor(T)
  await fresh.getByTestId('acct-in').click()
  await fresh.getByTestId('acct-name').fill(acct.name)
  await fresh.getByTestId('acct-pass').fill(acct.pass)
  await fresh.getByTestId('acct-go').click()
  await fresh.getByTestId('lobby').waitFor(T)
  const got = await summary(fresh)
  const same = JSON.stringify(got) === JSON.stringify(want.a)
  ok &&= same
  say(`fresh browser, passphrase sign-in: ${JSON.stringify(got)}; same: ${same}`)
  await shot(fresh, '09-after-restart')
  // and a wrong passphrase does not
  const wrong = await title(await context(browser, ''), errors)
  await wrong.getByTestId('online-entry').click()
  await wrong.getByTestId('acct-in').click()
  await wrong.getByTestId('acct-name').fill(acct.name)
  await wrong.getByTestId('acct-pass').fill(`${acct.pass}x`)
  await wrong.getByTestId('acct-go').click()
  const refused = await wrong.getByTestId('online-error').waitFor({ timeout: 15_000 }).then(() => true, () => false)
  ok &&= refused
  say(`wrong passphrase refused: ${refused}`)
  say(`page errors: ${errors.length ? errors.join(' | ') : 'none'}`)
  await browser.close()
  if (!ok) process.exit(1)
}

;(phase === 'verify' ? verify() : play()).then(() => process.exit(0), (e: unknown) => { console.error(`[playtest] FAILED: ${e instanceof Error ? e.stack : String(e)}`); process.exit(1) })
