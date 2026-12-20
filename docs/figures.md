# Figure style (locked 2026-12-18)

The single source for how Rigs look in concept images, card art and 3D models. The owner picked sheet A of the audition ("2.8 is right. Nice work!"). Every prompt, edit request and agent brief checks against this file. Prompts describe machines in measurements and materials only; the banned word list is KB rule 23 and is not copied here. In prompts a Rig is a "piloted war machine" (KB rule 15).

## Reference
`art/audition/A-2.8-heads.png` (three approved machines: Concord assault, Dominion defender, League siege). Attach it to the first message of every Gemini chat and ask for "the same proportions, materials and paint finish as the attached image". If the upload is refused, open the audition chat (URL in `docs/status/art-log.md`) and continue there, so the reference is already in context.

## Measurements
- Total height about 2.8 head-heights.
- Head unit about 35% of total height, with a narrow glowing visor and a sensor crest; never a face, never round eyes.
- Shoulders about 1.8 times the head's width, heavy armour blocks or binders.
- Deep chest with a cockpit hatch; chin to waist about 0.75 of a head.
- Legs about one head long, thick, with large armoured feet in a wide planted stance.
- Thruster pack on the back; weapons oversized (a rifle about as long as the shoulders are wide).
- Finish: painted hard-plastic model look, crisp panel lines, vents, rivets, small hazard stripes, matte realistic paint with edge highlights. Serious military hard-surface design.
- No logos, emblems, text or human faces. Original designs only (`docs/setting.md` section 5).

## Prompt forms
**Concept for a 3D model** (one machine per image, neutral enough for image-to-3D):
> Create an image with the same proportions, materials and paint finish as the attached image. One original piloted war machine, a highly detailed painted hard-plastic model figure about 2.8 head-heights tall: a large armoured head unit about 35% of its total height with a narrow glowing visor and a sensor crest, very broad armoured shoulders about 1.8 times the head's width, a deep chest with a cockpit hatch, short thick legs about one head long with large armoured feet in a wide planted stance, a thruster pack on the back. <chassis description: faction colours, silhouette, weapons>. Rig pose: standing straight with feet at shoulder width, both arms hanging about 30 degrees out from the body with clear empty space between each arm and the torso and hips, the held weapon upright beside the leg and not touching it, nothing crossing in front of the body, shield (if any) held out to the side. No part thinner than a tenth of the head's width. Three-quarter front view. Crisp panel lines, vents, rivets and small hazard stripes, matte realistic paint with edge highlights. No logos, no emblems, no text, no human faces. Standing on a plain black round base, pure white background, full figure in view with margin.

**Card art sheet** (six cards per image, PLAN D13): a 3 x 2 grid of six separate portrait panels with thin white gutters, each panel one machine in a dynamic action pose (boosting, firing, slashing) against a painted battle backdrop in its faction's light, same proportions and finish, no text, no borders drawn inside panels. Sliced by `tools/art/slice-sheet`.

## From concept to animated model (PLAN D21)
Pipeline donor: `assembly-forge/docs/figures.md`, `tools/rig/rig_machine.py`, `rigs.json`, `pack_glb.py`; runtime donor `virtually-off/src/mech.ts` and `src/smoothNormals.ts`. Stages: rig-pose concept (above) -> cutout -> Hunyuan 2.1 shape at 16k faces with the base removed -> 2.0 paint at 1024 -> `rig_machine.py <id> --inspect` (grid, joint and weight renders) -> hand-placed joints, yaw and weapon/shield `claims` in `rigs.json` -> `rig_machine.py <id>` bakes the clips `idle`, `walk`, `jump`, `fly`, `melee`, `shoot`, `hit`, `destroyed` and packs the GLB (about 1.7 MB). Rigs boost rather than walk: the field uses `fly` for movement, `idle`, `shoot`, `melee`, `hit`, `destroyed`. Known failure modes: arms fused to hips or skirts, a weapon fused to a foot, a base fused under the soles (regenerate the concept rather than fight it). One GPU job at a time; shape needs about 40 GB of free commit charge.

## Gate (per image, KB rules 7 and 13)
For model concepts also check the rig pose: daylight visible between each arm and the body, weapon not touching the leg, nothing crossing the torso.
The owner approved `art/audition/A-2.8-heads.png` by eye, so a side-by-side with it is the standard. Measured on it and on the first passing concept: head unit including its crest 32-38% of total height, helmet alone at least 24%, hip to sole no more than about a third of total height. Gemini drifts to a taller body in single-machine images (first batch of nine, kept in `art/concepts/v1-tall/`); the fix that works is a correction request on the image ("the head unit is too small: make it twice as large so it is 35% of the total height, shorten the legs to one head long and the torso to three quarters of a head"). Also check shoulder-to-head width (1.6-2.0), count limbs and weapons against the chassis description, no text or emblems, full figure and base in frame, white background for model concepts. Judge the image, not the prompt. Check each batch against `docs/setting.md` section 5.

