# 10 - Rules Spec (Bastion Line, v0.2)

**The spec is the product.** The engine implements exactly this, tests are named by these ids, and every ambiguity found while building is logged in section 16 as `RULING: <id> | <what we did> | <why>` with a status word instead of blocking. Every number in `code` is a key in `src/data/tuning.json` (default shown, all *(tune)* unless stated); the engine reads numbers only from data via `tn(state, 'key')`. Where a number here and the JSON disagree, the JSON wins. Vocabulary: `docs/setting.md` section 2. v0.2 merges the depth pass (formerly `11-depth-pass.md`) into this file; PLAN D23-D25.

Sides are `A` (launches from x = 0) and `B` (launches from x = 100). Time is in ticks; `tick.hz` = 10. "s" below means seconds, converted with `tick.hz`. Two counters exist: `state.tick` counts `advance` calls (log stamps, replay) and `state.clock` counts match time, which stops while a Strike holds the match (STRIKE-5). Every timer, buff and the 240 s limit use `clock`.

Later sets, not in v0.2: a once-per-match team rush gauge, a chain level that rewards consecutive Strikes, partner Strikes, co-op raid bosses.

---

## 0. Engine contract (ARCH), real-time variant
- **ARCH-1** `createMatch(setup) -> State`. `setup = { seed, env, decks: { A: Deck, B: Deck }, cards: CardDb, tuning?: Partial<Tuning> }`. `Deck = { sorties: [{ rig: cardId, operator: cardId }] x5, tactics: { main?: cardId, sub?: cardId } }`. An illegal deck (DECK rules) throws, because it is a programmer or lobby error, not a player action.
- **ARCH-2** `advance(state, commands) -> { state, events }` advances one call. `commands` is a list of `{ side, ...Command }` applied in the order given after sorting by side (`A` before `B`) then by arrival index. Pure: never mutates its input, never throws on a bad command; a bad command is dropped and emits `rejected { side, command, reason }`. Commands: `launch { slot, lane, depth }`, `ability { slot, point?, lane? }`, `strike { slot, timing }`, `brace { timing }`, `tactic { slot: 'main' | 'sub', lane?, point? }`, `relocate { slot }`.
- **ARCH-3** `legalCommands(state, side) -> Command[]` lists every command that would be accepted now (target points are sampled at 0, 10 ... 100). It may be empty: doing nothing is always legal in real time.
- **ARCH-4** `query.*` computes every number the UI shows: `sortieStats`, `launchCost`, `supply`, `gauge`, `timeLeft`, `surge`, `cardText`, `strikePreview`, `roleEdge`, `strikeGauge`, `locks`, `guard`, `tierValue`, `launchPoints`, and `links(db, deck)` (usable by a deck builder before a match). The UI never does rules maths.
- **ARCH-5** `view(state, side) -> State`. All match information is open except the opponent's pending brace input during a hold; `view` strips that.
- **ARCH-6** State is plain JSON: no classes, Maps, Sets, functions or `undefined`. `JSON.parse(JSON.stringify(s))` deep-equals `s`.
- **ARCH-7** Randomness comes only from sfc32 whose state is `state.rng`. Same seed, decks, tuning and command list (with tick stamps) give the same match.
- **ARCH-8** Every roll (dodge, guard, crit) emits its inputs and result inside the `hit` event. Every state change that matters emits an event (section 13).
- **ARCH-9** `state.log` is the accepted command list `[{ tick, side, ...Command }]`. `replay(setup, log) -> State` reproduces the match. `hashState(state) -> string` is a stable hash used by the server and clients to detect divergence.

## 1. Match clock and victory (TIME, WIN)
- **TIME-1** A match lasts `match.seconds` = 180 of `clock` (D27). `query.timeLeft` counts down in whole seconds.
- **TIME-2** **Surge** begins, for both sides and for the rest of the match, the first time any of these holds: time left <= `surge.timeLeft` = 60 s (the last third); either Carrier's hull <= `surge.carrierPct` = 50% of its maximum; either side has lost both Bastions. Emits `surge`.
- **WIN-1** A side wins at once when the enemy Carrier's hull reaches 0.
- **WIN-2** At time-up the side with the higher **gauge** wins. Gauge = the weighted remaining hull fraction of its two Bastions and Carrier (GAUGE-1), as a percentage to one decimal. Equal gauges are a draw.
- **WIN-3** If both Carriers reach 0 in the same tick the match is a draw.
- **WIN-4** After the match ends `advance` returns the same state and no events.

## 2. Battlefield (FIELD)
- **FIELD-1** Two lanes, `0` (upper) and `1` (lower), each a line from x = 0 to x = `field.length` = 100. Side B's "forward" is decreasing x.
- **FIELD-2** Each side has one Bastion per lane, at `field.bastionX` = 22 from its own end, with `bastion.hp` = 9500 (RULINGS TUNE-4, TUNE-6).
- **FIELD-3** Each side has one Carrier at its own end, spanning both lanes, with `carrier.hp` = 5000 (RULINGS TUNE-1, TUNE-4, TUNE-5, TUNE-6).
- **FIELD-4** A Carrier cannot be targeted while both of its Bastions stand; damage that still reaches it (FIELD-4b) is cut to `carrier.coverMult` 0.2. Once a Bastion falls, enemy Sorties in that lane may advance past it and attack the Carrier. A fallen Bastion never returns. Structures never heal.
- **FIELD-5** Sorties arrive at the launch position chosen (LAUNCH-7), in the lane chosen.
- **FIELD-6** The match has an environment `env`: `orbit`, `ground`, `storm` or `deep` (undersea). It only matters through aptitude (STAT-4).
- **FIELD-7** Structures defend themselves. A standing Bastion fires at the nearest enemy Sortie in its lane within `bastion.range` for `bastion.dps` per second. A Carrier fires at the nearest enemy Sortie in each lane within `carrier.range` for `carrier.dps` per second per lane. Structure fire never crits, never misses and ignores aptitude and doctrine.
- **FIELD-8** With probability `fieldEvent.chance` 0.10 a match begins with a field event, announced before the first launch: one lane's two Bastions (one per side) start at `fieldEvent.heavy` 50% or `fieldEvent.light` 67% hull.
- **FIELD-9** Count links and Tactics can raise Bastion and Carrier gun damage (`gunMult`).

## 3. Supply (SUP)
- **SUP-1** Each side starts with `supply.start` = 15 and can hold at most `supply.max` = 25.
- **SUP-2** Supply grows by 1 every `supply.interval` = 2.5 s. During Surge the interval is `supply.surgeInterval` = 2 s.
- **SUP-3** **Hot launch:** a side's first launch, if made within the first `hotLaunch.window` = 5 s, refunds `hotLaunch.bonus` = 2 Supply after the cost is paid.
- **SUP-4** Supply is spent by launching (LAUNCH-2), by manual Rig abilities (ABL-2) and by relocating a Warden (GUARD-2). A command the side cannot pay for is rejected.

