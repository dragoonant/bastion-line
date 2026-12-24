# Bastion Line STATUS

**Rewrite this file at the end of every milestone; do not append.** `ls` every path before claiming it exists.

**As of:** 2026-12-21 | **Milestone:** M4 (local playtest grade) | **Last commit:** see `git log -1`

Live site (GitHub Pages, every push to `main`): https://dragoonant.github.io/bastion-line/ . The site is the offline game (vs AI) plus `/battlefield.html` (scripted scene demo) and `/sounds.html` (audio audition). Online play needs the local match server.

## What works now
| Area | State | Evidence |
|---|---|---|
| Rules spec | v0.2 depth pass: doctrines, weapons, statuses, links and signatures, main and sub Tactics, Surge, free placement (LAUNCH-7), two-phase Strike (STRIKE-10) | `docs/spec/10-rules.md`, `docs/spec/11-depth-pass.md` |
| Engine | deterministic 10 Hz engine, view/fog, query, replay and hash; AI easy, normal (rollout planner), hard | `npm test` 316/316; `docs/status/M1-engine.md` |
| Balance | starters 3x3 within 45-55% (600 games, two seeds); first Bastion falls at about 110 s | `npm run balance`; TUNE-6, TUNE-7 in the spec |
| Card set | 89 launch cards (50 Rigs, 39 Operators) plus 8 Tactics, three starters | `src/data/cards/`, `docs/cards.md` |
| Art | 24 chassis concepts (2.8 head-heights, distinct liveries), 21 Operator portraits | `art/concepts/`, `public/art/`, `docs/figures.md` |
| 3D | 24 rigged, animated chassis models; two wide lanes, Carriers, Bastions, four environments, staged Strike cut-in | `public/models/`, `src/scene/`, `docs/status/models.md` |
| Signature attacks | every chassis plays its own 9.4-9.9 s Strike film (staged power-up, pilot comms queue, slow motion into the hit, outcome verdict); the timing ring stays on one steady shot until the press; after the hit, a tap, Space or Enter skips the rest | `docs/signature-attacks.md`, `docs/signatures/`, `docs/status/scene/signatures/*.mp4`, `battlefield.html?sig=<chassis>` |
| Client | title, starter pick, deck builder, ladder (12 rungs), match with drag-to-place launches, Strike and brace timing, rewards (card every match, winners pick 1 of 3), collection and workshop, save and continue; match camera: free pan, turn and zoom, a View panel of fixed shots (`V`), tap a machine of either side to follow it (D27); `?tune=key:value` overrides tuning in local matches | `docs/status/M2-client.md`, `docs/status/M3-client.md`, `docs/status/client/*.png` |
| Online | authoritative match server: accounts and guests, casual, ranked, private rooms, AI fill, reconnect, rematch, server-side collection and rewards, replays | `server/`, `src/net/`, `docs/status/M4-server.md`, `docs/status/client/M4-online.md` |
| Audio | placeholder pass from the local audio studio: 77 effects, 9 music tracks, 36 voice lines | `public/audio/`, `docs/status/audio.md` |

## Playtest
1. `npm run build`
2. `npm run server` (add `-- --lan` to let a second PC on the home network join; Windows will ask to allow it through the firewall)
3. Open http://localhost:5295 in two browser windows, or on two PCs.

## Gates (run before every commit)
`npm run typecheck` | `npm test` | `npm run validate:data` | `npm run sim -- --games 200` | `npm run fuzz -- --steps 20000` | `npm run build` | `npm run e2e`

## Open
| Item | Owner of the decision | Default in use |
|---|---|---|
| ElevenLabs final audio | owner (CLI onboarding) | local placeholder audio |
| Presentation concept | owner | `docs/presentation-concept.md` as written |
| Internet hosting | owner (host account) | LAN only, plain HTTP |

## Known failing (left alone on purpose)
- LOCK-3a Warden forays (2026-12-20) cut the League starter to 38%; TUNE-8 (League Rigs tilted toward firepower) brings it back to 45-48% over two seeds, Dominion 53-55%, Carrier kills 23-28%.
- Balance bands not met: starter matches 228 s (band 170-225), Carrier kills 28% (band 30-50), random decks lose a Bastion before 45 s in 13%, 3-1-1 vs 1-3-1 at 40.5%, hard beats normal 62% (target 65-75).
- Two human players by hand: not done. The scripted two-window run saw some Strikes get no timing input; cause unknown.
- Accepting an AI fill offer starts the match about 25 s late.
- Model defects: weasel forearm fused to hip pod, rampart shield texture, a few clips (see `docs/status/models.md`).
- Scene: verdict word placement with rings off, defender wipe over the brace ring, strong impact flash.
- Signature films: online matches still show the standard impact cut (the match server does not wait for the film). One polish pass is done; the shots that still read below the rest are listed in `docs/signature-attacks.md`. At about 8 Strikes a match, films add about 80 s before skips (a tap skips everything after the hit).
- Audio not yet heard by a person.
- e2e, flaky on `main` as well (2026-12-21): `client.spec` "plays a match from the title" and `client-online` click a launch zone or compare both seats' layouts while a Strike cut-in or kill-cam may be on screen, so they fail in some runs.
- Faster machines (`move.scale` doubled, owner's ask) broke balance and the AI-4 gate (TUNE-9), so it is not shipped; try it locally with `?tune=move.scale:0.1`.

## Next
1. Ladder rung handicaps retuned after the balance pass (League at rungs 5, 7, 8).
2. Scene cut-in leftovers and the AI-fill delay.
3. Card frame art; model clip fixes.
4. Owner hand playtest of two humans, then ElevenLabs final audio.
