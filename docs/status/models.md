# Animated models: pipeline proof on kestrel (2026-12-18)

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
| `destroyed` | 1.2 s | no | knees go, body slumps (ends in the slump) |

## Where things are
| Path | What |
| --- | --- |
| `tools/models/gen-model.mjs` | concept PNG -> textured GLB through the Hunyuan Studio HTTP API |
| `tools/rig/rig_machine.py` | normalise, skeleton, stiff weights, clips, export, pack (Blender `bpy`) |
| `tools/rig/rigs.json` | per chassis: `yaw`, `origin`, hands, joints, extra bones, claim boxes, sockets |
| `tools/rig/pack_glb.py` | stores normals, UVs and weights at reduced precision (KHR_mesh_quantization) |
| `tools/rig/slices.py`, `tools/rig/sheet.py` | cross-section printout and contact sheets, for placing joints |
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

## What the screenshots show (honest read)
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
7. Bake. No unexpected `spanning` lines; file under 2.5 MB; eight clips.
8. `node tools/models/shoot.mjs <id>` and look at all nine images: joints, tears, textures, weapon in hand, muzzle
   marker on the muzzle, nozzle markers on the thrusters, arrow pointing the way the machine faces.
9. Note the defects in this file. Stop the studio by its process id after the last chassis.
10. Privacy: `grep -a -c -i users public/models/<id>.glb` prints 0; grep the staged diff before committing.

Eight to go for the first nine (D21), each with a concept in `art/concepts/`: mistral, gannet, rampart, barbican, flint,
auger, gimlet, jackal.
Expect about 4.5 minutes of GPU and 10 to 15 minutes of joint work each.
