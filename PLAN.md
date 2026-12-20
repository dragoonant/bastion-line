# Bastion Line PLAN

**Status:** M0 scaffold and M1 spec in progress, 2026-12-18. Owner is away; target is an M4 build (live PvP on a local server) to playtest on return.

## 1. Decisions
| # | Topic | Decision | Who / when | Source |
|---|---|---|---|---|
| D1 | Project | New standalone repo `bastion-line` beside project-x | owner, 2026-12-18 | "New standalone repo" |
| D2 | IP line | Spiritual successor in the arcade lane-battle card genre; original name, world, machines, pilots, art, card frames and UI | owner + rules 3, 18, 29 | "build a spiritual successor"; "New mecha universe" |
| D3 | Setting | New universe, 3 factions, war drama (`docs/setting.md`) | owner, 2026-12-18 | "3 factions, war drama" |
| D4 | Structure of a match | Follows the genre's arcade structure: 2 lanes, a Bastion per lane and a Carrier behind them per side, deck of 5 Rigs + 5 Operators + 2 Tactics, units fight on their own, the player launches Sorties and triggers abilities and Strikes | owner, 2026-12-18 | lanes: "Match the arsenal base game."; control: "Same as arsenal base" |
| D5 | Match length | About 4 minutes (240 s) | owner, 2026-12-18 | "About 4 minutes" |
| D6 | Rewards | A card every match; a win picks 1 of 3; duplicates become parts for crafting; no purchases | owner, 2026-12-18 | "Card every match, win picks" |
| D7 | Rarity | Rarer is stronger | owner, 2026-12-18 | "Rarer is stronger" |
| D8 | Set size | Same as the arcade game's first release: 89 cards = 50 Rigs + 39 Operators, by rarity 30 / 30 / 14 / 9 / 6. Tactics are extra (digital, 8 at launch) | owner, 2026-12-18 | "Match arsenal base's first release"; count from the official card list |
| D9 | Versus | vs AI first, then live PvP; M4 PvP runs on a local server on this PC (two windows or home network) | owner, 2026-12-18 | "Vs AI, then live PvP"; "Local server" |
| D10 | Cards | Digital collection, earn-only, deck import codes | owner, 2026-12-18 | "Digital collection" |
| D11 | Platform | Desktop browser, touch-ready | owner, 2026-12-18 | "Desktop browser, touch-ready" |
| D12 | Units on the field | 3D models (Gemini concept -> Hunyuan GLB) | owner, 2026-12-18 | "3D models" |
| D13 | Art source | Gemini in the owner's Chrome for all art (figures, cards, portraits, backgrounds), six cards per image run where possible | owner, 2026-12-18 | "use Gemini for all the art if possible ... 6 cards in one image run" |
| D14 | Figure proportions | **A: about 2.8 head-heights**, locked. Reference image `art/audition/A-2.8-heads.png`; measured style in `docs/figures.md` | owner, 2026-12-18 | "2.8 is right. Nice work!" (after seeing `art/audition/contact.png`) |
| D15 | Audio | Music, effects and voices. Local Audio Studio on EVILAEGIS now; ElevenLabs for the final pass when the owner provides a key (CLI onboarding only) | owner, 2026-12-18 | "Use the sound gen on evilaegis and then I'll provide you with a elevenlabs key after once I'm back to do the final sounds." |
| D16 | Budget | Moderate: up to about 100 Gemini image runs | owner, 2026-12-18 | "Moderate" |
| D17 | Title | Bastion Line | owner, 2026-12-18 | "Bastion Line" |
| D18 | Stack | Vite + React + three/R3F + zustand + TS strict + Vitest + Playwright; Node `ws` match server; deterministic 10 Hz engine shared by client, sim and server | default (recipe 6, 11) | |
| D19 | Save key | `bl-save` (collection, decks, ladder, match snapshot) | default (rule 22) | |
| D20 | GPU | Audio Studio and Hunyuan runs while the owner is away are covered by D12 and D15; one GPU job at a time; studios stopped at the end | owner, 2026-12-18 (by D12, D15) | rule 10 |
| D21 | Animation | **Jointed and animated Rigs** through the assembly-forge rig pipeline (`assembly-forge/tools/rig`, 17 bones, 8 clips; donor `virtually-off/src/mech.ts`). Start with about 9 fully animated chassis (one per faction and class), the rest follow; a chassis without a rig yet uses the procedural stand-in | owner, 2026-12-18 | "Jointed and animated" |
| D23 | Systems scope | The arcade game's launch-version systems at full depth first; later-season systems come as later sets | owner, 2026-12-18 | "Launch systems first" |
| D24 | Where the polish goes | All four: special-attack cut-ins, late-match swings, deck-building combos, lane mind games | owner, 2026-12-18 | multiple-choice answer, all four picked |
| D25 | Rules depth | Match the source game's mechanics, skills and sub-skills as closely as possible with original names, characters, art and numbers; research in `docs/research/` | owner, 2026-12-18 | "you make the rules way too vanilla ... replicate those as close as possible without infringing on the game properties" |
| D26 | Client rules from tabletop-kb 28-35 | Fill the window; hand at the bottom; drag to play plus click-to-arm; inspect enlarges in place; every pick is a grid of card faces with a named confirm; effects driven by the event log; several takes per frequent sound | standing rules | `docs/kb-digest.md` section 1 |
| D27 | Match camera | Free: drag the field to pan, right-drag or `[` `]` to turn, wheel, pinch or `-` `=` to zoom, arrows to move; a tap on any unit tracks it (a tap on one of yours also selects it; panning or the Tracking button lets go; a downed unit hands over to a free camera after 1.6 s). Fixed views from the View buttons under the Tactic slots, or V: Battle (whole field), Lane 1, Lane 2, Carrier (from behind yours), Enemy (their Carrier and Bastions), Action (follows the fighting). The match starts on Battle. Camera input is off while aiming a card or Tactic and while a ring or cut-in is up | owner, 2026-12-20 | "the player should be able to free form move the camera ... button option to fix it to different places" |
| D28 | Machine size on the field | Half the first build's (`UNIT_SCALE` 3.3 -> 1.65): the field reads big. Lane views fit the box around that lane's machines. Twice the speed (TUNE-8) was tried with it and held back for balance; `?tune=move.scale:0.1` plays it locally | owner, 2026-12-20 | "the scale for the mecha's are too big for the field - let's try making them half the size" |
| D22 | Models per card | Cards of the same Rig at different rarities share one chassis model with a colour or loadout variant: about 24 chassis for 50 Rig cards | default (cost, D16) | |

