# Art log

Budget: about 100 Gemini image runs (PLAN D16). Used so far: **68**.

| Date | Runs | What | Where | Notes |
|---|---|---|---|---|
| 2026-12-18 | 3 | Proportion audition A / B / C | `art/audition/` | Owner picked A (2.8 head-heights). Chat: https://gemini.google.com/app/d4854263f6a6dd96 (holds the approved look; continue there when a reference upload is refused). Mode Auto. |
| 2026-12-18 | 11 | Nine rig-pose model concepts (kestrel, mistral, gannet, rampart, barbican, flint, auger, jackal, gimlet) | `art/concepts/` (`contact.png`, `prompts.md`) | Same chat as the audition. Output 864 x 1152. Arms clear and one machine on all nine, but heads render at about 18-31% of height (gate wants 32-38%); see `prompts.md`. |
| 2026-12-18 | 3 | Head-proportion experiment on kestrel/gannet (routes A edit-from-first-image, C correction x2) | `art/concepts/exp/` | A reproduced the approved image's left machine: helmet about 20% of height (so the approved look itself is below the 32% gate). C raised helmet to about 26% (36% with the crest fin); a stronger second correction changed nothing. Nine-chassis redo not started. |
| 2026-12-18 | 12 | Route C redo of the nine concepts (kestrel, mistral, rampart x2, barbican x2, flint, auger, jackal, gimlet x3; gannet = `exp/expC.png`) | `art/concepts/` (v1 in `v1-tall/`, raw wide images in `v2raw/`) | Gate now: head incl. crest 32-38%, helmet >= 24%. See `prompts.md`. |
| 2026-12-18 | 4 | Pass 3: auger (1 gen, kept `v2raw/auger3.png`; a repeat gave the same image), gimlet (2 gens: back to the v1 dome helmet with a single lens, then a head-enlarge correction, `v2raw/gimlet5.png`) | `art/concepts/` (replaced files in `v2-replaced/`) | auger head+fin ~29% / helmet ~24%; gimlet ~34% / ~30%. |
| 2026-12-18 | 3 | Pass 4: auger and gimlet redesigned as original League machines (angular wedge helmet, one wide visor slit, two blade antennae, no round lens or fin, no hoses) | `art/concepts/` (previous files in `v2-replaced/`) | auger ~30% head with antennae; gimlet ~31%. Raw: `v2raw/auger5.png`, `gimlet7.png`. |
| 2026-12-18 | 1 | Pass 5: jackal redone in the League head language (wedge helmet, visor slit, antennae) | `art/concepts/jackal.png` (old in `v2-replaced/jackal.png`) | head with antennae ~31%; raw `v2raw/jackal2.png`. |
| 2026-12-18 | 6 | Per-chassis liveries (recolour edits of mistral, gannet, barbican, flint, jackal, gimlet) | `art/concepts/` (old in `v3-single-livery/`, raw in `v2raw/*-blue/teal/sand/olive/charcoal/orange.png`) | All six edits changed only colour; no shape drift. |
| 2026-12-19 | 4 | Operator portraits: four 3x2 bust sheets (21 characters, 2 alternates; sheet 4 also redoes vey-marrick) | `art/operators/` (`sheets/`, `briefs.md`, `contact.png`), `public/art/operators/` (512x512 + `manifest.json`) | New chat (not the rig chat). Sheet 3 vey-marrick looked too much like a real actor, redone on sheet 4 with different features. renko-tal alternate not made. |

## How images are saved
Chrome refuses file uploads from this repo and `fetch()` on the image `blob:` URL fails, so: draw the generated `<img>` to a canvas and click a temporary download link (`tools/art/save-gemini-image.js`, then `await window.__saveImg('name.png')`); the file lands in `%USERPROFILE%/Downloads` at 1344 x 756 and is moved into the repo. Contact sheets: `tools/art/contact.py`.
| 2026-12-19 | 21 | Rig-pose concepts for the other 15 chassis (harrier, tern x2, zephyr, albatross, kestrel-zero x2, basalt, redoubt x2, scarp, granite x2, tarn-wall, mattock, weasel, cutworm x2, rivet x2, deepbore) | `art/concepts/` (`briefs.md`, `prompts.md`, 24-up `contact.png`) | Same rig chat, first-prompt livery + corrected proportions; 9 of 15 landed in one try. Raw wide images in `v2raw/`. |
