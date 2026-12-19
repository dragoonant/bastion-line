# M3 client: the reward loop (and the scene integration that came before it)

Owner credit: evilgouki. This adds to `M2-client.md`; anything not mentioned here is as described there.

## How to run
- `npm run dev` (port 5290), then New game, pick a starter, Launch orders.
- Tests: `npm test`, `npm run e2e -- --trace off` (port from `PW_PORT`, default 5291). Screenshots: `SHOTS=1 npx playwright test client-shots --trace off`.
- Debug switches (unchanged): `?unlock=all`, `?autoplay=1`, `?speed=20`, `?seed=N` (also seeds the reward generator of a new game), `?coach=0`, `?quality=low|medium|high`. `window.__blc` gained `save()`.

## Part 1: match screen on the scene's new props
- `viewInsets`: the match screen measures the top bar and the card rails (ResizeObserver plus window resize) and passes the real insets; the `camera.setViewOffset` code is gone.
- `hud`: callouts, end banner, Strike rings, gauges and Surge text are switched off in the scene (the client HUD draws them); the CSS that hid `.bl-*` elements is gone.
- `reducedMotion` is passed from Settings.
- Placement: the scene's `placement` prop draws the legal stretch, the ghost machine, the reach ring and the catapult arc. Ranges come from `query.launchRange`, the ring from `query.launchPreview(...).engage`. The client keeps one cursor fed by the pointer, a card drag (touch aims 64 px above the finger), and the keyboard (Q/E lane, arrows, Space), snaps it with `query.launchPreview` and moves the scene ghost there with `rt.placeAt`; `callbacks.onPlaceAnchor` positions the readout ("Lands in N s", what it meets, or the engine's refusal in words) and `callbacks.onPlace` marks a clamped point. Launch still goes through `checkCommand`.
- `src/client/match/field.ts` now only wraps the handle's `projectLane` / `unprojectScreen` and `src/scene/util.ts`.
- `UnitTags`: hull numbers on every fielded unit and the ability button (cost or cooldown) on the player's own units, anchored each frame with `projectEntity`. Right-click and hold-to-inspect on the field pick the nearest unit by `projectEntity` too.
- Inbound units: the scene draws the landing rings; the client adds only the countdown callout.
- Coach: one prompt at a time, docked small at the bottom left above the rails, with a life bar; it leaves when the player does the thing, presses "Got it", or after 8 s (an action prompt that timed out comes back next match; an information prompt is then marked seen). Texts are one or two short sentences.

## Part 2: the reward loop
### Data files (all numbers live here)
| File | What |
|---|---|
| `src/client/data/rewards.json` | Rarity odds per outcome (`odds.win/draw/loss`), `winChoices` (3), `copyCap` (1), `partsForDuplicate` and `craftCost` per rarity, `concedeMinSeconds` (45), `firstClear` bonus (Parts and XP). |
| `src/client/data/progression.json` | Match XP per outcome (PROG-1: 20 / 15 / 10), level curve (`base` 30, `step` 10, `max` 20), deck slots (3 to start), unlock list (deck slots and cosmetic titles by level). |
| `src/client/data/ladder.json` | Three tiers (with the Commander level that opens each) and twelve rungs: Commander name, title, faction, AI level, field, in-world line and a full deck of real card ids. |

Current values: duplicate to Parts 10 / 25 / 60 / 150 / 400 and build price 40 / 100 / 240 / 600 / 1600 (line, veteran, elite, ace, legend). Win odds 46 / 32 / 14 / 6 / 2, draw 58 / 29 / 9 / 3 / 1, loss 64 / 26 / 7 / 2.5 / 0.5.

