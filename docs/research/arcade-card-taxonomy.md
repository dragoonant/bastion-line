# Arcade card mechanics taxonomy (reference research)

Subject: the arcade card game 機動戦士ガンダム アーセナルベース. Effect patterns and numbers only; no names or flavour are to be reused.

Sample: 246 cards. 99 from the first set (all 89 of AB01 plus 10 bonus-rarity cards) and 147 from five later sets, read from a card shop's per-card data pages.

Source keys for CONFIRMED tags:

- **S1** `https://yuyu-tei.jp/sell/gab/card/gab_season01/10001` to `/10100`
- **S3** `.../gab_season03/`, **LX** `.../gab_lx_season02/`, **UT** `.../gab_ut_season02/`, **FQ** `.../gab_fq_season03/`, **VE** `.../gab_ve_season02/` (ids 10001-10121, every fourth)
- **OF** `https://www.gundam-ab.com/cardlist/?series=529001` (list and filters)
- **DG** `https://dengekionline.com/articles/133959/` (rules overview)

Effect sizes are printed as tiers (小 small, 中 medium, 大 large), never percentages. CONFIRMED (S1). The percentages behind them: UNCONFIRMED.

## 1. Card anatomy

**Machine card**, CONFIRMED (S1): affiliation; canonical pilot; cost; 機動力 (mobility); ranged attack; melee attack; HP; type (melee / mobile / ranged); aptitude C-S on four terrains; main and sub weapon kind with range 1-4 (sub can be "defence", then ranged attack is 0); one 戦術技; one ability or none; two link slots.

**Pilot card**, CONFIRMED (S1): affiliation; canonical machine; cost; the same four stats; type (殲滅 hunts units, 制圧 hits bases only, 防衛 guards own bases; CONFIRMED (DG)); one skill; two link slots.

First-set ranges, CONFIRMED (S1, computed):

| Rarity | MS cost | MS stat total (avg) | Top stat | HP | SP power | Pilot cost | Pilot total (avg) |
|---|---|---|---|---|---|---|---|
| C | 2-5 | 420-710 (580) | 280 | 80-240 | 3000-3300 | 1-4 | 470-540 (506) |
| R | 2-7 | 500-1200 (730) | 360 | 110-390 | 2900-3600 | 1-5 | 470-740 (563) |
| M | 2-6 | 770-1150 (978) | 450 | 120-520 | 3300-3800 | 2-5 | 680-960 (773) |
| P | 3-6 | 860-1630 (1226) | 480 | 260-500 | 3200-3600 | 2-6 | 790-1110 (992) |
| U | 4-7 | 1260-1390 (1323) | 580 | 230-420 | 3600-3700 | 3-7 | 830-1220 (970) |

Decks are 5 machines + 5 pilots, deployed as pairs. CONFIRMED (DG). Pair cost and stats as the sum of both cards: UNCONFIRMED. Bonus for seating the canonical pilot: UNCONFIRMED.

## 2. Machine abilities

Cost comes from the shared deploy gauge. CONFIRMED (DG). "Free" fires on deploy. Cooldowns exist (a later card shortens one); lengths UNCONFIRMED. Rows 1-18 CONFIRMED (S1), the rest CONFIRMED (source shown).

