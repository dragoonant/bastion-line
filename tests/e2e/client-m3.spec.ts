// M3 reward loop: win a ladder match on the autopilot, keep one of the three cards, find it in the collection,
// put it in a deck, reload and Continue. The reward is fixed by the save: a reload shows the same three cards.
import { expect, test, type Page } from '@playwright/test'

interface Save { collection: Record<string, number>; parts: number; xp: number; ladder: { cleared: number }; pendingReward: { options: string[] } | null; decks: { draft: { sorties: { rig?: string; operator?: string }[]; tactics: { main?: string; sub?: string } } }[] }
interface Blc { save(): Save; screen(): string }
const save = (page: Page) => page.evaluate(() => (window as unknown as { __blc: Blc }).__blc.save())
const W = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env
// seeds to try: the first one on which the autopilot beats the first ladder Commander is used (balance may move this)
const SEEDS = (W.M3_SEED ?? '5,3,7,11,2').split(',')

test('win on the ladder, pick a card, see it in the collection, deck it, reload and Continue', async ({ page }) => {
  test.setTimeout(900_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 1280, height: 720 })
  let q = ''
  let before!: Save
  let ownedBefore = 0
  let won = false
  for (const seed of SEEDS) {
    q = `/?quality=low&coach=0&autoplay=1&speed=20&seed=${seed}`
    await page.goto(q)
    await page.evaluate(() => localStorage.clear())
    await page.goto(q)
    await page.getByTestId('name-input').fill('Tester')
    await page.getByTestId('name-ok').click()
    await page.getByTestId('new-game').click()
    await page.getByTestId('starter-dominion').click()
    await page.getByTestId('starter-confirm').click()
    // the ladder: only the first Commander is open, with a line and their deck's links
    await expect(page.getByTestId('rung-1')).toHaveAttribute('data-state', 'open')
    await expect(page.getByTestId('rung-2')).toHaveAttribute('data-state', 'locked')
    await expect(page.getByTestId('dossier')).toBeVisible()
    await expect(page.getByTestId('rung-links')).toContainText('Their links')
    before = await save(page)
    ownedBefore = Object.keys(before.collection).length
    expect(ownedBefore).toBe(12) // the starter deck: five Rigs, five Operators, two Tactics
    await expect(page.getByTestId('launch-match')).toBeEnabled({ timeout: 60_000 })
    await page.getByTestId('launch-match').click()
    await expect(page.getByTestId('after-action')).toBeVisible({ timeout: 240_000 })
    await page.getByTestId('aa-continue').click()
    await expect(page.getByTestId('result')).toBeVisible()
    await expect(page.getByTestId('timeline').locator('li').first()).toBeVisible()
    await expect(page.getByTestId('xp-gain')).toContainText('XP')
    if ((await page.getByTestId('result-word').textContent()) === 'Victory') { won = true; break }
    // a loss or a draw still gives one card, shown at once
    await expect(page.getByTestId('reward-reveal')).toBeVisible()
  }
  expect(won, 'the autopilot should beat the first ladder Commander on one of the seeds').toBe(true)
  await expect(page.getByTestId('first-clear')).toBeVisible()

  // three faces; nothing is kept until the named button is pressed
  await expect(page.getByTestId('reward-pick')).toBeVisible()
  const offer = (await save(page)).pendingReward!.options
  expect(offer).toHaveLength(3)
  await expect(page.getByTestId('reward-confirm')).toBeDisabled()
  await expect(page.getByTestId('rematch')).toBeDisabled()

  // a reload cannot reroll: Continue leads to the same three cards
  await page.goto(q)
  await page.getByTestId('continue').click()
  await expect(page.getByTestId('reward-screen')).toBeVisible()
  expect((await save(page)).pendingReward!.options).toEqual(offer)
  // prefer a card that is new to the collection
  const pickIdx = Math.max(0, offer.findIndex((id) => !before.collection[id]))
  const picked = offer[pickIdx]!
  await page.getByTestId(`reward-${pickIdx}`).click()
  await expect(page.getByTestId('reward-confirm')).toContainText('Keep ')
  await page.getByTestId('reward-confirm').click()
  await expect(page.getByTestId('reward-reveal')).toHaveAttribute('data-card', picked)
  const after = await save(page)
  expect(after.pendingReward).toBeNull()
  expect(after.ladder.cleared).toBe(1)
  expect(after.xp).toBeGreaterThan(0)
  const isNew = !before.collection[picked]
  if (isNew) expect(after.collection[picked]).toBe(1); else expect(after.parts).toBeGreaterThan(before.parts)

  // the collection shows it as owned
  await page.getByTestId('to-collection').click()
  await expect(page.getByTestId('collection')).toBeVisible()
  let kind = ''
  for (const k of ['rig', 'operator', 'tactic']) {
    await page.getByTestId(`ctab-${k}`).click()
    if (await page.getByTestId(`bc-${picked}`).count()) { kind = k; break }
  }
  expect(kind).not.toBe('')
  await expect(page.getByTestId(`bc-${picked}`)).toHaveAttribute('data-owned', '1')
  await expect(page.getByTestId('owned-count')).toContainText(`${ownedBefore + (isNew ? 1 : 0)} of`)

  // and it can go into a deck
  await page.getByTestId('to-deck').click()
  await expect(page.getByTestId('builder')).toBeVisible()
  await page.getByTestId(`tab-${kind}`).click()
  if (kind !== 'tactic') await page.getByTestId('slot-0').locator('.x').nth(kind === 'rig' ? 0 : 1).click()
  await page.getByTestId(`card-${picked}`).click()
  await page.getByTestId('add-armed').click()
  await expect.poll(async () => { const d = (await save(page)).decks[0]!.draft; return [...d.sorties.flatMap((s) => [s.rig, s.operator]), d.tactics.main, d.tactics.sub].includes(picked) }).toBe(true)

  // the second Commander is open now, and everything survives a reload
  await page.goto(q)
  await expect(page.getByTestId('continue')).toBeVisible()
  await page.getByTestId('continue').click()
  await expect(page.getByTestId('rung-1')).toHaveAttribute('data-state', 'cleared')
  await expect(page.getByTestId('rung-2')).toHaveAttribute('data-state', 'open')
  const again = await save(page)
  expect(again.collection).toEqual(after.collection)
  expect(again.xp).toBe(after.xp)
  expect(errors).toEqual([])
})
