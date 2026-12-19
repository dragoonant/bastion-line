# Arcade reference: battle systems of the two-lane mecha card arcade game (2022-)

Research date 2026-12-18. Mechanics only, summarised in our own words. Each fact is tagged CONFIRMED (a source states it) or UNCONFIRMED (inferred, single weak source, or not found), followed by source keys. Player-wiki and blog numbers are community measurements, not official.

## Sources

- O1 https://www.gundam-ab.com/guide/card.php
- O2 https://www.gundam-ab.com/guide/point.php
- O3 https://www.gundam-ab.com/guide/advantage.php
- O4 https://www.gundam-ab.com/guide/game_mode.php
- O5 https://www.gundam-ab.com/guide/rank_match.php
- O6 https://www.gundam-ab.com/news/414.php (SQUAD RUSH)
- O7 https://www.gundam-ab.com/news/567.php (ECHOES BEAT)
- O8 https://www.gundam-ab.com/guide/tactics_card.php and its popups
- O9 https://www.gundam-ab.com/news/177.php , https://www.gundam-ab.com/news/237.php
- O10 https://www.gundam-ab.com/guide/about.php
- WP https://ja.wikipedia.org/wiki/機動戦士ガンダム_アーセナルベース
- W1 https://gundamab.swiki.jp/index.php?用語集 (glossary)
- W2 https://gundamab.swiki.jp/index.php?MSアビリティ
- W3 https://gundamab.swiki.jp/index.php?カードデータ説明
- W4 https://gundamab.swiki.jp/index.php?PLスキル
- W5 https://gundamab.swiki.jp/index.php?リンクアビリティ
- W6 https://gundamab.swiki.jp/index.php?作戦カード
- W7 https://gundamab.swiki.jp/index.php?ステージ
- W8 https://gundamab.swiki.jp/index.php?初心者用ガイド
- W9 https://gundamab.swiki.jp/index.php?バージョン履歴
- W10 https://gundamab.swiki.jp/index.php?指揮官レベル , ?ミッション , ?チャレンジモード , ?ランクマッチ , ?VEレイドバトル
- B1 https://omochas.com/【アーセナルベース】ダメージ計算で戦闘を有利に (damage formula)
- B2 https://note.com/tanoc_game/n/ne041ca14ab3b and https://note.com/tanoc_game/n/n6a28cdaa26cf
- B3 https://umagatu.blogspot.com/2025/01/squad-rush.html
- B4 https://umagatu.blogspot.com/2026/08/blog-post.html (sequel beta, compares with the original)
- B5 https://dengekionline.com/article/202603/68923
- B6 https://xrostact.com/146/ , https://note.com/shonin_k/n/n7c4a5e48c3fc , https://note.com/tereparu/n/na94da47ef486
- B7 https://detail.chiebukuro.yahoo.co.jp/qa/question_detail/q10311017390
- B8 https://www.4gamer.net/games/550/G055044/20230224116/
- B9 https://alince9605.hatenablog.com/entry/2025/04/16/005402

## 1. Unit behaviour by pilot type

- Annihilation: locks the nearest enemy unit at deploy and keeps that lock until the target dies; with no enemy unit in its lane it attacks the base/ship; while any enemy unit is in its lane it ignores structures. CONFIRMED W1, W8.
- Suppression: locks the enemy base/ship of its lane and ignores units; it only hits units when forced by taunt or focus-fire abilities. CONFIRMED W1, W3.
- Defence: sits inside a visible circle around one own base/ship, fights only enemies that approach, idles otherwise. While it is in the circle the structure takes x0.2 damage from everything (one answerer says x0.25); the reduction drops the instant the defender starts moving; a second defender adds nothing. CONFIRMED W8, O1, B1 (0.25: B7).
- Relocating a defender to another base/ship: swipe sideways, costs 3, travel time scales with mobility; this is the only ordinary way to change lanes. CONFIRMED W1, B2.
- Lanes are the two halves of the field; units stop at the centre border (chasing across was removed in season 2-3). Exceptions: defender relocation, a teleport-strike ability, an "escort an ally" ability, and the shared area in front of the ship. CONFIRMED W1, W9.
- No 1v1 lock-in: several units can lock one target; pilot skills key off "same target as an ally", "locked by several enemies" and "one-sided lock" (out-ranging). CONFIRMED W4.
- Range values 1-4 (artillery 4-5). Range-1 units keep closing; longer-range units hold distance and kite backwards, which drags melee units across the map. CONFIRMED W3, B2.
- Lock tricks: crossing a lane during relocation drops enemy locks on that defender. CONFIRMED W8.
- No new pilot or MS types were added later; depth came from abilities and gauges. UNCONFIRMED (none found in any source).