## 2. Open questions (each with a default; never blocks work)
| # | Question | Recommended default (in use) | Asked | Answer |
|---|---|---|---|---|
| Q1 | Figure proportions A / B / C | A (2.8 head-heights) | 2026-12-18, with audition sheet | A, "2.8 is right" (now D14) |
| Q2 | Static hovering models, or rigged walking models | Static, hovering on thrusters | 2026-12-18 | Jointed and animated (now D21) |
| Q3 | Presentation concept "Carrier launch deck" | In use | not yet asked | |
| Q4 | Player trading or a card market | None | raised 2026-12-18 | |
| Q5 | Cloud hosting for public PvP | Local only | 2026-12-18 | Local server for now |

## 3. Standing rules adopted
KB `rules.md` 1, 2, 6, 8-13, 19-24, 26, 28-30. Rule 25 (tile picking) is adapted: lanes and cards are the pick targets. Rule 27 (free 3D camera) applies in the match since D27: the player drags, turns and zooms it, taps a unit to track it, and picks fixed views from buttons; Strike cut-ins and beats still take the screen over it. Rule 7: this game sets its own measured machine style in `docs/figures.md` after D14.

## 4. Milestones
| # | Milestone | Done when | Status |
|---|---|---|---|
| M0 | Scaffold, docs | `npm run build` green | in progress |
| M1 | Spec, data schema, engine, sim, fuzz, baseline AI, 89 cards + 8 Tactics as data | tests by rule id; 1,000 AI-vs-AI matches clean; no faction or role above 55% | |
| M2 | Playable vs AI: match scene, deck builder, import codes, save/Continue | a full match in the browser with stand-in figures; screenshot | |
| M3 | Rewards, collection, crafting, AI ladder, art and audio wired | cards unlock by playing; GLBs and card art in; `sounds.html` | |
| M4 | Local match server: accounts, queue, ranked, live PvP, replays | two browser windows play a ranked match | |
| M5 | Seasons, spectating, cloud hosting | later | |

## 5. Out of scope for now
Real-money anything, trading, physical cards, phone portrait layout, cloud hosting, map events, spectating.

## Sources
Owner messages and multiple-choice answers of 2026-12-18; arcade structure researched 2026-12-18 from the official guide pages and Japanese press (deck 5 + 5, two lanes with a base each and a battleship, automatic unit combat, deploy / ability / special commands, 89-card first set); KB `rules.md`, `recipe.md`.
