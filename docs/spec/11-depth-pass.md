# 11 - Depth pass (Bastion Line rules v0.2)

Owner, 2026-12-18 (PLAN D25): "you make the rules way too vanilla ... examine the rule sets and skills and sub-skills and all the different mechanics ... replicate those as close as possible without infringing on the game properties." This document **amends `10-rules.md` and wins over it** wherever they differ; the two are to be merged into one `10-rules.md` v0.2 when this is implemented. It carries the genre's launch-version systems at full depth (PLAN D23) with our own names and our own tunable numbers. Research: `docs/research/arcade-battle-systems.md`, `docs/research/arcade-card-taxonomy.md`. Every number is a `tuning.json` key *(tune)*.

Later sets, not in this pass: a once-per-match team rush gauge, a chain level that rewards consecutive Strikes, partner Strikes, co-op raid bosses.

---

## A. What changes in v0.1
| v0.1 rule | Change |
|---|---|
| STAT-3 class edge x1.25 | **Removed.** Classes differ by kit (weapons, range, dodge, flinch), section D. Damage multipliers now come from doctrine, ROLE-1 |
| STAT-6 buff clamp | **Removed.** Buffs come in tiers and multiply without a cap (BUFF-1) |
| DOC-3 warden guard x0.70 | Now x0.25, only while the Warden is at its post (GUARD-1) |
| STRIKE-1 per-Sortie gauge | **Replaced** by one shared team gauge in segments (STRIKE-1..9 below replace section 9) |
| STRIKE-3 only the two units freeze | The whole match holds during a Strike windup (STRIKE-5) |
| LAUNCH-1 `launch { slot, lane }` | Adds a deploy depth (LAUNCH-7) |
| SUP-1/2 start 15, cap 30, 1 per 4 s | Start `supply.start` 15, cap `supply.max` 25, 1 per `supply.interval` 2.5 s, Surge 1 per `supply.surgeInterval` 2.0 s |
| FIELD-2/3 hull 3000 / 6000 | Bastion `bastion.hp` 3000, Carrier `carrier.hp` 4000, so the gauge splits 30 / 30 / 40 |
| EFF-2 heal on Bastions | Structures never heal. Heals are for Sorties only and may overheal (HEAL-1) |
| FIELD-6 three environments | Four: `orbit`, `ground`, `storm`, `deep` (undersea). Aptitude `S` 1.10, `A` 1.05, `B` 1.00, `C` 0.95 on speed and both attacks |
| CARD-1 one aptitude set of three | Four aptitudes; main and sub weapon entries; optional ability; up to two link tags; a `signature` partner |
| DECK-1 two Tactics | One `main` slot and one `sub` slot Tactic (TAC-3) |
| ABL cooldown per card | Default reuse `ability.reuse` 30 s; `onLaunch` abilities are free and fire once per launch |

