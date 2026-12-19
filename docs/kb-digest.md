# KB digest for Bastion Line (2026-12-18)

Sources: tabletop-kb (TK), 3d-game-generation (3D), arcade-kb (AK); all three were up to date with `origin/main` (`pull --ff-only`: already up to date). Sibling game repos are under `C:/Claude Code Projects/`. TK `rules.md` numbers = AK numbers for 1-35.

## 1. Owner rules that add to CLAUDE.md / PLAN.md
- **TK 28 (fill the window):** no letterbox; gate screenshots at 1280x720, 1920x1080, 2560x1080, phone both ways.
- **TK 29:** the interface never looks 8-bit; bundled real typefaces, smooth panels.
- **TK 30 (battle layout):** hand centred at the bottom between draw and discard piles; opponent hand as card backs on top; every pile clickable with count; log is a drawer; life/resources readable at a glance (Runeterra/Hearthstone bar).
- **TK 31:** drag cards to any legal spot (6 px mouse / 10 px finger, distance not time); click-to-arm stays; both paths filter `legalCommands`; refusals show `whyNot`.
- **TK 32:** inspect enlarges the card in place (hover; 400 ms hold on touch, shrinks on lift). Every visible card, every screen (collection, rewards, deck grid), incl. a lens button. Opening never picks.
- **TK 33:** every card pick is a grid of card faces plus a named confirm ("Take X"); never a text list. Applies to the win pick-1-of-3, crafting, deck builder.
- **TK 34:** effects driven only by the log, played in order, AI waits for them; sounds fire on the effect frame. **TK 35:** frequent sounds get several takes, random, never repeat the last.
- **TK 21:** own look; "must not look like" list; screenshots against siblings. **TK 22:** save before first render; Continue names what it reopens.
- **AK 39-41 (arcade):** pointer ids plus capture, clear held input on `blur`; 40 tune for real danger (a bot that always wins is a finding); 41 show a first-playable screenshot (390x844 and landscape) when announcing.

## 2. Donor map (all paths verified with ls)
| Need | Best donor and paths | Copy / do not copy |
|---|---|---|
| Tick engine + presentation director | `assembly-forge/src/client/presentation/{plan,director,fxTiming}.ts`; `three-kingdoms-tactics/src/client/presentation/{beats,director}.ts` | Copy plan-is-pure, director plays beats on the OLD state, skip on click, speed full/quick/instant, `?slowmo`. Never let the 10 Hz sim wait for the UI |
| 3D effects, bloom, particles | `virtually-off/src/fx.ts`, `projectiles.ts`, `main.ts` (UnrealBloomPass 0.7/0.45/1.5); `assembly-forge/src/client/board/AttackFx.tsx` | Copy pooled additive FX |
| Rigged/animated machines | `assembly-forge/tools/rig/{rig_machine.py,rigs.json,pack_glb.py}`, `docs/figures.md`, `public/assets/models/u*.glb`; `virtually-off/src/mech.ts` (17-bone skeleton, 8 clips) | **Contradicts PLAN D21 (static):** a working rigged-mech pipeline exists. Reuse its clips for hover/boost/hit/destroyed. Hunyuan meshes are fused: `three-kingdoms-tactics.md` section 4, rule 15 |
| Cut-ins | `three-kingdoms-tactics/src/client/cutins/{plan,timeline,player,quality}.ts`, `docs/spec/51-battle-cutins.md`, `tools/render-cutins.mjs` | Copy beat ids, one persistent canvas, quality tiers, `overlay: lite`. Not procedural rigs |
| Card rendering / frames | `annals of scrivenearth/src/client/cardview.ts`; `magitek-wars/src/cardgrid.ts`, `src/match/art.ts`; `xross forge` (neon frames) | Copy zoom-in-place, lens button; never the frames. `magitek-wars/src/match/fx.ts` named in TK is missing locally: check the branch |
| Deck builder + codes | `annals of scrivenearth/src/deckbuilder/model.ts` (`exportDeck`/`importDeck`, returns `{deck, problem}`), `src/client/deckbuilder.ts`, `e2e/deckbuilder.spec.ts`; `magitek-wars/src/deckbuilder/{model,edit,screen}.ts` | Add a checksum and version byte |
| Collection / rewards | `magitek-wars/src/run/run.ts` (`rewardPool`, pick from offered cards), `src/run/screen.ts` | Copy pick-N flow. **No gacha, collection or crafting donor exists** |
| Save / Continue | `annals of scrivenearth/src/engine/save.ts`; `virtually-off/src/save.ts` (real-time, checkpoint) | Copy envelope + snapshot. Change key and game id |
| AI tiers, benches | `magitek-wars/src/ai/{brain,arena}.ts`, `tools/{sim,gate,mutate,audit}.ts`; `annals .../tools/{sim,gate}.ts`; `virtually-off/src/ai.ts` | Copy bench both seats, behaviour counters, do-nothing baseline |
| Prompt tooling and lint | `stellar-derelict/tools/figures/{lint-prompts,make-hunyuan-inputs,gen-concepts}.mjs`; `annals .../tools/art/{style,subjects,build-prompts}.ts` | Copy lint that refuses to write the file, one STYLE constant; ban list TK 23 |
| **Slicing multi-card sheets** | `Fantastic-Chronicle/tools/art/{slice.py,sheets.json,prompt_pack.py,sheet.py}`, `docs/art/gemini-prompts.md` | Key-colour blob and grid modes. **Not in any KB** |
| Hunyuan batch | `ex-kom-calamity/tools/figures/{run,gate,promote,rig,finalize}.py`; `stellar-derelict/tools/models/optimize.mjs` | Meshopt needs `setMeshoptDecoder`; stage via `local-ai-studios.md` |
| Audio, music director | `three-kingdoms-tactics/src/client/audio/{musicDirector,moods,gameAudio,manifest}.ts`; `stellar-derelict/tools/audio/{gen-audio,measure-audio,measure-lib}.mjs`; `annals .../tools/audio/eleven.mjs`; `virtually-off/tools/gen/audio.mjs` (music, 26 effects, 15 announcer lines) | Level by kind (LUFS: effects -18, beds -24, music -16) |
| e2e for real-time | `virtually-off/tests/e2e/{smoke,touch}.spec.ts`, `src/main.ts` `window.__voff.advance(sec)` / `autopilot(level)`; `magitek-wars/src/main.ts` `?auto&fast` | Copy `advance` and `autopilot` hooks |
| PvP / WebSocket server | **None.** assassin-forge (cloud-only, not local) only notes online play as a later option | Design from scratch (section 5) |

