# 10 - Rules Spec (Bastion Line, v0.1)

**The spec is the product.** The engine implements exactly this, tests are named by these ids, and every ambiguity found while building is logged in section 16 as `RULING: <id> | <what we did> | <why>` with a status word instead of blocking. Every number in `code` is a key in `src/data/tuning.json` (default shown, all *(tune)* unless stated); the engine reads numbers only from data via `tn(state, 'key')`. Where a number here and the JSON disagree, the JSON wins. Vocabulary: `docs/setting.md` section 2.

Sides are `A` (launches from x = 0) and `B` (launches from x = 100). Time is in ticks; `tick.hz` = 10. "s" below means seconds, converted with `tick.hz`.

---

## 0. Engine contract (ARCH), real-time variant
- **ARCH-1** `createMatch(setup) -> State`. `setup = { seed, env, decks: { A: Deck, B: Deck }, tuning?: Partial<Tuning> }`. `Deck = { sorties: [{ rig: cardId, operator: cardId }] x5, tactics: [cardId, cardId?] }`. An illegal deck (DECK rules) throws, because it is a programmer or lobby error, not a player action.
- **ARCH-2** `advance(state, commands) -> { state, events }` advances exactly one tick. `commands` is a list of `{ side, ...Command }` received for this tick, applied in the order given after sorting by side (`A` before `B`) then by arrival index. Pure: never mutates its input, never throws on a bad command; a bad command is dropped and emits `rejected { side, command, reason }`.
- **ARCH-3** `legalCommands(state, side) -> Command[]` lists every command that would be accepted this tick (target points are sampled at lane positions 0, 10 ... 100). It may be empty: doing nothing is always legal in real time.
- **ARCH-4** `query.*` computes every number the UI shows: `query.sortieStats(state, side, slot)`, `query.launchCost`, `query.supply(side)`, `query.gauge(side)`, `query.timeLeft`, `query.strikePreview`, `query.cardText(cardId)`, `query.classEdge(a, b)`, `query.surge(state)`. The UI never does rules maths.
- **ARCH-5** `view(state, side) -> State`. All match information is open except the opponent's pending brace input; `view` strips that.
- **ARCH-6** State is plain JSON: no classes, Maps, Sets, functions or `undefined`. `JSON.parse(JSON.stringify(s))` deep-equals `s`.
- **ARCH-7** Randomness comes only from sfc32 whose state is `state.rng`. Same seed, decks, tuning and command list (with tick stamps) give the same match.
- **ARCH-8** Every roll (crit) emits its inputs and result inside the `hit` event. Every state change that matters emits an event (section 13).
- **ARCH-9** `state.log` is the accepted command list `[{ tick, side, ...Command }]`. `replay(setup, log) -> State` reproduces the match. `hashState(state) -> string` is a stable hash used by the server and clients to detect divergence.

## 1. Match clock and victory (TIME, WIN)
- **TIME-1** A match lasts `match.seconds` = 240. `state.tick` counts up from 0; `query.timeLeft` counts down in whole seconds.
- **TIME-2** **Surge** begins, for both sides and for the rest of the match, the first tick any of these holds: time left <= `surge.timeLeft` = 60 s; either Carrier's hull <= `surge.carrierPct` = 50% of its maximum; either side has lost both Bastions. Emits `surge`.
- **WIN-1** A side wins at once when the enemy Carrier's hull reaches 0.
- **WIN-2** At time-up the side with the higher **gauge** wins. Gauge = remaining hull of its two Bastions and Carrier divided by their combined maximum, as a percentage to one decimal. Equal gauges are a draw.
- **WIN-3** If both Carriers reach 0 in the same tick the match is a draw.
- **WIN-4** After the match ends `advance` returns the same state and no events.

## 2. Battlefield (FIELD)
- **FIELD-1** Two lanes, `0` (upper) and `1` (lower), each a line from x = 0 to x = `field.length` = 100. Positions are numbers; side B's "forward" is decreasing x.
- **FIELD-2** Each side has one Bastion per lane, at `field.bastionX` = 22 from its own end (A: x = 22, B: x = 78), with `bastion.hp` = 3000.
- **FIELD-3** Each side has one Carrier, at its own end (A: x = 0, B: x = 100), spanning both lanes, with `carrier.hp` = 6000.
- **FIELD-4** A Carrier cannot be targeted or damaged while both of its Bastions stand. Once a Bastion falls, enemy Sorties in that lane may advance past it and attack the Carrier. A fallen Bastion never returns.
- **FIELD-5** Sorties launch at `field.launchX` = 6 from their own end, in the lane chosen.
- **FIELD-6** The match has an environment `env`: `orbit`, `ground` or `storm`. It only matters through aptitude (STAT-4).
- **FIELD-7** Structures defend themselves. A standing Bastion fires at the nearest enemy Sortie in its lane within `bastion.range` = 14 for `bastion.dps` = 45 per second. A Carrier fires at the nearest enemy Sortie in each lane within `carrier.range` = 18 for `carrier.dps` = 90 per second per lane. Structure fire never crits and ignores class and aptitude.

