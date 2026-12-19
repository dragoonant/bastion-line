# 20 - Card data contract (Bastion Line, v0.2)

The seam between the engine and the card set. Frozen once a card author starts: change it only together with `10-rules.md`. Rule ids cited are from `10-rules.md` v0.2 (the depth pass, PLAN D25). v0.2 replaces the v0.1 shapes; `tools/cards/migrate-v1-to-v2.mjs` converted the 50 / 39 / 8 set-1 cards mechanically, and the card author now rebalances them by hand (CARD-5..8).

## Files
| File | Holds |
|---|---|
| `src/data/cards/rigs.json` | Array of Rig cards (50 in set 1) |
| `src/data/cards/operators.json` | Array of Operator cards (39 in set 1) |
| `src/data/cards/tactics.json` | Array of Tactic cards (8 in set 1) |
| `src/data/cards/starters.json` | `{ concord: Deck, dominion: Deck, league: Deck }` starter decks made only of `line` cards |
| `src/data/links.json` | Link tags and count links (LINK-3..6), see "Links" |
| `src/data/budget.json` | Stat budgets checked by `validate:data` |
| `src/data/tuning.json` | Every rules number (owned by the engine) |
| `src/data/schema/*.schema.json` | JSON schemas (`rig`, `operator`, `tactic`, `deck`, `tuning`, `links`; owned by the engine) |

## Shapes
```jsonc
// Rig (CARD-1)
{ "id": "R1-001", "set": 1, "name": "Kestrel", "chassis": "kestrel", "faction": "concord",
  "rarity": "line", "class": "raider", "cost": 3,
  "hp": 900, "melee": 55, "ranged": 60, "speed": 70,
  "aptitude": { "orbit": "A", "ground": "B", "storm": "C", "deep": "B" },
  "weapons": { "main": { "kind": "ranged", "range": 3 }, "sub": { "kind": "melee", "range": 1 } },   // WPN-1; sub optional
  "ability": { "name": "Vane Burst", "text": "Gain speed (medium boon) for 20 s.", "mode": "manual", "targeting": "self",
               "cost": 2, "cooldown": 30,
               "effects": [ { "type": "buff", "area": "self", "stat": "speed", "tier": "medium", "kind": "boon", "seconds": 20 } ] },
  "strike": { "name": "Falling Feather", "text": "...", "cost": 2, "shape": "single", "power": 420, "effects": [] },
  "links": ["vane-flight", "prototype"],          // banner, then optional trait (LINK-3)
  "signature": "ilya-varen",                      // optional: the Operator `character` it pairs with (LINK-7)
  "flavor": "One line of original flavour text." }

// Operator (CARD-2, CARD-6): all four stats at Rig scale
{ "id": "O1-001", "set": 1, "name": "Ilya Varen, Test Operator", "character": "ilya-varen", "faction": "concord",
  "rarity": "line", "doctrine": "hunter", "cost": 1,
  "hp": 480, "melee": 32, "ranged": 48, "speed": 24,
  "skill": { "name": "First In", "text": "On launch, gain attack (small boon) for 20 s.", "trigger": "onLaunch",
             "effects": [ { "type": "buff", "area": "self", "stat": "melee", "tier": "small", "kind": "boon", "seconds": 20 } ] },
  "links": ["vane-flight"], "signature": "kestrel", "flavor": "..." }   // signature = a Rig `chassis`

// Tactic (CARD-3, TAC-3)
{ "id": "T1-001", "set": 1, "name": "Orbital Lance", "rarity": "veteran", "slot": "main", "target": "point",
  "requiresLink": "vane-flight",                    // optional (LINK-6): slottable only while that tag or count link is active
  "text": "Deal 350 damage to enemy Sorties within 10 of the point.",
  "effects": [ { "type": "damage", "area": "radius", "team": "enemy", "radius": 10, "amount": 350 } ] }

// Deck (DECK-1)
{ "sorties": [ { "rig": "R1-001", "operator": "O1-001" }, "x5" ], "tactics": { "main": "T1-003", "sub": "T1-002" } }   // either key may be absent
```
- `faction`: `concord` | `dominion` | `league`. `rarity`: `line` | `veteran` | `elite` | `ace` | `legend`. `class` (Rig): `brawler` | `marksman` | `raider` (kit, dodge and the raider bonus; no damage triangle, STAT-3 is gone). `doctrine` (Operator): `hunter` | `breacher` | `warden`.
- `aptitude` has four keys (`orbit`, `ground`, `storm`, `deep`), each `C` | `B` | `A` | `S`.
- `weapons.main` / `weapons.sub`: `{ kind: 'melee' | 'ranged' | 'shield', range: 1-4 }` (WPN-1). `shield` is only legal as a `sub`, with range 1.
- Rig `ability` is optional (ABL-4): `mode` `manual` (cost 2-6, cooldown about 30) or `onLaunch` (cost 0, cooldown 0). `targeting` (ABL-5) `lock` | `point` | `anywhere` | `self`; `lock` and `point` abilities carry `range` (1-4 weapon ranges). `point` and `anywhere` abilities need an effect that uses a point (`blast`, `shell`, `barrage`, `leap`, or an `area: radius` effect).
- Rig `strike`: `cost` in segments (2 single, 3 area or line, more for premium), `shape` `single` | `line` | `areaTarget` | `areaSelf` | `cone`, `power`, optional `radius` for area shapes, optional `effects` (`transform`, `buff` on `self`, `heal` on `self`, `aptitudePower`, `killGrowth`, anything else usable), optional `signatureName` and `cutIn` (shown when the signature pair fires it, LINK-7).
- Operator `skill.trigger` is one of the SKILL-3 triggers; parameters sit beside it: `every` needs `seconds` and `maxStacks`; `hullBelow` and `hullAbove` need `value` (percent); `lockedByMany` needs `min`. `guarding` (our own, while a Warden is at its post) is also valid. `once: true` limits a trigger to one firing per launch.
- Effects carry `type`, optional `area`, and the parameters listed in section 12 of the rules: `buff` takes `stat` (`melee`, `ranged`, `speed`, `damageTaken`, `rate`, `strikePower`, `structureDamage`), `tier` (`small`, `medium`, `large`) and `kind` (`boon`, `hex`, `fixed`), plus `seconds` unless `fixed`. A `boon` is good for its holder, a `hex` bad, a `fixed` buff is good and cannot be removed (`down: true` makes a fixed debuff). Raw multipliers never appear in card data (CARD-8).
- `text` is required on every card face (ability, skill, Strike, Tactic) and must state tiers and durations in words. `query.cardText` returns it and can show the numbers behind a tier on inspect.
- Ids: `R1-001`..`R1-050`, `O1-001`..`O1-039`, `T1-001`..`T1-008`.

