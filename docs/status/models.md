# Animated models: 24 chassis from concept image to animated GLB (2026-12-18, 2026-12-19)

One chassis, `kestrel`, went from its concept image to a rigged, animated, packed GLB. This page is the record and the
recipe for the other chassis. Owner: evilgouki. Decisions: PLAN D12, D20, D21, D22; style and gate: `docs/figures.md`.

**Result:** `public/models/kestrel.glb`, 1.84 MB (budget about 2.5 MB), 16,078 triangles, one 1024 px texture (JPEG),
18 bones (root, 15 body bones, `weapon_R`, `weapon_L`), eight clips, three socket nodes (`muzzle`, `nozzle_L`,
`nozzle_R`). Screenshots: `docs/status/models/kestrel-<clip>.png` and `kestrel-turnaround.png`.

| Clip | Length | Loop | What it is |
| --- | --- | --- | --- |
| `idle` | 2.0 s | yes | slow breath, small head turn |
| `walk` | 0.83 s | yes | one stride cycle |
| `jump` | 1.03 s | no | crouch, spring, tuck, land |
| `fly` | 0.63 s | yes | boost lean, legs trailing (the field's movement clip) |
| `melee` | 0.9 s | no | wind-up at 0.3 s, strike at 0.47 s |
| `shoot` | 0.7 s | no | aim at 0.23 s, recoil at 0.33 s |
| `hit` | 0.47 s | no | knocked back and recover |
| `guard` | 0.87 s | no | guard arm or shield up at 0.2 s, brace at 0.33 s; hold between 0.2 s and 0.6 s |
| `destroyed` | 1.2 s | no | knees go, body slumps (ends in the slump) |

## All nine chassis (second pass, same day)
The other eight went through the same steps, and kestrel was re-baked with them, so all nine share one clip list:
`idle, walk, jump, fly, melee, shoot, hit, guard, destroyed`. `public/models/manifest.json` (written by
`rig_machine.py` at each bake) lists for every chassis its file, forward and up axes, height, clips with durations and
loop flags, socket names, bone names, hands, and the `shoot` / `melee` kind, so the client need not hard-code any of it.

| Chassis | Size | Triangles | Extra bones | `shoot` | `melee` | Sockets beyond the nozzles |
| --- | --- | --- | --- | --- | --- | --- |
| kestrel | 1.85 MB | 16,078 | `weapon_R` rifle, `weapon_L` blade | right arm aims the rifle | left blade swing | `muzzle` (rifle) |
| mistral | 1.82 MB | 16,072 | `weapon_R` rifle | right arm aims the rifle | left punch | `muzzle` (rifle) |
| gannet | 1.84 MB | 16,085 | `weapon_R`, `weapon_L` forearm blades | left blade thrust (no gun) | right blade swing | `muzzle` (left blade tip) |
| rampart | 1.77 MB | 16,160 | `shield_L` on the left forearm | shield shove (no gun) | right punch | `muzzle` (shield face) |
| barbican | 1.83 MB | 16,145 | none (howitzer rides the chest) | torso recoil, legs braced | right punch | `muzzle` (howitzer mouth, on the chest) |
| flint | 1.80 MB | 16,147 | `weapon_R` rifle | right arm aims the rifle | left punch | `muzzle` (rifle) |
| auger | 1.78 MB | 16,082 | `drill` on the right forearm | short drill jab (no gun) | drill lunge | `drill` and `muzzle` (drill tip) |
| jackal | 1.81 MB | 16,091 | `weapon_R`, `weapon_L` hand blades | torso recoil (shoulder gun on the chest) | right blade swing | `muzzle` (gun mouth, on the chest) |
| gimlet | 1.78 MB | 16,138 | `lance` in the right hand | short lance jab (no gun) | lance lunge | `muzzle` (between the prongs) |

Every file: one 1024 px texture, nine clips, no local path inside (`grep -a -c -i -E "users|appdata"` prints 0 for
all nine and the manifest). Sheets per chassis in `docs/status/models/`: `<id>-<clip>.png` for the nine clips,
`<id>-overview-front.png` and `<id>-overview-side.png` (every clip at two moments), `<id>-turnaround.png`,
`<id>-info.json`.

**Time.** Studio: 28.6 minutes for the eight jobs, one at a time (199 to 256 s each; cutout 18 s, shape 123 to 160 s,
paint 54 to 75 s), started with 33 to 36 GB of commit charge free and about 2 GB of GPU memory in use by the desktop.
Joint placement and baking overlapped the studio run: 3 to 6 minutes a chassis once the tools below existed. Bake 25 s,
screenshots 40 s.

**What changed in the tools for this pass**
- `arm_gap` in `rigs.json`: the daylight between each arm and the body as a line per side. Under its top height a
  vertex on the body side can never follow an arm bone, and the reverse. This removed, in one key, the hip-armour and
  thigh slivers that took many claim boxes on kestrel. Read the two x values per side from `slices.py`.
- `slices.py` now centres and scales exactly as `rig_machine.py` does. Before, its printout was shifted by up to 0.07
  from the rig frame (mistral), and joints read off it landed beside the limbs.
- New spec keys: `shot` (`arm`, `mount`, `thrust`), `melee` (`swing`, `thrust`), `melee_lift`, `shot_lift`,
  `guard_hand`, `guard_lift`, `guard_bend`, `guard_roll`, `guard_yaw`, `fly_sweep`, `windup`, `notes` (copied to the
  manifest).
- Floor clearance: at every key of a grounded clip the script finds the lowest point of each arm and what it holds
  and bends that elbow in 12 degree steps until it is above the floor. It prints each correction (`floor: ...`).
  It works on the pose values directly; an earlier version that asked Blender to re-evaluate the scene silently reset
  the first key of every clip to the rest pose (check with `tools/rig/dump_clip.py <glb> walk thigh_L`).
- `tools/models/gen-batch.sh <ids>`: runs the studio jobs in turn, waits while less than 30 GB of commit charge is
  free, skips a chassis that already has a `textured.glb`. `tools/rig/look.sh <id> [yaw]`: inspect renders, contact
  sheets (`sheet_grid.png` has the measuring grid) and cross-sections in one step. `tools/rig/bake.sh <ids>`: bake,
  screenshots, local-path scan.

**Fixed on kestrel and carried to all nine:** `fly` now leans further and sweeps both arms back, so held weapons
trail; the `melee` wind-up cocks the arm back and low instead of up through the shoulder wing; in `destroyed` the
elbow bends so the weapon rests on the floor instead of sinking into it.

**Defects seen in the sheets (all nine)**
- All: arms are short under large shoulder armour, so elbow bends read weakly; `hit` tips the head far back; dark
  sole plates show from behind in `fly`; the studio's surface is soft up close.
- kestrel: `shoot` recoil points the rifle a few degrees above level; about 60 triangles span the blade housing and
  upper arm where the mesh is fused.
- mistral, flint: no blade on the concept, so `melee` is a bare left punch. In `fly` the rifle still points mostly
  down rather than trailing flat.
- gannet: the wing binders are rigid with the torso, so a raised arm (`guard`, `shoot`) passes close in front of
  its binder; about 45 triangles a side stretch slightly where each blade meets the hand.
- rampart: the shield is fused to the shoulder armour in the generated mesh (65 triangles span chest and shield), so
  a thin web stretches there when the shield swings in `guard`, `shoot` and `fly`; small at game distance. `shoot`
  is a shield shove, not a shot.
- barbican: the howitzer barrel does not elevate; `shoot` is only torso recoil.
- auger: the drill does not spin in any clip (spin the `drill` node in the client); `shoot` is a shorter repeat of
  `melee`.
- jackal: as barbican for the shoulder gun; the left blade is idle except in `guard`.
- gimlet: the lance shaft runs through the right forearm in the generated mesh (48 triangles span forearm and
  lance; no visible stretch because the hand does not turn). At rest the prong tips sit on the floor. In `fly` the
  lance swings to vertical, prongs below the feet. `shoot` is a shorter repeat of `melee`.

## Fifteen more chassis (third pass, 2026-12-19): 24 in all
Same studio job, same nine clips. Combined turnaround: `docs/status/models/all-turnarounds-24.png`
(`python tools/models/combine.py turnarounds`). Every manifest entry now also carries `closeupSide` (`left` / `right`:
the weapon side, from `closeup_side` in the rig entry, else the shooting hand, else the melee hand).

| Chassis | Size | `shoot` | `melee` | `guard` | Seen in the overview, melee, shoot and guard sheets |
| --- | --- | --- | --- | --- | --- |
| harrier | 1.79 MB | right rifle | right thrust | left arm | thin sliver between rifle hand and right thigh from behind in shoot (16 fused triangles); recoil lifts the rifle above level |
| tern | 1.83 MB | right long rifle | right thrust | left arm | sensor disc rigid with the head; rifle grip fused to the forearm (42 triangles), no visible tear |
| zephyr | 1.85 MB | right rifle | right thrust | left arm | pod ring rigid with the torso; small stretched patch at the right elbow |
| albatross | 1.82 MB | right wrist gun | right forearm swing | left arm | wings rigid with the torso, no arm clipping in melee or guard; no held weapon |
| kestrel-zero | 1.82 MB | right long rifle | right thrust | left arm | binders rigid; rifle climbs about 25 degrees at the recoil frame |
| basalt | 1.79 MB | left shoulder check | right punch | left arm | clean |
| redoubt | 1.79 MB | right rifle | shield shove | shield swings across | shield separate from the shoulder, fused only at the grip; clean after narrowing the rifle claim |
| scarp | 1.80 MB | right rifle | left blade swing | blade arm | clean after keeping the rifle claim off the right foot; blade fused to forearm armour (13 triangles to chest, not visible) |
| granite | 1.81 MB | left shoulder check | right punch | left arm | clean |
| tarn-wall | 1.79 MB | shield shove | right punch | shield swings across | shield separate from the shoulder, fused at the grip (109 triangles hand/shield, rigid enough); the shove reads small |
| mattock | 1.77 MB | left shoulder check | hammer swing | left arm | hammer rigid with the right forearm (no wrist); clean |
| weasel | 1.79 MB | right wrist gun | right punch | right arm | left forearm is welded to the left hip pod (96 triangles), so every action uses the right arm; the weld shows a little in walk |
| cutworm | 1.78 MB | rack recoil (`mount`) | left punch | left arm | rack rigid with the chest, muzzle at the rack face; clean |
| rivet | 1.79 MB | left shoulder check | claw swing | left arm | one claw tip was welded to the right thigh: 19 triangles cut, small hole not visible |
| deepbore | 1.80 MB | drill jab | drill lunge | left arm | drill housing was welded to the right thigh: 83 triangles cut; `drill` node as on auger |

New in this pass:
- `python tools/rig/template.py <params.json>` writes a whole `rigs.json` entry from a few measurements (centre, joint
  heights, arm offsets, the arm/body gap, head box). It replaces the entry, so keep the params file and re-run it.
- `shot: "check"` is a shoulder check for chassis with no gun; put the `muzzle` socket on that shoulder.
- `arm_gap.stop`: height under the hands where the arm/body rule ends (default hand end minus 0.08), so the rule
  does not slice wide feet.
- `cut: [[boneA, boneB], ...]` deletes triangles spanning two bones the shape stage welded together. Use it only when
  the `spanning` line names a weld that shows as a stretched sliver.
- `bash tools/rig/bake.sh <ids>` bakes, takes the screenshots and builds `art/models/raw/<id>/review.png` (melee, shoot
  and guard stacked). Look at that sheet as well as `<id>-overview-front.png`: most defects only show there.
- `bash tools/models/commit.sh "<subject>"` stages only the model paths, greps the staged diff and scans every GLB and
  the manifest for a user name or home path, then commits.
- Before starting the Hunyuan studio also check the audio studio (port 7890): wait while it has a running or queued job.

Time: 15 studio jobs ran back to back in 50 minutes (about 200 s each). Rigging took 5 to 12 minutes per chassis
(one or two bakes of about a minute, plus looking at the sheets). Nothing fused at a shield; three welds elsewhere
(weasel hip pod, rivet claw, deepbore drill housing) were handled in the rig, not by regenerating.

## Where things are
| Path | What |
| --- | --- |
| `tools/models/gen-model.mjs` | concept PNG -> textured GLB through the Hunyuan Studio HTTP API |
| `tools/rig/rig_machine.py` | normalise, skeleton, stiff weights, clips, export, pack (Blender `bpy`) |
| `tools/rig/rigs.json` | per chassis: `yaw`, `origin`, hands, joints, extra bones, claim boxes, sockets |
| `tools/rig/pack_glb.py` | stores normals, UVs and weights at reduced precision (KHR_mesh_quantization) |
| `tools/rig/slices.py`, `tools/rig/sheet.py`, `tools/rig/look.sh` | cross-section printout and contact sheets, for placing joints |
| `tools/rig/bake.sh`, `tools/rig/dump_clip.py` | bake + screenshots + path scan; print one bone's keys from a GLB |
| `tools/models/gen-batch.sh` | several studio jobs in turn, with the commit-charge check |
| `public/models/manifest.json` | per chassis: file, axes, height, clips, sockets, bones, weapon kinds |
| `tools/models/preview.html`, `tools/models/shoot.mjs` | stand-alone three.js viewer and the screenshot script |
| `art/models/raw/<id>/` | studio output and inspect renders (git-ignored; `job-log.txt` there holds local paths) |
| `public/models/<id>.glb` | the game asset |

`rig_machine.py` and `pack_glb.py` are copies from the sibling project assembly-forge (`tools/rig/`, same author), not
imports. Changes made here: repo paths; export frame (+X forward, helmet top at 4.0 units, origin between the feet, as
`src/scene/rigs/modelProvider.ts` states); scene frame rate set to 30 (the exporter otherwise times every clip at 24);
`origin`, `aim_lift` and `sockets` keys; sole plates; a report of triangles that span unrelated bones; no `extras` in
the export. Meshes are made with Tencent Hunyuan3D under the Tencent Hunyuan non-commercial community licence, which
this non-commercial project satisfies.

## Commands (run from the repo root, one chassis `<id>`)
```
# 0. before any GPU work (PowerShell): free commit charge, ports, GPU memory
$os = Get-CimInstance Win32_OperatingSystem; "{0:N1} GB commit free" -f ($os.FreeVirtualMemory/1MB)
Get-NetTCPConnection -LocalPort 7860 -State Listen -ErrorAction SilentlyContinue
nvidia-smi --query-gpu=memory.used,memory.total --format=csv,noheader

# 1. start only the Hunyuan studio and keep its process id (PowerShell)
$p = Start-Process node -ArgumentList 'server.js' -WorkingDirectory 'C:\Claude Code Projects\3D Model Generation' `
     -WindowStyle Hidden -PassThru; $p.Id | Out-File -Encoding ascii "$env:TEMP\hunyuan-studio.pid"

# 2. concept -> cutout -> shape -> paint (one studio job; files land in art/models/raw/<id>/)
node tools/models/gen-model.mjs <id>

# 3. place joints (repeat until the renders look right), then bake
%USERPROFILE%\Hunyuan3D-2.1\.venv\Scripts\python.exe tools\rig\rig_machine.py <id> --inspect
%USERPROFILE%\Hunyuan3D-2.1\.venv\Scripts\python.exe tools\rig\slices.py <id> 0.03
%USERPROFILE%\Hunyuan3D-2.1\.venv\Scripts\python.exe tools\rig\sheet.py <id>
%USERPROFILE%\Hunyuan3D-2.1\.venv\Scripts\python.exe tools\rig\rig_machine.py <id>     # writes public/models/<id>.glb

# 4. screenshots (docs/status/models/<id>-*.png)
node tools/models/shoot.mjs <id>

# 5. when the last chassis of the session is through the studio: stop that one process by id
Stop-Process -Id (Get-Content "$env:TEMP\hunyuan-studio.pid")
```
From Git Bash the Python is `"$USERPROFILE/Hunyuan3D-2.1/.venv/Scripts/python.exe"`; set `PYTHONIOENCODING=utf-8`.
Never stop node by image name: it kills every studio and other agents' servers.

## Parameters used
| Stage | Setting |
| --- | --- |
| Studio job | `mode: 'image'`, `removeBg: true`, `cutBase: true`, `texture: true` |
| Shape (Hunyuan3D 2.1) | `octree: 384`, `steps: 50`, `guidance: 5` (default), `faceCount: 16000`, `seed: 1234` |
| Paint (Hunyuan3D 2.0) | `texRes: 1024` |
| Rig | 30 frames a second, blend band 0.012 body units, helmet top at 4.0 units, material metallic 0 / roughness 0.5 |
| Export | JPEG texture quality 88, NLA tracks as clips, no extras, then `pack_glb.py` |

The base came off at the shape stage ("base cut at 5%"), which is what the donor does: there is no base node in the
GLB, and the game draws its own ground marker. The cut leaves the soles open, so the rig step adds a dark plate inside
each foot.

## Time and memory (RTX 5080, 16 GB)
| Stage | Time |
| --- | --- |
| Studio start | 3 s |
| Cutout | 18 s |
| Shape (model load, 50 steps, volume decode, cleanup) | 160 s |
| Paint | 75 s |
| Whole studio job | 256 s |
| `--inspect` renders | about 5 s a pass (several passes were needed) |
| Bake, export and pack | about 3 s |
| Screenshots | about 3 s |
| Joint placement by hand | about 10 minutes for this first one |

- Commit charge: 33.5 GB free of 81 GB when the job started, below the 40 GB the notes ask for. The shape stage still
  passed; the page file is system-managed and can grow. Treat 40 GB as the safe figure and close what you can first.
- GPU memory: 4.1 to 4.7 GB was already in use by desktop apps before the job, 2.3 GB after it. The peak during shape
  and paint was not sampled; the donor notes say each stage uses most of the card, so nothing else may use the GPU.
- Sizes: `textured.glb` 1.87 MB raw, `shape.glb` 0.30 MB; after rigging 2.87 MB of buffer data, 1.84 MB packed.

## How the joints were placed
All coordinates are in the script's body frame: the machine faces -Y, its left is +X, up is +Z, soles on z = 0,
the whole mesh (crest and weapons included) 1.0 tall. The grid renders are in the same frame, 0.05 a square.

1. **Yaw first.** Run `--inspect` with no entry: it renders `rig_grid_front/side/top.png` with an automatic turn. The
   automatic turn was wrong here (-159 degrees: backwards and 22 degrees skewed). In the top view measure the angle of
   the line through the two shoulder tips and correct it; kestrel's raw mesh needed `yaw: 0`. Check that both shins and
   both arms sit at the same depth in the top view.
2. **Read the body off the slices.** `slices.py` prints, per height band, which x intervals the mesh fills and their
   depth. Gaps between intervals are the daylight between arm and body and between the legs: they give the arm and leg
   centre lines, the height of the armpit (where the arm interval joins the body, z 0.48 to 0.51 here) and the crotch.
3. **Joints.** Put each joint on the centre line of its part at the height where the armour has a seam: shoulder just
   inside the shoulder armour's underside, elbow at the dark ring, wrist above the fist, hip at the top of the thigh
   block, knee behind the knee pad, ankle above the foot, toe at the front of the sole. `head_top` is the top of the
   helmet, not the crest (it sets the 4.0 unit scale; kestrel's crest tip ends at 4.55).
4. **Claims** hand a box of vertices to one bone before the nearest-bone rule runs; the first matching box wins. In
   this order: a foot that the weapon box would catch; the held weapon; the forearm blade; a strip of leg the hand bone
   would grab; the head, then its crest; everything above the armpit height to the chest (shoulder armour, wings and
   back unit ride the chest so they do not swing with the arm); the lower back unit to the chest; the torso core to
   chest and pelvis; the crotch plate to the pelvis.
5. **Extra bones** `weapon_R` (child of the hand) and `weapon_L` (child of the forearm, because the blade is mounted on
   it), and **sockets** `muzzle` on `weapon_R`, `nozzle_L` / `nozzle_R` on the chest.
6. **Check** with `--inspect` again: `rig_joints_*` (skeleton over the texture), `rig_weights_*` (one colour per bone),
   `rig_pose_*` (key poses), tiled by `sheet.py`. Then read the bake's `spanning a / b: n triangles` lines: any pair
   that is not an elbow, wrist or a weapon against its own hand is a sliver waiting to happen, and the printed box
   says where to add a claim.

## What went wrong, and the fix
| Problem | Fix |
| --- | --- |
| Automatic yaw backwards | `yaw` set by eye from the top view |
| A sheet of triangles stretched from the right foot to the raised rifle | the rifle's claim box caught the outer edge of the foot: a `foot_R` claim goes first, and the low part of the rifle box stops at y -0.12 |
| A thin dark sliver from the raised blade arm down to the left knee | the hand bone was the nearest bone for the outer edge of the knee pad: two small `shin_L` / `thigh_L` claims |
| Torso flanks followed the upper arms and thighs (61 spanning triangles) | torso core claimed to chest (z 0.44 to 0.50) and pelvis (z 0.40 to 0.44) |
| Rifle pointed 45 degrees up when aiming (the donor lifts the arm 80 degrees) | new `aim_lift` key; 46 degrees levels this rifle, which already points forward and down |
| Clips ran 25% slow (idle 2.5 s) | the exporter uses the scene rate, 24 by default: the script now sets 30 |
| Model stood 0.64 units off centre | new `origin` key: the body-frame point between the feet |
| Hollow feet seen from behind in `fly` | a dark plate inside each sole (hole filling fails: the mesh is split at every UV seam) |
| The GLB carried a temporary file path with the home folder in its `extras` | custom properties removed, `export_extras` off, and the script fails if the file contains a user path |
| Screenshot times were off by one frame, then rows looked the same | frame n is at n / 30 s; moments in `shoot.mjs` corrected |

## What the kestrel screenshots showed after the first pass
The first three defects below were fixed in the second pass (see the top section).

Good: textures intact in every clip; limbs bend at shoulder, elbow, hip, knee and ankle; the rifle stays in the right
hand and the blade on the left forearm in all eight clips; the muzzle marker stays on the muzzle; no tears or collapsed
parts; feet stay planted in `idle`, `shoot`, `hit`.

Defects still there:
- `melee` wind-up: the blade arm swings up and back through the left shoulder wing and beside the back unit. The wing
  rides the chest, so the two pass through each other for about 0.15 s.
- `fly`: the rifle and the blade hang straight down instead of trailing, and the dark sole plates are plainly visible
  from behind.
- `destroyed`: the rifle tip sinks through the floor in the final slump.
- `shoot`: at the recoil frame the rifle points a few degrees above level.
- `hit`: the head tips far back, so the crest lies almost flat for a moment.
- The arms are short (the upper arm is mostly hidden under the shoulder armour), so the elbow bend reads weakly.
- About 40 triangles still span the blade housing, the upper arm and the underside of the shoulder armour, where the
  mesh is fused. They stretch a little when the left forearm moves; not visible at these sizes.
- The surface is the studio's: soft panel lines up close and mottled grey shading on white armour.

## For the scene (not changed here)
`src/scene/rigs/glbProvider.ts` will show this file but not animate it yet:
- it keeps only `gltf.scene`, so the eight clips are dropped; the provider needs the `animations` array and a mixer;
- it copies with `clone(true)`; a skinned model must be copied with `SkeletonUtils.clone` or copies share one skeleton;
- its comment gives `/assets/models/`; the file is at `public/models/kestrel.glb` (URL `models/kestrel.glb`);
- recompute normals on load as `tools/models/preview.html` does (port of the donor's `smoothNormals`), or the armour
  looks faceted;
- the file uses KHR_mesh_quantization only (three.js reads it natively); no meshopt.
The model already matches the seam's frame: +X forward, +Y up, origin between the feet, helmet top at 4.0, with
`muzzle` and `nozzle_*` nodes that follow the bones.

## Checklist for each remaining chassis
1. Concept passes the gate in `docs/figures.md`, and the rig pose in particular: daylight between each arm and the
   body, weapon clear of the leg, nothing across the torso, full base in frame on white.
2. Commit charge checked (40 GB free wanted), port 7860 free or the studio already yours, no other GPU job.
3. `node tools/models/gen-model.mjs <id>`; the log must say `base cut at N%` and `shape: 16000 faces`.
4. `--inspect` with `{"<id>": {}}` in `rigs.json`; set `yaw` from the top view; confirm no base is left under the
   soles and no limb is fused to the body. If one is, regenerate the concept (another seed with `--seed`, or a new
   image); do not fight it with claims.
5. `slices.py`, then fill `origin`, `main_hand` (the melee arm), `shot_hand`, `shot` (`arm`, or `mount` for a shoulder
   or hip weapon), `joints`, `bones`, `claims`, `sockets`. Start from the kestrel entry and move the numbers.
6. `--inspect` and `sheet.py` until the weight colours follow the armour and the key poses hold together; set
   `aim_lift` so the weapon is level in `rig_pose_shoot10_side.png`.
7. Bake. No unexpected `spanning` lines; file under 2.5 MB; nine clips; read the `floor:` lines.
8. `node tools/models/shoot.mjs <id>` and look at the two overview sheets and the turnaround (then single clips as needed): joints, tears, textures, weapon in hand, muzzle
   marker on the muzzle, nozzle markers on the thrusters, arrow pointing the way the machine faces.
9. Note the defects in this file. Stop the studio by its process id after the last chassis.
10. Privacy: `grep -a -c -i users public/models/<id>.glb` prints 0; grep the staged diff before committing.

All nine of the first set (D21) are done. For a new chassis: steps 3 to 8 are `bash tools/models/gen-batch.sh <id>`,
`bash tools/rig/look.sh <id> 0` (then write the entry: copy the nearest existing one, set `arm_gap` first), and
`bash tools/rig/bake.sh <id>`. Give every chassis a `muzzle` socket even without a gun, and say in `notes` what
`shoot` and `melee` are. Expect about 4 minutes of GPU and 5 minutes of joint work.

## Structures: three Bastions and three Carriers (2026-12-19)

Six static, textured structure models built from the approved concepts in `art/concepts/structures/`
through the same local studio as the chassis. Nothing is wired into the scene: the scene reads
`public/models/structures/manifest.json`. Contact sheet: `docs/status/models/structures-turnaround.png`
(per row: four turnaround views with socket dots, red = muzzles, green = other sockets; then the
half-health texture; then the collapse set pulled apart).

| id | GLB | damaged map | triangles | size x / height / z | chunks | turrets | hideable gear |
|---|---|---|---|---|---|---|---|
| concord-bastion | 1.85 MB | 0.33 MB | 24000 | 14.6 / 7.8 / 16.0 | 8 | 4 twin | none |
| dominion-bastion | 1.84 MB | 0.30 MB | 24000 | 16.0 / 8.7 / 14.6 | 8 | 4 single + howitzer | none |
| league-bastion | 1.85 MB | 0.29 MB | 24000 | 16.0 / 9.1 / 13.3 | 8 | cannon + rocket pod | none |
| concord-carrier | 2.86 MB | 0.81 MB | 34570 | 33.0 / 36.0 / 81.0 | 6 | 6 | none (hovers, stand removed) |
| dominion-carrier | 3.42 MB | 0.98 MB | 40000 | 43.2 / 26.0 / 56.0 | 6 | 4 | `gear` = four track units |
| league-carrier | 3.35 MB | 0.87 MB | 40684 | 33.0 / 34.9 / 74.4 | 6 | 3 | `gear` = leg cradle |

Sizes were set against the procedural structures in `src/scene/structures.ts` and `src/scene/util.ts`:
Bastion footprint 16 units (the old octagon at `BASTION_SCALE`), Carrier at most 83 across the two lanes
and 33 deep (`CARRIER_HALF_X` x 2). The Dominion Carrier is drawn nearly square, so it is 56 across and
43 deep: place it by its `bounds` with the front edge on the field line.

### Steps

1. Start the studio as in the chassis section (commit charge and ports 7860 / 7890 checked first; pid kept).
2. Generate, one job at a time (about 3 min each: cutout 15 s, shape 115 s, paint 55 s):
   `node tools/models/gen-model.mjs structures/<id> --no-cut-base --faces 40000 --tex 2048` for Carriers,
   `--faces 24000 --tex 1024` for Bastions. Output: `art/models/raw/structures/<id>/textured.glb`.
   `--no-cut-base` matters: the base cutter would slice the tracks, the cradle and the bunker plinth.
3. Inspect and measure: `bash tools/models/structures/look.sh <id>` writes top / front / side views with a
   1-unit grid in the build frame (+X toward the field, +Y lateral, +Z up; glTF out is x, z, -y) and four
   perspective views; `python tools/models/structures/crop.py <id> <top|front|side> h0 v0 h1 v1 [scale]`
   enlarges a region. Shapes already in the table are drawn over the views, so re-run to check them.
4. Fill the entry in `tools/models/structures/structures.json`: `yaw` (front toward +X), `length`,
   `max_depth`, `remove` (Concord display stand), `gear` (+ `gear_what`), `lift`, `turrets`
   (`take` cylinders `{"c":[x,y,r],"z":[z0,z1]}` or boxes `{"b":[lo,hi]}`, `pivot`, `muzzles`, `role`),
   `sockets`, `pieces`, `piece_weights`, `damage`.
5. Build and render a check image: `bash tools/models/structures/build.sh <id>` (Blender module from the
   `%USERPROFILE%` studio environment). `build_structure.py` labels triangles by centre, splits the hull
   into chunks by k-means with a jagged wobble, separates turrets and gear, sets origins, adds socket
   empties, colour-matches the painted map to the concept (gain 1.2 to 1.45; the paint stage comes out
   dark), writes the damaged map on the same UVs (soot with streaks, cracks, holes with glowing rims,
   placed at random surface impacts in 3D), exports, packs with `tools/rig/pack_glb.py` and writes the
   manifest entry. About 60 s per Carrier, 30 s per Bastion.
6. Contact sheet of everything: `<python> tools/models/structures/sheet.py`.

### Node layout (same in every file)

`<id>` root, `hull` (empty) with `piece_0..n` meshes, `turret_i` meshes with `muzzle_i` / `muzzle_i_k`
empties as children, `gear` mesh where present, and socket empties on the root. Carriers carry `bridge`,
`nozzle_k` (main engines), `thruster_k` (underside), `catapult_start` / `catapult_end` (along the drawn
deck stripe) and `launch_start_0|1` / `launch_end_0|1` (across the hull at the lane centres z = -22 / +22,
pointing at the field). Bastions carry `core` plus `emitter` (Concord) or `dome` (Dominion).

### Defects and limits (seen on the contact sheet)

- No holes, torn faces or melted areas were found on any of the six; none was regenerated.
- The meshes are single shells: collapse chunks are open at the break and show their inside faces
  (materials are double-sided). Fine for a scatter under smoke; not for a slow close-up.
- Turret cuts follow triangle centres, so the cut ring under each turret is slightly ragged and the roof
  has a hole under each turret once the turret is removed (only visible in the collapse).
- league-carrier `turret_1` was generated as a flat cap without a barrel. Fixed in the table, not by hand:
  its entry has `"copy": {"from": 0, "shape": [...], "yaw": 90}`, which duplicates turret_0's dome and barrel
  (same UVs, so the same paint and damage), turns the copy to point at the bow and gives it to `turret_1`;
  `muzzle_1` sits at the new barrel tip. Close view: `docs/status/models/league-carrier-turret1.png`.
- The concord-carrier side turrets (0, 1, 4, 5) now carry two muzzle sockets each (`muzzle_i_0`, `muzzle_i_1`),
  one per barrel; read the names from the manifest's `muzzles` list.
- Small barrels are lumpy at this triangle budget (Dominion Carrier guns most of all).
- The damaged map is procedural (about a third of the surface sooted, 24 to 70 impacts). Ember dots read
  as a regular speckle up close. It is heavier than the drawn `*-bastion-collapsed.png` guides, which
  were used as a look reference only, not as geometry.
- The Concord Carrier floats 5 units up with its stand deleted; on the League Carrier with `gear` hidden
  the hull bottom is 6.9 above the origin (`hullUnderside`).
- Dominion Carrier does not span both lanes (56 of 83 units); see the size note above.

## Fix pass (2026-12-23)

No studio runs: every fix is in the rig table or the scripts, then a rebake (`bash tools/rig/bake.sh <ids>`).

- **weasel, forearm welded to the hip pod: fixed.** `"cut": [["forearm_L","thigh_L"],["hand_L","thigh_L"]]` removes
  the 92 welded triangles, so the left arm swings free and `guard` is a left forearm block again (`guardHand` is now
  `L` in the manifest). A speck of two or three loose triangles floats by the forearm in `guard`; not visible at
  game size. Images: `weasel-guard.png`, `weasel-overview-front.png`, `weasel-walk.png`.
- **rampart, white glare baked into the texture: fixed in the map.** New table option
  `"retouch": {"dehighlight": 0.42, "regreen": ["shield_L"]}`: cool white texels (the paint stage's glare, about
  26,000 texels on the shield face, chest, shoulders and back) are repainted in the map's own median armour green;
  warm texels (bone trim, brass) are kept. On the shield bone the brown the paint stage invented for the shield's
  inner face is turned to the same green. Image: `rampart-turnaround.png`. The chest chevron came out cool white in
  the paint, so it went with the glare. The scene's tone-down (`ALBEDO_CAP` for rampart in
  `src/scene/rigs/glbProvider.ts`) is no longer needed.
- **Clips, all 24 rebaked:** `shoot` (arm type) no longer throws the barrel up at the recoil frame: the arm gives
  3 degrees while the chest rocks back 5 (`kick_dip` in the table to tune one chassis); kestrel-zero's aim was also
  lowered (`aim_lift` 31). `hit` keeps the head level (chest back 12 degrees, chin tucked 6) instead of tipping the
  crest flat. `fly`: mistral and flint sweep the rifle arm further back (`fly_sweep` 66) so the rifle trails;
  gimlet holds the lance forward and low (`fly_sweep` -8) instead of swinging it to vertical.
- **Exporter bug found and fixed in both pipelines:** a texture edited in Blender was saved beside the model but the
  export still wrote the studio's packed original. `rig_machine.py` and `build_structure.py` now unpack the original
  first. For the six structures this means the colour match to the concept (gain 1.2 to 1.45) had not reached the
  GLBs: they were darker than their own damaged maps. All six were rebuilt; the base maps now match.

Still open: barbican and jackal shoulder guns do not elevate; auger and deepbore drills do not spin (spin the
`drill` node in the client); short arms under large shoulder armour; gannet's rigid wing binders.

