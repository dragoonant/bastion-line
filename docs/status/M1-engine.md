# M1 engine, rules v0.2 (depth pass)

Engine version 0.2.0. Spec: `docs/spec/10-rules.md` (v0.2, depth pass merged; `11-depth-pass.md` is now a pointer). Card contract: `docs/spec/20-card-data.md`.

## What exists
- `src/engine/`: pure TypeScript, plain-JSON state, sfc32 RNG in `state.rng`, every number read through `tn()`.
  - `createMatch(setup)`, `advance(state, commands)`, `legalCommands`, `checkCommand`, `view`, `replay`, `hashState`, `query.*`, `aiCommands`, `randomBot`, `checkInvariants`, `buildCardDb`, `deckErrors`, `evaluateLinks`.
  - New in v0.2: Strike gauge and hold (`strike`, `brace` commands; `hold`, `strike`, `strikeWasted` events), roles and locks (Hunter / Breacher / Warden, `query.locks`, `query.guard`), Abilities with Supply (`ability`, `relocate` commands), Skills with 17 triggers, links and signature pairs (`query.links`), Tactics (`tactic` command), 40 effect types, summons, shells, barrage, Surge. `launch` carries a `depth`.
  - Cards reach the engine through `setup.cards` (a `CardDb` from `buildCardDb(rigs, operators, tactics, links)`), baked per Sortie into state (RULING in section 16).
- `src/data/tuning.json` (130 keys) and `src/data/schema/*.schema.json`.
- `tools/`: `validate-data.ts` (ajv, vocabulary, budget, DECK rules, tuning keys), `sim.ts` (`--games --seed --a --b --decks fixture|starters|random --env --roles --tune k=v`), `fuzz.ts`.
- Tests: 8 files, about 180 tests named by rule id; `coverage.test.ts` fails if a spec id (PROG-n exempt) is in no test name; `real-cards.test.ts` loads the real card files and fails on any effect type, trigger, shape, link or effect-parameter the engine does not implement, applies every real effect on a populated field and runs random and starter decks.

## Gates (final)
| gate | result |
|---|---|
| typecheck | clean |
| npm test | all pass (about 35 s) |
| validate:data | ok (T1 range updated to 12) |
| sim 1000, fixtures, normal vs normal | invariants clean, 65 ms per match, about 65 s per 1000 |
| fuzz 20000 steps | 0 failures |
| build | ok |
| AI-4 | normal vs random 95.5% (200), hard vs normal 72-74% |

## Sim table (1000 games, seed 1, fixture decks, normal vs normal)
| side A | side B | draws | carrier kill | gauge | Bastions fallen | length | Strikes | segments spent | guarded Bastion fell |
|---|---|---|---|---|---|---|---|---|---|
| 50.6% | 49.3% | 0.1% | 43.8% | 56.1% | 2.74 | 221.7 s | 7.3 | 83% | 0.7% |

## Tuning history
| change | result |
|---|---|
| start: bastion 3000, carrier 4000 (depth-pass numbers) | carrier kills 100%, about 98 s (before AI work) |
| experiment bastion 7500 / carrier 10000 | carrier 44.5%, but with the improved AI matches stalled (carrier 0.3%, fallen 1.16) |
| bastion 3000 / carrier 4000, improved AI | carrier 53.5%, fallen 1.83 |
| 3500 / 4500 | carrier 38.7%, A 47.7% |
| 4500 / 6000 | carrier 17% |
| **3000 / 5000** (chosen) | carrier 36.7%, fallen 1.87, A 51.8% (before TUNE-3) |
| AI-2b (Breachers pick the less guarded lane) | carrier 89.7%, fallen 3.8: Breachers now reach structures; hulls alone do not fix it |
| AI-2b with threat override at 2.5 | carrier 27.5%, fallen 2.64; roles still skewed |
| `role.breacherVsStructure` 1.6 to **2.0** (TUNE-3) | carrier 43.8%, fallen 2.74, A 50.6% |

## Role ratio (600 games per pairing, equal AIs, both sides, fixture cards)
| matchup | first | second |
|---|---|---|
| 2H-2B-1W vs 3H-1B-1W | 54.5% | 45.3% |
| 2H-2B-1W vs 1H-3B-1W | 52.8% | 47.0% |
| 3H-1B-1W vs 1H-3B-1W | 91.5% | 8.3% |

Overall 2H-2B-1W 53.8%, 3H-1B-1W 68.5%, 1H-3B-1W 27.8%. The balanced mix sits in the 45-55% band; the Hunter-heavy mix is above it and the Breacher-heavy mix below it. **Not met**: only the balanced mix is in band. Raising `role.breacherVsStructure` further swings it past parity quickly (2.4 gives 3H-1B 36%, 1H-3B 52%), so a single knob will not centre all three; a Hunter/Breacher tuning pair or an AI change is needed. Left for a decision.

## Real cards (v0.2 set, normal vs normal)
| decks | A | B | draws | by faction win rate |
|---|---|---|---|---|
| starters, 800 games | 49.9% | 48.0% | 2.1% | concord 30.1%, dominion 80.3%, league 36.3% |
| random legal, 400 games | 53.0% | 47.0% | 0% | concord 49.3%, dominion 50.6%, league 51.0% |

Dominion's edge is in the starter deck, not the engine: random legal decks come out at about 50% for every faction. Tuning keys tried on the starters (300 games each): `role.wardenVsBreacher` 1.8 to 1.2 gave dominion 73.9% (league up to 47%); `warden.guard` 0.5 gave 80.4%; `bastion.dps` 60 gave 81.4%. The only key with any effect is `role.wardenVsBreacher` (the Dominion starter has two Wardens, concord and league run 2 to 3 Breachers), and it moves the result by about 6 points. The rest is card power: the Dominion starter spends 17 cost on 5 Sorties against 13 to 15 for the others and carries the highest Strike powers (2310, 1680). That is a card-number matter and was not touched.

Real-card matches are short (random decks: 67.6 s, 96% carrier kills, 1.8 Bastions fallen) because real hulls and attack are tuned to the card budget, while the hull tuning above was calibrated on fixtures. Calibrating structure hulls against real cards is an open item.

## Rulings added (section 16)
About 40 for v0.2 (STRIKE-5 hold counting, TUNE-1/2, AI-2, DOC-7 resolution order, clock versus tick, and others), plus AI-2b and TUNE-3 in this pass.

## Unfinished
- Role ratio outside the band for the two extreme mixes (above).
- Structure hulls not calibrated on real cards.
- AI-3 test only checks that timing choices exist; the probability tables are not statistically tested.
- Test decks use fixture cards only; the real-card test checks the engine accepts and runs every real effect, not that each reads as intended.
