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

## Follow-up pass (2026-12-19): art, HUD tags, rules gaps, ladder, driver seam, sound

**Art.** Every Rig shows its chassis picture (24 chassis, 512 px WebP in `public/art/chassis/`, 716 KB, written by `python src/client/tools/build_chassis_art.py` from `art/concepts/`), every Operator a portrait from `public/art/operators/` (the alternate portrait is used for the highest-rarity printing of a character that has one, found by rarity, not by card id), and every Tactic a drawn emblem for what it does (refit, triage, supply, rally, fire mission, screen, clear, strip, shield). `src/client/art.ts` and `components/ArtSlot.tsx` are the only places that name picture files. `tests/client/art.test.ts` fails if a card has no picture.

**Field tags.** `match/tagLayout.ts` places every label that rides on the field (unit hull tags, inbound countdowns) once per frame: no two overlap, none leaves the field area between the top bar and the hand. A unit shows its hull number and a small pip (lit when its ability is ready); the full ability button opens when the pointer is within 96 px or the unit is selected. Labels are hidden during a Strike or brace ring and the end sequence.

**Rules gaps.**
- Copies: the engine allows a card once per deck (DECK-2) and has no other copy limit, so the client mirrors only that. `rewards.json` `copyCap` is now 2: a second copy is kept and shown as a spare (reward tag, reveal note, workshop count), can be broken down in the workshop for its rarity's Parts, and a copy beyond the cap becomes Parts at once. A card already owned is never built again.
- PROG-2 (Tactics open at a Commander level): implemented behind `progression.json` `tacticsUnlock.enforced`, shipped **off**, because the starter decks carry Tactics and locking them makes the first matches poorer. With the flag on, a deck launches without its Tactics below the level and launch orders says so.
- XP: one function, `src/client/xp.ts` `matchXp(outcome)`, reads `xp.win|draw|loss` from `src/data/tuning.json` when present, else `progression.json`.

