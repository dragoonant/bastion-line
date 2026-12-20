# Bastion Line vs the arcade game: field scale, missing features, differences

Research date 2026-12-19. Read-only pass: no repo file was changed. I could not watch video, so this report relies on the official site, Japanese wikis and blogs, and the repo's existing research (`docs/research/arcade-battle-systems.md`, keys O1-O10, W1-W10, B1-B9). Each claim is tagged.
- **C** = confirmed: a source states it, URL given.
- **U** = unconfirmed: a search snippet whose page was blocked, a single blog, or my own inference.

Mechanics are described in our own words. Card, character and UI names from the source are not reproduced.

**The main gap.** Public text sources say almost nothing about the arcade field's exact geometry. They give no lane length in metres or seconds and no unit-to-field size ratio. The scale proposal in section 1 therefore works from what is confirmed about the view, the camera, deployment and orientation, and from our own measured numbers. The owner's eye from the videos fills the gap.

---

## 0. Our field as built (measured from the repo)

| Item | Value | Where |
|---|---|---|
| Rules lane length | 100 field units | `field.length` |
| Bastion position | 22 from own end. **The scene draws it at 17.5**, so the scene and the rules disagree by 4.5 units (about 5.4 world units). | `field.bastionX` vs `BASTION_X` in `src/scene/util.ts` |
| World length | 100 x `WORLD_PER_UNIT` 1.2 = **120 world units** | `util.ts` |
| Lane width | `LANE_W` 40 world units (33 field units) per lane, `DIVIDER_W` 4, lane centres at z = +-22, total width 84. Each lane is 3:1 long to wide. | `util.ts` |
| Usable width | `LANE_HALF_W` 20, `LAT_REACH` 14.5. `lat` has no rules effect, and units may overlap (DOC-8). | `util.ts`, LAUNCH-7 |
| Unit size | About 9.2 world units tall (`UNIT_SCALE` 3.3). One machine is **7.7% of lane length**: the lane is only about 13 machine-heights long and 4.3 wide. | `util.ts` comment |
| Unit on screen | Tuned to be at least 6% of screen height in the overview | `util.ts` comment |
| Weapon range | `range.unit` 6, so range 1-4 = 6-24 field units = 0.8-3.1 machine-heights. A range-1 melee fight happens inside one body length. | tuning |
| Structure reach | Bastion `bastion.range` 14 (1.8 machine-heights), Carrier `carrier.range` 18 (2.3) | tuning |
| Move speed | Rig plus Operator speed averages 53 + 45 = 98, x `move.scale` 0.05 = **about 4.9 field units/s**, so a whole lane takes about 20 s. Own Bastion zone (27) to the edge of enemy Bastion range (64) is 37 units, about **7.5 s**. | cards, STAT-5 |
| Launch flight | 0.3 + 0.06 x pos s: about 1.9 s at pos 27, 3.9 s at pos 60 | LAUNCH-7 |
| Camera | One fixed broadcast overview: raised, behind side A's half, looking across, so the lanes run left to right. Plus lane, follow, unit, horizon and cut-in presets. **No player zoom, no pan, no minimap** (nothing in `src/` matches a search for wheel, pinch, zoom or minimap). | `src/scene/camera.ts` |

**Why it reads small.** The field is only 13 bodies long. Weapon ranges are 1-3 bodies, structure guns about 2. The camera is framed to keep units large (6% or more of the screen) while fitting both Carriers. Every fight therefore looks like it sits on top of a structure, and nothing ever looks far away.

## 1. Field scale

### 1a. What the arcade field is like

