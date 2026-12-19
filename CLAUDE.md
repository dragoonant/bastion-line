# bastion-line: agent orientation

An original real-time lane-battle card game by **evilgouki** (never the owner's real name, email or home path; use `%USERPROFILE%` or `~`). You build a deck of war-machine and pilot cards, deploy them down lanes against enemy bases in real time, and earn a new card every match. Knowledge base: `C:/Claude Code Projects/3d-game-generation` (upstream: `C:/Claude Code Projects/tabletop-kb`). Read its `rules.md` first, `recipe.md` for the build order (section 11 is the real-time variant), and `gotchas.md` for the area you touch.

- **Orientation docs:** `PLAN.md` (decisions D#, open questions with defaults, milestones), `STATUS.md` (rewrite, never append), `docs/spec/10-rules.md` (rule ids; **the spec is the product**), `docs/setting.md` (world, factions, pilots), `docs/figures.md` (measured figure style), `docs/presentation-concept.md` (rule 21).
- **Inspiration and IP line (rules 3, 18, 29):** the genre is the Japanese arcade lane-battle card game; we own the genre, not the franchise. No names, characters, machine designs, logos, card frames, screen layouts or music of any existing property. Every proper name here is original.
- **Engine contract (frozen once tests exist):** real-time variant. `createMatch(setup)`, `advance(state, inputs, ticks)` (pure, fixed 10 Hz tick, never throws; a bad command is dropped with a `rejected` event), `legalCommands(state, side)`, `query.*` owns every number the UI shows, `view(state, side)`, seeded sfc32 RNG in `state.rng`, plain-JSON state, `state.log` is the accepted command list with tick stamps (replay). No DOM, three.js or React in `src/engine/`. The same engine runs in the browser (vs AI), in the headless sim and on the match server (PvP authority).
- **Every number** is a key in `src/data/tuning.json`; cards are data in `src/data/cards/`. `npm run validate:data` checks them.
- **Every ambiguity** becomes `RULING: <id> | <what we did> | <why>` in the spec; never block on it.
- **Balance changes** need a `npm run sim` result (rule 30).
- **Standing rules applied without re-asking:** 1, 2, 6, 8-13, 19-30 of the KB `rules.md`. In particular: save/Continue (22; real-time, so the collection, decks and ladder save, and a match in progress resumes from its last snapshot), `base.css` and listeners (24), preload models and `Suspense fallback={null}` (26), no native tooltips (8). Rule 25 (tile picking) does not apply; lanes and cards are the pick targets, never unit models.
- **Image prompts** describe figures in measurements and materials only. The banned word list is KB rule 23 and is not copied into this repo. Machines are called "piloted war machines" in prompts (KB rule 15).
- **Studios:** announce GPU work, one GPU job at a time, never kill node by image name, stop the studios when done (10, 17).
- **Windows:** forward slashes in paths; check `git status` for stray folders.
- **Before every commit:** grep the staged diff for the real name and the home path (it must print nothing); commits end with the attribution lines the session provides. Commit only your own paths.
- **Update the KB entry** `C:/Claude Code Projects/3d-game-generation/projects/bastion-line.md` at the end of every milestone (rule 19).
- Gates: `npm run typecheck`, `npm test`, `npm run validate:data`, `npm run sim -- --games 200`, `npm run build`, `npm run e2e`.