## 2. Type charts

- Pilot-type damage multipliers (attacker to target): Annihilation to Defence x2.0; Defence to Suppression x2.0; Defence to Annihilation x0.7; Suppression to Defence x0.7; Suppression to structure x1.7 (older blog: x1.3); everything else x1.0. CONFIRMED W3, B1.
- MS types: close (high melee damage), long (out-ranges), mobile (dodges ranged fire, closes fast, higher total stats). CONFIRMED O1, W3. A strict close > mobile > long > close triangle with fixed bonuses is claimed by one player blog only. UNCONFIRMED B9.

## 3. Combat resolution

- Stats: mobility, ranged attack, melee attack, HP; pilot stats add to the MS. Main weapon fires when in its range, sub weapon otherwise; some units have no sub weapon. CONFIRMED W1, W3.
- Guard: random; x0.7 damage, or x0.3 for shield carriers with a higher chance; impossible while stunned, less likely while using abilities/taunt. CONFIRMED W1, B1.
- Critical: random, about x1.5 (x2 at launch), ignores type disadvantage; one ability always crits. CONFIRMED W1, O3.
- Dodge chance rises with mobility (used by counter-on-dodge abilities). CONFIRMED W2.
- Flinch: every hit briefly interrupts; melee causes longer flinch; super armour ignores it. Melee units dash in combat; ranged dash is weaker. CONFIRMED W1, W9.
- Statuses: stun (no move/attack/ability/special/guard), flinch, stealth (untargetable 20 s, broken by any hit, hidden on minimap), taunt (25 s forced lock), main-weapon disable, undying window at low HP, repair-time extension (+15 s), buff strip, debuff cleanse, overheal above max HP, decoys, afterimage clones. CONFIRMED W1, W2, W6, B5.
- Buff sizes: small x1.1, medium x1.2; all buffs multiply with no cap. Red buffs can be stripped, blue debuffs cleansed, purple ones are permanent. CONFIRMED W4, W5, W1, B2.

## 4. Special attack (swipe down)

- SP gauge is shared by the team, fills 1 segment per 20 s (9 per match); most specials cost 2, some 3-5. CONFIRMED B2, W3.
- Timing minigame for both players: attacker x1.3 perfect / x1.1 good / x1.0 miss; defender x0.7 / x0.9 / x1.0. CONFIRMED B1.
- Damage is roughly printed power x 0.06 x boost x guard x type/crit/guard factors; it ignores attack stats and attack buffs (an SP-power stat exists instead). CONFIRMED B1, B2.
- Specials can miss or hit unintended targets; variants include single, area, piercing, stun-on-hit, self-transform. A defended structure still takes x0.2, so players bait the defender away, then fire. CONFIRMED W3, B6.
- The cinematic pauses play and doubles as thinking time. CONFIRMED B6. Whether all units freeze: UNCONFIRMED.
- Upgraded forms: partner special (all named partner units on field, once per sortie); squad special (once per match during rush); resonance special (spends beat level). CONFIRMED O1, O2, W3.

## 5. MS abilities (swipe up; some need a drag onto the map)

