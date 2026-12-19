# Scene prototype (M2): 3D battlefield presentation layer

Status: working prototype, scripted demo only. No engine wiring yet. Owner: evilgouki.

## Open it
`npm run dev`, then http://localhost:5290/battlefield.html (autoplays the 92 s demo match).
URL options: `?autoplay=0`, `?env=orbit|ground|storm`, `?cam=overview|lane0|lane1|follow`, `?quality=high|medium|low`, `?t=<seconds>` (start there), `?perf=hud` (FPS, frame ms, draw calls, triangles, programs).
Overlay: Play/Pause (also Space), Restart, time scrub, environment, camera preset, quality. Everything else is the scene.

## What exists
- **Seam** `src/scene/types.ts` is the only contract: `SceneFrame` (time, env, sorties, structures, surge), `SceneSortie`, `SceneStructure`, `SceneEvent` (launch, hit, structureHit, downed, ability, skill, tactic, strikeStart, strike, bastionFallen, carrierExposed, surge, end; each carries `t`), `SceneCallbacks` (Surge and cut-in audio hooks), `Director` (`play`, `setCamera`, `reset`), `CameraPreset`. A `hit` or `structureHit` source may be a structure id (turret fire).
- **Component** `<Battlefield frame events quality env camera provider callbacks driver onReady />` in `Battlefield.tsx`. One renderer and one canvas per mount (plain `WebGLRenderer`, own rAF loop; R3F is not needed because nothing here is a React tree). `onReady` hands back a handle with `rt` (the `SceneRuntime`), `renderNow()`, `setPaused()`, `frameMs()`.
- **Demo** `demo/script.ts`: deterministic 92 s fake match (frames at 10 Hz via `frameAt(t)`, events via `eventsBetween`). It exercises both carriers launching into both lanes, all three classes, crits, one ability of each kind (beam, blast, buff, heal, shield, dash, stun, drones), a shield, a stun, a heal, a Warden holding at a Bastion, a Bastion falling, the Carrier exposed, Surge, two Strikes (perfect; braced), downs, and a destroyed Carrier.
- **Machines**: `rigs/createRigModel.ts` builds procedural war machines (boxes, wedges, cylinders; head about 35% of height with visor strip and crest, shoulders about 1.8x head width, deep chest, short legs, back thruster pack with flame cones, class kit, faction palettes and silhouettes from `docs/setting.md`). `rigs/modelProvider.ts` defines `ModelProvider`/`RigModel`; `rigs/glbProvider.ts` loads GLBs per chassis (GLTFLoader with the meshopt decoder set, preloaded before show, stand-in kept for chassis without a GLB). Swap with `<Battlefield provider={await createGlbProvider({...})} />`; the scene does not change.
- **Motion** (static meshes): hover and bob, lean into speed, face target, recoil, lunge, strafe in ranged duels, hit flash and flinch, stun wobble and arcs, catapult launch with streak, tumble-and-explode when downed, shield bubble with hex ripple, Strike charge.
- **Effects** (`fx.ts`, `particles.ts`, all pooled and instanced): beams, tracers, missile salvos with smoke trails, slash arcs, lightning, shockwave rings, ground scorch, drones, heal and buff auras, explosions, point lights (3 fixed), camera shake, chroma kick, controlled white flash. Damage numbers, hull bars (deck-lamp strips with shield and Strike gauge) and the launch-officer callout feed are a DOM overlay (`overlay.ts`).
- **Structures** (`structures.ts`): Bastions and Carriers with turrets that fire at the nearest enemy in range, damage states by hull % (breach plates, smoke, fire), a multi-stage Bastion collapse, an approach barrier that drops when the Carrier is exposed, Carrier point defence, and a Carrier destruction sequence (chain explosions, hull split, final blast, slow motion, event camera).
- **Environments** (`env.ts`, procedural only): `orbit` (stars, planet below the deck, ring of foundries, stations, debris, hard-light rails over floating deck plates), `ground` (scarred plain at dusk, citadel skyline, dust), `storm` (dunes, lightning flashes, blowing sand). Painted launch-deck lane lines are projected onto every environment.
- **Cut-in**: world dims and slows, hazard wipe, letterbox, close-up camera on the attacker with a slow dolly, speed lines, stencil Strike name, converging timing ring (visual only), then a camera in front of the target for the hit, screen shake, controlled flash, big damage number and a PERFECT / GOOD / BRACED badge. Same canvas and renderer, no new contexts.
- **Post** (`post.ts`): HDR render target (MSAA 4/2/0), thresholded bloom (threshold about 1.4 so lit surfaces stay clean and emissives and additive effects glow), vignette, chromatic aberration on big hits, film grain. Quality tiers live in `quality.ts` only.
- **Lessons applied** (virtually-off, recipe-scene-start-hitch): `fog:false` on additive materials, dark orange-to-red explosion fireballs and a flash sphere well under the radius, fixed light rig (one program set for all environments), `renderer.compile` warm-up with all environments and all unit variants before show, no per-frame allocation in the particle and streak systems.