### What exists
- **Collection**: `save.collection` holds owned copies per card. A new game owns exactly the chosen starter deck (12 cards). `?unlock=all` still lets every card be decked. A deck with an unowned card cannot be launched.
- **Rewards (D6)**: every finished match rolls once, at match end, from the generator state stored in the save, and the result is written to the save in the same write, so a reload cannot reroll. A loss or a draw gives one card at once. A win stores three card faces as `pendingReward`; the Commander picks one and presses the named button ("Keep <card>"). Until then Rematch and the other exits are disabled, a new match is refused, and Continue after a reload opens the same three cards. A match conceded in under 45 s gives no card.
- **Duplicates and the workshop**: a copy over `copyCap` becomes Parts of its rarity. Collection has a Workshop view listing missing cards, cheapest first; picking one shows the price and a named build button, then a confirm sheet. `copyCap` is 1 because a deck can field a card once, so a second copy would be dead weight.
- **Reveal**: the received card is uncrated; the lid takes longer, and elite and above get a sweep and a glow, the rarer the card (legend also rattles first). Reduced motion shows the card at once.
- **Binder**: card-face grid of all cards with owned and missing states, kind tabs, faction, rarity, owned/missing and name filters, set completion bars for all cards, each faction, Tactics and each rarity, hold or right-click to inspect.
- **Ladder**: Launch orders has Ladder and Skirmish. Twelve Commanders in three tiers (Picket Line easy, The Blockade normal, Flag Squadron hard), four per faction, beaten in order; a tier also needs Commander level 1 / 3 / 5. Each rung shows the Commander's line, field, AI level, their five Rigs and their deck's active links (`query.links`). The first win over each gives bonus Parts and XP. Decks get rarer up the ladder (line at the bottom, ace and legend at the top). If the card files ever reject a ladder deck, the faction starter is used instead of an illegal deck.
- **Commander level (PROG-1, PROG-2 client side)**: XP per match, level and title, shown on the title screen, Launch orders and the result. Levels open deck slots (3 to start, one more at 2, 4, 6, 9, 13), titles (Deck Cadet, Flight Lead, Wing Commander, Line Captain, Bastion Marshal, Fleet Warden, Admiral of the Line) and ladder tiers. The deck builder enforces the slot count.
- **Result screen**: cause, a timeline from the event log (first Bastion down, Carriers exposed, Surge, the four heaviest Strikes with timing and brace, the biggest single hit), the numbers table, XP gained with the level bar and what opened, the first-clear bonus, and the reward.
- **Save**: `bl-save` version 3. Migration from version 2: the collection becomes the cards of all three starters (what M2 allowed) plus any card already in a saved deck, XP is rebuilt from the match history, the reward seed is derived from the save, Parts 0, ladder 0. Bad fields are repaired.
- Nothing can be bought: there is no shop, no currency other than Parts earned by playing, and no timer.

### Tests
- `tests/client/progress.test.ts` (15 tests): tables cover every rarity and rise with rarity; reward determinism from a seed; offer sizes and distinct real cards; odds table respected; duplicate to Parts; build prices and refusals; starter collection and completion; XP, level curve and unlocks; every ladder deck passes `deckErrors` against the real card files; ladder order and tier gates; version 2 to 3 migration and repair.
- `tests/e2e/client-m3.spec.ts`: wins the first rung on the autopilot at speed 20, checks the three faces and that a reload shows the same three, picks one, finds it owned in the collection, puts it in the deck, reloads and continues with rung 2 open.

## Screenshots (`docs/status/client/`, 1600x900)
01-11 retaken (match shots now show the scene placement, unit tags and the docked coach). New: 12 ladder, 13 result with the three card faces, 14 the pick waiting after a reload, 15 reveal, 16 binder, 17 workshop, 18 workshop order, 19 built card, 20 second rung, 21 loss with its card.

## Known gaps
- PROG-2 "Tactics unlock at level 5" is not enforced: the starter decks ship with Tactics. Carrier skins (PROG-2), card mastery (PROG-3), the ranked ladder (PROG-4) and missions (PROG-5) are not built.
- Ladder decks were generated once from the card files (highest rarity allowed per rung, same faction, most links); they are fixed data now and are not tuned for difficulty. Rung difficulty depends on the engine's AI levels and balance.
- The e2e win relies on the autopilot beating the easy AI; it tries seeds 5, 3, 7, 11, 2 in turn.
- Operator cards still show the silhouette panel (portraits exist as a sheet, not yet as one file per character).
- Unit tags can overlap when several machines stand together.
- Another agent's audio work (`src/client/audio/`, `src/client/audio.ts`, `tests/client/audio.test.ts`) is uncommitted in the tree; its five tests were failing when this was written.

## Requests
- Engine: tuning keys for match XP (`xp.win`, `xp.draw`, `xp.loss` are named in PROG-1 but are not in `tuning.json`; the client reads its own `progression.json` for now). A per-rung AI handicap would help ladder pacing.
- Scene: a way to nudge `projectEntity('top')` above the hull bar so tags never sit on it.
- Art: one portrait file per Operator character id (`art/operators/<character>.png`) so `ArtSlot` can pick them up like chassis images.
