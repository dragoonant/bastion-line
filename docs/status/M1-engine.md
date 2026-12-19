# M1 engine status

Rules engine, data schemas, sim, fuzz and baseline AI for `docs/spec/10-rules.md` (v0.1). The v0.2 depth pass (`docs/spec/11-depth-pass.md`) is **not** implemented here.

## What exists
- `src/engine/`: `types`, `rng` (sfc32), `tuning` (`tn(state, key)`), `cards` (types, `buildCardDb`, `deckErrors`), `budget`, `create` (`createMatch`), `advance` (one tick, DOC-7 order), `commands` (`checkCommand`, `legalCommands`), `effects`, `core` (geometry, targeting), `query`, `view`, `replay` (`replay`, `hashState`), `invariants`, `ai` (`aiCommands`, `randomBot`), `index`.
- Cards reach the engine through `setup.cards` (a `CardDb`); the state bakes everything it needs, so it is self-contained plain JSON (RULING ARCH-1).
- `src/data/tuning.json` (flat dotted keys, every number), `src/data/schema/{rig,operator,tactic,deck,tuning}.schema.json`.
- `tools/validate-data.ts` (ajv schemas, ids, budget, links, starters, tuning keys read by the engine), `tools/sim.ts`, `tools/fuzz.ts`, `tools/lib.ts`.
- `tests/fixtures/cards.ts` (9 Rigs, 9 Operators, 3 Tactics; every class, doctrine, trigger and effect type; decks `DECK_MAIN`, `DECK_SIM`, `DECK_ALT`), `tests/helpers.ts`, `tests/engine/*.test.ts` (91 tests, at least one per rule id, plus the coverage test).

## Gate results
| Gate | Result |
|---|---|
| `npm run typecheck` | clean |
| `npm test` | 91 passed (6 files, about 4 s; includes the AI-4 gate over 400 matches) |
| `npm run validate:data` | ok on the real card files (50 Rigs, 39 Operators, 8 Tactics, 3 starter decks) |
| `npm run sim -- --games 1000` | invariants INV-1..6 clean, 16 s |
| `npm run fuzz -- --steps 20000` | 0 failures (also 2 x 150000 steps on other seeds) |
| `npm run build` | ok |
| Performance | an idle 2400-tick match simulates in about 10 ms; an AI-vs-AI match in about 15 ms |

## Sim tables (normal vs normal, mirrored `DECK_SIM`, 1000 games, seed 1, environments cycled)
| side A wins | side B wins | draws | Carrier kill | gauge | avg Bastions fallen | avg length |
|---|---|---|---|---|---|---|
| 48.9% | 50.8% | 0.3% | 43.5% | 56.2% | 1.75 | 209 s |

Targets: Carrier kills 30-50% (43.5), Bastions fallen 1.5-3 (1.75), draws under 5% (0.3), side A 47-53% (48.9). All met.

AI-4 (200 matches, sides alternating): normal vs random-legal bot: normal wins 99.5% (gate 95%). Hard vs normal: hard wins 65.0% (gate 55%). Both also pass inside `tests/engine/rules-d.test.ts` on seeds 1000-1199.

Real cards (informational, not a gate), normal vs normal:
| decks | Carrier kill | avg Bastions fallen | avg length | notes |
|---|---|---|---|---|
| starters (3 factions, all pairings) | 46.5% | 1.68 | 195 s | win rate per deck side: concord 31.7%, dominion 78.3%, league 39.4% (400 games each): **the Dominion starter deck is far ahead**, a card-data balance issue for the card owner |
| random legal decks | 77.2% | 1.96 | 135 s | concord 52.0%, dominion 47.2%, league 49.5%; random decks are more offensive than the starters, so matches end sooner |

## Rulings added
See `docs/spec/10-rules.md` section 16 (ARCH-1, ARCH-2, DOC-7, FIELD-7, FIELD-4, DOC-1, DOC-3, DOC-4, STRIKE-3/4/5, LINK-1, SKILL-1, EFF-1/3/5, SUP-3, TIME-2, WIN-2, EVT-1, ARCH-9, AI-1, AI-4, TUNE-1, TUNE-2). The important ones:
- **DOC-7**: resolution is simultaneous (moves committed together, damage applied together). With sequential A-first resolution, side B won 65% of equal-AI mirror matches because A moved first and B struck first on every approach.
- **AI-1**: both AIs decide on the same ticks. A phase offset between the two sides made the later thinker win 85% of mirror matches.

## Tuning changes (rule 30: each with its sim result)
All measured with normal vs normal on the mirrored `DECK_SIM`, 1000 games, seed 1, final AI.
| Change | Before | After |
|---|---|---|
| `bastion.hp` 3000 -> 2500, `carrier.hp` 6000 -> 5000 | Carrier kill 26.0%, Bastions fallen 1.58, draws 1.0%, side A 48.4% | Carrier kill 43.5%, fallen 1.75, draws 0.3%, side A 48.9% |
| AI only: `ai.push` 0 (aggression toward allied-heavy lanes; 0.04 made equal AIs end 86-91% by Carrier kill and lost to the random bot more often), `ai.reserve` 1, `ai.normal.strikeChance` 1.0, `ai.normal.timing` .35/.50/.15, `ai.hard.timing` .80/.20/0, noise normal 4 / hard 1 / easy 12 | normal vs random 93-94% | normal vs random 99.5%; hard vs normal 65% |

Development notes: lowering structure hull alone (to 900-1500) hit the Carrier-kill target but made Bastions fall in 5-10 s, so it was rejected in favour of fixing the AI (class-edge weight, lane concentration, Warden relocation for normal and hard). Real cards are about 1.8x as lethal per deck as the first fixture deck (two Wardens stalled), which is why the fixture deck was made starter-like.

## Not done / notes
- The v0.2 depth pass (`11-depth-pass.md`: shared Strike gauge, tiers, ROLE, GUARD, deploy depth, no class edge) is a different rule set; the engine implements v0.1 exactly. Moving to v0.2 changes `advance`, `commands`, `effects`, tuning and most tests.
- `hard` AI differs from `normal` mainly by think cadence and timing skill; there is no lookahead.
- Tests pin `bastion.hp` / `carrier.hp` to the spec defaults (`SPEC_PINS` in the fixtures) so that retuning never breaks a rule test; only the AI-4 gate and the sim use the shipped tuning.