- Manual abilities cost 2-6 and have a 30 s reuse (60 s for teleport-strike and remote-weapon field); on-deploy abilities are free, once per sortie. CONFIRMED W2.
- Families: burst/combo single hits; debuffing hits (20 s); stun melee/ranged; heavy single hit; revenge hit scaling with missing HP; weapon-break; kill that adds 15 s repair; buff-strip hit (also reverts transformations and structure protection); piercing line, cone, small blast; placed artillery circle; whole-map bombardment (5); teleport-strike anywhere (6, invulnerable while moving); 30 s remote-weapon zone; area heal; area/self buffs (20-30 s); taunt; focus-fire order; summons (max 3; mobile or stationary turrets); decoys (3 per use, max 6); stealth; cost-scaled damage reduction (about 3% per cost point); berserk (attack up, no guard/dodge, longer repair); barrier; mode swaps. CONFIRMED W2, O9, B8.

## 6. Pilot skills

- Automatic, usually with a hidden cooldown. Triggers: on deploy; every N seconds (capped count); on kill; on ally retreat; on locking a unit / a structure; sharing a target; one-sided lock; locked by several enemies; HP above/below a threshold; on a named ability; on squad gauge max; on beat level change. CONFIRMED W4, B3, O7.
- Effects: stat multipliers, team auras, first-use ability/special cost discount (also slows the timing bar one step), repair time -3 to -5 s, ability extensions, gauge fill. CONFIRMED W4, W1.
- Signature pilot-plus-machine bonus as a separate system: UNCONFIRMED (not found; synergy runs through skills that name an ability and shared links).

## 7. Link abilities

- 0-2 per card; activate at deck build when 2, 3 or 4 cards share one (or by type/attribute counts); boost only the cards carrying it; small x1.1 / medium x1.2 per stat, all multiplicative, no stated cap. Some unlock a dedicated tactics card; squad and beat links unlock the gauges in section 13. CONFIRMED W5, O1, B2, B7.

## 8. Tactics cards

- Digital, unlocked at commander level 5, free, each once per match, one main plus one sub. CONFIRMED O2, W6.
- Main: all repairing units -25 s; strip all enemy buffs +1 SP; team heal with overheal +1 SP; deploy discount for terrain-S units; cost-regen boost; SP-regen x2 for 60 s; link-gated burst cards (+6 to +10 cost, +2 SP). Sub: 15 s large team buff; +5 cost (+8 link-gated); 15 s enemy debuff (attack halved); 12 s structure shield (about -70%); cleanse +0.5 SP; recall lowest-HP unit with no repair wait and +2 cost. CONFIRMED W6, O8.

## 9. Ship and bases

- Force gauge: each base 30%; ship 40% (remainder). CONFIRMED B2 (30%); ship share UNCONFIRMED.
- Sinking the ship wins instantly; otherwise higher gauge at time-out wins. Structures never heal. CONFIRMED W8, B2.
- Structures shoot back (a card buffs their ranged attack). CONFIRMED W6. Turret details: UNCONFIRMED.
- Selectable ship and captain exist from the second year, unlocked by missions and commander levels; gameplay effect appears cosmetic. Every 5 commander levels adds slight base or ship HP. CONFIRMED WP, W10; cosmetic-only UNCONFIRMED.

## 10. Cost economy

- Start 15, cap 25; +1 per 2.4 s; about +1 per 2 s in Climax Boost. CONFIRMED W1, B2, B3.
- Early-deploy bonus: deploy between counts 180 and 175 for +2 (both players can). CONFIRMED O3.
- Unit cost = MS + pilot (about 3-12); redeploy costs full price again. CONFIRMED O1, W6, B9.
- Repair 30 s fixed; shortened by skills and cards; lengthened by two abilities. CONFIRMED W1, W2.
- Climax Boost triggers: 60 s left, any ship at 50% or less, or one side's two bases destroyed. CONFIRMED O2, WP.

## 11. Stages

- Terrain kinds: ground, space, desert, underwater; aptitude S +10%, A +5%, B 0, C -5% to mobility and both attacks. PvP stage rotates weekly, sometimes random. CONFIRMED W7.
- Pre-match map event (low chance): one base on both sides loses 50% or 33% HP. CONFIRMED O3, W1. Mid-match neutral objectives: none found. UNCONFIRMED.