## Hooks for tests
`window.__bl`: `seek(s)` (deterministic: resets and replays the sim to `s`, never wall-clock), `renderNow()`, `setEnv`, `setCamera`, `setQuality`, `info()`, `bench(n)`.
`tools/scene/shots.mjs` drives them (`node tools/scene/shots.mjs [--only name] [--quality high]`; starts its own Vite server if 5290 is down).

## Measured
- Scene update on the CPU: about 0.3 ms per frame at 26 s (10 units, many effects), measured through `__bl.bench`.
- GPU frame time: **not measured**. The only renderer here is SwiftShader (software), where one frame at 1280x720 takes about 0.75 s regardless of tier, so it says nothing about a desktop GPU. Target remains 60 fps at High; the budget drivers are about 40 draw calls, 3 instanced particle systems and one bloom chain. Check with `?perf=hud` on real hardware.
- 39 shader programs after warm-up; no new ones appeared while seeking through the demo.

## Screenshots (`docs/status/scene/`, 1600x900)
01 overview orbit (broadcast camera, t=26) / 02 overview ground / 03 overview storm / 04 catapult launches at Carrier A (lane 2 camera) / 05 close melee duel in lane 1 / 06 beam ability / 07 shield bubble and heal aura / 08 stun arcs and blast salvo (follow camera) / 09 Strike cut-in windup (close-up, name, timing ring, speed lines) / 10 Strike impact (perfect) / 11 Bastion collapse (ground, event camera) / 12 Surge (red lamps, banner) / 13 braced Strike (shield flare, smaller number) / 14 Carrier destruction, chain explosions / 15 final blast / 16 aftermath.

## Known gaps
- Stand-in machines are boxy; GLBs will replace them per chassis. The GLB path is written but untested against a real file.
- No audio (hooks only: `callbacks.onSurge`, `callbacks.onCutIn`). No game HUD, no card hand.
- GPU performance not measured (see above). Medium and Low tiers were not screenshotted.
- Seeking re-simulates from 0 (fast, but it is a replay, not random access); frame interpolation uses real time so a paused page holds still.
- Sorties that vanish from a frame without a `downed` event are removed instantly; Relocating machines fade out with no destination effect.
- The stencil face (Saira Stencil One) is not bundled yet; the page falls back to Impact with a CSS stencil mask.
- Ground skyline and storm sky are simple; planet is a shader sphere, not a texture.

## Polish pass (camera, skies, depth-pass visuals, fonts, real model)

- **Camera**: the overview is fitted from the key points (both Carriers, four Bastions) for any aspect (16:9 and 4:3 checked, `__bl.measure()` reports machine height % and the key-point extent); Carrier A sits bottom-left. New `horizon` preset. Machines are about 6-8% of screen height in the overview.
- **Environments**: `orbit | ground | storm | deep`. Ground has layered ridgelines, a ruined skyline, haze and a sun glow; storm has rolling cloud decks, deterministic lightning and rain streaks; deep is undersea (caustics, light shafts, kelp, pipelines, bubbles from thrusters).
- **Seam additions** (`src/scene/types.ts`): `Env` gains `deep`; `AbilityKind` gains `pierce cone taunt mark leap deploy stealth`; `SceneSortie.stealth/marked`; `SceneDeployable` + `frame.deployables`; `SceneStructure.guarded/guardedBy`; `frame.gauges`; `structureHit.deflected`; `strikeStart.shape/targets/hold`; new `brace` event.
- **Demo additions**: guarded Bastion (hex dome, guard link, deflected shots shown as cyan "block" numbers), taunt lines, mark reticle, stealth launch with reveal, leap, deployed turret and drone, piercing line, cone, shared Strike gauge readout (segments), and the two-sided Strike hold (field frozen and desaturated, attacker ring and defender brace ring, then the hit).
- **Typeface**: Saira Stencil One and Barlow Condensed (SIL OFL 1.1) self-hosted in `src/scene/fonts/` with the licence files; no CDN.
- **Machine colours**: every chassis takes its own hue/lightness step inside the faction palette (procedural and GLB), so machines of one faction no longer read as one paint job.
- **GLB models** (`src/scene/rigs/glbProvider.ts`): reads `public/models/manifest.json` (falls back to `kestrel.glb`), clones with `SkeletonUtils`, one `AnimationMixer` per instance, clips driven by state (idle, fly while moving, shoot, melee, hit on flinch, jump on leap, destroyed on down), flame cones at the `nozzle_*` sockets, `muzzle` socket for shots. Concord units use kestrel for now. `?models=box` forces the stand-ins; a missing or failed GLB falls back per chassis. CPU update cost is unchanged (0.41 ms box, 0.42 ms GLB per frame at Medium, 120-frame average; render figures under software GL are not meaningful).
- **Tests**: `tests/e2e/battlefield.spec.ts` boots the page, waits for `__blReady`, checks a non-blank canvas and that the overview frames the key structures.