**Ladder.** `data/ladder.json` now holds twelve hand-picked decks: the Rigs were chosen per Commander for a stated plan (`plan`, `planText`, shown on the dossier as "Their plan"), Operators and Tactics fitted to it, same faction throughout, 6 to 9 links on, rarer by tier. Each rung has `handicap { level, supplyPct, hullPct }`; only `level` is applied (the engine's match setup has no per-side modifier; see requests). The test checks legality, faction, at least two links and a plan for every rung.

**MatchDriver.** `src/client/driver.ts`: `MatchDriver` (side, state, stats, `check`, `submit`, `run`, `onTick(state, events, prev)`, `canHold`/`frozen`, `snapshot`, `dispose`). The Strike and the brace are ordinary commands through `submit`. `MatchSim` is the local-vs-AI implementation; `MatchController` takes an optional driver as its third argument and the match screen only talks to `ctl().driver`. Known limit: the HUD still assumes the local player is side A, so a network driver must present the local player as A (or the HUD needs a side pass).

**Sound.** `match/matchAudio.ts` `soundsFor(prev, state, events, memo)` is a pure function from engine events and state to cues, lines, music and the thruster loop; the controller plays its result (nothing is cued from scene animations any more). Tables are in `data/audio.json` (weapon cue by weapon kind and attacker class, status cues, Strike impact by gauge cost, Carrier alarm threshold, Operators with lines). Launch-officer lines go through the player's own queue (one at a time, stale lines dropped); routine lines are not repeated within 6 s. Operators with lines speak on launch, Strike and ability. UI cues: hover (global), back, drop, save, reward reveal by rarity, level up, Parts, craft. Settings sliders are live and give a test tone on release. `tests/client/matchAudio.test.ts` checks every cue and line the client can ask for against the manifest and plays six whole matches through the mapper.
- Not wired: `barrier.down` has no engine event of its own (it is used for a summon going down); there is no "unit down" line for Operators (the three have launch, attack and skill lines only), so the launch officer says "Sortie down"; `vo.officer.supply_low`, `bastion1_breached`, `bastion2_breached`, `enemy_bastion_breached`, `enemy_carrier_exposed` and `own_carrier_exposed` are unused because the manifest already links a generic line to `bastion.fallen` and `carrier.exposed`.
- No change was made inside the audio manager.

**Card text.** No rendered card text says "late teens" for Joss Harrow: `src/data/cards/*.json` does not contain it. The phrase is in `docs/cards.md` (the Joss Harrow row), which belongs to the card-data owner.

**Requests.**
- Engine: per-side setup modifiers (supply regen or structure hull percentage) so `handicap.supplyPct` / `hullPct` can be applied; `xp.win|draw|loss` in `tuning.json`; an event when a barrier ends; a finer weapon kind on `hit` (the event only says ranged, melee or shield).
- Scene: the Strike cut-in name plate and hazard wipe draw over the hand and Supply meter (shots 08, 09): keep them inside `viewInsets`; floating damage numbers can sit under the top bar; an offset option on `projectEntity`.
- Audio: a "unit down" line for the three voiced Operators; specific Bastion and Carrier lines as separate cues instead of links if the specific lines are wanted.

Screenshots 01 to 21 (22 files) were retaken at 1600x900 and all opened.

## Ladder handicaps after the balance pass (TUNE-6, TUNE-7)

The rung handicaps in `src/client/data/ladder.json` were searched again on the new numbers (this table replaces the one in `M2-client.md`). Target: the mean starter win rate falls from about 90% at rung 1 to about 20% at rung 12, and no starter is under 35% on rungs 1 to 8. Measured with `npx tsx src/client/tools/ladder_climb.mts --games 30` (starter on the debug autopilot, the engine's AI at normal, against each rung's deck, AI level and handicap).

Before (old handicaps on the new balance):

| rung | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Supply % / hull % | 100/100 | 75/88 | 175/138 | 65/83 | 130/115 | 65/83 | 75/88 | 80/90 | 110/105 | 85/93 | 90/95 | 115/108 |
| Concord | 100% | 97% | 97% | 67% | 93% | 67% | 70% | 47% | 27% | 17% | 7% | 10% |
| Dominion | 100% | 100% | 83% | 87% | 83% | 37% | 67% | 73% | 13% | 43% | 20% | 3% |
| League | 100% | 63% | 93% | 77% | 20% | 90% | 10% | 17% | 50% | 3% | 40% | 17% |
| mean | 100% | 87% | 91% | 77% | 65% | 65% | 49% | 46% | 30% | 21% | 22% | 10% |

After:

| rung | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| AI level | easy | easy | easy | easy | normal | normal | normal | normal | hard | hard | hard | hard |
| Supply % / hull % | 130/115 | 70/85 | 200/150 | 65/83 | 175/70 | 70/85 | 105/45 | 110/55 | 100/100 | 90/70 | 80/90 | 100/100 |
| Concord | 100% | 97% | 90% | 67% | 97% | 67% | 70% | 50% | 63% | 47% | 17% | 10% |
| Dominion | 83% | 100% | 80% | 87% | 73% | 43% | 67% | 63% | 7% | 53% | 23% | 20% |
| League | 100% | 77% | 93% | 77% | 60% | 83% | 40% | 53% | 77% | 23% | 53% | 20% |
| mean | 94% | 91% | 88% | 77% | 77% | 64% | 59% | 55% | 49% | 41% | 31% | 17% |

What moved it: the League starter lives on breaking structures, so extra hull on the ladder Commander hurt it far more than the other two (rungs 5, 7 and 8 were 20%, 10% and 17%). Those rungs now give the Commander more Supply and less hull, which is harder for Concord and Dominion and fair to League. `ladder_tune.mts` learned `--hull` (hull set apart from Supply), `--level`, `--steps`, the climb tool's seeds, and a cost that includes the floor; it prints each starter's rate for every step tried.

Still uneven: Dominion against rung 9 (7%) and rung 6 (43%), League against rung 10 (23%). Thirty games per cell is about plus or minus 9 points, so neighbours within that are the same step. Rung 3's deck is weak enough that it needs 200% Supply to come under 90%.

