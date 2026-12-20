# Scene prototype (M2): 3D battlefield presentation layer

Status: working prototype, scripted demo only. No engine wiring yet. Owner: evilgouki.

## Open it
`npm run dev`, then http://localhost:5290/battlefield.html (autoplays the 92 s demo match).
URL options: `?autoplay=0`, `?env=orbit|ground|storm`, `?cam=overview|lane0|lane1|follow`, `?quality=high|medium|low`, `?t=<seconds>` (start there), `?perf=hud` (FPS, frame ms, draw calls, triangles, programs).
Overlay: Play/Pause (also Space), Restart, time scrub, environment, camera preset, quality. Everything else is the scene.

## What exists
- **Seam** `src/scene/types.ts` is the only contract: `SceneFrame` (time, env, sorties, structures, surge), `SceneSortie`, `SceneStructure`, `SceneEvent` (launch, hit, structureHit, downed (optional `by` last attacker, `style` death sequence, `line` retreat line), ability, skill, tactic, strikeStart, strike, bastionFallen, carrierExposed, surge, end; each carries `t`), `SceneCallbacks` (Surge and cut-in audio hooks), `Director` (`play`, `setCamera`, `reset`), `CameraPreset`. A `hit` or `structureHit` source may be a structure id (turret fire).
- **Component** `<Battlefield frame events quality env camera provider callbacks driver onReady />` in `Battlefield.tsx`. One renderer and one canvas per mount (plain `WebGLRenderer`, own rAF loop; R3F is not needed because nothing here is a React tree). `onReady` hands back a handle with `rt` (the `SceneRuntime`), `renderNow()`, `setPaused()`, `frameMs()`.
- **Demo** `demo/script.ts`: deterministic 92 s fake match (frames at 10 Hz via `frameAt(t)`, events via `eventsBetween`). It exercises both carriers launching into both lanes, all three classes, crits, one ability of each kind (beam, blast, buff, heal, shield, dash, stun, drones), a shield, a stun, a heal, a Warden holding at a Bastion, a Bastion falling, the Carrier exposed, Surge, two Strikes (perfect; braced), downs, and a destroyed Carrier.
- **Machines**: `rigs/createRigModel.ts` builds procedural war machines (boxes, wedges, cylinders; head about 35% of height with visor strip and crest, shoulders about 1.8x head width, deep chest, short legs, back thruster pack with flame cones, class kit, faction palettes and silhouettes from `docs/setting.md`). `rigs/modelProvider.ts` defines `ModelProvider`/`RigModel`; `rigs/glbProvider.ts` loads GLBs per chassis (GLTFLoader with the meshopt decoder set, preloaded before show, stand-in kept for chassis without a GLB). Swap with `<Battlefield provider={await createGlbProvider({...})} />`; the scene does not change.
- **Motion** (static meshes): hover and bob, lean into speed, face target, recoil, lunge, strafe in ranged duels, hit flash and flinch, stun wobble and arcs, catapult launch with streak, four death sequences when downed (`src/scene/deaths.ts`: spiral out of control, reactor breach with a huge detonation that throws every plate, limb-by-limb dismemberment, blasted back and slammed into a ploughed trench) using the model's own parts as debris, shield bubble with hex ripple, Strike charge.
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
- **Kill-cam** on every downed machine: picks a framing per death (over the killer's shoulder, close in front of the victim, low side view, slow orbit), letterbox and slight dutch angle, slow motion (0.3x for about 1.3 s, eased back over 0.9 s, again on the climax) plus a short hit-stop on the big blows; it holds a beat past the climax and hands back to the game camera. Skipped during the end-of-match Carrier beat.
- **Retreat card**: the downed Operator's portrait and a typed-on line (`src/scene/lines.ts`, original lines by faction). `SceneSortie.pilot` names the Operator; `SceneSortie.portrait` takes portrait art when it exists, else a drawn stand-in (helmet, faction colours, cracked visor).
