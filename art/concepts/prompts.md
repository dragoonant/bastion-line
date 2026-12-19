# Concept image prompts (2026-12-18)

Chat: https://gemini.google.com/app/d4854263f6a6dd96 (reference = first image in the chat). Every prompt is the model-concept form from `docs/figures.md` with the description below inserted, plus the sentence "A very large head unit nearly as tall as the chest block." (added from the third machine onward, and not enough on its own). Output files are 864 x 1152. 11 generations used (9 first tries, 2 retries: kestrel 1, mistral 1; the rejected kestrel first try was not kept).

Gate summary: the arm gap, one-machine, no-text, white-background and base checks pass on all nine. The head-share check (32-38%) FAILS on all nine: Gemini draws the head at about 18-31% of height and does not move when asked in measurements. Head share is estimated by eye from pixel rows (crest fin excluded). Treat these as pose and style references; the head is smaller than locked and the 3D stage may need to scale the head unit.

| slug | chassis description inserted | gens | gate notes |
|---|---|---|---|
| kestrel | White armour with cobalt trim and pale gold edges; broad shoulder binders carrying swept wing vanes; a cyan visor slit; one energy rifle held in the right hand, and a short blade-light emitter on the left wrist. | 2 | head about 31%; shoulders wide (about 2.4 heads incl. vanes); arms clear; rifle brushes the right forearm and thigh |
| mistral | White and cobalt armour with a gold stripe on the sensor crest; a swept sensor crest and a cyan lens; long forearms; a single long energy rifle, about as long as the shoulders are wide, held in the right hand. | 2 | head about 23%; arms clear; first try grew a shield (rejected, `rejected/mistral-1.png`); rifle touches thigh |
| gannet | White armour with cobalt shoulders and pale gold knuckles; thick shoulder binders shaped like folded wings; cyan glow at the elbow vents; a compact body; two short blades of light, one held in each hand, pointing down beside the legs. | 1 | head about 22% (28% with crest fin); arms clear; blades clear of legs |
| rampart | Dark green slab armour with bone-white chevrons and brass trim; round shoulder domes and heavy skirt plates; a single amber lens as the visor; one tall tower shield on the left arm, held out to the left side and away from the body; the right hand empty. | 1 | head about 19%; shield rests against the left shoulder and hand, daylight under it; right arm clear |
| barbican | Dark green armour with bone-white stripes and brass vents; a gate-like flat plate on the front of the chest; one short howitzer carried on the right shoulder; an amber lens as the visor; a heavy skirt; the left hand empty. | 1 | head about 20%; howitzer sits behind the head on the back rather than clearly on the right shoulder; arms clear |
| flint | Dark green armour with bone-white edges; small round shoulder domes; a narrow skirt; an amber lens as the visor; one autocannon held in the right hand pointing down beside the leg; a small pouch of mines on the left hip, kept clear of the left arm. | 1 | head about 22%; autocannon touches right forearm and calf; mine pouch is a block at the left hip |
| auger | Crimson armour on a gunmetal frame with hazard orange stripes; magenta lights; exposed cable bundles; asymmetric arms: the right arm is one oversized drill arm ending in a large conical drill pointing down beside the right leg, the left arm is a normal arm with an empty hand. | 1 | head about 18%; drill is on the viewer's left (machine's right is shown on the left of the image) and its tip touches the thigh armour; left arm clear |
| jackal | Crimson armour on a gunmetal frame with hazard orange tail fins on the thruster pack; a magenta eye strip; ordinary straight thick legs with backswept calf armour; one short blade held in each hand pointing down beside the legs; a small grapple launcher on the right shoulder. | 1 | head about 19%; straight legs; blades near but clear of legs; one extra ankle spike on each foot |
| gimlet | Crimson and hazard orange armour on an exposed gunmetal frame; a magenta scope lens on the head; one overlong needle lance, thicker than a tenth of the head's width, built into the right forearm and pointing straight down beside the right leg; a thick cable bundle running to the back pack; the left hand empty. | 1 | head about 19%; lance is a fat drill-like cone, short rather than overlong, touches the leg armour; arms clear |

