# Signature attack: Auger

Part of [the signature attacks](../signature-attacks.md). Code: `src/scene/signature/auger.ts`. Film: `docs/status/scene/signatures/auger.mp4`.

## Auger: "The Burrow" (9.75 s, hit at 7.1 s)

Vesper League brawler. The right forearm is a drill, built to open mountains and not fussy about it. The film spins
the drill up in three heats, then the Auger dives into the deck drill-first and a ripple races underground to the
target, which the drill comes up through. Pilot in the showcase: "Cinder" Vey Marrick. Duel gap 16 (melee).

| Beat | Time | Camera | Machine | Effects and comms |
|---|---|---|---|---|
| 1 Opening | 0.00-0.75 | Low on the front flank | Squares up, the drill turning lazily | An orange ring at its feet. Title "DRILL BITE" (forge style, hazard orange, sub AUGER) slides in and is gone by 1.65 s. Comms (0.25-2.23): "Found your soft spot." |
| 2 Stage one, sparks | 0.75-1.70 | Beside the drill on its own flank, a little ahead | The drill arm presented forward, spinning up | Sparks spray off the tip; burst, flash, shake and sound at 0.78 s |
| 3 Stage two, red heat | 1.70-2.65 | Low on the front flank under the drill, looking up past it | (same, faster) | The drill glows red down its length; burst, ring, flash, shake and sound at 1.73 s. Comms (2.40-4.18): "Hotter. Hotter." |
| 4 Stage three, white heat | 2.65-3.55 | In front of the drill, off its line, pushing in | The machine shakes behind the white-hot drill | Magenta arcs crawl over the drill, sparks, a pulse light; the biggest burst, flash, shake and sound at 2.68 s |
| 5 The crouch | 3.55-3.95 | Low on the front flank, looking up | Drill raised overhead, jump clip | A glint at the drill tip at 3.81 s |
| 6 The dive | 3.95-4.50 | From the flank, following it | Leaps, turns over drill-first and drives down into the deck 6 units ahead | Dust and a ring at the take-off; at 4.25 s the "bite": an eruption of grit, sparks and cracks round the hole. Comms (shout, 4.42): "DRILL BITE!" |
| 7 The run | 4.50-5.90 | Wide and high on the flank, the hole and the target both in frame | Gone under the deck | A jagged molten crack (a dark split with a hot lip and depth inside) tears from the hole to the target, narrowing to a point at its running front; a heaving bow wave of glow and dark grit, thin light shafts through the crack, a pulse light under the deck |
| 8 The bulge | 5.90-6.30 | Orbiting low round the break point | (under the deck) | The deck lifts under the target: thin cracks run out from under its feet, heat leaks through, debris; the target braces if it braced |
| 9 The break | 6.30-7.10 | Bullet time from the target's front three-quarter, the target looming | The drill tip comes up through the deck in front of the target and climbs towards its chest | World 0.05, colour drained, heartbeat thumps at 6.30, 6.70 and 7.08 s; the glow on the tip is turned down so it does not pile up in slow motion; a last glint at 6.88 s, the snap at 7.0 s |
| 10 The eruption | 7.10-8.20 | Orbiting out and up from the front three-quarter | Bursts up drill-first through the target and heaves it into the air on the drill | Hit: negative frame, white flash, hit-stop, world 0.02 then 0.35; two fire bursts (no smoke, so the return dive stays in view), three rings, debris, clods and nine radial cracks; a third explosion on a kill. The target is lifted (4.5 units times k, more with power, 2.2 braced) and dropped with a bounce at 8.5 s. Badge 7.18-8.15 s. Comms (7.65): the verdict |
| 11 Back down | 8.20-9.00 | 8.20-8.62 from the near flank, following it; then high behind its home spot looking down the field | Leaps, turns head-down and drops back into the deck | Dark clods, sparks, an orange ring and a glow where the drill goes in; a second molten crack races back to its home spot |
| 12 Home | 9.00-9.75 | Low on the front flank | Bursts up out of the deck on its own spot and settles, the drill winding down | Dust and grit at the pop; the letterbox opens over the last 0.3 s |

Verdicts: kill "Leave it. It's done.", braced "Hard shell. Noted.", perfect "Right through it.", good "Burned it good.",
miss "Glanced off. Again."

Notes:
- Both cracks are one strip mesh each (`gash()` in auger.ts, also used by the Deepbore): its shader looks into a
  trench of a set depth, so the walls read dark and the floor glows, with a hot lip and a heated halo outside the edge.
  It replaces crack streaks, which stand up towards the camera and bloom into a band.
- The target's feet (its root), not `c.hit`, place the break point: in the showcase `c.hit` sits about 2.5 units off
  to one side of the target, and the tip came up hidden behind it.
- The rampart's shield covers its front, so the tip breaks the deck 3.8 units in front of its toes and climbs a
  diagonal into its chest, seen from the front three-quarter.
- The drill arm is held by a hook that runs after the mixer (the GLB mixer poses the bones after the sequence runs);
  the extra drill spin is added there too. The hook removes itself when the film stops asking for it.