| # | Pattern | Cost | Numbers, limits | How common |
|---|---|---|---|---|
| 1 | Extra strike on locked target | 3 | range 1-4 | very common |
| 2 | Small blast on locked target | 3 | range 3 | common |
| 3 | Cone sweep | 3 | range 3 | high rarity |
| 4 | Charge, then piercing line shot | 3 | range 3-4 | high rarity |
| 5 | Shell a chosen point | 4 | range 4-5, small radius | artillery |
| 6 | Off-map fire on any point | 5 | medium radius | rare |
| 7 | Self-buff | 3-4 | 30 s, small or medium | common |
| 8 | Attack-rate up | 4 | 30 s, medium | unique |
| 9 | Ally aura buff | 2-5 | 30 s, small, large radius | common |
| 10 | Ally aura damage reduction | 4 | 20 s | uncommon |
| 11 | Area repair | 4 | medium heal | low rarity |
| 12 | Summon escort drones | 3 | cap 3 | low rarity |
| 13 | Taunt | 4 | 25 s | tanks |
| 14 | Strike plus debuff | 3-4 | 20 s, medium down | uncommon |
| 15 | Debuff pulse on arrival | free | 20 s, small | uncommon |
| 16 | Cloak on arrival | free | 20 s, breaks when hit | rare |
| 17 | Fire-mode swap to piercing shots | 4 | until retreat, irreversible | rare |
| 18 | Lower enemies' special-attack power | 3 | 20 s, medium | unique |
| 19 | Salvo, then main weapon is spent (S3) | 5 | cone | later |
| 20 | Focus fire: allies retarget your mark (S3) | 4 | 20 s, attack medium up | later |
| 21 | Weapon break (LX) | 3 | once per sortie | later |
| 22 | Stun strike or stun pulse (LX, UT) | 3-4 | pulse adds vulnerability | later |
| 23 | Leap to a chosen point, area hit (LX) | 6 | no range limit | premium |
| 24 | Dispel strike (UT) | 3-4 | removes buffs | later |
| 25 | Cleanse allies and buff (UT) | 6 | 30 s, medium | later |
| 26 | Finisher only on debuffed target (UT) | 3 | always critical | later |
| 27 | Last stand at low HP (UT) | free | briefly indestructible; once | later |
| 28 | Berserk (LX) | free | attack up; no dodge or guard, slow repair | later |
| 29 | Fortress body (UT) | free | cost 13, 999 stats | secret |
| 30 | Absorb barrier, debuff-immune (FQ) | 3 | fixed amount | later |
| 31 | Slow fields (FQ) | 4 | cap 3 | later |
| 32 | Duel isolation (FQ) | 4 | two units cut off | later |
| 33 | Escalates with each use (FQ) | 4 | third use is field-wide | later |
| 34 | Kill lengthens victim's repair (FQ) | 4 | - | later |
| 35 | Ram, push back, stun (VE) | 4 | - | later |
| 36 | Revenge strike (VE) | 4 | scales with missing HP | later |

About half of first-set commons have no ability. CONFIRMED (S1).

## 3. 戦術技 (special attacks)

- Shapes: single target (melee range 2, ranged 3-4), piercing line, area on target, area around self, half-circle. CONFIRMED (S1, FQ).
- Cost 2 for plain single-target, 3 for piercing or area; later 4-5. CONFIRMED (S1, OF).
- Power 2900-3800 in the first set; area versions run 300-500 lower. CONFIRMED (S1). Later ceiling 4200-4500. CONFIRMED (LX, UT).
- Added effects, all CONFIRMED: transform, stats up until retreat (S1); self-buff 20 s after use (LX); power scales with terrain aptitude (LX); self-heal (FQ); power grows per allied kill, cap 5 (VE).
- Partner special: needs a named ally machine deployed, power 4400-5100, once per sortie. CONFIRMED (UT). Team-gauge specials reach 5400-6000. CONFIRMED (FQ, VE).
- Perfect-timing input bonus: UNCONFIRMED.

## 4. Pilot skills

Rows 1-13 CONFIRMED (S1); others CONFIRMED (source shown).

| # | Trigger | Effect |
|---|---|---|
| 1 | On deploy | three stats up 40 s (small C/R, medium M) |
| 2 | On deploy | mobility + one attack small up 40 s |
| 3 | On locking a unit | own ranged medium up 20 s |
| 4 | On locking a unit | target's attacks medium down 20 s (P only) |
| 5 | Same target as an ally | own attack small up 30 s |
| 6 | Target is not targeting you | SP power medium up 40 s |
| 7 | On a kill | mobility or attack medium up 30 s |
| 8 | HP 50% or less | three stats medium up 35 s (U) |
| 9 | HP 50% or less | take less damage |
| 10 | HP 50% or less | melee medium up, ranged small down |
| 11 | Ally retreats | SP power medium up 40 s |
| 12 | Locking a base | damage to it small or medium up |
| 13 | Every 40 s deployed | attacks small up, 3 stacks (U only) |
| 14 | On deploy (S1) | own heal ability stronger |
| 15 | On deploy (S1) | first summon costs 1 less |
| 16 | On using the ability (S3) | mobility + ranged medium up 30 s |
| 17 | On using focus fire (S3) | mark is slowed and vulnerable 20 s |
| 18 | HP 80% or less (LX) | melee medium up, damage reduction 40 s |
| 19 | On locking a unit (UT) | all enemies' attacks down 30 s (U only) |
| 20 | On deploy (UT) | all enemies' attacks medium down 20 s |
| 21 | Switching defended base (UT) | the base left takes far less damage |
| 22 | On a kill (FQ) | ranged large up, damage reduction 40 s |
| 23 | Team gauge full (FQ) | ranged up, damage reduction (U) |
| 24 | Locking a base (FQ) | fills team gauge |
| 25 | On using the special attack (VE) | mobility + melee up 20 s |
| 26 | Team level rises (VE) | self or all hunter-type allies buffed 30 s |