## Faction design language: must stay original
Each faction's head is a signature that keeps it clear of existing designs (`docs/setting.md` section 5). Check every new machine against its row.
- **Concord (standard: kestrel, mistral, gannet):** white helmet with cobalt blocks, a narrow cyan visor slit and a swept sensor crest or blade fin. No V-shaped forehead crest with a chin guard.
- **Dominion (standard: rampart, barbican, flint):** a blocky dark green helmet with bone-white edges and one amber lens set in a visor, plus a low crest block. No spiked shoulder.
- **League (Vesper):** an angular, faceted wedge helmet with flat planes and hard edges, wider than it is tall, with a forward-swept brow. One wide horizontal magenta visor slit spanning the face, plus two small swept-back blade antennae on the sides of the helmet (they count toward head-unit height). NO rounded dome, NO round lens, NO single centre eye, NO centre fin or horn. Body: no ribbed hoses or exposed cables, no round spiked shoulders (shoulders are flat angular slabs), about 50% crimson, 40% gunmetal, 10% orange hazard markings, worn salvage feel through bolted plates and mismatched panels.

## Liveries
Each faction keeps its light colour and one trim colour on all three chassis; body colour differs per chassis.

| Chassis | Faction | Livery (share of painted area) |
|---|---|---|
| kestrel | Concord | white 70%, cobalt blue 25%, gold 5% (standard livery) |
| mistral | Concord | cobalt blue 65%, white 25% (chest centre, forearms, shins), gold 10% |
| gannet | Concord | light warm grey 60%, deep teal 30% (shoulders, wing binders, shins), gold 10%; blades stay cyan |
| rampart | Dominion | dark green 75%, bone 15%, brass 10% (standard livery) |
| barbican | Dominion | bone / pale sand 65%, dark green 25% (shoulders, shins, howitzer mount), brass 10%; barrel dark steel |
| flint | Dominion | olive brown (khaki drab) 65%, dark green 20% (helmet, shoulders), bone 5%, brass 10% |
| auger | League | crimson 50%, gunmetal 40%, orange 10% (standard livery) |
| jackal | League | charcoal gunmetal 65%, crimson 25% (helmet, chest centre, shoulder slabs), orange 10% |
| gimlet | League | burnt orange 55%, gunmetal 35%, crimson 10% (helmet crown, knee plates); hazard stripes black on orange |
| harrier | Concord | ink navy 55%, white vanes and chest 35%, gold 10% |
| tern | Concord | pale ice-blue grey 60%, white 25%, cobalt bands 10%, gold 5% |
| zephyr | Concord | warm ivory 50%, gold 30%, cobalt halo ring and bands 20% |
| albatross | Concord | white upper body 50%, cobalt lower body and wings 40%, gold 10% |
| kestrel-zero | Concord | unpainted primer grey-white 85%, one cobalt chest stripe 5%, gold 5%, bare steel 5% |
| basalt | Dominion | slate stone-grey 65%, dark green 20%, bone 5%, brass 10% |
| redoubt | Dominion | russet brown 55%, dark green 30% (hood, shield), brass 15% |
| scarp | Dominion | charcoal-green 55%, bone diagonal stripes 30%, brass 15% |
| granite | Dominion | warm rose-pink granite grey 60%, dark green 25% (fists, forearms), brass 15% |
| tarn-wall | Dominion | dark green 50%, bone 25%, polished brass 25% |
| mattock | League | rust crimson-brown 45%, gunmetal 35%, orange hazard 20% |
| weasel | League | patchwork crimson 35%, gunmetal 35%, bare steel 20%, orange 10% |
| cutworm | League | bright scarlet 60%, gunmetal 25%, orange rack bands 15% |
| rivet | League | steel blue-grey 55%, crimson 30%, orange 15% |
| deepbore | League | dark maroon 45%, gunmetal 35%, orange bands 20% |

Lights stay: Concord cyan, Dominion amber, League magenta visor.

## Operator portraits
Six per image run (PLAN D13). Briefs: `art/operators/briefs.md`. Slicer: `tools/art/slice-operators.py` (finds the white gutters, crops a centred square, 512x512), manifest `public/art/operators/manifest.json`, contact sheet `tools/art/contact-operators.py`. Prompt form (a new chat, text only):
> Create one wide image containing a 3 by 2 grid of six separate bust portraits of six different original adult characters, each a head-and-shoulders view in three-quarter angle with the eyes to camera or just off, each on a flat mid-grey background, with a thin pure white gutter between the panels and no borders, captions or text anywhere. Identical framing and lighting in every panel. Painted illustration look: clean shapes, defined light from the upper left, moderate detail, natural proportions, serious war-drama tone. No logos, no emblems, no text, no insignia. Panels in order, left to right, top row then bottom row. Panel 1: <age, build, skin, hair, expression, faction clothing and one signature item> ... Panel 6: ... Faction colours: <palette>.
Follow-up sheets: "Create another wide image in exactly the same layout, framing, lighting, grey backgrounds, white gutters and painted look as the last one ...". Gate per sheet: six clean panels, no text, faces and hands sound, faction colours right, and no likeness to a real public figure (redo the panel with changed features if in doubt).

## Sources
Owner, 2026-12-18; audition prompts in `tools/art/`; Mallet 42k `docs/FIGURE-STYLE.md` (house style this follows); KB rules 7, 13, 15, 23.