## 4. Decks and cards (DECK, CARD)
- **DECK-1** A deck is exactly 5 Sorties, each one Rig card paired with one Operator card, plus at most one `main` and one `sub` Tactic (TAC-3).
- **DECK-2** No two Operators in a deck may share a `character`. The same card id may not appear twice. A Tactic's `slot` must match the slot it fills.
- **DECK-3** There is no deck cost limit. A Tactic with `requiresLink` can only be slotted while that link is active (LINK-6).
- **CARD-1** A Rig card has: `id`, `name`, `chassis`, `faction`, `rarity`, `class` (`brawler` | `marksman` | `raider`), `cost` (2-5), `hp`, `melee`, `ranged`, `speed`, `aptitude { orbit, ground, storm, deep }` each `C` | `B` | `A` | `S`, `weapons { main, sub? }` (WPN-1), an optional `ability` (ABL), one `strike` (STRIKE), up to two `links` tags and an optional `signature` (LINK-7).
- **CARD-2** An Operator card has: `id`, `name`, `character`, `faction`, `rarity`, `doctrine` (`hunter` | `breacher` | `warden`), `cost` (1-3), `hp`, `melee`, `ranged`, `speed` (full-size stats), one `skill` (SKILL), up to two `links` tags and an optional `signature`.
- **CARD-3** A Tactic card has: `id`, `name`, `rarity`, `slot` (`main` | `sub`), `effects` (EFF), a `target` (`none` | `lane` | `point`) and an optional `requiresLink`. Each Tactic can be used once per match (TAC).
- **CARD-4** Rarities, weakest to strongest: `line`, `veteran`, `elite`, `ace`, `legend`. Rarer cards have higher stat budgets (owner decision D7); the budget table lives in `src/data/budget.json` and `validate:data` checks every card against it within `budget.tolerance`.
- **CARD-5** Rarity is the main driver of power and cost is not tied to it. Average stat totals relative to `line`: Rigs veteran 1.25, elite 1.70, ace 2.10, legend 2.30; Operators veteran 1.10, elite 1.50, ace 1.95, legend 1.90. Within a rarity, total rises with cost.
- **CARD-6** Operators carry all four stats at a size comparable to Rigs, and the same skill is reprinted across rarities with its tier stepped up.
- **CARD-7** Low rarities keep jobs: cost-1 Operators, cheap healers and summoners, heal-boost and summon-discount skills, strong link tags.
- **CARD-8** Effect sizes on cards are printed as tiers (small, medium, large) and durations, never raw percentages; `query.tierValue` and `query.cardText` show the numbers behind a tier.

## 5. Sortie stats (STAT)
- **STAT-1** A Sortie's base stats are its Rig's `hp`, `melee`, `ranged`, `speed` plus its Operator's, plus any active link hull bonus (LINK-4).
- **STAT-2** `query.sortieStats` lists the Sortie's weapons, reach, stats with buffs, cost, links and signature; classes differ by kit (weapons, range, dodge), not by a damage bonus.
- **STAT-4** Aptitude for the match environment multiplies the Sortie's damage dealt and speed: `aptitude.C` 0.95, `aptitude.B` 1.00, `aptitude.A` 1.05, `aptitude.S` 1.10.
- **STAT-5** Movement speed in field units per second is `speed * move.scale` (0.05). A Sortie that is attacking does not move.