| Topic | Finding | Tag |
|---|---|---|
| Lanes | Two lanes, left and right, split at the map's centre line. Units cannot cross the centre; long-range units used to drag fights across it, and season 3 stopped that. **The area in front of each battleship has no lane split.** | C: https://gundamab.swiki.jp/index.php?用語集 (lane and kiting entries) |
| Orientation | Own side at the bottom, enemy at the top. Guides talk about deploying below-left of your base, holding a unit in the upper-right corner, and placing long-range units above or below the line level with the base. Lanes run up the screen, not across it. | C (blog): https://xrostact.com/146/ |
| Structures | 3 per side: 2 bases side by side, with the battleship behind them as the rearmost. | C: https://dengekionline.com/articles/133959/ |
| Base position | A sequel location-test blog says the original places bases at about **1/3 of the way between the battleships**. Ours are at 22%. | U (one blog): https://ms06r2x.hatenadiary.com/entry/2026/09/14/060000 |
| Deployment | Touch a unit icon and drag toward the screen centre. The legal drop area appears on the map; release inside it and the unit descends to that point and advances. Destroying the enemy bases in front widens your drop area. | U (search snippet quoting a fan wiki; page returned 403): https://w.atwiki.jp/aniwotawiki/pages/50772.html |
| Lock line on deploy | When a unit is deployed, a line links it to the enemy it has locked. Players pick the lock by where they drop. | C (blog): https://omochas.com/【アーセナルベース】戦闘指南① |
| Camera | **Players control the camera on the battlefield: slide to move, pinch to zoom in or out.** | C (official): https://www.gundam-ab.com/guide/popup/how_to_play_2_5.php |
| Overview and auto-cuts | The main view is basically a whole-field view that the game switches on its own (base hits, battleship attacks, specials). One player calls the camera work "constantly changing". | C (blogs): ms06r2x 2026-09-14 post above; https://note.com/shonin_k/n/n7c4a5e48c3fc |
| Minimap | A minimap is one of the six labelled parts of the play screen. The official tip is to use it to read the shifting battle. | C: https://www.gundam-ab.com/guide/how_to_play.php , https://www.gundam-ab.com/guide/popup/how_to_play_2_4.php |
| Units on field | Up to 5 per side (5 MS + 5 pilots make 5 units), so up to 10 in total. | C: swiki 初心者用ガイド |
| Travel time, lane length in seconds | **Not found.** Guides mention a "one-dash" that reaches the base quickly and a kite that can pull a melee unit back to near the battleship. | U |
| Unit size vs field and screen | **Not found in text.** The owner's observation that the field "seems so much bigger" is the best evidence. Player zoom implies the default view shows units small. | U |

### 1b. Proposal for Bastion Line

There are two separate levers. Pull the first one first: it costs no balance work.

**Lever 1: presentation scale (scene only, no rules change, no sim needed)**

| Key (file) | Now | Proposed | Effect |
|---|---|---|---|
| `WORLD_PER_UNIT` (`src/scene/util.ts`) | 1.2 | **2.0** | World length 120 becomes 200 |
| `UNIT_SCALE` (`util.ts`) | 3.3 | **2.6** | Unit about 7.3 world units tall: 3.6% of lane length (27 body-heights instead of 13) |
| `LANE_W` (`util.ts`) | 40 | **60** | Lane is 8.2 body-heights wide, room for 5 abreast. Lane ratio 3.3:1, about what we have now. |
| `DIVIDER_W` (`util.ts`) | 4 | 6 | Keeps the proportion |
| `LAT_REACH` (`util.ts`) | `LANE_HALF_W` - 5.5 | `LANE_HALF_W` x 0.8 | Scales with width |
| `BASTION_SCALE` (`util.ts`) | 1.3 | 1.7 | Structures stay large next to smaller units |
| `CARRIER_XS`, `CARRIER_YS`, `CARRIER_ZS` (`util.ts`) | 1.45 / 1.45 / 2.45 | x 1.4 | Carrier still spans both lanes (`CARRIER_ZS` scales with `LANE_W`) |
| `BASTION_X` (`util.ts`) | 17.5 | Read `field.bastionX` from tuning | Fixes the 4.5-unit disagreement between scene and rules |
| Unit spread (client) | `lat` from the player, else 0 | Give each Sortie a default lane offset by slot (for example -0.6, -0.3, 0, 0.3, 0.6) and avoid stacking in the client | Units no longer pile into one blob. Rules unchanged (DOC-8). |
| Fixed hand-tuned offsets (`camera.ts`) | Authored at the old scale | Scale by the same factors | Lane and follow camera offsets (-40/50/74, -44/38/70) and the key-point boxes |

`fitOverview` fits the key points automatically, so the overview pulls back on its own. Units then fill about 3-4% of screen height, which matches the arcade's "whole field small, zoom when you care" model.