## 12. Match flow

- 10 physical cards scanned; 180 counts; units deployed by touch at a chosen spot (position near own base, corner or centre changes arrival and lock). CONFIRMED O10, B6.
- Draws exist (XP win 20 / draw 15 / loss 10). CONFIRMED B2. Overtime: none found. UNCONFIRMED.
- One card per play, up to 4 more purchasable; no-match fallback is a weak bot. CONFIRMED O10, W1.

## 13. Later systems

- Partner special (year 3). CONFIRMED O1.
- Squad rush (year 4): 3+ squad-link cards show a gauge that fills over time and via skills (+5/+10/+15 s on lock/ability/kill); button press gives about 30 s of: +15 cost instantly, cap 35, faster cost and x2 SP regen, team x1.2, flinch immunity, one squad special. Once per match. CONFIRMED O6, B3.
- Beat level (year 5): each special raises level (max 3); each rise gives +3 cost, +0.2 SP, +10% attack/defence for 20 s; spend levels for a resonance special; repeatable. CONFIRMED O7, B5.
- Teams of commanders with pooled rankings. CONFIRMED O4.
- 2-player co-op raid versus giant bosses (HP 12,000-37,000), with a timed co-op task (15-20 s) that triggers a joint special; boss plays its own tactics cards. CONFIRMED O4, W10.
- CPU challenge areas (1-5 stars, optional objectives), casual/friend match. CONFIRMED O4, W10.
- Sequel (2027) moves to three-player battles with third-party "intervention" on specials. CONFIRMED B4, WP.

## 14. Progression

- Commander level (cap raised 40 to 70): unlocks challenge mode and tactics cards at 5, ships at 5/10/15/20. CONFIRMED W10.
- MS XP is per series, pilot XP per pilot; levels give voices, titles and small growth. CONFIRMED B2, W9, W10.
- Ranks: 6 tiers x 5 steps plus a top-100 tier; no loss penalty in the two lowest tiers; streak bonus from 3 wins; soft season reset. Missions: weekly (7), beginner, training, normal, event. CONFIRMED O5, W10.

## 15. Where players find the depth

- Role-ratio shorthand (2-2-1, 3-1-1, 1-3-1) and reading the opponent's ratio in the first 15 cost. CONFIRMED B6, B7.
- Two-lane suppression rush forces a lone defender to choose; answered by cheap defenders and stuns. CONFIRMED B2, B6.
- Kill the defender, then a 30 s window to hit an unprotected structure. CONFIRMED B2.
- Trading specials one-for-one; never spending SP on defenders; holding SP for the rush. CONFIRMED B6.
- Central deployment and kiting to pull enemy hunters out of position. CONFIRMED B2, B5.
- Gauge-lead play: turtle when ahead; attack the untouched base when 10%+ behind. CONFIRMED B2, B6.

## Top 12 mechanics a plain clone would miss

1. Defender aura: x0.2 structure damage that drops the moment the defender moves, plus the 3-cost lane swap.
2. Asymmetric role multipliers (x2.0 / x0.7 / x1.7) on top of fixed target priorities.
3. Two-sided timing duel on every special (x1.3 versus x0.7) with a shared 20 s SP clock.
4. Once-per-match rush: +15 cost, cap 35, x1.2 team, flinch immunity, one super special.
5. Repeatable beat level that pays cost and SP for chaining specials.
6. Lock-on manipulation: taunt, focus-fire, stealth, decoys, kiting, lock-drop on relocation.
7. Ability toolbox competing with deployment for the same cost (stun, weapon-break, buff-strip, teleport-strike, summons).
8. Two once-per-match tactics cards (instant repair, buff wipe, structure shield, cost burst).
9. Uncapped multiplicative buffs from links, pilot triggers and cards.
10. Tempo levers: early-deploy +2, Climax Boost, 30 s repair with shorten/extend effects.
11. Flinch, guard, shield, crit and dodge layers under the auto-battle.
12. Partner specials and co-op raid bosses with timed joint tasks.