## 3. Supply (SUP)
- **SUP-1** Each side starts with `supply.start` = 15 and can hold at most `supply.max` = 30.
- **SUP-2** Supply grows by 1 every `supply.interval` = 4 s. During Surge the interval is `supply.surgeInterval` = 2 s.
- **SUP-3** **Hot launch:** a side's first launch, if made within the first `hotLaunch.window` = 5 s, refunds `hotLaunch.bonus` = 2 Supply after the cost is paid.
- **SUP-4** Supply is spent by launching (LAUNCH-2), by Rig abilities (ABL-2) and by relocating a Warden (DOC-4). A command the side cannot pay for is rejected.

## 4. Decks and cards (DECK, CARD)
- **DECK-1** A deck is exactly 5 Sorties, each one Rig card paired with one Operator card, plus 1 or 2 Tactic cards.
- **DECK-2** No two Operators in a deck may share a `character`. Two Rig cards may share a `chassis` if their card ids differ; the same card id may not appear twice. The two Tactics must differ.
- **DECK-3** There is no deck cost limit.
- **CARD-1** A Rig card has: `id`, `name`, `chassis`, `faction`, `rarity`, `class` (`brawler` | `marksman` | `raider`), `cost` (2-5), `hp`, `melee`, `ranged`, `speed`, `aptitude { orbit, ground, storm }` each `C` | `B` | `A` | `S`, one `ability` (ABL), one `strike` (STRIKE), and an optional `link` (LINK).
- **CARD-2** An Operator card has: `id`, `name`, `character`, `faction`, `rarity`, `doctrine` (`hunter` | `breacher` | `warden`), `cost` (1-3), bonus `hp`, `melee`, `ranged`, `speed`, one `skill` (SKILL), and an optional `link`.
- **CARD-3** A Tactic card has: `id`, `name`, `rarity`, `effects` (EFF) and a `target` (`none` | `lane` | `point`). Each Tactic can be used once per match (TAC).
- **CARD-4** Rarities, weakest to strongest: `line`, `veteran`, `elite`, `ace`, `legend`. Rarer cards have higher stat budgets (owner decision D7); the budget table lives in `src/data/budget.json` and `validate:data` checks every card against it within `budget.tolerance` = 6%.

## 5. Sortie stats (STAT)
- **STAT-1** A Sortie's base stats are its Rig's `hp`, `melee`, `ranged`, `speed` plus its Operator's bonuses.
- **STAT-2** Class sets reach and rhythm: `class.<c>.range` (brawler 4, marksman 20, raider 11), `class.<c>.interval` seconds between attacks (brawler 0.8, marksman 1.4, raider 1.0). A Sortie uses `melee` when its target is within `melee.range` = 4, otherwise `ranged`.
- **STAT-3** Class edge: brawler beats raider, raider beats marksman, marksman beats brawler. Damage dealt to the class you beat is multiplied by `class.edge` = 1.25. Structures have no class.
- **STAT-4** Aptitude for the match environment multiplies the Sortie's damage dealt and speed: `aptitude.C` 0.90, `aptitude.B` 1.00, `aptitude.A` 1.06, `aptitude.S` 1.12.
- **STAT-5** Movement speed in field units per second is `speed * move.scale` (`move.scale` = 0.05). A Sortie that is attacking does not move.
- **STAT-6** Buffs and debuffs (EFF-4) multiply a named stat for a duration; multipliers of the same stat multiply together, and the total is clamped to `buff.min` 0.5 .. `buff.max` 2.0.