## Links (`src/data/links.json`)
```jsonc
{ "tags": {
    "vane-flight": { "name": "Vane Flight", "kind": "banner", "faction": "concord", "threshold": 3,
                     "text": "Cards of this banner: speed one tier up while 3 or more in the deck.",
                     "effects": [ { "stat": "speed", "tier": "small" } ] },
    "prototype":   { "name": "Prototype", "kind": "trait", "threshold": 2, "text": "...", "effects": [ { "stat": "hp", "tier": "small" } ] } },
  "counts": [
    { "id": "two-wardens", "name": "Double Dome", "text": "Two or more Wardens: Bastion guns one tier up.",
      "when": { "doctrine": "warden", "min": 2 }, "apply": { "to": "bastionGuns", "tier": "medium" } },
    { "id": "three-breachers", "name": "Salvage Crews", "text": "...", "when": { "doctrine": "breacher", "min": 3 }, "apply": { "to": "repair", "amount": 5 } },
    { "id": "two-raiders", "name": "Wolf Pack", "text": "...", "when": { "class": "raider", "min": 2 },
      "apply": { "to": "sorties", "filter": { "class": "raider" }, "stat": "melee", "tier": "small" } } ] }
```
- A tag is **active** when at least `threshold` cards in the deck (Rig and Operator cards both count) carry it; its `effects` then apply only to the cards that carry it (to that card's Sortie). Stats `hp` (baked, multiplies the Sortie's hull), `melee`, `ranged`, `speed` and `strikePower` (a `fixed` buff on launch).
- A count link looks at the deck's make-up (`when`): Sorties by Operator doctrine or Rig class. `apply.to`: `bastionGuns` (tier), `repair` (seconds shorter, LAUNCH-9 floors apply), `sorties` (a `fixed` stat tier for the matching Sorties).
- Cards reach tags only through `links` arrays and `requiresLink` on Tactics; every tag a card names must exist in `links.json`; `validate:data` warns for a tag carried by fewer cards than its threshold.

## Set 1 composition ("First Sortie", PLAN D8)
| | line | veteran | elite | ace | legend | total |
|---|---|---|---|---|---|---|
| Rigs | 17 | 17 | 8 | 5 | 3 | 50 |
| Operators | 13 | 13 | 6 | 4 | 3 | 39 |
- About 24 chassis across the 50 Rig cards (PLAN D22) and about 22 characters across the 39 Operator cards. Factions as near to thirds as possible; within each faction all three classes and all three doctrines appear at `line` rarity. One legend Rig and one legend Operator per faction.
- 8 Tactics, faction-neutral: 3 line, 3 veteran, 2 elite; both slots represented (TAC-4).

## Stat budgets (CARD-5..8)
Score = `hp * w.hp + melee * w.melee + ranged * w.ranged + speed * w.speed` with the weights from `budget.json`.
- Rig target = `rig.base + rig.perCost * cost`, times `rarityMult.rig[rarity]`. Operator target = `operator.base + operator.perCost * cost`, times `rarityMult.operator[rarity]`. A card must be within `tolerance` (a fraction) of its target.
- The CARD-5 design scale (rarity drives power; cost is not tied to rarity): Rigs `line 1.00, veteran 1.25, elite 1.70, ace 2.10, legend 2.30`; Operators `line 1.00, veteran 1.10, elite 1.50, ace 1.95, legend 1.90`. `budget.json` holds them under `design` for reference; the live multipliers are `rarityMult`. The migrated set ships with interim multipliers close to the old ones so that mechanical conversion passes; the card author moves `rarityMult` to the `design` numbers while rebalancing.
- Strike `power` is printed at 4x its old size because STRIKE-6 multiplies it by `strike.scale` 0.25: about `24 * max(melee, ranged)` (schema max 8000); a Strike with extra effects is weaker. Abilities: manual cost 2-6, cooldown about 30 s; a stronger effect costs more.
- Ranges: Rig `hp` 500-2600, `melee`/`ranged` 20-200, `speed` 30-120, `cost` 2-5; Operator `hp` 100-2000, `melee`/`ranged` 5-200, `speed` 5-150, `cost` 1-3 (the schemas hold the exact bounds).
- `budget.json` shape: `{ tolerance, scoreWeights { hp, melee, ranged, speed }, rig { base, perCost }, operator { base, perCost }, rarityMult { rig {rarity: n}, operator {rarity: n} }, design? }`.

## Sources
`10-rules.md` v0.2; `PLAN.md` D7, D8, D22-D25; `docs/setting.md`.