New screenshots: 17 guarded Bastion deflect, 18 taunt, 19 mark, 20 stealth, 21 leap, 22 deployed drone and turret, 23 pierce, 24 cone, 25 Strike gauge, 26-27 deep, 28 ground horizon, 29 storm lightning, 30 overview at 4:3, 31 Medium, 32 Low, 33 braced hold, 34 real-model overview, 35 Strike hold close-up on kestrel. 09 is now the two-sided hold.

Known gaps: the stealth ghost is subtle at lane distance; the Surge/hold bloom can still run hot on bright planet backgrounds; only kestrel has a GLB so far.

## Readability pass (exposure, size, paint)

- Wash-out fixed at the source: per-environment exposure x0.9, bloom threshold 2.0 and strength capped at 0.5 (High 0.38), thinner and shorter beams and glows, no additive cones on the GLB nozzles (particles only), darker planet shader, smaller deflect and ring flashes.
- Strike hold: the world is dimmed (`uDark`) and desaturated, while the attacker and defender are redrawn last on render layer 1 (`SubjectPass` in `post.ts`) at normal exposure with a neutral white key and cool rim, so the model's paint reads as in the turnaround sheet.
- Units scaled (`UNIT_SCALE` 3.3): overview machine height is about 9.6% of screen height at 16:9 (8.8 to 10.0), 9.1% at 4:3. Faction-coloured additive ground rings; damage numbers are staggered.
- `tools/scene/shots.mjs` measures the share of pixels above 240 luminance per screenshot, prints it, and fails when a shot exceeds 12%. Latest run: worst shot is 28-ground-horizon at 1.2%; 17 = 0.1%, 34 = 0.1%, 35 = 0.0%. `--measure` re-measures existing PNGs.

## Nine-model cast pass

All nine animated GLBs load through `public/models/manifest.json`; no stand-in box machine is used in the demo any more (the stand-in remains only as the load fallback).

| Side | Default (`?match=dominion`) | `?match=league` |
|---|---|---|
| A, Concord | kestrel (marksman), mistral (brawler), gannet (raider); the 5-actor script reuses mistral and gannet with a different paint step per unit | same |
| B | flint, barbican, rampart (the Warden guarding a Bastion), flint/barbican for the extra slots | gimlet, jackal, auger (attacks A-bastion-0 from t=50, drill spinning), jackal/gimlet for extra slots |

- Weapon behaviour: gannet, auger and gimlet always use `melee` (close in and lunge); the rest fire. Barbican and jackal fire from the `muzzle` socket on the chest. The Strike cut-in plays each chassis's own attack clip (`melee` or `shoot`).
- The `guard` clip plays on rampart (or any Warden) while it holds a post, when a Strike targets it, on a brace and when a guarded Bastion deflects a shot.
- Auger: the `drill` node is spun by the client about its local Y axis (fast while attacking, slow idle).
- Readability: damage numbers on one target merge within 0.4 s into one number (crit wins); ground rings sit at 40% unless the unit is selected, marked, stunned or winding up a Strike; hull bars stack upward when two units are within a bar's width.
- New camera preset `unit` and hook `__bl.focusUnit(id, flip?)` isolate one machine for the close-up shots.
- Draw calls: static Bastion, Carrier, turret and station meshes are merged per material (`mergeStaticChildren` in `util.ts`; lamps bucketed by burn-out threshold). With nine animated units at t=26 the count fell from 401 to 232 (units 16 materials, structures 168, env 23, effects 39); triangles about 190k. CPU `updateMs` about 0.25 ms per frame (Chromium on software GL; render 1.0 to 1.6 ms there is not a GPU number).
- Not run on a real GPU here; no chassis clip looks wrong in the scene. Known clip weaknesses from `docs/status/models.md` remain visible up close: barbican shoot is a torso recoil, rampart shoot is a shield shove, auger and gimlet shoot repeat the melee swing, mistral and flint melee is a bare punch.
- New shots: 36 (3v3 Dominion), 37 (3v3 League), 38 to 46 (each chassis in an action pose: kestrel, mistral, gannet, rampart guarding, barbican, flint, auger drill, jackal, gimlet), 47 and 48 (Strike hold with two real models, Dominion and League).

## Follow-up fixes (hold colour, rampart patch, close-up side)

- Strike hold: both machines stay at full colour; hit flashes wait for the impact frame (`UnitView.holdNoFlash`), and the flash emissive is capped.
- Rampart: a per-chassis albedo ceiling (`ALBEDO_CAP` in `rigs/glbProvider.ts`) tames the baked white scuff on the shield; the Bastion deflect dome flash is capped and lasts about 0.17 s.
- Close-up camera side: additive `closeupSide` per chassis (manifest field `closeupSide: 'left'|'right'` if present, otherwise a table in `glbProvider.ts`; `public/models/manifest.json` is not edited). The `unit` preset puts the camera on the weapon flank (drill, lance, shield). Hook: `__bl.focusUnit(id, flip?, side?)`.
- Seam: unchanged (`SceneFrame`, `SceneEvent`, `<Battlefield>` props); the only additions are internal camera/runtime fields and the optional `side` hook argument.
- All 48 shots were retaken and opened; no broken frames found.