**Camera changes (the largest part of the "bigger" feel)**
1. **Commander view as the default.** The camera sits behind and above your own Carrier and looks down-lane. Enemy Carrier at the top, lanes left and right, pitch about 55° down, fov about 40. Side B gets the mirror view in PvP. With depth perspective the far half recedes and the field reads large. Keep the current broadcast view as a selectable "broadcast" preset (it suits replays and spectating).
2. **Player zoom and pan.** Mouse wheel or pinch zooms between about 0.4x and 1.0x of the fitted distance; drag or WASD pans, clamped to the field; double-click a lane to frame it; a key snaps back to the overview.
3. **Auto-cuts.** Push in for 2-3 s on a Bastion falling, a Carrier exposed or a Strike. Suppress this while the player is zooming or panning.
4. **Tactical plot (minimap).** HUD bottom-right showing both lanes, all six structures with hull, a dot per Sortie coloured by doctrine, inbound landing markers and the drop range while dragging.

**Lever 2: rules scale (engine distances; needs sim)**

Scaling every distance and every speed by the same k changes nothing in play; it only renames units. Do it only to change a ratio. The two worth tuning:
- **(a) Travel time vs weapon range:** more time to see a landing and answer it.
- **(b) Bastion position:** the arcade's possible 1/3 placement.

Recommended first step: k = 1.3 on distances, speed x 1.15. Lane crossing takes about 13% longer, ranges are the same fraction of the lane, flight times stay the same.

| Key (`src/data/tuning.json`) | Now | k = 1.3 |
|---|---|---|
| `field.length` | 100 | 130 |
| `field.bastionX` | 22 | 29 (try 33-43 to test the 1/3 placement, as a separate sim run) |
| `bastion.range` / `carrier.range` | 14 / 18 | 18 / 23 |
| `range.unit` | 6 | 8 |
| `launch.carrierX` / `launch.bastionX` / `launch.forwardX` | 6 / 27 / 42 | 8 / 35 / 55 |
| `launch.minPos` / `launch.structureGap` | 2 / 4 | 3 / 5 |
| `launch.flightPerUnit` | 0.06 | 0.046 (same flight seconds) |
| `move.scale` | 0.05 | 0.0575 (x 1.15; pure scale would be 0.065) |
| `dash.trigger` | 12 | 16 |
| `hunter.engage` | 30 | 39 |
| `warden.post` / `warden.zone` | 5 / 14 | 6.5 / 18 |
| `strike.reach.melee` / `strike.reach.ranged` | 12 / 24 | 16 / 31 |
| `strike.lineLength` / `strike.coneLength` / `strike.radius` | 30 / 18 / 12 | 39 / 23 / 16 |
| `salvo.length` | 30 | 39 |
| `ai.place.hunter` / `ai.place.breacher` | 12 / 20 | 16 / 26 |
| `ai.easy.noise` / `ai.normal.noise` / `ai.hard.noise` | 12 / 4 / 1 | 16 / 5 / 1.3 |
| Card data distances | (various) | x 1.3 through the card build script: ability `range` and `radius`, summon `range`, `push` and `ram` distance, `leap` radius, `slowField` radius, `taunt` radius, `shell` radius, `blast` radius, `cone` and `line` lengths |

Hard-coded 100s that must read `field.length` first:
- `posToX` / `xToPos` / `wx(50)` in `util.ts`
- ARCH-3 target sampling at 0, 10 ... 100
- INV-1 bounds of 0..100
- LAUNCH-7 pos 0..100
- the depth aliases 6 / 27 / 42
- `mirror.ts` / `onlineDriver.ts` default to 100 (fine as a fallback)

A cleaner build is one `field.scale` key and a `dist(s, key)` helper, so every distance key is scaled in one place.

**Keeping the match at about 4 minutes.** Travel is a minority of match time, so +13% travel should add only a few seconds before the first Bastion falls (estimate, unmeasured). STATUS already shows starter matches at 228 s, over the 170-225 band. Pair the change with `bastion.hp` 9500 -> 9000 and rerun:
- `npm run sim -- --games 200`
- `npm run balance`

Target bands from TUNE-6: first Bastion falls at 70-110 s, under 10% of Bastions lost before 45 s, Carrier kills 30-50%. Moving `field.bastionX` toward 1/3 shortens the Breacher walk to the enemy Bastion and widens the space behind it. Expect earlier Bastion falls; offset them with `bastion.hp` or `role.breacherVsStructure`.

