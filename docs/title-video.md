# Title screen background video

Director's treatment for the looping film behind the Title screen. Made with Gemini (video tool, Veo) in the owner's Chrome, PLAN D13. The owner asked (2026-12-20) for "a highly dynamic battle with the mechas trying to shoot each other down on the battlefield".

## Intent
The Title is "the Carrier's bow at dawn" (presentation concept). The film is the view off that bow: the line is already burning, three powers are fighting over it, and the Commander is about to launch. It plays muted under the title music, darkened on the left where the logo and launch-board menu sit, and loops without a visible seam.

## Rules for every shot
- Three factions, each machine readable at a glance by colour and head (`docs/setting.md` s3): Concord white and cobalt with cyan lights, Dominion dark green and bone with amber lights, League crimson and gunmetal with magenta lights.
- Machines are "piloted war machines" in prompts (KB rule 15), described by measurements and materials (`docs/figures.md`): compact heavy build about 2.8 head-heights tall, large armoured head with a narrow glowing visor, very broad shoulders, thick legs, back thruster pack, oversized weapons. Never a face.
- IP line (`docs/setting.md` s5): no V-shaped forehead crests, no twin fins, no red chin, no single round eye on a green machine with a spiked shoulder, no emblems or text anywhere.
- Constant motion: every shot has a moving camera and at least two machines exchanging fire. Tracers, beam bolts, missile trails, flak bursts, dust and debris. No one stands still.
- Golden-hour dawn light from screen right, smoke and haze, a scorched plain with the Bastion Line's fortifications in the distance.
- Framing: the main action sits centre-right; the left third may be busy but no key moment happens there (the menu covers it).
- No on-screen text, no logos, no letterbox bars, 16:9.

## Shot list (each Gemini video came back 10 s, 1280x720, 24 fps, with sound)
| # | Name | Action | Camera |
|---|---|---|---|
| 1 | Ground assault | A white-and-cobalt Concord machine skims low over the scorched plain on its back thrusters, firing cyan energy bolts from a long rifle. A dark-green Dominion machine braced behind a tower shield takes the hits in sparks and answers with a shoulder autocannon; tracers stitch the ground around the attacker. | Low tracking shot racing alongside the Concord machine, then whipping round past it toward the Dominion machine. |
| 2 | Missile storm | A crimson-and-gunmetal League machine with one oversized armoured arm drops out of the smoke and unloads its shoulder missile racks; dozens of curving smoke trails. The Concord machine side-boosts and rolls through them, flak bursting around it, and fires back mid-dodge. | Handheld chase camera with shake, pushing in through the missile trails. |
| 3 | Shot down | Air battle above the line: the Concord machine and the League machine boost straight at each other trading fire; a cyan bolt hits the League machine's shoulder, it spins away trailing fire and smoke and crashes into the plain in a burst of dirt, while two more machines fight in the distance and the Carriers fire broadsides on the horizon. | Wide aerial orbit that ends pulled back on the whole smoking battlefield (the loop point). |

Assembly (`tools/video/assemble-title.mjs`): 1, 2, 3 joined with 0.5 s cross-dissolves, and the first 0.8 s of shot 1 dissolved onto the tail of shot 3 so the loop has no seam; sound removed; 28.2 s. Encoded twice: WebM (VP9, CRF 42, about 4.1 MB) and MP4 (H.264, CRF 27, faststart, about 6.7 MB, the Safari fallback), plus a WebP poster frame at 1.0 s. On screen (`src/client/components/TitleFilm.tsx`) it fades in over the painted dawn only once it is playing, under a shade that darkens the menu side and the foot; Reduced motion shows the poster only.

## Prompts
Common preamble (prefix of every prompt):
> Cinematic, photoreal, highly dynamic war film shot, 16:9, no text, no logos, no letterbox bars. A battle between heavy armoured piloted war machines about 13 metres tall on a scorched open plain at dawn, golden low sunlight from the right, drifting smoke and haze, distant fortified walls and gun towers. Every machine has the same compact heavy build: about 2.8 head-heights tall, a large armoured head unit about a third of its height with a narrow glowing visor and no face, very broad armoured shoulders, a deep armoured chest, short thick legs with large armoured feet, a thruster pack on the back, crisp panel lines, rivets, small hazard stripes, worn matte military paint. No V-shaped crests, no fins or horns framing the head.

Shot 1:
> [preamble] A white and cobalt blue machine with pale gold trim, cyan visor and one single tall blade crest on its rounded helmet skims a metre above the ground on blazing blue back thrusters, kicking up a wake of dust, firing rapid cyan energy bolts from a long rifle. Ahead, a dark green and bone white machine with a blocky helmet, one wide amber visor slit and round shoulder domes braces behind a tall rectangular tower shield; the bolts burst into sparks on the shield and it answers with a shoulder-mounted autocannon, orange tracers stitching the ground around the attacker, explosions throwing up dirt. Camera: low fast tracking shot racing alongside the white machine, then whipping around past it toward the green machine. Constant motion, intense, cinematic.

Shot 2:
> [preamble] A crimson and gunmetal machine with an asymmetric build, one oversized armoured right arm, a wedge-shaped helmet with one wide magenta visor slit and two short blade antennae, drops out of thick smoke on firing thrusters and unloads two shoulder missile racks: dozens of missiles corkscrew out on curving white smoke trails. A white and cobalt blue machine with a cyan visor side-boosts and rolls through the swarm, flak and missiles bursting all around it, and fires cyan energy bolts back mid-dodge. Camera: handheld chase camera with heavy shake, pushing in through the missile trails. Constant motion, intense, cinematic.

Shot 3:
> [preamble] Aerial battle above the plain: a white and cobalt blue machine with a cyan visor and a crimson and gunmetal machine with one oversized arm and a magenta visor boost straight at each other trading fire, cyan beams against orange tracers. A cyan bolt strikes the crimson machine's shoulder in a shower of sparks; it spins away trailing fire and black smoke and crashes into the plain in a huge burst of dirt and debris. In the distance two more machines duel on the ground, and long grey battleships on the horizon fire broadsides into the sky. Camera: wide aerial orbit around the duel that ends pulled far back over the whole smoking battlefield at dawn. Constant motion, cinematic.

## Takes
| Shot | Take | Kept | Notes |
|---|---|---|---|
| 1 | 1 | yes | Low tracking run, whip pan, shield takes the bolts, autocannon answers. The Concord helmet came back with a tall brush crest (not a V, no fins), allowed. |
| 2 | 1 | yes, cropped | Came back letterboxed on 155 of 240 frames (62 px bars) despite the prompt; cropped to `1059:596:110:62` and scaled to 1280x720, so it is a little softer than the others. |
| 3 | 1 | yes | Duel, shoulder hit, crash, pull back over the smoking field with the battleships on the horizon. Ends on the wide shot as planned. |

Recorded in `docs/status/art-log.md` (video rows) with the chat URL. Raw downloads live in `art/raw/video/` (gitignored); the shipped loop is `public/video/title-loop.webm`, `title-loop.mp4` and `title-poster.webp`.