## 5. Link abilities

- Machines and pilots each carry up to two links. CONFIRMED (S1).
- Slot 1 is the source series; slot 2 a trait tag (colour motif, custom unit, stolen prototype, veteran, marksman, brawler, psychic potential, a named trio). CONFIRMED (S1).
- Condition: 2+, 3+ or 4+ cards with that link in the deck. CONFIRMED (S1, LX).
- Effect: one stat small up; later HP, SP power or two stats. CONFIRMED (S1, FQ).
- Type-count links: 2+ defender pilots buff base guns; 3+ base-attackers shorten repair; 2+ mobile machines give melee medium up. CONFIRMED (UT).
- A link can unlock an exclusive operation card. CONFIRMED (LX). Bonus damage against one pilot type exists. CONFIRMED (OF).

## 6. Traits and attributes

- Affiliation and series are printed; only links use series. CONFIRMED (S1). Rules keyed to affiliation: UNCONFIRMED.
- Terrain aptitude matters per map; some specials scale with it. CONFIRMED (LX). Modifier size: UNCONFIRMED.
- Type triangle: ranged beats approaching melee, melee wins up close, mobile sits between. CONFIRMED (DG).
- No beam/physical weapon type or resistance is printed. CONFIRMED (S1, absence).
- Statuses: stun, flinch immunity, dodge, guard, critical, cloak, repair time. CONFIRMED (UT, LX).

## 7. Rarity scaling

- U machines have about 2.3 times a common's stat total; top pilots about 1.9 times. CONFIRMED (S1).
- Cost does not track rarity: commons often cost 4-5, an M can cost 2. CONFIRMED (S1).
- The same skill is reprinted across rarities with the tier stepped up. CONFIRMED (S1).
- Low-rarity niches: cost-1 pilots, heal-boost and summon-discount skills, cost-2 healers and summoners. CONFIRMED (S1). Later commons get premium abilities on weak bodies. CONFIRMED (UT).

## 8. Signature combos

- Each card names its canonical partner. CONFIRMED (S1). Mechanical bonus: UNCONFIRMED.
- Pilot skill that upgrades one named machine ability. CONFIRMED (S1, S3).
- Trio link: two-stat bonus only with all three pilots. CONFIRMED (S1).
- Partner special needing a named ally on the field. CONFIRMED (UT).
- Special that upgrades when a specific team link is active. CONFIRMED (VE).
- Rivals share a tag across factions. CONFIRMED (S1).

## 9. 30 effect patterns to adapt

1. Leap to any chosen point, damage the landing area, stay there.
2. Off-map barrage on any point.
3. Partner finisher needing a named ally deployed; once per sortie.
4. Last stand: briefly indestructible with attack up; once.
5. Weapon break: target loses its main weapon.
6. Cloak on arrival; a hit reveals.
7. Duel lock isolating two units.
8. Finisher only on a debuffed target; always critical.
9. Focus fire: allies retarget your mark and hit harder.
10. Charged piercing line shot.
11. Ram that shoves enemies down the lane and stuns.
12. Taunt for 25 s.
13. Transform on special attack; stats up until retreat.
14. Berserk: big attack, cannot dodge or guard, slow repair.
15. Irreversible fire-mode swap.
16. Salvo that leaves only the sub weapon.
17. Summon up to three escort drones, or stationary guns.
18. Ability that escalates with each use.
19. Kill that lengthens the victim's repair.
20. Stun pulse adding vulnerability.
21. Dispel strike; cleanse plus ally buff.
22. Up to three slow fields.
23. Absorb barrier with debuff immunity.
24. Below-half-HP surge to all stats.
25. Ramp every 20-40 s, three stacks.
26. Each kill grants a 30 s buff.
27. Extra damage only against structures.
28. An ally's retreat powers the next special.
29. Field-wide enemy attack-down, top rarity only.
30. Deck-count links for 2/3/4 cards sharing a tag.
