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

## Wider lanes and continuous placement

### Dimensions (world units, 1 field unit = 1 world unit)
- Each lane is 40 wide x 100 long (2.5:1), about 3.8x the old 10.5 width. Two lanes plus a 4-wide trench divider span z -42..+42; lane centres are at z = -22 (lane 0) and +22 (lane 1). Machines are about 9.2 tall.
- Bastions are scale 2.0 and centred in their lane; each Carrier is 23 x 1.45 long and spans both lanes (scale 1.45, 1.45, 2.45) behind its Bastions. Deck markings, lane numbers, rails and the divider are all drawn from `src/scene/util.ts` constants (`LANE_W`, `DIVIDER_W`, `LANE_Z`, `FIELD_LEN`).
- Default overview at 16:9 shows both Carrier decks and both lanes across most of the screen width; a machine is about 9% of screen height (see `__bl.measure()`).

### Lateral placement (presentation only)
- Engine lane stays one axis; sideways position is scene-only (`src/scene/lanes.ts`). Each unit gets a stable slot at creation (launch order). Melee kits and Wardens take the middle of the lane front, marksmen fan out behind and to the sides, raiders flank. Melee units circle round their target, ranged units strafe, and a separation pass keeps machines at least 8.6 apart. Units keep 10.5 clear of an unfallen Bastion.
- Optional hint: `SceneSortie.lat` (-1..1, +1 = the +z rail nearest the default camera). When present it replaces the slot as the rest position; separation and melee flanking still apply. Absent = own slotting.

