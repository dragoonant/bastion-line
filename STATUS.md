# Bastion Line STATUS

**Rewrite this file at the end of every milestone; do not append.** `ls` every path before claiming it exists.

**As of:** 2026-12-24 | **Milestone:** M4 (local playtest grade), D27-D35 done, teaching, ladder smoothing, anime motion pass and display checks | **Last commit:** see `git log -1`

Live site (GitHub Pages, every push to `main`): https://dragoonant.github.io/bastion-line/ . It serves the offline game (vs AI), plus `/battlefield.html` (a scripted scene demo) and `/sounds.html` (an audio audition). Online play needs the local match server.

## What works now
| Area | State | Evidence |
|---|---|---|
| Rules spec | Depth pass, free placement, two-phase Strike. D27 arcade pacing: 180 s match, Surge in the last third, Hunter vs Breacher 0.6, score 30/30/40, Carrier cover, bigger Strikes. D28 field x1.3 (`field.length` 130). Joint Strike and Overdrive. Rulings R-D27a to R-D27e | `docs/spec/10-rules.md`, `docs/spec/11-depth-pass.md` |
| Engine | Deterministic 10 Hz engine, view and fog, query, replay and hash. AI: easy, normal and hard, including Joint Strike and Overdrive use | `npm test`; `docs/status/M1-engine.md` |
| Balance | Starters at 45-55% over 1200 pooled games (54.2 / 47.3 / 51.6). Starter Carrier kills 42.8%. Fixture sim: side A 52.1% over 1400 games, about 150 s, 7 Strikes. Ranged fire on structures x0.85; `carrier.hp` 2800 | `npm run balance`, `npm run sim` |
| Card set | 101 cards (50 Rigs, 39 Operators, 8 Tactics and more). Three starters, each with five Operators of its own faction and no pilot shared between them (R-D27e) | `src/data/cards/`, `docs/cards.md` |
| Art | 24 chassis concepts and 6 structure concepts. 47 card illustrations: machine action shots up to 1200 px and Operators in manhwa style at about 690 px. Five painted rarity frames | `art/`, `public/art/`, `docs/figures.md` |
| 3D | 24 rigged, animated chassis, with the weasel arm, rampart texture and clips fixed. 3D Bastions and Carriers per faction, with damage states, collapse, tilting turrets and orbital hover. Four environments, including storm haze. The field is enlarged | `public/models/`, `src/scene/`, `docs/status/models.md` |
| Camera | Angled commander view, zoom toward the cursor, pan, minimap, mirrored side B and a View panel. Tap a card or a machine to follow it, with a follow ring. Lock-on lines. Automatic close-ups are limited, none online, with a Settings switch | `src/scene/`, `src/client/match/closeups.ts` |
| Signature attacks | Every chassis has its own Strike film; Joint Strike pair shots; Overdrive aura | `docs/signature-attacks.md`, `docs/status/scene/joint/` |
| Client | Title, starter pick, deck builder, 12-rung ladder, matches with drag or keyboard launches, named Strikes, Joint Strike panel (J), Overdrive (O), Strike and brace rings. After-action sheet, rewards (a card every match; winners pick 1 of 3), missions (beginner and weekly), collection and workshop, bridge announcer | `docs/status/client/`, `docs/status/client/M5-features.md` |
| Online | Authoritative match server: accounts with a passphrase (required for ranked), guests, casual, ranked, private rooms, AI fill, reconnect, rematch. Strike films pause both players. Joint Strike partner on prompts. Server-side missions and rewards. A container and deploy notes are ready | `server/`, `src/net/`, `docs/deploy.md`, `docs/status/M4-server.md` |
| Audio | Final ElevenLabs pass: 9 music tracks, 80 effects and 186 voice lines (pilots, launch officers, bridge announcers), all checked against their scripts by speech-to-text | `public/audio/`, `docs/status/audio.md` |
| Hand playtest | One full ranked match over the local server, played by Claude in two tabs, with findings fixed | `docs/status/M4-playtest.md` |
| Teaching | Guided first match (six steps on the real engine, awards nothing), coach hints during matches (Settings switch, never online), a "How to beat it" briefing per ladder rung, and a How to Play page | `docs/status/client/M5-features.md` |
| Animation | Leg-splay bug fixed (each frame starts from the clip pose instead of re-rotating the last frame); joint limits; anime layer: lean cap measured on the upper-body mass (24 deg run, 36 deg dash), dash, jump, land and downed poses, thruster flares, afterimage ribbons, Strike hit-stop and punch-in camera | `src/scene/rigs/`, `docs/status/scene/animation/` |
| Display checks | `tests/e2e/layout.spec.ts` visits 23 screens and states at 1920x1080, 1366x768, 1280x720, 1180x820, 1024x768, 768x1024 and a 1000x700 touch tablet, and fails on overflow, clipped or covered main buttons, text spilling or overlapping controls. Title menu redesigned: Continue first, five rows plus a strip of small buttons | `docs/status/client/layout/` |

## Playtest
1. `npm run build`
2. `npm run server` (add `-- --lan` to let a second PC on the home network join; Windows will ask to allow it through the firewall)
3. Open http://localhost:5295 in two browser windows, or on two PCs. Two browser tabs need different origins (`localhost` and `127.0.0.1`), so each keeps its own save.

## Gates (run before every commit)
`npm run typecheck` | `npm test` | `npm run validate:data` | `npm run sim -- --games 200` | `npm run fuzz -- --steps 20000` | `npm run build` | `npm run e2e`. On this PC run it on the graphics card: `PW_GPU=1 npm run e2e` (about 7 minutes). The default software rendering runs two pages at about 1.5 fps, which stretches Strike films until the online test times out

## Open
| Item | Owner of the decision | Default in use |
|---|---|---|
| Internet hosting | owner (host account) | LAN only, plain HTTP; container ready (`docs/deploy.md`) |
| Trading | owner | none |
| Voicing the attack-name shouts in signature films | owner | not voiced (about 4,200 clips for every pilot and machine pairing) |

## Known gaps
- **Two humans have not played each other yet.** The hand playtest ran in a hidden browser pane, so Strike and brace timing at full frame rate is unchecked.
- **Ladder:** the enemy bonus now only rises rung to rung (rungs 1-4 easy AI with less Supply, 5-8 normal, 9-12 hard). Measured with the normal AI standing in for the player (40 games a cell): 100, 89, 100, 62, 95, 73, 66, 53, 44, 32, 18, 13%. Rungs 3 and 5 stay easy because their League decks are weak; a new player will find every rung harder than these numbers.
- **The AI-4 gate is relaxed:** normal must beat random 90% of the time (measured 91-93%), and hard must beat normal more than 60%.
- **Random-deck Carrier kills run at about 57-60%,** above the 30-50% band. Starter decks are inside it.
- **Kill-cams and films time their length in drawn frames,** so on a very slow renderer a shot can last 25-60 s.
- **Models:** the barbican and jackal shoulder guns don't elevate, arms are short, and the gannet's wing binders need work (`docs/status/models.md`).
- **`server/build/server.mjs` is untracked;** run `npm run build:server` before deploying.

## Next
1. A two-person match on two PCs (`npm run server -- --lan`).
2. Animation follow-ups: rebake rampart's shield in its fly clip (`tools/rig`); retune the guided match camera to follow the Breachers.
3. M5: seasons and new sets, spectating, public hosting.