## 6. Launching, falling and repair (LAUNCH)
- **LAUNCH-1** Command `launch { slot, lane }`. Legal when the Sortie in `slot` is `ready` (not on the field, not under repair).
- **LAUNCH-2** Cost is the Rig's cost plus the Operator's cost.
- **LAUNCH-3** The Sortie appears at the launch point with full hull, an empty Strike gauge and its ability off cooldown. `onLaunch` skills fire.
- **LAUNCH-4** A Sortie whose hull reaches 0 is **downed**: it leaves the field and is under repair for `repair.seconds` = 30, after which it is `ready` again. Emits `downed`, later `repaired`.
- **LAUNCH-5** A Sortie on the field stays until downed or the match ends. There is no recall.
- **LAUNCH-6** At most 5 Sorties per side can be on the field (the deck size), and any number may share a lane.

## 7. Doctrine: what a Sortie does on its own (DOC)
Each tick, every Sortie on the field picks a target, then moves or attacks.
- **DOC-1** **Hunter:** targets the nearest enemy Sortie in its lane; if there is none, the enemy structure in front of it (the lane's Bastion if standing, otherwise the Carrier). Advances until the target is within its reach.
- **DOC-2** **Breacher:** never targets Sorties. Targets the enemy structure in front of it and advances until it is within reach. It can still be attacked.
- **DOC-3** **Warden:** holds at `warden.post` = 5 in front of its own lane's Bastion (or of the Carrier if that Bastion has fallen) and targets the nearest enemy Sortie within `warden.zone` = 22 of its post, moving within the zone to bring it into reach. It never advances beyond the zone. While at least one friendly Warden is in a lane, that lane's friendly Bastion takes damage multiplied by `warden.guard` = 0.70; this does not stack.
- **DOC-4** Command `relocate { slot }` moves a Warden on the field to the other lane for `warden.relocateCost` = 2 Supply; it reappears at its new post after `warden.relocateSeconds` = 3 and cannot be targeted while moving.
- **DOC-5** Attacks: when the target is within reach and the attack timer is ready, the Sortie attacks and the timer is set to its class interval. Damage = attack stat x class edge x aptitude x buffs x crit, rounded to the nearest integer, minimum 1.
- **DOC-6** Crit: each Sortie attack rolls; with probability `crit.chance` = 0.06 damage is multiplied by `crit.mult` = 1.5.
- **DOC-7** Order of resolution each tick: (1) commands, (2) timers and Supply, (3) Surge check, (4) Sorties act in order of side A slots 0-4 then side B slots 0-4, with damage applied at once, (5) structures fire, (6) pending Strikes and timed effects resolve, (7) downs, repairs and victory. A Sortie downed earlier in the tick does not act.
- **DOC-8** Sorties do not block each other; positions may overlap.

## 8. Rig abilities (ABL)
- **ABL-1** Command `ability { slot, point? }`. Legal when the Sortie is on the field, the ability is off cooldown and the side can pay.
- **ABL-2** An ability has `cost` (Supply), `cooldown` seconds, `target` (`self` | `lane` | `point`) and `effects` (EFF). `point` abilities require `point` (an x in the Sortie's lane, 0..100).
- **ABL-3** Effects resolve the same tick. Emits `ability`.

## 9. Strikes: the special attack (STRIKE)
- **STRIKE-1** Each Sortie on the field has a Strike gauge 0..100. It gains `strike.perSecond` = 2.5 per second and `strike.perHit` = 1.5 per attack it lands.
- **STRIKE-2** Command `strike { slot, timing }`, `timing` = `miss` | `good` | `perfect` (the client's timed press). Legal when the gauge is 100 and the Sortie has a legal target under its doctrine within `strike.reach` = 30 (Breachers: a structure; Hunters and Wardens: a Sortie, or for Hunters a structure when no Sortie is in the lane).
- **STRIKE-3** The gauge empties and the Strike is **pending** for `strike.windup` = 1.5 s. While pending the attacker and its target neither move nor attack, and neither can be damaged by anything else.
- **STRIKE-4** During the windup the defending side may send `brace { timing }` once (`miss` | `good` | `perfect`). A structure target can be braced too.
- **STRIKE-5** When the windup ends, damage = the Strike's `power` x attack timing (`strike.attack.miss` 1.0, `.good` 1.25, `.perfect` 1.5) x brace (`strike.brace.none` 1.0, `.miss` 1.0, `.good` 0.85, `.perfect` 0.70) x class edge x aptitude. Then the Strike's extra `effects` (EFF) apply. Strikes never crit. Emits `strike`.
- **STRIKE-6** If the attacker's side has no input for timing (AI), the AI chooses timing by its difficulty (AI-3).

## 10. Operator skills and links (SKILL, LINK)
- **SKILL-1** A skill is `{ trigger, effects, once? }`. Triggers: `onLaunch`, `onKill` (this Sortie downs an enemy), `hullBelow` (first time hull falls below `value` %), `allyDowned` (a friendly Sortie in its lane is downed), `guarding` (continuous while a Warden is at its post; effects are buffs that last while true), `surge` (when Surge begins, or on launch during Surge), `bastionLost` (a friendly Bastion falls).
- **SKILL-2** Skills fire automatically; the player never triggers them. Emits `skill`.
- **LINK-1** A link is `{ when, stats }`. `when` is one of `{ factionCount: { faction, min } }` (Sorties in the deck from that faction), `{ partner: character | chassis }` (that Operator or Rig is in the same deck), `{ sameSortie: character | chassis }` (paired in the same Sortie). `stats` are percentage bonuses to `hp`, `melee`, `ranged`, `speed`.
- **LINK-2** Links are evaluated once at `createMatch` and baked into the Sortie's base stats. `query.sortieStats` lists which links are active.

## 11. Tactics (TAC)
- **TAC-1** Command `tactic { index, lane?, point? }`. Legal when that Tactic has not been used and its target fields are valid. Tactics cost no Supply.
- **TAC-2** Effects resolve the same tick. Emits `tactic`.

## 12. Effect vocabulary (EFF)
An effect is `{ type, ...params, area? }`. `area` selects who it applies to: `self`, `target`, `laneAllies`, `laneEnemies`, `allAllies`, `allEnemies`, `radius` (Sorties of the stated `team` within `radius` of the point or of the Sortie), `enemyStructure` (the structure in front in that lane), `ownBastion` (that lane's).
- **EFF-1** `damage { amount }` flat damage; class edge and aptitude apply only when the source is a Sortie.
- **EFF-2** `heal { amount }` restores hull up to maximum. Sorties and Bastions only; never a Carrier.
- **EFF-3** `shield { amount, seconds }` absorbs damage before hull; one shield at a time, the larger remaining amount wins.
- **EFF-4** `buff { stat, mult, seconds }` with `stat` in `melee`, `ranged`, `speed`, `damageTaken`, `interval`. A `mult` below 1 on an enemy is a debuff.
- **EFF-5** `stun { seconds }` the Sortie neither moves nor attacks. Capped at `stun.max` = 3 s per application; a stunned Sortie is immune to a new stun for `stun.immunity` = 4 s after it ends.
- **EFF-6** `supply { amount }` adds Supply to the source's side (up to the cap).
- **EFF-7** `gauge { amount }` adds to the Strike gauge of the selected Sorties.
- **EFF-8** `push { distance }` moves enemy Sorties back toward their own end, never past their launch point.
- **EFF-9** `repairTime { seconds }` shortens the remaining repair of the side's downed Sorties (minimum 1 s).
- **EFF-10** Unknown effect types are a data error caught by `validate:data`, not handled at run time.

## 13. Events (EVT)
`launch`, `move` is not an event (positions are read from state), `hit { source, target, amount, crit, roll, edge, aptitude }`, `structureHit`, `downed`, `repaired`, `ability`, `skill`, `tactic`, `strikeStart`, `brace`, `strike { timing, brace, amount }`, `bastionFallen`, `carrierExposed`, `surge`, `supply` (only on bonus or effect), `relocate`, `rejected`, `end { winner | 'draw', gauges }`.
- **EVT-1** Every event carries `tick`. Events are returned by `advance` in the order they happened and are enough, with the state, for a client to present the match.

## 14. AI (AI)
- **AI-1** `aiCommands(view, side, difficulty, rngState) -> { commands, rngState }` is a pure function outside the engine core that reads only `view` and `query`, with its own RNG so that it never disturbs the match RNG.
- **AI-2** It decides at most once every `ai.<difficulty>.thinkSeconds` (easy 2.0, normal 1.0, hard 0.5): what to launch and where (utility: lane pressure, class edge against what is in the lane, doctrine fit, keeping `ai.reserve` Supply), when to use abilities and Tactics (when their area would catch at least `ai.minTargets` or a structure is in reach), and when to Strike (as soon as legal on hard; with a delay on easier levels).
- **AI-3** Timing skill: perfect / good / miss probabilities per difficulty in `ai.<difficulty>.timing`, for both Strikes and braces.
- **AI-4** Gate: `normal` beats a random-legal bot in at least 95% of 200 matches; `hard` beats `normal` in more than 55%.

## 15. Invariants (INV), checked by `sim` after every tick
- **INV-1** Hulls, shields, Supply and gauges stay within their bounds; positions stay within 0..100.
- **INV-2** A Carrier's hull never changes while both of its Bastions stand.
- **INV-3** `state.tick` and structure damage are monotonic; a fallen Bastion stays fallen.
- **INV-4** A Sortie is in exactly one of `ready`, `field`, `repair`.
- **INV-5** Save then load round-trips to a deep-equal state, and `replay(setup, log)` hashes equal to the live state.
- **INV-6** Every match ends by tick `match.seconds * tick.hz`.

## 16. Rulings log
`RULING: <rule id> | <what we did> | <why>` and a status word (`open`, `provisional`, `owner-confirmed`). One per line, newest last.

RULING: TIME-1 | 240 s instead of the arcade genre's 180 s | owner chose "About 4 minutes" | owner-confirmed
RULING: FIELD-1 | two lanes, one Bastion each, Carrier behind | owner: "Match the arsenal base game." | owner-confirmed
RULING: DOC-* | units act on their own; the player launches, uses abilities, Strikes and Tactics | owner: "Same as arsenal base" | owner-confirmed
RULING: CARD-4 | rarer cards have bigger stat budgets | owner: "Rarer is stronger" | owner-confirmed
RULING: LAUNCH-5 | no recall command | the genre has none except moving a defender; keeps decisions about commitment | provisional
RULING: ARCH-5 | open information except brace input | simplest fair model for PvP; nothing in the genre is hidden mid-match | provisional
RULING: ARCH-1 | cards reach the engine through `setup.cards: CardDb` (from `buildCardDb(rigs, operators, tactics)`); `createMatch` bakes each Sortie's Rig/Operator stats, links, ability, Strike and skill into plain-JSON state and stores card text in `state.texts`. No module-level registry | the state is then self-contained for save/load, the server and clients; `replay(setup, log)` needs the same setup | provisional
RULING: ARCH-2 | `advance(state, commands)` simulates exactly one tick (CLAUDE.md's older `advance(state, inputs, ticks)` is superseded; the spec wins). A command is `{ side, type, ...fields }` with `type` in launch, ability, strike, brace, tactic, relocate. Events and log stamps carry the tick being simulated (`state.tick` before the call) | the spec text; one discriminant keeps the union simple | provisional
RULING: DOC-7 | resolution is simultaneous: every Sortie decides from start-of-tick positions and all moves commit together; Sortie attacks and structure fire are collected and applied together after all have acted (application order alternates A,B / B,A by tick parity, which can only change kill credit, never the outcome); downs are processed only in step 7, and a Sortie at 0 hull (for example from a Tactic in step 1) does not act | sequential A-first resolution gave side B a 65% win rate in equal-AI mirror matches (A moved first, so B struck first in every approach) | provisional
RULING: FIELD-7 | structures fire once per `structure.interval` = 1 s for dps x interval damage (integer hull) rather than a fraction per tick; each Carrier lane has its own timer | keeps hulls integer and hashes stable | provisional
RULING: FIELD-4 | a Carrier can be damaged once at least one of its Bastions has fallen, but Sorties and `enemyStructure` effects reach it only through the lane whose Bastion fell (the structure in front) | the spec's second sentence is lane-based | provisional
RULING: DOC-1 | "nearest" is by absolute distance in either direction (a Sortie may turn back toward a passed enemy); ties go to the lower slot | simplest deterministic reading; no blocking means passing is normal | provisional
RULING: DOC-3 | the Warden guard applies while a friendly Warden is on the field in the lane and not relocating, whether or not it is exactly at its post | "in a lane" in the spec | provisional
RULING: DOC-4 | a relocating Warden keeps its old lane and position until it reappears at the new post; it cannot relocate while locked in a Strike; it is untargetable and does not act while moving | spec: cannot be targeted while moving | provisional
RULING: STRIKE-3 | the Strike resolves 15 ticks (1.5 s) after the command tick; a Strike target that is a structure stops firing and cannot be damaged during the windup; a Sortie cannot start a Strike while stunned or already locked; a target already locked in a Strike is not a legal target | neither party may be affected by anything else | provisional
RULING: STRIKE-4 | `brace` answers the earliest pending Strike against the sending side that has no brace yet; `view` hides a brace from the attacking side only | ARCH-5 | provisional
RULING: STRIKE-5 | Strike damage goes through the normal damage pipeline, so shields, `damageTaken` buffs and the Warden guard still apply; Strike `effects` use the struck target as `target` and the attacker as source | consistency | provisional
RULING: LINK-1 | `factionCount` counts Sorties whose Rig is of that faction (including the Sortie itself); `partner` matches another Sortie's Operator character or Rig chassis (not the same Sortie); `sameSortie` matches the Rig chassis or Operator character of the same Sortie; percentages from the Rig link and the Operator link add, then the sum is applied once and rounded | spec leaves "Sorties from that faction" and "same deck" open | provisional
RULING: SKILL-1 | `hullBelow` fires once per launch; other triggers fire every time unless `once`; `onKill` credits the last attacker only if it is still on the field with hull above 0 (a mutual kill credits neither); `allyDowned` fires for every other friendly Sortie in the lane; `guarding` applies only its buff effects, refreshed every tick while the Warden is within 1 unit of its post; `bastionLost` fires for every friendly Sortie on the field | spec is silent on repeats | provisional
RULING: EFF-1 | an effect with no `area` means `target` when the context has one, else `self`; `radius` defaults to the enemy team and needs a lane (the source's lane, or the Tactic's lane); lane areas with no lane (a `none` Tactic) cover both lanes; `supply` and `repairTime` ignore `area` and act on the source side | covers the card data's shapes | provisional
RULING: EFF-3 | shields exist on Sorties only (not Bastions) | the spec lists Sorties and Bastions for heal only | provisional
RULING: EFF-5 | a Sortie that is already stunned ignores a new stun (no extension); immunity starts when the stun ends | the spec's immunity rule | provisional
RULING: SUP-3 | the hot-launch window is `tick < hotLaunch.window x tick.hz`; the refund applies after the cost and is capped by `supply.max`; at the Supply cap the growth timer simply restarts | integer tick arithmetic | provisional
RULING: TIME-2 | the Surge check runs once per tick at step 3, so a Surge caused by damage in tick t begins in tick t+1 | DOC-7 order | provisional
RULING: WIN-2 | `end` carries `reason` = `carrier` | `gauge` | `draw` (a double Carrier kill or equal gauges); time-up is decided after tick 2399, so a match ends at `state.tick` = 2400 at the latest | INV-6 | provisional
RULING: EVT-1 | extra events beyond section 13: `relocated` (a Warden reappears). Every attack emits `hit` (also against structures) with the hull actually lost, and structure damage additionally emits `structureHit` | the UI needs both | provisional
RULING: ARCH-9 | `replay(setup, log, toTick?)` runs from tick 0 to `toTick` or to the end of the match; the log holds accepted commands in the order applied | needed to compare against a live mid-match state | provisional
RULING: AI-1 | `aiCommands(view, side, difficulty, rngState)` runs on every tick but only decides on its think cadence; both sides decide on the same ticks (no phase offset) because an offset gave the later thinker a reaction edge (13% vs 85% win rate in equal mirror matches); bracing is checked every tick; `randomBot(view, side, rngState)` acts with probability `ai.random.actChance` per tick on a uniformly random legal command and is the AI-4 baseline | fairness and a testable baseline | provisional
RULING: AI-4 | the gate is measured on `DECK_SIM` (a starter-like deck: 1 Warden, 2 Hunters, 2 Breachers) with bot sides alternating each match; the sim's default `fixture` deck set is the same | the first fixture deck had two Wardens and stalled | provisional
RULING: TUNE-1 | `bastion.hp` 3000 -> 2500 and `carrier.hp` 5000 (spec default 6000): with the spec defaults equal normal AIs on the fixture deck ended by Carrier kill in only 26% of matches; now 43.5%, see `docs/status/M1-engine.md` | rule 30: sim result recorded | provisional
RULING: TUNE-2 | AI-only keys added to tuning: `ai.<d>.noise`, `ai.<d>.strikeChance`, `ai.push`, `ai.random.actChance`, plus `structure.interval`, `damage.min`, `deck.sorties`, `deck.tacticsMin`, `deck.tacticsMax` | the engine never hard-codes a number | provisional

## Sources
`PLAN.md` decisions D4-D8; `docs/setting.md`; arcade structure research of 2026-12-18 (official guide pages and Japanese press); KB `templates/spec-10-rules.md`, `recipe.md` section 11.