### Placement API (additive; nothing existing changed)
- Prop `placement?: PlacementSpec | null` on `<Battlefield>` (imperative: `rt.setPlacement(spec)`). `PlacementSpec`: `side`, `ranges: [{min,max},{min,max}]` (legal pos 0..1 per lane, measured from the owner's Carrier line), optional `ghost: {chassis, faction, class}`, `engageRadius` (field units), `label` (the flight-time text, drawn by the scene at the ghost; omit to hide). Setting it null ends placement.
- The scene shades the legal area (teal grid with bright edges), dims the rest, raycasts the pointer onto the lane surface, clamps the ghost to the legal range, and draws the ghost (translucent, side-tinted chassis), a ground ring of `engageRadius`, and a marching-dash catapult arc from the Carrier deck to the ghost.
- `callbacks.onPlace(hit)` fires on every pointer move (`phase: 'move'`) and on pointer up (`phase: 'release'`) with `PlacementHit { phase, lane, pos (clamped 0..1), lat (-1..1), valid (pointer was inside the legal area), rawPos }`. `callbacks.onPlaceAnchor({x,y,visible})` reports the ghost's screen anchor (CSS px in the scene host) every frame if the client wants to draw its own readout; keep `label` empty then.
- Test hooks: `__bl.setPlacement(spec)`, `__bl.placeAt(lane, pos, lat, phase?)`.

### Placed launches and inbound markers
- `launch` event gains optional `pos` (0..1 from the owner's Carrier line), `lat` (-1..1) and `eta` (flight seconds). With `eta > 0` the scene shows a landing marker at the target point for BOTH sides (side-coloured ring that fills as the eta counts down, with a light column), then flies the machine along the catapult arc, lands it with a ring, dust and a small shake, and plays a 0.6 s crouch. Without them the old catapult shot to the frame position is used. The sortie's frame `x` should already be the landing x; the scene ignores it while the machine is in flight.
- Removed: the earlier three-band launch zone prop (it was never committed or released).

### Demo additions
- `A-lancer` (launch 4 s, pos 0.62, lat -0.35, eta 1.7 s): a deep-forward drop in lane 0 that the Bastion and `B-basalt` shoot down by 10.6 s (shots 54, 55).
- `A-guard` (launch 44.5 s, pos 0.33, lat 0.3, eta 1.8 s): lands just before `B-magpie` reaches the Bastion and holds it off (shots 56, 57).

### New screenshots
49 placement ghost (legal range shaded, arc, ring, label), 50 placement clamped on the ground map, 51 lateral spread (follow camera), 52 wide lane close view on the ground map, 53 storm overview at 4:3, 54 inbound marker and machine mid-flight, 55 deep drop punished, 56 interception landing, 57 interception holds. All earlier shots (01-48) were retaken for the new layout; over-240 luminance stays far under the 12% limit.

## Open midfield (supersedes the dimensions above)
- One field unit = 1.2 world units: each lane is 120 long x 40 wide (3:1), two lanes plus a 4-wide divider. Bastions are scale 1.3 (about a third of the lane width across) and stand at field x 17.5 / 82.5.
- Lengthwise (field x): own Carrier apron 0-10, own Bastion zone 10-25, open midfield 25-75 (50%), enemy Bastion zone 75-90, enemy apron 90-100. The deck paints faint range lines every 10% of the lane, a brighter midline at 50%, and small lane numbers beside each Carrier edge.
- One mapping, in `src/scene/util.ts`: `wx(x)`, `posToX(side,pos)`, `xToPos(side,x)`, `bastionX(side)`. Placement, landing markers, units and structures all use it. Structure positions come from the frame: optional `SceneStructure.x` (Bastions, field x); absent = 17.5 / 82.5. Engine and client owners: send `x` if the engine's Bastion line differs.
- Overview camera: a machine is about 9% of screen height; the outer ends of the Carrier decks may crop at 4:3. The demo now parks the Bastion attackers 10-16 units from their Bastion and fights at x = 25..75 in most scenes.

## Client integration props (all optional; defaults keep the old behaviour)
`<Battlefield>` props, in addition to `frame`, `events`, `quality`, `env`, `camera`, `provider`, `callbacks`, `placement`:
- `viewInsets?: { top: number; right: number; bottom: number; left: number }` (CSS px). The camera recomposes every preset inside the window minus the insets (wider vertical fov plus a picture shift; the overview is re-fitted to the inset rectangle's aspect). Cut-ins ignore the insets and use the whole window. Replaces the `camera.setViewOffset` hack: remove it. Handle/runtime: `rt.setViewInsets(i | null)`.
- `hud?: { callouts?: boolean; endBanner?: boolean; strikeRings?: boolean; gauges?: boolean; surgeText?: boolean }`. Each defaults to true; false hides the callout feed, the end-of-match banner, the Strike and brace rings plus verdict text, the Strike gauge readout, the SURGE text (the red stripe stays). Hull bars, damage numbers and the cut-in name stay (they are scene art).
- `reducedMotion?: boolean`: no camera shake, no speed lines, Strike hold capped at 1.2 s.
- Handle methods (on `BattlefieldHandle`, from `onReady`), all in CSS px relative to the scene host: `projectLane(side, lane, pos, lat?, y?) => { x, y, visible }`, `unprojectScreen(side, x, y) => { lane, pos, lat, inside } | null` (`pos` unclamped, from `side`'s Carrier line; `inside` = within a lane's rails), `projectEntity(id, 'top' | 'chest' | 'ground' = 'top') => { x, y, visible } | null` (Sortie or structure id).
- Pure helpers from `src/scene/util.ts`: `posToX(side, pos)`, `xToPos(side, x)`, `wx(x)`, `laneToWorld(side, lane, pos, lat)`, `worldToLane(side, x, z)`, constants `LANE_HALF_W` (20), `LAT_REACH` (14.5; `lat` +-1 = +-LAT_REACH from the lane centre), `LANE_W`, `WORLD_PER_UNIT`.
- `callbacks.onPlace` / `onPlaceAnchor` as documented above; the e2e `placement:` test drives them with real pointer events (clamping to the supplied range, ghost chassis, release phase, projection round trip, insets).
- Structure positions: `SceneStructure.x` is applied every frame. The only remaining constants are the fallback `BASTION_X` (used until the first frame) and the painted launch chevrons in front of each Bastion on the lane texture (art, not logic).

Debug hooks: `__bl.setInsets`, `__bl.setHud`, `__bl.setReducedMotion`, `__bl.stress(n, lane)` (ten mixed machines spread along a lane, all fighting), `__bl.stressBehind()` (every machine's target moves behind it: facing reversal check), `__bl.placementInfo()`. Shots 58-60 show the stress cases (bars stay stacked and readable, lateral slots and separation hold, machines turn to the enemy behind them); 61-63 show the insets at 16:9 (bottom 270 px), 1280x720 and 4:3.

## All 24 chassis, frame-driven ranges (M2 follow-up)
- **Lazy GLB loading.** `createGlbProvider(urls)` now loads a chassis only when asked: `provider.ensure(chassisList)` (the page preloads the deck of the chosen match before showing), `provider.onLoaded(cb)` and `provider.isLoading(chassis)`. A unit created before its GLB arrives wears the box stand-in (drawn faint while loading) and `UnitView.swapModel` swaps the real machine in place. Every chassis is scaled to the manifest `height` (4.0) so they stand at one consistent height; the three legends (`kestrel-zero`, `tarn-wall`, `deepbore`) are 10% taller (`LEGEND_SCALE`). `closeupSide` comes from the manifest (no table in the scene).
- **Matches.** `?match=dominion|league|dominion2|league2`; between the four every one of the 24 chassis appears (`matchChassis`, `demoPlan()` for roster tooling). `window.__bl.strikeNow(id)` forces a Strike hold for close-ups.
- **Ranges and positions from the frame.** `SceneStructure.x` (field x of a Bastion) and the new optional `SceneStructure.range` (field units; Bastion and Carrier) drive turret reach and the faint fire-range rings drawn on the deck while a placement is active (own side cyan, enemy amber). Defaults stay 17.5 / 82.5 with ranges 22 / 32; the engine's `fieldLayout` (22 / 78, ranges 14 / 18) can be passed straight through.
- **`projectEntity(id, part?, offset?)`**: optional world-space `offset { x, y, z }` applied before projecting.
- **Leftovers.** Hit flash is now a warm, low tint (no pale translucent look at the moment of a hit); the ground sky has cirrus and first stars plus a taller citadel skyline layer; the storm sky has a smeared sun and rain curtains.
- **Roster shots.** `node tools/scene/roster.mjs --url http://localhost:5297/battlefield.html` writes `docs/status/scene/roster/<chassis>-{launch,attack,strike}.png` (72 files); contact sheets in `docs/status/scene/roster-sheets/`.
- **Frame cost** (`node tools/scene/perf.mjs`, headless Chromium over ANGLE/D3D11 on the RTX 5080, 1600x900, High): rAF holds 59-60 fps; update about 0.2 ms, render plus GPU finish about 3.5 ms with 10 and with 20 units on screen.

### Roster review (defects per chassis)
All 24 load and animate. Known issues: the Strike close-up puts side-A attackers under the STRIKE ring (flint, gimlet, harrier, kestrel, kestrel-zero, mattock, zephyr, redoubt, scarp) so the torso is partly covered; rampart and basalt read small in their attack shots (camera framing, not the model); tarn-wall's tower shield fills and crops the close-up and leaves the frame on launch; kestrel-zero's stealth ability is translucent by design; barbican and basalt Strike frames are small at the screen edge. No chassis fell back to the box stand-in.

## Strike cut-in, restaged
The cut-in is now a staged sequence, fitted to each model's measured bounds (`UnitView.measureBounds`, skinned pose) so tall or wide chassis (tarn-wall's shield, albatross's wings, tern's disc, legends at 110%) stay in frame. Everything (letterbox bars at 9% each, speed lines, name plate, hazard wipe, rings, portrait panel) is drawn inside the safe rectangle: the window minus `viewInsets`, so nothing covers the client's hand or top bar. The camera is composed inside the same rectangle.
1. **Wind-up (0 to 58% of the hold):** camera on the attacker's weapon side (`closeupSide`), machine about 70% of the frame height, off-centre (third left or right, behind the way it faces), name plate and both rings in the clear third opposite. The attacker steps through the first half of its melee or shoot clip (by Strike kind) while a charge core and converging sparks gather at the muzzle and thrusters glow (`charge.ts`, real-time because the world is stopped). The Operator panel slides in on the machine's outer edge: `strikeStart.operator` and `.portrait` (URL), else a faction-coloured silhouette.
2. **Timing:** STRIKE and BRACE rings (130 px class, modest) sit beside each other in the clear third, never on a machine; both stay visible all through the hold and keep their old timing maths.
3. **Defender beat (rest of the hold):** a hazard wipe cuts to the defender (same camera flank) bracing in its guard clip, mirrored layout with the BRACE ring nearest it.
4. **Impact:** wide shot of both machines (camera across the line between them, long lens), a 0.075 s hit-stop, effects scaled small / medium / large by `amount` (`STRIKE_SIZE` thresholds 150 and 350 in `runtime.ts`), shake scaled likewise and off under `reducedMotion`, damage number, fast return. `strike.kill` (or a `downed` event for the target during the impact) adds a finishing beat: the camera turns to the defender, a second explosion, 1.9 s instead of 1.0 s.
Durations follow `strikeStart.hold`; nothing is hard-coded except the 0.58 split and the impact length.
- **Bystanders** are hidden during the cut; only the machine in frame is drawn.
- **Own rings:** with `hud.strikeRings` off, `callbacks.onCutAnchors(CutAnchors | null)` reports `stage`, the safe rect, the STRIKE and BRACE ring centres and radius, the name plate, the machine rect and the hold left, in CSS pixels of the host, whenever they move.
- Strips: `node tools/scene/strikes.mjs [--only a,b] [--kill]` writes four-frame strips (wind-up, timing, brace, impact; plus kill with `--kill`) with and without a bottom inset (56 px top, 230 px bottom) to `docs/status/scene/strikes/` (ignored by git); contact sheets in `docs/status/scene/strike-sheets/`. The 13 chassis shot: albatross, tern, zephyr, kestrel-zero (Concord); tarn-wall, granite, scarp, barbican (Dominion); deepbore, weasel, cutworm, auger, gimlet (League).

### Cut-in leftovers (follow-up)
- The verdict badge (PERFECT / BRACED ...) now sits at the plate anchor (`CutAnchors.plate`), not a fixed top-left spot; on impact the plate anchor is the top-left of the safe rect.
- The hazard wipe is drawn under the plate, rings and portrait, so it never crosses a ring.
- Impact flash softened (screen flash 0.07 / 0.03 braced, hit tint 0.4); max over-240 share now 2.9% of pixels or less across all shots.
- Impact frame: camera across the line between the two machines on a long lens; both stay in frame (`strike-sheets/pair*.png`, frames 4 and 5).
- `SceneFrame.factions?: { A, B }` starts Carriers and Bastions in faction colours from the first frame (`11-carrier-faction-start.png`, League side); without it the colours are learnt from the first Sortie.
- Stealthed Sorties are more solid (opacity about 0.6) and flash less when hit (`06-ability-beam.png`, `08-stun-and-blast.png`).

## Structures: the six GLB Bastions and Carriers (replaces the block stand-ins)

`public/models/structures/manifest.json` (read-only art output) lists three Bastions and three Carriers. They load lazily like the
chassis (`src/scene/rigs/structureProvider.ts`: manifest, `GLTFLoader` with the meshopt decoder, damaged map as `flipY=false` sRGB texture).
The page preloads the match's two factions before it shows the scene (`structureAssets.ensure`); anything not yet loaded, or that fails,
keeps the old box blocks (`?models=box` forces the blocks). Each side shows its own faction's pair from `SceneFrame.factions`
(`StructureView.setFaction` requests the model; no seam change). `src/scene/structureModel.ts` is one placed instance.

- **Placement by bounds.** Models are 1:1 world units, +X toward the field. A Carrier's centre is `field line -/+ bounds.max.x`, so its front
  edge is on the field line whatever its depth (Dominion 43 deep, Concord 33, League 33). Bastions keep the frame's `x`. Side B gets a half
  turn about Y (the Concord Bastion is symmetric; Dominion and League face +X). The camera key points (`camera.ts`) use the 43-deep, 30-high
  Carrier box, so both Carriers stay in the overview at 16:9 and 4:3.
- **Gear and thrusters.** `orbit` is the only orbital map: the `gear` node (Dominion tracks, League leg cradle) is hidden, `thruster_*`
  sockets burn (additive cones, flicker), and the League hull is lowered so its underside is about 3 above the deck (it sat 6.9 up).
  Ground, storm and deep show the gear and no thruster glow. Concord has no gear and always hovers on its thrusters. `nozzle_*` main
  engines burn on every map.
- **Launch.** Units appear at `launch_start_<lane>` (the socket whose world z matches the lane, so side B's half turn is handled), at its
  deck height, with a streak to `launch_end_*` and lamps chasing along the rail (`UnitView.startLaunch(fx, lp)`).
- **Turrets and muzzles.** Each `turret_i` yaws about +Y toward its target relative to `restYawDeg`; shots and flashes start at the
  `muzzle_*` empties (twin barrels alternate), tinted by faction. Carriers' guns act as point defence.
- **Damage.** At 55% hull or less the material map swaps to `<id>-damaged.jpg` (same UVs); smoke, fire and sparks come out of random hull points.
- **Collapse and destruction.** A Bastion shakes, blasts inside, then bursts: its `piece_*` chunks and turrets are thrown out, tumble, bounce
  once with a dust ring and smoke, and burn for 14 s; smoke and fire also pour out of the roof holes under the removed turrets and the broken
  edges of the chunks, which hides the open inside faces. A Carrier blasts for 2.4 s, then its six hull sections split; on ground maps they
  crash with explosions and scorch marks, on the orbital map they fall away burning. The slow-motion beat camera for Bastions now films from
  the field side (the old side ended inside a Dominion Carrier).
- **Check.** Over-bright pixels (luminance above 240) stay under 0.5% in every structure shot (limit 12%). Hardware GL (RTX 5080,
  1600x900 High, `tools/scene/perf.mjs`): 59-60 fps rAF with the demo, 10 and 20 units; frame cost about 1.5-3 ms (the very first frame after
  load costs about 15 ms while the programs compile).
- **Defects seen** (from the art notes, all as expected): chunks are single shells, so a very close look at a landed chunk shows its inside;
  League Carrier `turret_1` has no barrel, so it only turns; there is no pitch (each turret is one mesh).

### Structure screenshots (`docs/status/scene/structures/`, `node tools/scene/shots.mjs --out structures --shot name:t:env:cam[:match|a-b]`)

- `ov-<concord-dominion|concord-league|dominion-league>-<orbit|ground|storm|deep>.png`: overview of each matchup on each map (12).
- `launch-concord-orbit`, `launch-concord-ground`: lane-level launches off the Concord catapult (`launch_start` to `launch_end`); `launch-dominion-ground`, `launch-league-orbit` are the same moment 0.9 s later with the far side's structures and inbound markers.
- `half-health-bastion-dominion`, `half-health-bastion-league`: damaged map, smoke and sparks.
- `collapse-1-charges` to `collapse-6-wreck`: Bastion collapse on the ground map; `collapse-orbit-burst`, `collapse-orbit-after` on orbit.
- `carrier-destroy-1-blasts` to `-4-wreck` (orbit), `carrier-destroy-ground-2-split`, `-4-wreck`.

### Overview framing (revised)
The overview camera frames the lanes (about two thirds of the width) plus only the first 12 units of each Carrier (bow, catapult and launch sockets); the rest of a Carrier may crop at the screen edge. The Carriers keep their 1:1 size. Camera key points: `camera.ts` `keyPoints()`.
The `storm` map is intentionally the dark-sand map: the cloud decks and lightning live in the sky dome and show in the `horizon` camera (`29-storm-lightning`); from the raised overview only the darker ground, pylons and blowing sand are in frame.

### Storm haze (overview cue)
`env.ts` `buildStorm`: three drifting ochre haze layers (y 3, 8.5, 16; one on low quality), thin over the lanes and heavy toward the field edges, lifted by lightning; plus wind-driven grit streaks, all moving +x, denser at the edges (none on low quality). Shots: `ov-*-storm.png` (3 matchups) and `storm-lane-view.png`. Storm with 20 units: about 59-61 fps, 4 ms frame cost on the RTX 5080 (ground map unchanged at 1.2 ms).

## Field scale and the commander camera (visual only; no rules or tuning changed)

The field is drawn about 1.7x longer and 1.5x wider, with the machines 0.8x as large, so a lane now reads about 27 machine heights long. Engine units, ranges, speeds and `tuning.json` are untouched.

| constant (`src/scene/util.ts`) | before | now |
|---|---|---|
| `WORLD_PER_UNIT` | 1.2 | 2.0 (field 200 world units long) |
| `LANE_W` / `DIVIDER_W` | 40 / 4 | 60 / 6 |
| `UNIT_SCALE` (`US`) | 3.3 | 2.6 |
| `LAT_REACH` (lateral reach across a lane, lat = +-1) | lane half - 5.5 | 0.8 x lane half (24) |
| `BASTION_SCALE` (stand-in), `BASTION_K` (GLB world scale) | 1.3 / 1.0 | 1.7 / 1.5 |
| `CARRIER_XS/YS/ZS` (stand-in), `CARRIER_K` (GLB world scale) | 1.45/1.45/2.45 / 1.0 | 2.03/2.03/3.43 / 1.45 |
| `BASTION_X` (fallback only) | 17.5 | 22 (the rules' `field.bastionX`; the frame's `SceneStructure.x` wins) |

- Props that were tied to the old size grew with it: lane texture (4096 px wide), env debris, rocks, skyline, storm haze and grit, deep-sea kelp, pipelines, planet-side debris; placement ring (the engine's engage radius is now multiplied by `WORLD_PER_UNIT`, which it was not before), landing marker, launch catapult start and height; structure destruction rings, scorch and explosions; beat cameras for Bastion and Carrier beats; lateral slotting in `lanes.ts` (machines spread across the 60-wide lane: front 12, fan 17-27, flank 18, Bastion clearance 15).
- The structure GLBs are enlarged through `StructureModel`'s new `wk` (world units per model unit) argument; Carriers are still placed by their bounds with the front edge on the field line.

### Commander view (`CameraPreset 'commander'`, the game's default)
- Stands behind the player's own Carrier looking up the field, player at the bottom of the screen. `viewSide: 'A' | 'B'` (Battlefield prop, `rt.setViewSide`) mirrors it for side B (the client takes `?view=b` for a mirror check; the engine's own side stays A).
- **Angled default (owner's choice).** The default is a low, angled camera just behind the player's Carrier line: about 30 degrees above the horizon, wide lens, so the player's half is big and the enemy end recedes but both Bastion pairs and the enemy Carrier's hull stay inside the area between the HUD bars. `angledFit(aspect)` in `camera.ts` searches lens, pitch, camera height and position per viewport aspect (cached) so other aspect ratios still frame both Bastion pairs. At 1600x900: lanes about 80% of the width at the near Bastion line (the near lane corners reach the screen edges), machines about 10% of screen height at the near Bastion line and about 6% at midfield. Zoom blends the pose: wheel out to the old steep whole-field overview (zoom 0.3), in to a closer, lower view (zoom 1.0; default 0.6). Fog scales with the distance to the enemy end of the field so the far end stays clear.
- Zoom 0.3-1.0x (mouse wheel, pinch, `+` / `-`), pan (right or middle button drag, two-finger drag, arrow keys when not aiming; WASD on the demo page, where those letters are free), `C` or `Home` resets. Everything is clamped to the field; zoom out raises the pitch so the whole lane stays on screen.
- Input lives in `src/scene/camInput.ts` (`attachCameraInput(el, rt, opts)`): clicks on the HUD, the minimap, veils and the Strike press-catcher never pan; a drag that moved swallows the context menu that follows it, so a right-drag never cancels a placement.
- Staged cut-ins, slow-motion beats and the end sequence layer on top as before and hand back to the player's view. Reduced motion (`setReducedMotion`) removes all automatic camera drift.
- The viewport insets are now measured from the real `.top` bar (the selector used to be `.topbar`, which matched nothing, so the field was composed under the whole top bar).
- Minimap (`src/scene/minimap.ts`, `Battlefield minimap` prop, `rt.setMinimap`): both lanes, the structures, one dot per machine by side, the camera's view on the deck as a gold quadrilateral; the player's side is always at the left; click or drag to move the view; fades out during cut-ins.
- Client mapping: placement, landing markers, unit tags, inbound markers and hit-testing all go through `projectLane` / `unprojectScreen` / `projectEntity`, so they follow zoom, pan and mirror unchanged; `FieldOverlay` refreshes its zone polygons every 40 ms while aiming; the callout feed moved down to make room for the minimap.
- The demo page has a Commander button, a Map toggle and a View A/B toggle; `?cam=commander&minimap=1&view=b`.

### Screenshots (`docs/status/scene/field-scale/`)
Real client (`node tools/scene/client-shots.mjs --url http://localhost:5298`): `client-{orbit,ground,storm}-{default,zoomed-out,zoomed-in}.png` and `client-orbit-sideB-mirror.png`. Demo page (`node tools/scene/cmd-shots.mjs --url http://localhost:5298/battlefield.html`): `cmd-*.png`.

## Camera follow (tap a deployed card)
- Tapping or clicking the body of a hand card whose Sortie is on the field makes the commander camera centre on that machine (a smooth move to a closer view at the angled pitch, the machine about 17% of screen height) and track it. The card shows "Following", the unit's tag takes a cyan accent and a strip above the hand names the target. Another deployed card switches the target; the same card, Esc, or a tap anywhere else returns to exactly the pan and zoom the player had (`rig.beginFollow / endFollow`, `rt.followUnit(id, restore)`, `MatchController.follow / unfollow`, `useMatch.following`).
- The first tap outside the card only returns the view: `MatchScreen` swallows the click that follows it, so it never places a unit, orders a tactic or fires an ability. Card buttons (ability, Strike, lane) and the minimap are not intercepted. Pan, zoom or the minimap while following ends follow and keeps the new view (a touch tap is judged on release so a pinch is not read as a tap). A downed, recalled or repairing unit ends follow automatically. Reduced motion cuts instead of easing. Works mirrored (`?view=b`).
- Tests: `tests/e2e/client-follow.spec.ts` (mouse and touch). Shots: `node tools/scene/follow-shots.mjs --url http://localhost:5299 [--touch] [--view b]` writes `docs/status/scene/follow/follow-{mouse,touch}[-sideB]-{1-before,2-following-a,3-following-b,4-after}.png`.

## Death sequences, kill-cam and retreat cards

- **Four deaths** (`src/scene/deaths.ts`): spiral (the original tumble), reactor breach (shudder, venting, arcs, implosion, then a detonation that throws the machine apart), dismember (weapon arm, head, other arm, legs give out, falls on its face, cooks off) and slam (blasted back, bounces, ploughs a trench on its back, blows up). The `downed` event may force one (`style`); otherwise the scene picks, never the same twice running (raiders lean to spiral, brawlers to slam).
- **Real parts as debris**: procedural models hand over their part groups; GLB models cut the part off the skinned mesh (`RigModel.split(bone)`, `src/scene/rigs/splitPart.ts`): the triangles that follow that bone are baked in the current pose into a plain mesh and the bone is collapsed on the model, so a torn-off arm is the machine's own arm. A breach cuts a GLB leaf-first into about 16 parts. World lengths in `deaths.ts` are scaled by `US`.
- **Kill-cam** on every downed machine: over the killer's shoulder (the scene remembers the last attacker; `downed.by` overrides), close in front, low side view or a slow orbit, chosen per death style; the first framing whose view is not blocked by a Bastion or Carrier wins. Letterbox and a slight dutch angle (off under reduced motion), slow motion (0.3x for about 1.3 s, eased back over 0.9 s, again at the climax) plus a short hit-stop on the big blows; it holds a beat past the climax and hands back. A Strike cut-in owns the camera: a kill during one (or a kill-cam running when one starts) resumes once it ends. Skipped during the end-of-match Carrier beat.
- **Kill hold**: while a kill-cam runs the game stops. Every machine and deployable except the dying machine and its killer is hidden and stands still (one already going down finishes out of sight), structures other than the killer hold fire, and tethers and guard links pause. `SceneCallbacks.onKillCam(on)` tells the game: the local match freezes its driver until the kill-cam hands back, and the HUD's unit tags and inbound countdowns hide meanwhile (`killCam` in the match store). A network match cannot stop the server's clock, so there only the field is hidden. Machines downed together take the camera in turn (up to two wait, frozen out of sight). The demo holds its script clock the same way, `seek` included (`rt.killHold`).
- **Retreat card**: the downed Operator's portrait, name and a typed-on line (`src/scene/lines.ts`, original lines by faction; `downed.line` overrides). `SceneSortie.pilot` names the Operator and `SceneSortie.portrait` takes its portrait; without one the card draws a stand-in (helmet, faction colours, cracked visor). The match client fills both from the Sortie's Operator card (`operatorArt`) and sends the engine's last attacker as `downed.by`; the demo looks its pilots up in `public/art/operators/manifest.json`.

## Joint Strike and Overdrive (JOINT-1, OVERDRIVE-1)
- Seam (all optional): `strikeStart.partner` / `strike.partner` with `joint: true`, a new `overdrive {side, seconds}` event and `SceneFrame.overdrive` (seconds left per side). `src/client/sceneAdapter.ts` fills them from the engine's `hold` / `strike` / `overdrive` events and `query.overdrive`.
- Joint Strike: the partner is staged beside the attacker (after the units' own update) for the hold and the hit; the hold camera frames the pair, both play the wind-up clip, both lit as subjects, the title reads "Joint . name", the badge "JOINT ..." and the partner lands its own beam or slash with a second shock ring. Chassis with a signature film play it for the attacker and the partner fires a bolt at the film's hit. The `strike.joint` cue is played by the client from the engine event.
- Overdrive: on the event a shock ring runs out of that side's Carrier and every machine of the side gets a ring and glow; while it lasts (event seconds, or the frame's seconds left) thrusters flare, a bright trail streams off the nozzles, a ground ring pulses under each machine, and the field tints to the side's colour (cyan for A, amber for B). It fades over the last second. The `overdrive` cue is the client's.
- Field length 130: `fieldLength` scaling already covers frames and events (the demo page runs the script as a 130-unit field with `?fieldLength=130`); checked with the overview, the commander view and a Strike cut-in at 130.
- Demo script: an Overdrive for side A at 53 s and a joint Strike (Aegis + Wraith) at 55.6-57.6 s.
- Shots: `node tools/scene/joint-shots.mjs --url <demo page>` writes `docs/status/scene/joint/`.