## 3. Top 20 gotchas
1. Hidden browser pane runs rAF at about 1 fps: drive via `advance(sec)`; CPU-vs-CPU hook (AK gotchas, TK virtually-off s4).
3. Additive materials need `fog:false`; stacked additive particles white out under bloom; smoke and glow need different tint curves.
4. A new `<Canvas>`/context per cut-in freezes starts (3-5 s): one persistent canvas, warm up behind loading, pin programs (`recipe-scene-start-hitch.md`).
5. DOM overlay filters (`feTurbulence`, `backdrop-filter`) tank phones (D33).
6. Models load before shown: `useGLTF.preload`, `Suspense fallback={null}`, button says "Loading models 5/13" (rule 26).
7. No `onClick` or pick capsules on figures; lanes and cards are pick targets; test with a tap behind a figure (rule 25 adapted).
8. No `setMeshoptDecoder`: every GLB silently falls back to the stand-in.
9. Hunyuan meshes are fused (no walking); 2.1 shape needs about 40 GB commit charge, clear stale `shape.glb`; one GPU job at a time; never `taskkill node`.
10. Gemini drifts to 6-7 heads: state head ratio in numbers, edit one clean base image; about 30 images an evening; reference files via the hidden input only, never the clipboard; screen-lock stalls overnight batches.
11. Proper nouns invite lettering; negations read as nouns; repeat the style sentence per item; crop bottom 4-8%.
12. Multi-machine scenes drift to armless hulls: one approved design sheet, then edit (iron-basin). A lens on a headless hull reads as a face.
13. Generated audio needs levelling (-11 to -56 LUFS spread); 1 take in 15 near silent; `ffmpeg -ac` rematrixes -3 dB; ungated loudness under-reads 1-2 s effects.
14. AI gunshots have crest factor 2: measure and layer; rate-limit frequent sounds.
15. iOS Web Audio unlocks only on touchend/pointerup/click; gamepad does not unlock; one AudioContext.
16. Storage keys are shared on the `github.io` origin; copied engines must change key and game id.
18. An evaluator blind to a rule measures nothing; count idle turns.
20. Windows is case-insensitive (`Figures.tsx` vs `figures.tsx`); new repos need Pages source "GitHub Actions" enabled; Vitest runs `e2e` specs unless `include` is set.

## 4. Owner feedback patterns to pre-empt
- "Yikes. That's ugly as hell." (2026-11-15, Annals, placeholder art on cards): real plates before showing a card game (`annals-of-scrivenearth.md` s4). Show Gemini art on the first playable.
- "The look and feel is too much like Lorecannae." (2026-10-30, rule 21): restyle every token.
- "Why is the screen so small?" / "why is the screen a square?" (2026-11-27, rule 28).
- "I want it to be exciting when cards are played and attacks are made." (2026-11-27, rule 34): the successor must feel big; effects from the first playable.
- "The music sucks" (FABFORGE; synth score rejected): real generated music, not procedural.
- "when starting a cutscene, the game slows down tremendously" (2026-11-01); "still a ton of slowdown" (2026-11-02): budget cut-ins on phones.
- Writing "sounds like a 12 year old wrote it" then "also terrible" (2026-11-28, Grand Sortie `projects/grand-sortie.md`): write war-drama copy in the genre's voice from a style guide, show one scene, then the rest, before recording voices.

## 5. What the KBs do NOT cover (do not search again)
- Any WebSocket, lobby, matchmaking, lockstep/rollback, authoritative-server, reconnect, or PvP code: **nothing in all three KBs or in the game repos checked.** Online play is only "later" in assassin-forge. Design from the deterministic-engine contract.
- Gacha, booster, pack opening, rarity frames, craft/dust, duplicates, or a collection and ladder economy (only Magitek Wars's pick-N reward; xross forge has "booster" card data).
- Real-time lane/auto-battle unit simulation, pathing, targeting at 10 Hz (virtually-off is 1v1, assassin-forge docs not local).
- Rarity frames, foil effects, card flip animations.
- Gemini six-per-sheet card art: only the Fantastic-Chronicle code and prompts exist, not documented in the KB.
- Accounts, auth, anti-cheat, server replay verification.