## 6. Launching, falling and repair (LAUNCH)
- **LAUNCH-1** Command `launch { slot, lane, pos, lat? }` (the old `depth` is a deprecated alias, LAUNCH-7). Legal when the Sortie in `slot` is `ready` (not on the field, not under repair).
- **LAUNCH-2** Cost is the Rig's cost plus the Operator's cost (less any `launch` discount, EFF-38).
- **LAUNCH-3** The Sortie arrives with full hull and its ability off cooldown; `onLaunch` skills and abilities fire on arrival.
- **LAUNCH-4** A Sortie whose hull reaches 0 is **downed**: it leaves the field and is under repair for `repair.seconds` = 30, after which it is `ready` again. Emits `downed`, later `repaired`.
- **LAUNCH-5** A Sortie on the field stays until downed or the match ends. There is no recall.
- **LAUNCH-6** At most 5 Sorties per side can be on the field, and any number may share a lane.
- **LAUNCH-7** Free placement. A launch lands at any point of either lane: `pos` is the landing distance in lane units from the owner's own Carrier line (0 to 100, the same lane coordinate for both sides; side B's `x` is `100 - pos`), quantised to `launch.grid` 1. The legal range (`query.launchRange`) is `launch.minPos` 2 up to `launch.structureGap` 4 short of the nearest standing ENEMY structure in that lane: the enemy Bastion while it stands, the enemy Carrier line once it has fallen. A launch outside it is rejected (`pos out of range`); a unit never lands inside or behind an enemy structure. The flight takes `launch.flightBase` 0.3 s + `launch.flightPerUnit` 0.06 s x `pos`; the Sortie is in transit (untargetable, inert) until it lands, then needs `launch.recovery` 0.5 s before it can act (it can be hit meanwhile). Optional `lat` (-1..1, across the lane width) is stored on the Sortie and reported in events and views for the client: it has NO rules effect in this version. The deprecated `depth` (`carrier` | `bastion` | `forward`) is accepted as an alias for `pos` 6, 27 or 42 (clamped into the legal range; a Warden's alias is its post).
- **LAUNCH-7a** Landing markers are public: a launch emits `launchInbound { side, slot, lane, pos, x, lat, eta }` on the launch tick, and the in-transit Sortie's `dest` is visible in the opponent's `view`. `query.launchRange(state, side, lane)` -> `{ min, max }`, `query.launchEta(state, side, slot, lane, pos)` -> ticks of flight, `query.launchPreview(state, side, lane, pos)` -> who would be in engagement range of that point (enemy Sorties and inbound launches within `hunter.engage`), flight and recovery ticks, own Bastion/Carrier support.
- **LAUNCH-7b** Landing recovery: for `launch.recovery` after landing a Sortie cannot attack, use abilities or Strikes, and its skills still fire on landing (`onLaunch`).
- **LAUNCH-7c** Hunter on landing: it holds at the landing point and engages only what comes within `hunter.engage` 30 until `hunter.holdSeconds` 10 have passed, then pursues as before (LOCK-1). A Breacher advances from its landing point (LOCK-2).
- **LAUNCH-7d** Warden on landing: placed at its post it guards at once (GUARD rules unchanged); placed elsewhere it walks to its post and guards from there. Relocation costs are unchanged.
- **LAUNCH-8** Relaunching a repaired Sortie costs its full cost again.
- **LAUNCH-9** Repair time is `repair.seconds` 30, changed by effects (`repairTime`, `repairExtend`, repair bonuses), never below `repair.min` 5 or above `repair.maxTotal` 60.

## 7. Resolution (DOC)
- **DOC-5** Attacks: when the lock is within the weapon's reach and the attack timer is ready, the Sortie attacks and the timer is set to the weapon's interval (CMB-5). Damage is rounded to the nearest integer, minimum `damage.min` 1.
- **DOC-7** Order of resolution each call: (1) commands, then the hold timer when a Strike holds the match (STRIKE-5); (2) timers and Supply; (3) Surge check; (4) every Sortie recomputes its lock, then every Sortie acts, all moves committed together; (5) summons and structures act, shells land; (6) all pending damage applies together, the order alternating A,B / B,A with `clock` parity (this can only change kill credit); (7) downs, repairs, `clock` + 1 and the victory check. A Sortie at 0 hull does not act.
- **DOC-8** Sorties do not block each other; positions may overlap.

## 7a. Doctrine, roles, locks and the Warden's guard (ROLE, LOCK, GUARD)
- **ROLE-1** Damage a Sortie deals is multiplied by its doctrine against the target's: Hunter to Warden `role.hunterVsWarden` 1.8; Warden to Breacher `role.wardenVsBreacher` 1.8; Warden to Hunter `role.wardenVsHunter` 0.75; Breacher to Warden `role.breacherVsWarden` 0.75; Breacher to a structure `role.breacherVsStructure` 2.5; Hunter to Breacher `role.hunterVsBreacher` 0.2; Hunter to a structure `role.hunterVsStructure` 0.8; Breacher to Hunter `role.breacherVsHunter` 1.0; everything else 1.0. Shown by `query.roleEdge`.
- **LOCK-1** A Sortie holds a **lock**. A Hunter locks the nearest targetable enemy Sortie (or summon) in its lane when it arrives and keeps that lock until the target is downed, leaves the lane, or becomes untargetable; then it locks the nearest again. With none in its lane it locks the structure in front. While one is in its lane it never attacks a structure.
- **LOCK-2** A Breacher locks the structure in front and ignores Sorties, unless forced by a taunt or a mark (LOCK-6, LOCK-7).
- **LOCK-3** A Warden guards one friendly structure (its lane's Bastion, or the Carrier once that Bastion has fallen) from a **post**: a circle of radius `warden.zone` 14 centred `warden.post` 5 in front of the structure. It idles at the post until an enemy comes near (LOCK-3a), and returns to the post when a fight ends.
- **LOCK-4** Any number of Sorties may lock one target. The engine exposes, per Sortie (`query.locks`): `sharedTarget` (an ally locks the same target), `lockedBy` (how many enemies lock it), `oneSided` (its target is a Sortie that does not lock it back).
- **LOCK-5** **Holding range.** A Sortie whose main weapon has range 2 or more stops advancing at its reach and, when its locked Sortie comes closer than `kite.ratio` 0.6 of that range, backs away at `kite.speed` 0.5 of its speed while still firing, never behind its own launch point. Range-1 Sorties always close.
- **LOCK-6** **Taunt** `{ radius, seconds }`: every enemy Sortie within the radius, Breachers included, locks the taunting Sortie for the duration (`taunt.seconds` default 25).
- **LOCK-7** **Mark** `{ seconds, tier }`: friendly Sorties in the lane (Breachers included) re-lock the marked enemy and it takes more damage (a `damageTaken` hex of the stated tier).
- **LOCK-8** **Stealth** `{ seconds }`: untargetable and all locks on it drop; ends when it takes any damage or the time (`stealth.seconds` default 20) runs out. Area effects still hit it.
- **LOCK-9** **Duel** `{ seconds }`: the user and its locked Sortie can lock, damage and be damaged only by each other for the duration.
- **LOCK-3a** Forays. A Warden locks the nearest enemy Sortie or summon within `warden.alert` 24 of its post (24 is the longest weapon reach, so everything that can shell the guarded structure is inside it) and goes out to fight it. It keeps that lock while the target stays within `warden.leash` 30 of the post and never moves past the leash; a target that leaves the leash, dies or vanishes drops the lock and the Warden walks back to its post. While it is outside its circle it does not guard (GUARD-1), so baiting a Warden out is a real tactic. After `warden.forayMax` 8 s outside its circle in one foray it breaks off, even if the target lives, and walks back; while breaking off it locks and fights only inside its circle. Back inside its circle it rests `warden.forayRest` 3 s before it may go out again. A Warden that lands outside its circle (LAUNCH-7d) walks to its post before it may go out. The foray clock is `Sortie.foray` (ticks off the circle; negative while breaking off and resting).
- **GUARD-1** While a Warden is **at its post** (inside its circle, not relocating, not stunned) the structure it guards takes all damage multiplied by `warden.guard` 0.25, Strikes included. The protection ends the instant the Warden is downed, stunned or starts to relocate. A second Warden adds nothing.
- **GUARD-2** `relocate { slot }` costs `warden.relocateCost` 3. The Warden leaves at once (GUARD-1 ends, every lock on it drops), cannot attack or be targeted while crossing, and arrives at the other lane's post after distance divided by its speed, at least `warden.relocateMin` 2 s. Emits `relocate`, then `arrive`.

## 7b. Weapons and the layers under the auto-battle (WPN, CMB, BUFF, STATUS, HEAL)
- **WPN-1** A Rig prints a **main** and a **sub** weapon: `{ kind: 'melee' | 'ranged' | 'shield', range: 1-4 }`. One range point is `range.unit` 6 field units. A `shield` sub has no attack; it makes the Rig a shield carrier (CMB-2). A Rig may have no sub.
- **WPN-2** A Sortie attacks with the main weapon when the lock is within main range, otherwise with the sub if it is within sub range. `melee` weapons use the `melee` stat, `ranged` the `ranged` stat. Attack interval by weapon kind: `interval.melee` 0.8 s, `interval.ranged` 1.2 s.
- **WPN-3** A melee main weapon within `dash.trigger` 12 of its lock closes at `dash.mult` 2.5 times its speed.
- **CMB-1 Dodge** (ranged attacks and area shots only): chance = `speed * dodge.perSpeed`, plus `dodge.raider` for raiders, at most `dodge.max` 0.30. A dodged attack deals nothing and emits `dodge`. Stunned and berserk Sorties cannot dodge.
- **CMB-2 Guard:** chance `guard.chance` 0.15 for damage x `guard.mult` 0.70; shield carriers `guard.shieldChance` 0.35 for x `guard.shieldMult` 0.35. Never while stunned or berserk. Emits `guard`.
- **CMB-3 Crit:** chance `crit.chance` 0.06, x `crit.mult` 1.5, and a crit treats any ROLE-1 multiplier below 1 as 1.
- **CMB-4 Flinch:** a hit delays the victim's next attack by `flinch.ranged` 0.15 s or `flinch.melee` 0.40 s, at most `flinch.cap` 1.0 s of delay per attack cycle. **Poise** ignores flinch. Emits `flinch`.
- **CMB-5** Roll order: dodge, guard, crit. Final damage = attack stat x buffs x ROLE-1 x aptitude x guard x crit x target's `damageTaken`, rounded, minimum 1. Every roll is in the `hit` event.
- **BUFF-1** Buffs and debuffs come in tiers: `tier.small` 1.10, `tier.medium` 1.20, `tier.large` 1.35 (a debuff divides). They multiply with each other without a cap. Stats: `melee`, `ranged`, `speed`, `damageTaken`, `rate` (attack interval), `strikePower`, `structureDamage`.
- **BUFF-2** Each has a kind: `boon` (can be stripped by the enemy), `hex` (a debuff, can be cleansed), `fixed` (cannot be removed; links, transformations and stacks are fixed). Printed durations are 20, 30 or 40 s unless stated.
- **STATUS-1** `stun { seconds }`: no move, attack, ability, Strike or guard. Capped at `stun.max` 3 s per application; a stunned Sortie is immune to a new stun for `stun.immunity` 4 s after it ends; a stun on a stunned Sortie is ignored.
- **STATUS-2** `poise { seconds }`: ignores flinch and push.
- **STATUS-3** `weaponBreak { seconds }`: the main weapon is disabled; the Sortie fights with its sub, or not at all without one.
- **STATUS-4** `undying { seconds }`: hull cannot fall below 1.
- **STATUS-5** `berserk`: until downed, attacks `tier.large` up, cannot dodge or guard, and its next repair is `berserk.repairExtra` 10 s longer.
- **STATUS-6** `barrier { amount, seconds }`: absorbs damage and blocks new hexes while it lasts.
- **STATUS-7** `slowField { radius, seconds, tier }`: a zone on the lane that slows enemies inside; at most `slowField.cap` 3 per side.
- **HEAL-1** `heal { amount }` raises a Sortie's hull, up to `overheal.max` 1.3 times its maximum. Structures are never healed.

## 8. Rig abilities (ABL)
- **ABL-1** Command `ability { slot, point?, lane? }`. Legal when the Sortie is on the field, not stunned, the ability is off cooldown and the side can pay.
- **ABL-2** An ability has `cost` (Supply), `cooldown` seconds (default `ability.reuse` 30), `targeting`, `mode` and `effects` (EFF).
- **ABL-3** Effects resolve the same tick. Emits `ability`.
- **ABL-4** An ability has `mode`: `manual` (costs 2-6 Supply) or `onLaunch` (free, fires on arrival, once per launch). A manual command for an `onLaunch` ability is rejected. A Rig may have no ability.
- **ABL-5** Targeting: `lock` (needs a locked target in range `range`), `point` (an x in its own lane within `range`), `anywhere` (any lane, any x), `self`.

## 9. Strikes: the special attack (STRIKE)
- **STRIKE-1** Each side has one **Strike gauge** in segments: starts at `strike.start` 0, gains one segment every `strike.segmentSeconds` 12 s of `clock`, holds at most `strike.maxSegments` 5. Effects may add fractions. `query.strikeGauge`.
- **STRIKE-2** A Rig's Strike prints `{ name, cost, shape, power, effects? }`. `cost` is in segments. Shapes: `single` (the lock), `line` (every enemy between the user and `strike.lineLength` 30 ahead, structures included), `areaTarget` (radius around the lock), `areaSelf` (radius around the user), `cone` (`strike.coneLength` 18).
- **STRIKE-3** Command `strike { slot, timing }` (`miss` | `good` | `perfect`). Legal when the Sortie is on the field, not stunned, the side has the segments, no Strike by that Sortie is pending, and the shape has at least one legal target in reach (`strike.reach.melee` 12 for a melee main weapon, `strike.reach.ranged` 24 otherwise). Wardens may only Strike targets within their leash (LOCK-3a), or inside their circle while breaking off.
- **STRIKE-4** A Strike may target a structure only if the user's lock is that structure. GUARD-1 applies, so a guarded structure takes a quarter.
- **STRIKE-5** **The hold.** When a Strike is accepted the match holds for `strike.windup` 2.0 s (the accepting call counts as the first): no Sortie moves or attacks, no timer, `clock` or Supply advances, no other command is accepted except the defender's `brace { timing }` (once) and further `strike` commands, which queue in arrival order with their segments spent at request. Emits `hold`, `brace`, `strike`.
- **STRIKE-6** Damage to each target = `power * strike.scale` (0.325) x `strike.structureMult` (1.55) when the target is a Bastion or Carrier (STRIKE-11) x attacker timing (`strike.timing.perfect` 1.30, `.good` 1.10, `.miss` 1.00) x brace (`strike.brace.perfect` 0.70, `.good` 0.90, `.miss` or none 1.00) x ROLE-1 x the user's `strikePower` buffs x the target's `damageTaken` x (`strike.areaShare` 0.8 for targets other than the lock). It ignores attack stats, cannot be dodged or guarded and does not crit.
- **STRIKE-7** Then the Strike's `effects` apply: `transform` (the user's stats rise by a tier, `fixed`, until downed), a self-buff or heal, `aptitudePower` (power scales with the user's aptitude rank), `killGrowth` (power grows `tier.small` per enemy this Sortie has downed, at most `strike.killGrowthMax` 5).
- **STRIKE-8** A queued Strike whose user was downed or whose target is gone when it begins is wasted and half its segments are refunded (`strikeWasted`); one whose lock is gone hits the next legal target.
- **GAUGE-1** The gauge weighs each Bastion at `gauge.bastion` 30 and the Carrier at `gauge.carrier` 40 (shares 30/30/40): gauge = (30 x b0/max + 30 x b1/max + 40 x c/max) / 100 x 100. (D27)
- **FIELD-4b** While both Bastions stand, an area Strike whose lock is a Bastion also reaches that side's Carrier when it lies within the shape's reach; the Carrier takes `carrier.coverMult` 0.2 of the damage. Ordinary attacks still cannot target it. (D27)
- **STRIKE-11** Strike damage against a Bastion or Carrier is multiplied by `strike.structureMult` 1.55 on top of `strike.scale` 0.325 (so about 2x the old structure damage and 1.3x the old damage against units). (D27)
- **STRIKE-10** Two-phase Strike. `strike { slot }` with no `timing` declares the Strike: the `hold` event (attacker, targets, `window` ticks, `awaiting: ['strikeTiming', 'brace']`) opens a window of `strike.windup`. The attacker then sends `strikeTiming { timing }` and the defender `brace { timing }`; the Strike resolves on the tick after both are in, or when the window ends, whichever comes first. A missing input resolves as mistimed (`miss`) and unbraced. `strike { slot, timing }` (a timing given) is the single-call compatibility path: the window runs its full length as before.
- **STRIKE-9** AI timing by difficulty (AI-3) for attack and brace alike.

## 10. Effect vocabulary (EFF)
An effect is `{ type, ...params, area? }`. `area`: `self`, `target`, `laneAllies`, `laneEnemies`, `allAllies`, `allEnemies`, `radius` (Sorties of the stated `team` within `radius`), `enemyStructure`, `ownBastion`.
- **EFF-1** `damage { amount }` flat damage. **EFF-2** `heal` (HEAL-1). **EFF-3** `supply { amount }` adds Supply (up to the cap). **EFF-4** `buff { stat, tier, kind, seconds }` (BUFF-1, BUFF-2). **EFF-5** `stun`. **EFF-6** `push { distance }` moves enemy Sorties back toward their own end, never past their launch point (poise ignores it). **EFF-7** `repairTime { seconds }` shortens the remaining repair of the side's downed Sorties (never below `repair.min`).
- **EFF-10** Unknown effect types are a data error caught by `validate:data`, not handled at run time. An effect with no `area` means `target` when the context has one, else `self`.
- **EFF-11** `strikeHit { mult }`: an extra weapon hit on the lock at a multiple of the attack stat (may set `alwaysCrit`, or `onlyIfHexed`).
- **EFF-12** `blast { radius, mult }`, **EFF-13** `cone { length, mult }`, **EFF-14** `line { length, mult }`, all scaled from the user's attack stat and dodgeable.
- **EFF-15** `shell { radius, mult, delay }` lands on a chosen point after a delay, shown to both sides. **EFF-16** `barrage { radius, amount }`: flat damage on any point of any lane.
- **EFF-17** `leap { radius, mult }`: the user flies to a chosen point in any lane (untargetable in flight, `leap.seconds` 1.0), damages the landing area and stays in that lane.
- **EFF-18** `taunt`, **EFF-19** `mark`, **EFF-20** `stealth`, **EFF-21** `duel` (LOCK-6..9).
- **EFF-22** `summon { unit: 'drone' | 'turret', count, hull, attack, range, seconds }`: lockable helpers that follow the user (drones) or stay put (turrets), attacking every `summon.interval`; at most `summon.cap` 3 per Sortie (the oldest is replaced). They have no doctrine multiplier and cannot Strike. Emits `summon`.
- **EFF-23** `weaponBreak`, **EFF-24** `strip` (remove every boon from the targets; also ends a transformation), **EFF-25** `cleanse` (remove every hex from allies), **EFF-26** `undying`, **EFF-27** `berserk`, **EFF-28** `barrier`, **EFF-29** `slowField`, **EFF-30** `poise`.
- **EFF-31** `ram { distance, stun }`: pushes the lock back down the lane and stuns it.
- **EFF-32** `revenge { mult, seconds }`: damage scales up to `mult` as the user's hull falls to 0.
- **EFF-33** `repairExtend { seconds }`: an enemy downed within `repairExtend.window` of this hit repairs that much longer.
- **EFF-34** `modeSwap { weapon }`: replaces the main weapon until downed; cannot be undone. **EFF-35** `salvo`: a large cone (`salvo.length`, `salvo.mult`), after which the main weapon is spent until downed.
- **EFF-36** `escalate { levels }`: each use this launch fires the next level; the last level repeats.
- **EFF-37** `strikeGauge { amount }` (segments, may be fractional), **EFF-38** `discount { what: 'ability' | 'launch', amount, uses }`, **EFF-39** `structureShield { mult, seconds }` (a side's structures take less for a short time).
- **EFF-40** `abilityBoost { tier }`: the Rig's next ability hits harder or lasts longer by that tier.

## 11. Operator skills and links (SKILL, LINK)
- **SKILL-1** A skill is `{ trigger, effects, once?, value?, seconds?, maxStacks?, min? }`. Continuous triggers apply their buffs while true; the others fire on their event. `hullBelow` fires once per launch; other triggers fire every time unless `once`. `onKill` credits the last attacker only if it is still on the field.
- **SKILL-2** Skills fire automatically; the player never triggers them. Emits `skill`.
- **SKILL-3** Triggers: `onLaunch`; `every { seconds, maxStacks }` (a stacking `fixed` buff while deployed); `onKill`; `allyDowned` (a friendly Sortie in its lane); `onLockSortie`; `onLockStructure`; `sharedTarget` (while true); `oneSidedLock` (while true); `lockedByMany { min }` (while true); `hullBelow { value }`; `hullAbove { value }` (while true); `onAbility`; `onStrike`; `onRelocate`; `surge`; `bastionLost`; `guarding` (while a Warden is at its post).
- **SKILL-4** Skills have a hidden reuse of `skill.reuse` 10 s for the event triggers unless continuous. Effects are any EFF type.
- **SKILL-5** `onRelocate` effects apply to the structure the Warden is leaving (for example a short `structureShield`).
- **LINK-3** Every Rig and Operator card carries up to two **link tags**: a **banner** (unit, company or clan within its faction) and a **trait**.
- **LINK-4** A tag is **active** for a deck when at least its threshold of cards (Rigs and Operators) carry it, stated per tag in `src/data/links.json` with its effect. An active tag gives its effect only to the Sorties whose cards carry it: one stat a tier up (`fixed`), or hull, or Strike power.
- **LINK-5** **Count links** look at the deck's make-up instead of a tag: for example two Wardens strengthen Bastion guns, three Breachers shorten repair, two raiders raise raider `melee`.
- **LINK-6** A Tactic may require a link (`requiresLink`: an active tag or count id) and can only be slotted while it is active.
- **LINK-7** **Signature (our own rule).** An Operator names a signature Rig chassis and a Rig names a signature Operator character. Paired in the same Sortie, the Operator's skill works one tier higher (flat amounts x `signature.amountBoost` 1.25) and the Strike uses its `signatureName`.
- **LINK-8** Links are evaluated at `createMatch`; `query.links(db, deck)` evaluates them for a deck before a match, and `query.sortieStats` lists the active ones.

## 12. Tactics (TAC)
- **TAC-1** Command `tactic { slot, lane?, point? }`. Legal when that slot's Tactic has not been used and its target fields are valid. Tactics cost no Supply.
- **TAC-2** Effects resolve the same tick. Emits `tactic`.
- **TAC-3** A deck holds one `main` Tactic and one `sub` Tactic (either may be empty), each usable once per match. Tactics unlock at Commander level 5 (PROG-2).
- **TAC-4** Main Tactics are match-shaping, sub Tactics are moments (card data, `20-card-data.md`).

## 13. Events (EVT)
`launch`, `arrive`, `hit { source, target, weapon, amount, crit, roll, guard, role, aptitude, point }`, `structureHit { raw, guarded }`, `dodge`, `guard`, `flinch`, `lock`, `status`, `summon`, `summonDowned`, `hold`, `brace`, `strike`, `strikeQueued`, `strikeWasted`, `strikeGauge`, `downed`, `repaired`, `ability`, `skill`, `tactic`, `relocate`, `leap`, `shell`, `shellLanded`, `barrage`, `blast`, `volley`, `heal`, `supply`, `fieldEvent`, `bastionFallen`, `carrierExposed`, `surge`, `rejected`, `end { winner | 'draw', reason, gauges }`.
- **EVT-1** Every event carries `tick`. Events are returned by `advance` in the order they happened and carry source, target, weapon kind and point, which is enough, with the state, for a client to present the match.

## 14. AI (AI)
- **VIEW-1** `view(state, side)` carries no `log` and no `rng` (empty), hides the opponent's pending brace, and for a two-phase Strike shows the attacker's timing to the defender only as `miss` (that it was submitted, not what it was). `rng` is empty in a view, so a lookahead on a view seeds its own rolls.
- **CONCEDE-1** `concede` is accepted from either side at any time, even during a hold: the match ends at once, the other side wins with reason `concede`, events `concede` and `end`. It is never listed by `legalCommands`.
- **HANDI-1** `setup.handicap { A?, B? }` with `supplyRate` (multiplies Supply income) and `hullMult` (multiplies Bastion and Carrier hull) for ladder rungs. Off by default: the state then has no `handicap` field and hashes as before.
- **AI-1** `aiCommands(view, side, difficulty, rngState) -> { commands, rngState }` is a pure function outside the engine core that reads only `view`, with its own RNG so that it never disturbs the match RNG.
- **AI-2** It decides at most once every `ai.<difficulty>.thinkSeconds` (easy 4.0, normal 1.0, hard 0.5) of `clock`: what to launch, where and at what depth (the lane under most pressure first; Wardens first; Breachers at the Bastion depth), when to relocate a Warden (the other lane is breached and its own is quiet), when to use abilities and Tactics, and when to Strike: never into a guarded structure when a Sortie target exists, trading a Strike in answer to the enemy's, and holding segments just before Surge unless the gauge is full.
- **AI-3** Timing skill: perfect / good / miss probabilities per difficulty in `ai.<difficulty>.timing`, for both Strikes and braces.
- **AI-4** Gate: `normal` beats a random-legal bot in at least 95% of 200 matches; `hard` beats `normal` in 65-75% and more than 60% in the test.
- **AI-5** `normal` and `hard` choose launches by lookahead (`src/engine/plan.ts`): every candidate (slot, lane, position from the doctrine's useful points: behind and in front of the own Bastion, mid-field, just outside the enemy Bastion's range, meeting each enemy or inbound marker) is rolled out on a copy of the view for `ai.<d>.planTicks` (normal 50, hard 150) with the engine's own `advance`, and scored by structure damage dealt minus taken plus cost-weighted hull on the field (`ai.plan.*`); the best one that beats holding the supply is launched. `easy` keeps the heuristic launcher and its mistakes.
- **AI-6** Levels: easy makes visible mistakes (random lanes, noisy depth, 50% missed timing), normal plays soundly (normal beats easy 70-80%), hard looks further and wider (65-75% over normal).

## 15. Invariants (INV), checked by `sim` after every call
- **INV-1** Hulls, barriers and positions stay within bounds (Sortie hull up to `overheal.max` of its maximum; positions within 0..100).
- **INV-2** A Carrier's hull never changes while both of its Bastions stand.
- **INV-3** `state.tick` and structure damage are monotonic; a fallen Bastion stays fallen.
- **INV-4** A Sortie is in exactly one of `ready`, `field`, `repair`; a Sortie on the field has hull above 0.
- **INV-5** Save then load round-trips to a deep-equal state, and `replay(setup, log)` hashes equal to the live state.
- **INV-6** Every match ends by `clock` = `match.seconds * tick.hz`.
- **INV-7** A structure guarded under GUARD-1 never takes more than `warden.guard` of any single hit.
- **INV-8** During a Strike hold, nothing changes except brace input, the queue, the hold timer and the Strike gauges.
- **INV-9** A side never has more than `strike.maxSegments` segments or `supply.max` Supply.

## 15a. Progression (PROG; client and server, not the engine; no engine test required)
- **PROG-1** Commander level from match XP (`xp.win` 20, `xp.draw` 15, `xp.loss` 10). **PROG-2** unlocks: Tactics at 5, Carrier skins at 5, 10, 15, 20.
- **PROG-3** Card mastery: each Rig chassis and each Operator character gains XP when fielded; levels unlock voice lines and titles.
- **PROG-4** Ranked ladder: six tiers of five steps plus a top tier; no loss penalty in the two lowest tiers; a streak bonus from three wins; the lowest tier plays AI only.
- **PROG-5** Missions: seven weekly, plus beginner missions that teach doctrine, guarding, Strikes and links.

## 16. Rulings log
`RULING: <rule id> | <what we did> | <why>` and a status word (`open`, `provisional`, `owner-confirmed`). One per line, newest last.

RULING: FIELD-1 | two lanes, one Bastion each, Carrier behind | owner: "Match the arsenal base game." | owner-confirmed
RULING: DOC-* | units act on their own; the player launches, uses abilities, Strikes and Tactics | owner: "Same as arsenal base" | owner-confirmed
RULING: CARD-4 | rarer cards have bigger stat budgets | owner: "Rarer is stronger" | owner-confirmed
RULING: LAUNCH-5 | no recall command | the genre has none except moving a defender; keeps decisions about commitment | provisional
RULING: ARCH-5 | open information except brace input | simplest fair model for PvP; nothing in the genre is hidden mid-match | provisional
RULING: ARCH-1 | cards reach the engine through `setup.cards: CardDb` (from `buildCardDb(rigs, operators, tactics)`); `createMatch` bakes each Sortie's Rig/Operator stats, links, ability, Strike and skill into plain-JSON state and stores card text in `state.texts`. No module-level registry | the state is then self-contained for save/load, the server and clients; `replay(setup, log)` needs the same setup | provisional
RULING: FIELD-4 | a Carrier can be damaged once at least one of its Bastions has fallen, but Sorties and `enemyStructure` effects reach it only through the lane whose Bastion fell (the structure in front) | the spec's second sentence is lane-based | provisional
RULING: EFF-1 | an effect with no `area` means `target` when the context has one, else `self`; `radius` defaults to the enemy team and needs a lane (the source's lane, or the Tactic's lane); lane areas with no lane (a `none` Tactic) cover both lanes; `supply` and `repairTime` ignore `area` and act on the source side | covers the card data's shapes | provisional
RULING: EFF-5 | a Sortie that is already stunned ignores a new stun (no extension); immunity starts when the stun ends | the spec's immunity rule | provisional
RULING: SUP-3 | the hot-launch window is `tick < hotLaunch.window x tick.hz`; the refund applies after the cost and is capped by `supply.max`; at the Supply cap the growth timer simply restarts | integer tick arithmetic | provisional
RULING: TIME-2 | the Surge check runs once per tick at step 3, so a Surge caused by damage in tick t begins in tick t+1 | DOC-7 order | provisional
RULING: WIN-2 | `end` carries `reason` = `carrier` | `gauge` | `draw` (a double Carrier kill or equal gauges); time-up is decided after tick 2399, so a match ends at `state.tick` = 2400 at the latest | INV-6 | provisional
RULING: ARCH-9 | `replay(setup, log, toTick?)` runs from tick 0 to `toTick` or to the end of the match; the log holds accepted commands in the order applied | needed to compare against a live mid-match state | provisional
RULING: AI-1 | `aiCommands(view, side, difficulty, rngState)` runs on every tick but only decides on its think cadence; both sides decide on the same ticks (no phase offset) because an offset gave the later thinker a reaction edge (13% vs 85% win rate in equal mirror matches); bracing is checked every tick; `randomBot(view, side, rngState)` acts with probability `ai.random.actChance` per tick on a uniformly random legal command and is the AI-4 baseline | fairness and a testable baseline | provisional
RULING: AI-4 | the gate is measured on `DECK_SIM` (a starter-like deck: 1 Warden, 2 Hunters, 2 Breachers) with bot sides alternating each match; the sim's default `fixture` deck set is the same | the first fixture deck had two Wardens and stalled | provisional
RULING: TUNE-2 | AI-only keys added to tuning: `ai.<d>.noise`, `ai.<d>.strikeChance`, `ai.push`, `ai.random.actChance`, plus `structure.interval`, `damage.min`, `deck.sorties`, `deck.tacticsMin`, `deck.tacticsMax` | the engine never hard-codes a number | provisional
RULING: STAT-3 | no class damage triangle; classes differ by weapons, range, dodge and flinch | the better-sourced reading of the genre is that types have strengths, not fixed bonuses | provisional
RULING: STRIKE-5 | the whole match holds for the windup: `state.tick` keeps counting `advance` calls but `state.clock` stops; accepting a Strike makes that call the first of `strike.windup` x `tick.hz` calls (20); during a hold only `brace` and `strike` are accepted, everything else is rejected with "match held"; a defender may brace once; Strikes requested in the hold queue with their segments spent at request and are re-validated when they begin | the cut-in pause is part of the genre's rhythm and gives both players thinking time; simplest for PvP | provisional
RULING: LINK-7 | signature pairing upgrades the Operator's skill a tier (effect tiers step up one level, flat amounts x `signature.amountBoost` 1.25) | our own addition; the source's canonical-partner field has no confirmed mechanical effect; owner picked deck-building combos as a polish area | provisional
RULING: ROLE-1 | our own doctrine multipliers, close to but not copied from community-measured values | numbers are ours to tune by sim (rule 30) | provisional
RULING: STRIKE-1 | the segment gauge is stored in thousandths of a segment (`sides.X.strike`) and gains `round(1000 / (segmentSeconds x tick.hz))` per `clock` tick, so fractions from effects stay integer; the gauge does not grow during a hold | plain-JSON integers hash stably | provisional
RULING: STRIKE-6 | card Strike `power` is printed x4 of the v0.1 value (about 24 x the best stat) and scaled by `strike.scale` 0.25, so the migrated set keeps its v0.1 damage | the contract wants a larger printed number | provisional
RULING: STRIKE-8 | a queued Strike that begins with an invalid user or target is wasted and refunds half its segments (`strike.wasteRefund` 0.5); a Strike's target list is fixed when it begins and shape targets that have since died are skipped | a hold must not be skippable by killing the target | provisional
RULING: STRIKE-4 | a structure is hit by a Strike only when it is the user's lock (line, cone and area shapes include structures only when they are the lock or, for `line`, stand on the line and are the lock) | avoids Hunters Striking past live Sorties into a structure | provisional
RULING: LOCK-1 | summons count as targets for Hunter and Warden locks, nearest first, ties to the lower id or slot (Sorties before summons) | EFF-22 makes them lockable | provisional
RULING: LOCK-5 | kiting needs main range >= 2 and the lock a Sortie or summon closer than `kite.ratio` x reach; a kiting Sortie never retreats behind its launch x for its depth | spec: never behind its own launch point | provisional
RULING: LOCK-7 | `mark` is a `markUntil` timer plus a `damageTaken` hex of the stated tier on the target; locks are recomputed each tick so the re-lock is immediate | simplest reading | provisional
RULING: LOCK-3a | Wardens now leave their circle to fight an enemy within `warden.alert` 24 of the post, up to `warden.leash` 30, for at most `warden.forayMax` 8 s, then walk back and rest `warden.forayRest` 3 s | owner playtest: a Warden idled at its Bastion while an enemy stood just outside its reach; the reference game's defender can be baited off its circle too | sim 400 games seed 5000 hard vs normal: 62.3% (before 58-62% across variants, all within noise); AI-4 gate passes. Starters (300 games): League 48.7% -> 38.2%, Carrier kills 27% -> 21%, a guarded Bastion fell in 26% -> 9% of matches; with `warden.alert` 14 the numbers equal the old build, so the shift is Wardens now meeting long-reach Breachers (League's Gimlet, reach 24) that used to shell a Bastion from just outside the circle; League starter retuned in TUNE-8 | provisional
RULING: GUARD-1 | applied inside the damage routine so Strikes, shells, abilities and structure fire all see it; the Carrier counts as guarded by a Warden at its post whose lane Bastion has fallen | the Warden then guards the Carrier (LOCK-3) | provisional
RULING: GUARD-2 | the relocating Warden is `transit` kind `reloc` and arrives at the post of the other lane; the relocation counts as a launch-like arrival for `onRelocate` skills, which fire at departure | SKILL-5 | provisional
RULING: LAUNCH-7 | a launched Sortie is `field` but in `transit` (untargetable, inert) until it arrives; `onLaunch` skills and abilities fire on arrival | spec: arrives after a flight | provisional
RULING: SKILL-3 | `guarding` is kept from v0.1 as a continuous trigger (buffs refreshed while a Warden is at its post); `every` stacks use one unique tag per stack; a hidden reuse of `skill.reuse` applies to onKill, allyDowned, onLockSortie, onLockStructure, onAbility, onStrike and onRelocate; `hullBelow` fires once per launch | v0.1 Wardens used it; the reuse stops per-tick re-fire | provisional
RULING: SKILL-3 | `lockedByMany` fires while at least `min` (default 2) enemy Sorties lock the Sortie; `sharedTarget` while an ally holds the same lock; `oneSidedLock` while its locked Sortie does not lock it back | LOCK-4 definitions | provisional
RULING: CMB-1 | dodge applies to ranged weapon hits and area shots (blast, cone, line, shells, barrage, leap landing, summon shots); melee hits, Strikes and structure fire never roll | spec: ranged attacks and area shots only | provisional
RULING: CMB-3 | crit, dodge and guard draw from `state.rng` in the order dodge, guard, crit and only when the earlier roll did not end the attack; a dodged hit consumes only the dodge roll | stable replay | provisional
RULING: CMB-4 | flinch is accumulated in `flinchAcc` and reset when the victim attacks; a flinched Sortie's `atkCd` grows by the delay | the cap is per attack cycle | provisional
RULING: BUFF-1 | `damageTaken` and `rate` boons store a divisor-style factor (a boon lowers damage taken or the attack interval); hexes on enemies raise them; tiers have no cap and `fixed` buffs use `until` = -1 | spec: a debuff divides | provisional
RULING: BUFF-2 | `strip` removes every boon on the targets and the `transform` fixed tag; `cleanse` removes hexes; a `barrier` blocks new hexes while it holds | spec | provisional
RULING: STATUS-6 | a barrier absorbs before hull and, once broken or expired, stops blocking hexes | spec | provisional
RULING: HEAL-1 | heals never touch structures (a `heal` aimed at `ownBastion` is a no-op); overheal decays nowhere (it is simply extra hull) | spec | provisional
RULING: EFF-22 | summons are plain-JSON entities in `side.summons` (id, owner, unit, lane, x, hp, attack, range, until, cd); a drone follows its owner, a turret stays where it was placed; they attack every `summon.interval` for their printed attack value without rolls; the oldest is replaced above the cap; they die with their owner | no classes or Maps | provisional
RULING: EFF-17 | `leap` flight takes `leap.seconds`; the user is untargetable and inert in flight, the landing blast resolves on arrival | spec | provisional
RULING: EFF-35 | `salvo` fires the cone at once and marks the main weapon `spent` until the Sortie is downed; `modeSwap` sets `mainOverride` until downed | spec | provisional
RULING: EFF-36 | `escalate` keeps its level in `escalation` per launch; the level index is clamped to the last level | spec | provisional
RULING: EFF-38 | a `discount` is stored on the side with a use count; the first matching launch or ability cost consumes one use; costs never go below 0 | spec | provisional
RULING: EFF-40 | `abilityBoost` raises the next ability's effect amounts and durations by the tier factor (`scaleEffects`) and is then consumed | spec | provisional
RULING: FIELD-8 | the field event is rolled once at `createMatch` from the match RNG (probability `fieldEvent.chance`, then lane, then heavy or light 50/50) and announced by a `fieldEvent` event on the first `advance` | stable replay | provisional
RULING: FIELD-7 | structures fire once per `structure.interval` = 1 s for dps x interval (integer hull); structure fire against a Sortie never dodges or guards | keeps hulls integer and hashes stable | provisional
RULING: TIME-1 | the 240 s limit counts `clock`, so matches with Strike holds last longer in `tick` terms; the INV-6 bound is on `clock` | STRIKE-5 | provisional
RULING: TUNE-1 | `carrier.hp` 4000 -> 5000 (the depth pass had 4000, spec v0.1 6000; Bastion stays 3000): with 4000 equal normal AIs ended by Carrier kill in 53.5% of fixture matches, above the 30-50% target; now 35.0%, see `docs/status/M1-engine.md` | rule 30: sim result recorded | provisional
RULING: TUNE-2 | AI-only keys in tuning: `ai.<d>.noise`, `ai.<d>.strikeChance`, `ai.push`, `ai.reserve`, `ai.minTargets`, `ai.depth.forward`, `ai.guardSafe`, `ai.random.actChance`, plus `structure.interval`, `damage.min` | the engine never hard-codes a number | provisional
RULING: AI-2 | the AI launches into the lane under most pressure (ties to lane 0), Wardens first, Breachers and Hunters at the Bastion depth (`forward` only on `hard`, with probability `ai.depth.forward`, for Hunters); it fires point Tactics only when they catch `ai.minTargets` enemies; with all three behaviours turned off `normal` still beats the random bot 76%, with them 95%+ | measured with the sim | provisional
RULING: DOC-7 | v0.2 order: commands (any damage they cause is resolved by a downs pass that does not advance repairs), hold timer, timers and Supply, Surge, locks then actions, structures, simultaneous damage, downs and victory | INV-8 and no zero-hull Sortie in a hold | provisional
RULING: EVT-1 | events added beyond the list: `arrive`, `lock`, `status`, `hold`, `strikeQueued`, `strikeWasted`, `strikeGauge`, `volley`, `shellLanded`, `summonDowned`, `heal`, `fieldEvent`; `hit` carries `weapon`, `guard`, `role`, `aptitude`, `point` and `structureHit` carries the unguarded `raw` amount and `guarded` | the 3D client needs source, target, weapon kind and point | provisional
RULING: INV-1 | a Sortie's hull bound is `maxHp x overheal.max`; `hullAbove` and `hullBelow` compare against `maxHp` | HEAL-1 | provisional
RULING: ARCH-2 | the `tactic` command takes `slot: 'main' | 'sub'`; a `lane` target needs `lane`, a `point` target needs `lane` and `point`; `none` takes neither | TAC-3 | provisional
RULING: AI-2 | a Breacher launches into the lane its scoring prefers (the one the enemy guards least) unless a lane is under heavy pressure (threat 2.5 or more); Wardens and Hunters defend the most pressured lane | AI-2 | provisional (all-Breachers-in-the-contested-lane lost 100% to Hunters)
RULING: TUNE-3 | `role.breacherVsStructure` 2.0 (was 1.6) after the Breacher lane change; tuning only | ROLE-1 | provisional
RULING: TUNE-4 | balance pass: real card stats are far above the fixtures' scale for structures, so `bastion.hp` 3000 -> 6000, `carrier.hp` 5000 -> 8500, `bastion.dps` 45 -> 150, `carrier.dps` 90 -> 300; three new role pairs `role.hunterVsBreacher` 0.35, `role.hunterVsStructure` 0.8, `role.breacherVsHunter` 1.0 and `role.breacherVsStructure` 2.0 -> 2.5 (Hunters dominated Breachers at 68%: Breachers need to survive Hunters, and structure fire needs to punish a camping Hunter); all tuning, ROLE-1 gains three pairs | ROLE-1, FIELD-2, FIELD-3, FIELD-7 | provisional (tables in `docs/status/M1-engine.md`)
RULING: LAUNCH-7 | free placement replaces the three depths (owner direction: "put a unit just slightly back so it times correctly") | `pos` is a continuous lane distance on a 1-unit grid so state stays plain JSON; `depth` stays as a deprecated alias so old logs replay | owner
RULING: LAUNCH-7a | `lat` is stored and echoed but has no rules effect | the 3D client needs a sideways coordinate; lanes stay one-dimensional for the rules until a later version gives it a use | provisional
RULING: LAUNCH-7c | a Hunter is held at its landing point by locking nothing (not by an invisible rule) until an enemy is within `hunter.engage` or `hunter.holdSeconds` pass | gives "catch a unit as it reaches a point" meaning, and a Hunter placed forward is a real commitment | provisional
RULING: AI-4b | the AI-4 gate fell from 95% to about 86% for normal vs random on scaled fixtures and random real decks (96% on the real starters) after free placement | random launches into forward positions that are strong in the first 10 s; the normal AI now lands Breachers just outside Bastion range (`ai.place.breacher` 20) and counters by lane; test gate relaxed to 80%, hard vs normal to above 50% | provisional, unmet target

RULING: TUNE-5 | after free placement (LAUNCH-7): `carrier.hp` 8500 -> 8000, `carrier.dps` 300 -> 220 (the Carrier's return fire decides how often a Carrier is killed before time: 300 left line-card starters at 14% Carrier kills, 150 put random decks at 66%), `role.hunterVsBreacher` 0.35 -> 0.1 (a Breacher locks structures and never fights back, so Hunter decks beat Breacher decks 62-65% until Hunters were nearly harmless to Breachers; Wardens, at 1.8, are the counter); `bastion.hp` stays 6000. Starters and random decks cannot both sit in the 30-50% Carrier-kill band with one hull: the unit-power gap between line-only and mixed-rarity decks is about 2x in Carrier-kill rate | FIELD-3, FIELD-7, ROLE-1 | provisional

RULING: AI-5 | the planner lives in `plan.ts` and replaces the heuristic launcher on normal and hard | the heuristic launcher plateaued at 86-88% against a random bot whose mid-field drops it could not answer, and tuning flight, recovery or Bastion fire did not move it; rollouts answer pressure directly | provisional
RULING: AI-4c | the 95% gate is measured with mirrored decks (the same deck on both sides) because with two independent random decks a perfect AI still loses 5-9% of matches to a stronger deck; `npm run sim -- --decks mirror` | provisional

RULING: STRIKE-10 | the window of a two-phase Strike is the existing `strike.windup` hold (the match clock stays stopped); both inputs early-resolve only for two-phase Strikes so legacy logs replay identically | lets a server wait for both players without a wall clock inside the engine | provisional
RULING: VIEW-1 | the opponent's tactic ids are not hidden (ARCH-5: all information is open except pending inputs) | Tactics are public deck information in this game | provisional
RULING: CONCEDE-1 | concede is not in `legalCommands` | the random bot would otherwise forfeit | provisional

## Sources
`PLAN.md` decisions D4-D8, D23-D25; `docs/setting.md`; `docs/research/arcade-battle-systems.md`, `docs/research/arcade-card-taxonomy.md`; KB `templates/spec-10-rules.md`, `recipe.md` section 11.
RULING: TUNE-6 | opening pacing (first Bastion falls 70-110 s, under 10% of matches lose a Bastion before 45 s, 2-3 fallen): `bastion.hp` 6000 -> 9500, `carrier.hp` 8000 -> 5000, `carrier.dps` 220 -> 240, `role.breacherVsStructure` 2.5 -> 2.3, `ai.plan.unitValue` 0.08 -> 0.06, `ai.normal.planTicks` 50 -> 70 (keeps normal above 95% against the random bot). Higher Carrier hulls dropped line-card starters below 15% Carrier kills; lower ones, or a Breacher multiplier above 2.5 with a big Bastion, gave fixture side A 54-56% because Carrier-kill races amplify a first-mover edge in the normal AI (easy vs easy stays at 50%). Hard vs normal is only about 55% (target 65-75) and `ai.hard.planTicks` stays 150 because 200 made hard prefer attacking over defending the pressured lane (AI-5 test) | FIELD-2, FIELD-3, ROLE-1, AI-5 | provisional
RULING: TUNE-7 | starter fairness after TUNE-6 by card stat bias only (`build-cards.mjs`; a negative bias tilts a Rig toward hull): concord Kestrel -0.12, Gannet -0.10, Tern -0.15, Zephyr -0.16, Mistral -0.12; dominion Rampart, Basalt, Barbican, Flint -0.055 and Redoubt -0.085; league unchanged; no starter list changed | DECK-3 | provisional
RULING: TUNE-8 | League starter after LOCK-3a by card stat bias only, toward firepower: Jackal, Weasel, Gimlet, Mattock 0 -> +0.10, Auger +0.03 -> +0.13; no starter list changed | Wardens on forays now meet League's three Breachers before they reach shelling range, so League needs to win the exchange rather than outlast it; tilting toward hull made it worse (34-40%) | starters, 300 games on each of seeds 1 and 77: league 38.2% / 35.7% before, 48.2% / 45.2% after (concord 49.0 / 49.5, dominion 52.8 / 55.3), Carrier kills 28.3% / 23.0%; +0.12 on all five gave 41.7 / 43.7, so the gain levels off near +0.10 | provisional

RULING: R-D27 | D27 arcade tuning: `match.seconds` 240 -> 180, `strike.segmentSeconds` 20 -> 12 (about 9 Strikes a match in both sides' totals), `role.hunterVsBreacher` 0.2 -> 0.6, `bastion.dps` 150 -> 220 (Bastion guns punish a Breacher that is not escorted), `strike.scale` 0.25 -> 0.325, new `strike.structureMult` 1.55, `carrier.coverMult` 0.2, `gauge.bastion` 30, `gauge.carrier` 40. The Carrier cover is read as a damage multiplier on what can reach it (area Strikes through a Bastion lock), not as a way to target it directly | TIME-1, WIN-2, FIELD-4, STRIKE-6 | provisional