## Changes from `docs/cards.md`
- jackal: legs changed from digitigrade to ordinary straight thick legs with backswept calf armour (humanoid skeleton). The "twin short blades and a grapple on the shoulder" kept.
- All slugs: "slim", "tall", "lean", "compact", "small" dropped in favour of the measured proportions; mistral's "narrow torso" and "tall" dropped, "long forearms" kept.
- rampart: "tower shield" kept but held out to the side; bone-white numerals not used (no numerals rule).
- auger: "one oversized drill arm" put on the right arm.
- gimlet: needle lance given a minimum thickness (no part thinner than a tenth of the head's width) and placed on the forearm pointing down.
- kestrel, mistral: gold edges/stripe and cyan kept; kestrel's "wrist blade of light" became a wrist emitter.

# v2 (route C redo, 2026-12-18)

The nine images in `art/concepts/` are now the v2 versions; the first set is in `v1-tall/`. Raw 16:9 outputs are in `v2raw/` (gannet is `exp/expC.png`); `tools/art/crop-concepts.py` crops each to a white-margin square. Gate: head unit including crest 32-38% of height, helmet alone at least 24%, compact short legs, same look as `art/audition/A-2.8-heads.png`. 12 generations (plus 3 in the experiment, 29 runs in total).

Working correction wording (same chat, sent after the v1 single images; `<desc>` is a colour and kit description of the earlier image):
> In your earlier single image of the <desc>, the head unit is too small. Redraw the same machine with the same design, but make the head unit twice as large so it is 35% of the total height (helmet one third of the total height, taller than the chest plate, with a sensor crest above it), shorten the legs to one head long and the torso to three quarters of a head, keep the shoulders 1.8 head-widths wide. Total height 2.8 head-heights. Both arms about 30 degrees out from the body with clear empty space between each arm and the torso; <weapon clearance note>. Single machine, wide 16:9 image, plain low black round base, pure white background, no text.

| slug | gens | head incl. crest / helmet | notes |
|---|---|---|---|
| kestrel | 1 | ~38% / ~29% | rifle and wrist blade clear of the body |
| mistral | 1 | ~32% / ~32% | rifle brushes the right hand |
| gannet | 0 extra (expC) | ~36% / ~26% | blades hang close to the legs but do not touch |
| rampart | 2 | ~30% / ~30% | retry moved the shield out; clear of the shoulder |
| barbican | 2 | ~31% / ~31% | retry: howitzer bolted onto the shoulder block, extra crest spike removed |
| flint | 1 | ~33% / ~33% | autocannon is close to the forearm |
| auger | 1 | ~25% / ~25% | head still below 32%; drill clear of the thigh |
| jackal | 1 | ~29% / ~26% | blades clear of legs |
| gimlet | 3 | ~38% / ~27% | design drifted: spiky crest plus a round lens and visor; lance slim, angled out, clear of leg; blade of the first two tries (21%, 27%) rejected |

Lessons: Gemini edits are conservative, so ask for the head "twice as large" and say what it should be taller than (the chest plate); a second request only moves it a little.

## Pass 3 (2026-12-18, 4 generations, 33 runs in total)
- auger: the correction wording again plus "add a low sensor fin on top of the helmet so helmet plus fin is 35% of the total height" gave head plus fin ~29%, helmet ~24% (`v2raw/auger3.png`; an identical second request, `auger4.png`, changed nothing). Under the 32% line but accepted: the helmet passes the 24% floor, the drill is clear of the thigh and the whole base is in frame. Replaced file kept in `v2-replaced/auger.png`.
- gimlet: redo from the v1 look (rounded dome helmet, one round magenta lens, orange shoulder blocks and knee plates), first try came out at ~18% head (`gimlet4.png`), then "Good design, but the head is far too small. Redraw this exact machine with the helmet twice as large: as wide as the chest plate and taller than the chest plate, one third of the total height, with the single round magenta lens kept, plus a low sensor fin on top ..." gave head plus fin ~34% (`gimlet5.png`), base fully in frame, single lens. Replaced file kept in `v2-replaced/gimlet.png`. The lance reads as a slim double-prong spike angled out and clear of the leg.
- Originality note: gimlet now has a rounded dome helmet with a single lens in red. Check it against `docs/setting.md` section 5 (no mono-eyed grunt designs) before it ships; it may read as too close to a famous red commander machine. mistral and flint weapons were left as is (hand grips the weapon, no merging).

## Pass 4: League redesign of auger and gimlet (3 generations, 36 runs in total)
The previous auger and gimlet (round dome helmet, single round lens, centre fin, ribbed hose) read too close to an existing design and were replaced (old files in `v2-replaced/`: `auger.png`/`gimlet.png` = pass 2 versions, `auger-v3.png`/`gimlet-v3.png` = pass 3 versions).
- auger (1 gen, `v2raw/auger5.png`): "... Match the head and armour language of your jackal image in this chat, but with this head: an angular, faceted wedge helmet with flat planes and hard edges, wider than it is tall, with a forward-swept brow, one wide horizontal magenta visor slit spanning the face, and two small swept-back blade antennae on the sides of the helmet. No dome, no round lens, no single centre eye, no centre fin or horn. ... Shoulders are flat angular slabs ... about 50% crimson, 40% gunmetal, 10% orange hazard markings ... No ribbed hoses and no exposed cables ... The right forearm is a conical drill in a gunmetal housing fed by an enclosed armoured feed block ..." Result: head with antennae ~30% of height, helmet ~26%; drill a hand-width clear of the thigh; no hoses. Just under the 32% line, accepted.
- gimlet: first try (`gimlet6.png`) was the same body as auger with a lance (not slimmer); second request "make it clearly a different machine ... narrower wedge helmet, smaller shoulder slabs, narrower chest, slimmer arms and legs with visible gunmetal frames, swept-back calf armour" gave `gimlet7.png`: head with antennae ~31%, helmet ~29%, two-pronged lance angled out and clear of the leg, base in frame.
- jackal check: jackal has a magenta slit visor with a domed, rounded helmet and an orange centre stripe plus a small orange fin on the helmet top, and round shoulder guards. No single round lens. Not redone; it is a looser fit with the new League head rules (wedge helmet, antennae, no centre fin) and could be redone later for family consistency.

## Pass 5: jackal in the League family (1 generation, 37 runs in total)
`v2raw/jackal2.png`: "Create a new image of an original medium raider piloted war machine ... with a build between your heavy breacher and your slim lancer images. Match the head and armour language of your latest breacher and lancer images in this chat: an angular, faceted wedge helmet ... one wide horizontal magenta visor slit ... two small swept-back blade antennae ... No dome, no round lens, no centre stripe, no centre fin or horn. Shoulders are flat angular slabs ... About 50% crimson, 40% gunmetal, 10% orange hazard markings ... Ordinary straight thick legs with swept-back calf armour. A small gun mounted on top of the right shoulder slab, one short blade in each hand pointing down and a hand-width clear of the legs ..., and one orange stabiliser blade mounted on the back pack ..." Result: head with antennae ~31%, helmet ~28%; gun on the right shoulder, blades clear of the legs, one orange back blade, whole base in frame. Old jackal in `v2-replaced/jackal.png`.