## B. Doctrine multipliers and locks (ROLE, LOCK, GUARD)
- **ROLE-1** Damage a Sortie deals is multiplied by its doctrine against the target's: Hunter to Warden `role.hunterVsWarden` 1.8; Warden to Breacher `role.wardenVsBreacher` 1.8; Warden to Hunter `role.wardenVsHunter` 0.75; Breacher to Warden `role.breacherVsWarden` 0.75; Breacher to a structure `role.breacherVsStructure` 1.6; everything else 1.0. Shown by `query.roleEdge`.
- **LOCK-1** A Sortie holds a **lock**. A Hunter locks the nearest targetable enemy Sortie in its lane when it arrives and keeps that lock until the target is downed, leaves the lane, or becomes untargetable; then it locks the nearest again. With no targetable enemy Sortie in its lane it locks the structure in front. While one is in its lane it never attacks a structure.
- **LOCK-2** A Breacher locks the structure in front and ignores Sorties, unless forced by a taunt or a mark (LOCK-6, LOCK-7).
- **LOCK-3** A Warden guards one friendly structure (its lane's Bastion, or the Carrier once that Bastion has fallen) from a **post**: a circle of radius `warden.zone` 14 centred `warden.post` 5 in front of the structure. It locks the nearest enemy Sortie inside the circle, fights it without leaving the circle, and idles otherwise.
- **LOCK-4** Any number of Sorties may lock one target. The engine exposes, per Sortie: `sharedTarget` (an ally locks the same target), `lockedBy` (how many enemies lock it), `oneSided` (its target is a Sortie that does not lock it back). Skills key off these (SKILL-3).
- **LOCK-5** **Holding range.** A Sortie whose main weapon has range 2 or more stops advancing at its range and, when its locked Sortie comes closer than `kite.ratio` 0.6 of that range, backs away at `kite.speed` 0.5 of its speed while still firing, never behind its own launch point. Range-1 Sorties always close. (This is how a long-range unit drags a brawler across the field.)
- **LOCK-6** **Taunt** `{ radius, seconds }`: every enemy Sortie within the radius, Breachers included, locks the taunting Sortie for the duration (`taunt.seconds` default 25).
- **LOCK-7** **Mark** `{ seconds, tier }`: friendly Sorties in the lane (Breachers included) re-lock the marked enemy and deal more damage to it (a `damageTaken` hex of the stated tier on the mark).
- **LOCK-8** **Stealth** `{ seconds }`: untargetable and all locks on it drop; ends when it takes any damage or the time (`stealth.seconds` default 20) runs out. Area effects still hit it.
- **LOCK-9** **Duel** `{ seconds }`: the user and its locked Sortie can lock, damage and be damaged only by each other for the duration.
- **GUARD-1** While a Warden is **at its post** (inside its circle, not relocating, not stunned) the structure it guards takes all damage multiplied by `warden.guard` 0.25, Strikes included. The protection ends the instant the Warden is downed, stunned or starts to relocate. A second Warden adds nothing.
- **GUARD-2** `relocate { slot }` costs `warden.relocateCost` 3. The Warden leaves at once (GUARD-1 ends, every lock on it drops), cannot attack or be targeted while crossing, and arrives after distance divided by its speed, at least `warden.relocateMin` 2 s.

## C. Launching (LAUNCH)
- **LAUNCH-7** `launch { slot, lane, depth }` with `depth` = `carrier` | `bastion` | `forward`: the Sortie arrives at `launch.carrierX` 6, `launch.bastionX` 27 or `launch.forwardX` 42 from its own end after a catapult flight of `launch.carrierDelay` 0.5 s, `launch.bastionDelay` 1.5 s or `launch.forwardDelay` 3.0 s, during which it cannot be targeted. `forward` needs that lane's own Bastion standing. A Warden always goes to its post (depth ignored).
- **LAUNCH-8** Relaunching a repaired Sortie costs its full cost again.
- **LAUNCH-9** Repair time is `repair.seconds` 30, changed by effects (`repairTime`, `repairExtend`), never below `repair.min` 5 or above `repair.maxTotal` 60.

## D. Weapons and the layers under the auto-battle (WPN, CMB, BUFF, STATUS)
- **WPN-1** A Rig prints a **main** and a **sub** weapon: `{ kind: 'melee' | 'ranged' | 'shield', range: 1-4 }`. One range point is `range.unit` 6 field units. A `shield` sub has no attack; it makes the Rig a shield carrier (CMB-2). A Rig may have no sub.
- **WPN-2** A Sortie attacks with the main weapon when the lock is within main range, otherwise with the sub if it is within sub range. `melee` weapons use the `melee` stat, `ranged` the `ranged` stat. Attack interval by weapon kind: `interval.melee` 0.8 s, `interval.ranged` 1.2 s.
- **WPN-3** A melee attacker within `dash.trigger` 12 of its lock closes at `dash.mult` 2.5 times its speed.
- **CMB-1 Dodge** (ranged attacks and area shots only): chance = `speed * dodge.perSpeed` (0.002), plus `dodge.raider` 0.08 for raiders, at most `dodge.max` 0.30. A dodged attack deals nothing and emits `dodge`.
- **CMB-2 Guard:** chance `guard.chance` 0.15 for damage x `guard.mult` 0.70; shield carriers `guard.shieldChance` 0.35 for x `guard.shieldMult` 0.35. Never while stunned or berserk.
- **CMB-3 Crit:** chance `crit.chance` 0.06, x `crit.mult` 1.5, and a crit treats any ROLE-1 multiplier below 1 as 1.
- **CMB-4 Flinch:** a hit delays the victim's next attack by `flinch.ranged` 0.15 s or `flinch.melee` 0.40 s, at most `flinch.cap` 1.0 s of delay per attack cycle. **Poise** ignores flinch.
- **CMB-5** Roll order: dodge, guard, crit. Final damage = attack stat x ROLE-1 x aptitude x buffs x guard x crit x target's `damageTaken`, rounded, minimum 1. Every roll is in the `hit` event.
- **BUFF-1** Buffs and debuffs come in tiers: `tier.small` 1.10, `tier.medium` 1.20, `tier.large` 1.35 (a debuff divides). They multiply with each other without a cap. Stats: `melee`, `ranged`, `speed`, `damageTaken`, `rate` (attack interval), `strikePower`, `structureDamage`.
- **BUFF-2** Each has a kind: `boon` (can be stripped by the enemy), `hex` (a debuff, can be cleansed), `fixed` (cannot be removed; links, transformations and stacks are fixed). Printed durations are 20, 30 or 40 s unless stated.
- **STATUS-1** `stun { seconds }`: no move, attack, ability, Strike or guard (cap and immunity as EFF-5).
- **STATUS-2** `poise { seconds }`: ignores flinch and push.
- **STATUS-3** `weaponBreak { seconds }`: the main weapon is disabled; the Sortie fights with its sub, or not at all without one.
- **STATUS-4** `undying { seconds }`: hull cannot fall below 1.
- **STATUS-5** `berserk`: until downed, attacks `tier.large` up, cannot dodge or guard, and its next repair is `berserk.repairExtra` 10 s longer.
- **STATUS-6** `barrier { amount, seconds }`: absorbs damage and blocks new hexes while it lasts (replaces EFF-3 `shield`).
- **STATUS-7** `slowField { radius, seconds, tier }`: a zone on the lane that slows enemies inside; at most `slowField.cap` 3 per side.
- **HEAL-1** `heal { amount }` may raise a Sortie's hull above its maximum, up to `overheal.max` 1.3 times.

## E. Strikes (replaces section 9)
- **STRIKE-1** Each side has one **Strike gauge** in segments: starts at `strike.start` 0, gains one segment every `strike.segmentSeconds` 20 s, holds at most `strike.maxSegments` 5. Effects may add fractions.
- **STRIKE-2** A Rig's Strike prints `{ name, cost, shape, power, effects? }`. `cost` is in segments: 2 for a single-target Strike, 3 for an area or line, more for premium ones. Shapes: `single` (the lock), `line` (every enemy between the user and `strike.lineLength` 30 ahead, structures included), `areaTarget` (radius around the lock), `areaSelf` (radius around the user), `cone`.
- **STRIKE-3** Command `strike { slot, timing }`. Legal when the Sortie is on the field, not stunned, the side has the segments, and the shape has at least one legal target in reach (`strike.reach.melee` 12 for a melee main weapon, `strike.reach.ranged` 24 otherwise). Wardens may only Strike targets inside their circle.
- **STRIKE-4** A Strike may target a structure only if the user's lock is that structure (Breachers, or Hunters with no Sortie in the lane). GUARD-1 applies, so a guarded structure takes a quarter.
- **STRIKE-5** **The hold.** When a Strike is accepted the match holds for `strike.windup` 2.0 s: no Sortie moves or attacks, no timer or Supply advances, no other command is accepted except the defender's `brace { timing }`. Strikes requested during a hold queue in arrival order. (This is the cut-in, and it is thinking time for both players.)
- **STRIKE-6** Damage to each target = `power * strike.scale` (0.25) x attacker timing (`perfect` 1.30, `good` 1.10, `miss` 1.00) x brace (`perfect` 0.70, `good` 0.90, `miss` or none 1.00) x ROLE-1 x the user's `strikePower` buffs x the target's `damageTaken`. It ignores attack stats and attack buffs, cannot be dodged or guarded and does not crit. Area shapes deal `strike.areaShare` 0.8 to targets other than the lock.
- **STRIKE-7** Then the Strike's `effects` apply. Kinds that exist: `transform` (the user's stats rise by a tier, `fixed`, until it is downed, and its model changes), a self-buff after use, a self-heal, `aptitudePower` (power scales with the user's aptitude rank), `killGrowth` (power grows `tier.small` per enemy this Sortie has downed, at most 5).
- **STRIKE-8** A Strike whose target is downed or becomes untargetable before the hold ends hits the next legal target, or is wasted with half its segments refunded.
- **STRIKE-9** AI timing by difficulty (AI-3) for both sides of the duel.

## F. Abilities (extends section 8) and the effect vocabulary (extends section 12)
- **ABL-4** An ability has `mode`: `manual` (costs 2-6 Supply, reuse 30 s) or `onLaunch` (free, fires on arrival, once per launch). About half of `line` Rigs have none.
- **ABL-5** Targeting: `lock` (needs a locked target in range `range`), `point` (an x in its own lane within `range`), `anywhere` (any lane, any x), `self`.
- New effect types, all usable by abilities, Strikes, skills and Tactics where it makes sense:
  - **EFF-11** `strikeHit { mult }`: an extra weapon hit on the lock at a multiple of the attack stat (may set `alwaysCrit`, or `onlyIfHexed` for a finisher).
  - **EFF-12** `blast { radius, mult }`, **EFF-13** `cone { length, mult }`, **EFF-14** `line { length, mult }` (pierces every enemy in the line), all scaled from the user's attack stat and dodgeable.
  - **EFF-15** `shell { radius, mult, delay }`: lands on a chosen point after a delay, shown to both sides. **EFF-16** `barrage { radius, amount }`: flat damage on any point of any lane.
  - **EFF-17** `leap { radius, mult }`: the user flies to a chosen point in any lane (untargetable in flight, `leap.seconds` 1.0), damages the landing area and stays in that lane.
  - **EFF-18** `taunt`, **EFF-19** `mark`, **EFF-20** `stealth`, **EFF-21** `duel` (LOCK-6..9).
  - **EFF-22** `summon { unit: 'drone' | 'turret', count, hull, attack, range, seconds }`: lockable helpers that follow the user (drones) or stay put (turrets); at most `summon.cap` 3 per Sortie. They have no doctrine multiplier and cannot Strike.
  - **EFF-23** `weaponBreak`, **EFF-24** `strip` (remove every boon from the targets; also ends a transformation), **EFF-25** `cleanse` (remove every hex from allies), **EFF-26** `undying`, **EFF-27** `berserk`, **EFF-28** `barrier`, **EFF-29** `slowField`, **EFF-30** `poise`.
  - **EFF-31** `ram { distance, stun }`: pushes the lock back down the lane and stuns it.
  - **EFF-32** `revenge { mult }`: damage scales up to `mult` as the user's hull falls to 0.
  - **EFF-33** `repairExtend { seconds }`: an enemy downed by this hit repairs that much longer.
  - **EFF-34** `modeSwap { weapon }`: replaces the main weapon until downed (for example to a piercing shot); cannot be undone. **EFF-35** `salvo`: a large cone, after which the main weapon is spent until downed.
  - **EFF-36** `escalate { levels: [effects, effects, effects] }`: each use this launch fires the next level; the last level repeats.
  - **EFF-37** `strikeGauge { amount }` (segments, may be fractional), **EFF-38** `discount { what: 'ability' | 'launch', amount, uses }`, **EFF-39** `structureShield { mult, seconds }` (a side's structures take less for a short time).
- `damage`, `heal`, `buff`, `stun`, `supply`, `push`, `repairTime` stay as in v0.1. Buffs take `tier` and `kind` (BUFF-1, BUFF-2).

## G. Operator skills (extends section 10)
- **SKILL-3** Triggers now: `onLaunch`; `every { seconds, maxStacks }` (a stacking `fixed` buff while deployed); `onKill`; `allyDowned`; `onLockSortie`; `onLockStructure`; `sharedTarget` (while true); `oneSidedLock` (while true); `lockedByMany { min }` (while true); `hullBelow { value }`; `hullAbove { value }` (while true); `onAbility` (when its Rig's ability is used); `onStrike`; `onRelocate`; `surge`; `bastionLost`.
- **SKILL-4** Skills have a hidden reuse of `skill.reuse` 10 s unless continuous. Effects are any EFF type; common ones are tiered stat boons for 20-40 s, field-wide enemy hexes (top rarities only), `abilityBoost { tier }` (its Rig's ability hits harder or lasts longer), a first-use `discount`, `repairTime`, and `strikeGauge`.
- **SKILL-5** `onRelocate` effects apply to the structure the Warden is leaving (for example a short `structureShield`), which softens GUARD-2.

## H. Links and signatures (replaces LINK-1, LINK-2)
- **LINK-3** Every Rig and Operator card carries up to two **link tags**. The first is its **banner** (the unit, company or clan it flies under, within its faction); the second is a **trait** (for example `prototype`, `veteran`, `rivals`, `marksmen`, `salvagers`, a named trio).
- **LINK-4** A tag is **active** for a deck when at least its threshold of cards in the deck carry it (`2`, `3` or `4`, stated per tag in `src/data/links.json` with its effect). An active tag gives its effect only to the cards that carry it: one stat a tier up (`fixed`), or hull, or Strike power, or for trios two stats.
- **LINK-5** **Count links** look at the deck's make-up instead of a tag: for example two or more Wardens strengthen Bastion guns, three or more Breachers shorten repair by 5 s, two or more raiders give raiders `melee` a tier up.
- **LINK-6** A link may unlock an exclusive Tactic that can only be slotted while the link is active.
- **LINK-7** **Signature (our own rule).** Each named Operator has one signature Rig chassis and each named chassis may have one signature Operator. Paired in the same Sortie, the Operator's skill works one tier higher and the pair gets a signature Strike name and cut-in line. This is where deck-building pays off (PLAN D24).
- **LINK-8** Links are evaluated at `createMatch` and listed by `query.sortieStats`.

## I. Tactics (extends section 11)
- **TAC-3** A deck holds one `main` Tactic and one `sub` Tactic (either may be empty). Each is free and usable once per match. Tactics unlock at Commander level 5 (PROG-2); before that a deck has none.
- **TAC-4** Main Tactics are match-shaping: all repairing Sorties return 25 s sooner; strip every enemy boon and gain a Strike segment; heal the team with overheal and gain a segment; cheaper launches for Sorties with `S` aptitude here; faster Supply for a time; double Strike gauge gain for 60 s; link-gated bursts of Supply and segments. Sub Tactics are moments: a large team boon for 15 s; +5 Supply; halve enemy attacks for 15 s; a 12 s `structureShield` x0.3; cleanse plus half a segment; recall the lowest-hull Sortie with no repair wait and +2 Supply.

## J. Field events and structures
- **FIELD-8** With probability `fieldEvent.chance` 0.10 a match begins with a field event, announced before the first launch: one lane's two Bastions (one per side, the same lane) start at `fieldEvent.heavy` 50% or `fieldEvent.light` 67% hull.
- **FIELD-9** Bastion guns and Carrier guns are as FIELD-7; a count link or Tactic can raise them.

## K. Card stat scale (replaces the budgets in `20-card-data.md`)
- **CARD-5** Rarity is the main driver of power and cost is not tied to it: a `line` card may cost 4-5 and an `elite` may cost 2. Average stat totals relative to `line`: Rigs veteran 1.25, elite 1.70, ace 2.10, legend 2.30; Operators veteran 1.10, elite 1.50, ace 1.95, legend 1.90. Within a rarity, total rises with cost.
- **CARD-6** Operators carry all four stats at a size comparable to Rigs (a Sortie is roughly half machine, half pilot), and the same skill is reprinted across rarities with its tier stepped up.
- **CARD-7** Low rarities keep jobs: cost-1 Operators, cheap healers and summoners, heal-boost and summon-discount skills, strong link tags.
- **CARD-8** Effect sizes on cards are printed as tiers (small, medium, large) and durations, never raw percentages; `query.cardText` can show the numbers behind a tier on inspect.

## L. Progression (PROG; client and server, not the engine)
- **PROG-1** Commander level from match XP (`xp.win` 20, `xp.draw` 15, `xp.loss` 10). **PROG-2** unlocks: Tactics at 5, Carrier skins at 5, 10, 15, 20.
- **PROG-3** Card mastery: each Rig chassis and each Operator character gains XP when fielded; levels unlock voice lines and titles.
- **PROG-4** Ranked ladder: six tiers of five steps plus a top tier; no loss penalty in the two lowest tiers; a streak bonus from three wins; the lowest tier plays AI only.
- **PROG-5** Missions: seven weekly, plus beginner missions that teach doctrine, guarding, Strikes and links.

## M. New invariants
- **INV-7** A structure guarded under GUARD-1 never takes more than `warden.guard` of any single hit.
- **INV-8** During a Strike hold, nothing changes except brace input and the hold timer.
- **INV-9** A side never has more than `strike.maxSegments` segments or `supply.max` Supply (effects clamp).

## Rulings
RULING: STAT-3 | no class damage triangle; classes differ by weapons, range, dodge and flinch | the better-sourced reading of the genre is that types have strengths, not fixed bonuses | provisional
RULING: STRIKE-5 | the whole match holds for the windup | the cut-in pause is part of the genre's rhythm and gives both players thinking time; also simplest for PvP | provisional
RULING: LINK-7 | signature pairing upgrades the Operator's skill a tier | our own addition; the source's canonical-partner field has no confirmed mechanical effect; owner picked deck-building combos as a polish area | provisional
RULING: ROLE-1, GUARD-1, STRIKE-6 | our own multipliers, close to but not copied from community-measured values | numbers are ours to tune by sim (rule 30) | provisional

## Sources
`docs/research/arcade-battle-systems.md`, `docs/research/arcade-card-taxonomy.md`; PLAN D23-D25.
