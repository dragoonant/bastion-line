# Art log

Budget: about 100 Gemini image runs (PLAN D16). Used so far: **17**.

| Date | Runs | What | Where | Notes |
|---|---|---|---|---|
| 2026-12-18 | 3 | Proportion audition A / B / C | `art/audition/` | Owner picked A (2.8 head-heights). Chat: https://gemini.google.com/app/d4854263f6a6dd96 (holds the approved look; continue there when a reference upload is refused). Mode Auto. |
| 2026-12-18 | 11 | Nine rig-pose model concepts (kestrel, mistral, gannet, rampart, barbican, flint, auger, jackal, gimlet) | `art/concepts/` (`contact.png`, `prompts.md`) | Same chat as the audition. Output 864 x 1152. Arms clear and one machine on all nine, but heads render at about 18-31% of height (gate wants 32-38%); see `prompts.md`. |
| 2026-12-18 | 3 | Head-proportion experiment on kestrel/gannet (routes A edit-from-first-image, C correction x2) | `art/concepts/exp/` | A reproduced the approved image's left machine: helmet about 20% of height (so the approved look itself is below the 32% gate). C raised helmet to about 26% (36% with the crest fin); a stronger second correction changed nothing. Nine-chassis redo not started. |

## How images are saved
Chrome refuses file uploads from this repo and `fetch()` on the image `blob:` URL fails, so: draw the generated `<img>` to a canvas and click a temporary download link (`tools/art/save-gemini-image.js`, then `await window.__saveImg('name.png')`); the file lands in `%USERPROFILE%/Downloads` at 1344 x 756 and is moved into the repo. Contact sheets: `tools/art/contact.py`.
