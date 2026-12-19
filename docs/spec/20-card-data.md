# 20 - Card data contract (Bastion Line, v0.1)

The seam between the engine and the card set. Frozen: change it only together with `10-rules.md` sections 4, 8-12. Rule ids cited are from `10-rules.md`.

## Files
| File | Holds |
|---|---|
| `src/data/cards/rigs.json` | Array of Rig cards (50 in set 1) |
| `src/data/cards/operators.json` | Array of Operator cards (39 in set 1) |
| `src/data/cards/tactics.json` | Array of Tactic cards (8 in set 1) |
| `src/data/cards/starters.json` | `{ concord: Deck, dominion: Deck, league: Deck }` starter decks made only of `line` cards |
| `src/data/budget.json` | Stat budgets checked by `validate:data` |
| `src/data/tuning.json` | Every rules number (owned by the engine) |
| `src/data/schema/*.schema.json` | JSON schemas (owned by the engine) |

## Shapes
```jsonc
// Rig (CARD-1)
{ "id": "R1-001", "set": 1, "name": "Kestrel", "chassis": "kestrel", "faction": "concord",
  "rarity": "line", "class": "raider", "cost": 3,
  "hp": 900, "melee": 55, "ranged": 60, "speed": 70,
  "aptitude": { "orbit": "A", "ground": "B", "storm": "C" },
  "ability": { "name": "Vane Burst", "text": "Dash forward and gain speed for 4 s.", "cost": 2, "cooldown": 12,
               "target": "self", "effects": [ { "type": "buff", "area": "self", "stat": "speed", "mult": 1.6, "seconds": 4 } ] },
  "strike": { "name": "Falling Feather", "power": 420, "effects": [] },
  "link": { "name": "Wingmates", "when": { "factionCount": { "faction": "concord", "min": 3 } }, "stats": { "speed": 8 } },
  "flavor": "One line of original flavour text." }

// Operator (CARD-2)
{ "id": "O1-001", "set": 1, "name": "Ilya Varen, Test Operator", "character": "ilya-varen", "faction": "concord",
  "rarity": "line", "doctrine": "hunter", "cost": 1,
  "hp": 120, "melee": 8, "ranged": 12, "speed": 6,
  "skill": { "name": "First In", "text": "On launch, gain 20 Strike gauge.", "trigger": "onLaunch",
             "effects": [ { "type": "gauge", "area": "self", "amount": 20 } ] },
  "link": { "name": "Zero's Pilot", "when": { "sameSortie": "kestrel-zero" }, "stats": { "ranged": 10, "speed": 5 } },
  "flavor": "..." }

// Tactic (CARD-3)
{ "id": "T1-001", "set": 1, "name": "Orbital Lance", "rarity": "veteran", "target": "point",
  "text": "Deal 350 damage to enemy Sorties within 10 of the point.",
  "effects": [ { "type": "damage", "area": "radius", "team": "enemy", "radius": 10, "amount": 350 } ] }
```
- `faction`: `concord` | `dominion` | `league`. `rarity`: `line` | `veteran` | `elite` | `ace` | `legend`.
- Skill triggers with a parameter use `"value"` (`{ "trigger": "hullBelow", "value": 50, ... }`); `"once": true` limits a trigger to one firing per launch.
- `text` is the player-facing rules text and must state every number the effects use. `query.cardText` returns it.
- Ids: `R1-001`..`R1-050`, `O1-001`..`O1-039`, `T1-001`..`T1-008`.

## Set 1 composition ("First Sortie", PLAN D8)
| | line | veteran | elite | ace | legend | total |
|---|---|---|---|---|---|---|
| Rigs | 17 | 17 | 8 | 5 | 3 | 50 |
| Operators | 13 | 13 | 6 | 4 | 3 | 39 |
- About 24 chassis across the 50 Rig cards (PLAN D22): a chassis appears at up to three rarities, the rarer card being a named variant ("Kestrel", "Kestrel Lancer", "Kestrel Zero") with a different loadout, ability or class where it makes sense.
- About 22 characters across the 39 Operator cards, the rarer card showing a later moment in that Operator's story.
- Factions as near to thirds as the counts allow. Within each faction all three classes and all three doctrines appear at `line` rarity. One legend Rig and one legend Operator per faction.
- 8 Tactics, faction-neutral: 3 line, 3 veteran, 2 elite.

## Stat budgets (CARD-4), first guesses *(tune)*
Score = `hp * 0.1 + melee + ranged + speed * 0.5`.
- Rig target score = `(80 + 50 * cost) * rarityMult`. Operator target score = `(20 + 25 * cost) * rarityMult`.
- `rarityMult`: line 1.00, veteran 1.08, elite 1.16, ace 1.26, legend 1.38.
- Strike `power` is about `6 * max(melee, ranged of the Rig) * rarityMult`, less when the Strike has extra effects.
- Abilities: cost 1-4 Supply, cooldown 8-25 s; a stronger effect costs more or cools longer.
- A card's score must be within `budget.tolerance` of its target. Class shapes the split, not the total: brawlers high `hp` and `melee`, marksmen high `ranged` and low `hp`, raiders high `speed` and even attacks.
- Rig ranges: `hp` 500-2200, `melee`/`ranged` 20-140, `speed` 30-110, `cost` 2-5. Operator bonuses are about a fifth of a Rig's.

## Sources
`10-rules.md`; `PLAN.md` D7, D8, D22; `docs/setting.md`.
