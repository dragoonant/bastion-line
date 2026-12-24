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
| D22 | Models per card | Cards of the same Rig at different rarities share one chassis model with a colour or loadout variant: about 24 chassis for 50 Rig cards | default (cost, D16) | |
| D27 | Tuning to the arcade (2026-12-23) | Match 180 s, Surge at the last third, about 9 Strikes a match; Hunter vs Breacher 0.6 with stronger Bastion guns; score share Bastions about 30% each and Carrier about 40%, Carrier takes 20% damage before a Bastion falls; Strikes about 2x vs structures and about 1.3x vs units. Supersedes D5 | owner, 2026-12-23 | "Arcade pacing, Stronger counters, Carrier matters more, Bigger Strikes" |
| D28 | Field scale in the rules | All distances x1.3, speed x1.15, re-balanced to the new match length | owner, 2026-12-23 | "Yes, scale the rules" |
| D29 | New features | Missions and post-match stats; lock-on lines and follow ring; Joint Strike and a once-per-match team rush; voiced bridge announcers | owner, 2026-12-23 | multiple-choice |
| D30 | Strikes | One unique Strike per Rig (as the arcade); show its name, shape and power on the card and button | owner, 2026-12-23 | "Name them only" |
| D31 | Online Strike films | The server pauses the match for both players during a film; either player can skip after the hit | owner, 2026-12-23 | "Play films, pause both" |
| D32 | Art budget | Up to 140 Gemini runs in total (sharper card re-renders, look-alike redraws, frame art). Supersedes D16 | owner, 2026-12-23 | "Up to 140 total" |
| D33 | Audio final pass | ElevenLabs via CLI onboarding, run by the owner | owner, 2026-12-23 | "I'll set it up now" |
| D34 | M4 sign-off | Claude plays a full ranked match in two visible windows on the owner's GPU; a real two-person game follows later. No LAN test now | owner, 2026-12-23 | "I drive two windows"; "Skip the LAN test" |
| D35 | Presentation, trading, hosting | Presentation concept approved as written; no trading; LAN only, but deploy-ready (tested container and notes) | owner, 2026-12-23 | multiple-choice |
| D36 | Match camera | Free commander camera (drag to pan, middle or Shift+drag and `[` `]` to turn, wheel or pinch to zoom, two-finger twist to turn) plus a View panel of fixed shots: Commander, Battle, Lane 1, Lane 2 (each fitted to the machines in that lane), Carrier, Enemy, Action; `V` steps through them. Tapping a machine on the field, either side's, or a deployed card follows it; any drag, zoom or turn takes the camera back from a fixed shot. Each match starts on the commander view | owner, 2026-12-21 | "the player should be able to free form move the camera wherever they want ... a button option to fix it to different places"; "reframe the lane views so the fighting fills the screen" |

## 2. Open questions (each with a default; never blocks work)
| # | Question | Recommended default (in use) | Asked | Answer |
|---|---|---|---|---|
| Q1 | Figure proportions A / B / C | A (2.8 head-heights) | 2026-12-18, with audition sheet | A, "2.8 is right" (now D14) |
| Q2 | Static hovering models, or rigged walking models | Static, hovering on thrusters | 2026-12-18 | Jointed and animated (now D21) |
| Q3 | Presentation concept "Carrier launch deck" | In use | not yet asked | |
| Q4 | Player trading or a card market | None | raised 2026-12-18 | |
| Q5 | Cloud hosting for public PvP | Local only | 2026-12-18 | Local server for now |

## 3. Standing rules adopted
KB `rules.md` 1, 2, 6, 8-13, 19-24, 26, 28-30. Rule 25 (tile picking) and 27 (free 3D camera) are adapted: lanes, cards and (for the camera only) machines on the field are the pick targets; the match camera is free with fixed shots (D27), and cut-ins take it over. Rule 7: this game sets its own measured machine style in `docs/figures.md` after D14.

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