---

## 2. Missing features (ranked by how much they would add)

| # | Arcade feature | How it works there | What we have | Suggested Bastion Line version |
|---|---|---|---|---|
| 1 | Player-controlled camera plus minimap | Slide to pan, pinch to zoom; minimap is a core HUD part (C, official, links above) | Fixed overview, no zoom, no minimap | **Commander view, free zoom and pan, Tactical plot** (section 1b). Largest gain for the "small field" complaint. |
| 2 | Bottom-to-top orientation | Own side at the bottom, enemy at the top, lanes left and right (C, blog) | Side-on, left to right | Commander view as the default for both sides, mirrored for B |
| 3 | Lock line and type colours | A line shows each deployed unit's lock (C, omochas). Units are colour-coded by pilot type (U: the sequel blog says the sequel dropped it and players miss it). | `query.locks` exists but no lock lines are drawn (none found in `src/scene`) | **Lock tethers:** a thin line from each Sortie to its lock, shown on hover, during a drag and for 2 s after landing. Doctrine colour ring under every Sortie (Hunter, Breacher, Warden). |
| 4 | Fog of war | Enemy units are unknown until one of yours has seen them (U: a search summary of a fan or press page; not verified) | All open (ARCH-5) | Optional **Sensor contact** rule: an enemy Sortie is hidden in `view` until it is within X of one of your Sorties or structures. A big mind-game layer, but it changes ARCH-5 and the AI. Decide after the owner confirms it from video. |
| 5 | Shared area in front of the battleship | No lane split there; units that drop there go back to a lane by the side they leave from (C, swiki glossary) | Lanes strictly separate up to the Carrier | **Apron:** the zone between a Carrier and its two Bastion lines is one space. Wardens there can guard either lane's breach; Breachers that reach it can choose the Carrier from either side. |
| 6 | Structure HP shares | Bases about 30% of the force gauge each, ship the rest, about 40% (C 30%: note.com tanoc). Rough HP about 700 per base, about 1000 for the ship (U, search snippet). The ship is reportedly tougher while both bases stand (U, pixiv snippet). | Bastions 39.6% each, Carrier 20.8% (9500 / 9500 / 5000). Carrier fully immune while both Bastions stand. | Consider about 30/30/40 (see section 3). Keep the immunity or switch to "x0.2 while both stand" after a sim. |
| 7 | Once-per-match team rush (later season) | Fills from time and skills; about 30 s of +15 cost, cap 35, faster regen, x1.2 team, flinch immunity, one super special (C, O6, B3) | Listed as a later set in the spec | **Rally:** gauge on the HUD; when fired, +12 Supply, cap 35 and a team tier-small buff for 25 s, once per match |
| 8 | Chain level for consecutive specials (later season) | Each special raises a level (max 3); each rise gives +3 cost, +0.2 SP and a buff; spend levels on a big special (C, O7, B5) | Later set | **Cadence:** each Strike +1 level (max 3), +2 Supply each rise; spend 3 for a **Crescendo Strike** |
| 9 | Partner special | Upgraded special when every named partner unit is on the field (C, official point.php) | Signature pairing changes only the skill tier and the Strike name | **Joint Strike:** two signature-linked Sorties on the field share a cut-in for a bigger Strike |
| 10 | Navigator voices and callouts | Three navigator characters with full voice (C, official how_to_play) | 36 placeholder voice lines | **Deck Officer:** an announcer on the Carrier bridge who calls launches, landings, Bastion damage at 50% and 25%, Surge and time left. Choice of 3 officers. Good use of the ElevenLabs pass. |
| 11 | Missions and beginner missions | Weekly 7, beginner, training, event (C, O5, W10) | PROG-5 in the spec; no mission code found in `src/client` | **Orders board:** 7 weekly orders plus beginner orders that teach doctrine, guarding, Strike timing and links |
| 12 | Results and rankings | National and area rankings, including a ranking for bases and ships destroyed (C: https://www.gundam-ab.com/ranking/bsd_area.php?ev=7&area=8) | Result screen and ladder | After-action report (damage dealt to structures, kills, Strikes landed or braced, Supply spent), plus local leaderboards for Bastions broken and Carriers sunk |
| 13 | Ship and captain choice | From year 2, unlocked by levels and missions; effect probably cosmetic (C exists, cosmetic U; WP, W10) | PROG-2 Carrier skins | **Carrier pick** at deck build: a cosmetic hull and captain voice at levels 5, 10, 15 and 20 |
| 14 | Card scan ritual | Ten physical cards scanned before every match; a timed deck pick (U: about 144 s, fan wiki summary) | Deck picked in menus | **Boarding:** at match load the 5 Sortie cards slide into Carrier bays one by one with a voice line; the opponent's cards flip in afterwards |
| 15 | Co-op raid and challenge mode | Two players versus a giant boss with a timed joint task; CPU challenge areas with 1-5 stars (C, O4, W10) | Ladder vs AI only | **Siege:** co-op versus a fortress boss. **Campaign sorties:** 1-3 star scenario maps. |
| 16 | Pre-match field event | Present | Present (FIELD-8) | Already matched |
| 17 | Commander customisation | A commander avatar (C, official) | None found | Commander portrait and title on the result and lobby screens |

---

## 3. Differences list

Arcade values are tagged C or U; sources are in section 1a or the existing research doc.

| Topic | Arcade | Ours (tuning key) | Effect on play | Suggested tune |
|---|---|---|---|---|
| Match length | 180 s (C: tanoc note, swiki) | 240 s `match.seconds` | Ours is 33% longer: more launches and repairs per match. Owner chose 4 min (D5). | Keep 240. Most sources report the arcade at 180, so expect a slower feel. |
| Specials per match | 1 segment per 20 s, about 9 per match, shared team gauge (C) | `strike.segmentSeconds` 20, cap 5, about 12 per match | More Strikes per match | Fine. Consider `strike.segmentSeconds` 24 for arcade density per minute. |
| Special damage vs a unit | Power x 0.06 x timing x brace; one example does 198 at x1 (C: omochas; umagatu 2026-08). Strong card HP about 540, so about 37% of a unit. | Average `power` 1397 x `strike.scale` 0.25 = about 349 vs average Sortie hull about 1230: **28%** | Our Strikes are a bit weaker against units | `strike.scale` 0.25 -> 0.3 |
| Special damage vs a structure | A cost-2 special takes about 10% and cost 3 about 12% of the force gauge; 2-3% through a defender (U, snippet) | A Breacher Strike is about 349 x 2.3 = 800: 8.5% of a Bastion, 3.3% of our gauge | Strikes barely matter against structures for us | Raise structure Strike damage, for example a `strike.structureMult` 2.0 (new key), or lower `bastion.hp` (next row) |
| Structure hull vs unit hull | Base about 700 vs unit about 540 (U), and structures take about 0.045/0.06 = 0.75 of a hit: a base is roughly 1.7 units of hull | `bastion.hp` 9500 vs about 1230: **7.7 units** (3.4 after Breacher x2.3) | Ours: Bastions stand far longer against an unopposed Breacher. Theirs: a free suppressor breaks a base fast, so defenders are essential. | Do not copy (ours must last 240 s). If more swing is wanted: `bastion.hp` 9500 -> 8000 with `warden.guard` 0.25 -> 0.2 |
| Gauge shares | Bases 30% each (C), ship about 40% (U) | Bastion 39.6% each, Carrier 20.8% | A sunk Carrier counts little at time-up for us; Bastions decide gauge wins | Move toward 30/30/40, for example `bastion.hp` 7500 and `carrier.hp` 10000. Sim Carrier-kill rate; it will drop. |
| Carrier while both Bastions stand | Ship damageable, reportedly with more defence (U) | Untargetable (FIELD-4) | Ours locks out ship pressure early | Optional: `carrier.coverMult` 0.2 instead of immunity, sim-checked |
| Bastion position | About 1/3 of the way between ships (U) | `field.bastionX` 22 (scene draws 17.5) | Ours leaves a short space behind the Bastion and a long open midfield | Fix the scene mismatch; sim at 28-33 |
| Starting cost, cap | 15 / 25 (C) | `supply.start` 15, `supply.max` 25 | Same | Keep |
| Cost regen | +1 per 2.4-2.5 s, about 2 s in Climax Boost (C) | `supply.interval` 2.5, `supply.surgeInterval` 2 | Same | Keep |
| Early-deploy bonus | +2 if you deploy at counts 180-175 (C, official) | `hotLaunch.window` 5, `hotLaunch.bonus` 2 | Same | Keep |
| Climax Boost triggers | 60 s left, a ship at 50% or less, or both bases of a side down (C, official) | `surge.timeLeft` 60, `surge.carrierPct` 50, both Bastions | Same, but 60 s is 25% of our match vs 33% of theirs | `surge.timeLeft` 80 for the same share |
| Unit cost | MS + PL; one top-rarity example is 4 + 4 = 8; range about 3-12 (C / U) | Rig 2-5 + Operator 1-3 = 3-8 | We field about 3 units from a full 25; similar | Keep. A cost-10+ ceiling for legend pairs would make 2-unit openings real (the arcade advice is to field 2 units at the start). |
| Deck | 5 MS + 5 PL + 1 main and 1 sub tactics (C) | Same (DECK-1) | Same | — |
| Repair | 30 s flat (C) | `repair.seconds` 30 | Same | Keep |
| Type chart | A->D 2.0, D->S 2.0, D->A 0.7, S->D 0.7, S->structure 1.3-1.7; others 1.0 (C) | `role.hunterVsWarden` 1.8, `role.wardenVsBreacher` 1.8, 0.75 / 0.75, `role.breacherVsStructure` 2.3, **`role.hunterVsBreacher` 0.2**, `role.hunterVsStructure` 0.8 | Ours makes Hunters nearly harmless to Breachers. In the arcade an annihilator still kills a suppressor at x1.0; the suppressor just ignores it. | Big design difference. Try `role.hunterVsBreacher` 0.6 with `bastion.dps` up, then sim. |
| Defender aura | x0.2, ends on moving, no stacking (C; one source says 0.25) | `warden.guard` 0.25 | Slightly weaker guard | 0.2 if Bastion hull is lowered |
| Defender relocation | Cost 3, time scales with mobility (C) | `warden.relocateCost` 3, `warden.relocateMin` 2 | Same | — |
| Crit | Chance unknown, x1.5 (x2 at launch), ignores type disadvantage (C) | `crit.chance` 0.06, `crit.mult` 1.5 | Same | — |
| Guard | x0.7; shields x0.3 at a higher chance (C) | 0.15 x 0.7; shields 0.35 x 0.35 | Near | — |
| Terrain aptitude | S +10%, A +5%, B 0, C -5% (C, swiki stage page) | `aptitude.*` 1.10 / 1.05 / 1.00 / 0.95 | Same | — |
| Special timing duel | Boost 1.3 / 1.1 / 1.0; guard 0.7 / 0.9 / 1.0 (C) | `strike.timing.*`, `strike.brace.*` | Same | — |
| Lanes | No crossing at the centre; a shared area in front of the ship (C) | No crossing; no shared apron | Less end-game manoeuvre for us | Apron (section 2, #5) |
| Unit spacing | Units spread on the map (U, from the touch-position guides) | `lat` has no effect; overlap allowed | Units clump | Client spread (section 1b) |
| Information | Enemy units hidden until spotted (U) | All open (ARCH-5) | No scouting game | Sensor contact (optional) |
| Camera | Player pan and zoom plus auto-cuts (C) | Fixed with cut-ins | Feels small and passive | Section 1b |
| Weapon range in field terms | 1-4 (artillery up to 5); distance per point unknown (C / U) | `range.unit` 6 = 6% of the lane per point | Fights look crowded at our unit size | Lever 1 shrinks units relative to range; leave `range.unit` |
| Rewards | One card per play, buy up to 4 more (C) | A card every match; winners pick 1 of 3 (D6) | Ours is more generous | — |

## Gaps I could not fill
- Lane length in seconds of travel, the unit-to-field size ratio, the default camera pitch, and absolute base and ship HP. No public text gives them.
- Whether all units freeze during the special cinematic.
- The exact range-to-distance conversion.

The best source for all of these is the owner timing a few arcade videos. For example: seconds for a suppression unit to walk from its drop point to the enemy base, how many unit-heights long a lane looks, and what share of the screen height one unit takes.
