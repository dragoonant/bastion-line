# Signature attack: Deepbore

Part of [the signature attacks](../signature-attacks.md). Code: `src/scene/signature/deepbore.ts`. Film: `docs/status/scene/signatures/deepbore.mp4`.

## Deepbore: "The Chasm" (9.8 s, hit at 7.2 s)

Vesper League legend. A bigger drill on the right forearm: there is a bottom to everything, it has not found one yet.
The film never leaves its spot: it drives the drill into the deck, and the ground splits in one straight trench that
runs out towards and past the target, lit magenta from deep inside; the target drops into the light and the chasm
slams shut. Pilot in the showcase: "Magpie" Renko Tal (a dealer's voice). Duel gap 16 (melee).

| Beat | Time | Camera | Machine | Effects and comms |
|---|---|---|---|---|
| 1 The drill goes up | 0.00-0.80 | Low behind its shoulder, looking down the line | Rises onto its toes, the drill raised against the sky | A magenta ring at its feet, a glow and sparks on the drill. Title "BOTTOMLESS" (forge style, magenta, sub DEEPBORE) slides in and is gone by 1.8 s. Comms (0.25-2.13): "Contract's signed." |
| 2 The drive | 0.80-1.25 | Wide from the flank | Crashes the drill down into the deck in front of it and braces over it (melee clip) | At 0.94 s the bite: dust, two rings, debris, clods, sparks, six radial cracks, a flash, a shake |
| 3 Stage one, the grind | 1.25-2.15 | Low and close on the bore | Braced, shuddering, the drill spinning up | Grit and sparks thrown up from the bore; bursts with a shake and sound at 1.30 and 1.75 s |
| 4 Stage two, the crack | 2.15-3.10 | Above and beside the bore, looking down the line | (same, faster) | A thin magenta crack starts to open from the bore (the start of the chasm); ring, dust, flash, shake and sound at 2.18 s; the deep starts to glow. Comms (2.30-4.21): "Deeper. No refunds." |
| 5 Stage three, the heave | 3.10-4.25 | High behind it looking down the line | (same, fastest) | The deck heaves in a wave of clods along the line; white and magenta rings, a flash, a shake, the ability sound at 3.13 s; a glint at the bore at 4.05 s |
| 6 The split | 4.25-5.20 | High behind it, rising | Braced over the drill | The deck rips open in one straight line from the bore to 14 units past the target: a dark split with jagged hot-pink lips, a heated halo either side and depth inside, the deep glowing magenta at the bottom; motes rising, plating and sparks thrown off the running front; a bridge of deck is left under the target; a ring and dust under the target at 4.75 s. Comms (shout, 4.40): "BOTTOMLESS!" |
| 7 The crumble | 5.20-6.10 | On the lip, low, looking along the chasm to the target | (same) | Grit slides off both lips into the dark; the target sinks a little and braces if it braced |
| 8 The edge goes | 6.10-7.20 | Bullet time from the flank, above the deck, looking across the trench at the target | (same) | World 0.05, colour drained, heartbeat thumps at 6.10, 6.52 and 6.92 s; the bridge under its feet gives way, the chasm widening there, slabs break off the lip and the target starts to drop; a last glint at 6.98 s, the snap at 7.1 s |
| 9 Into the light | 7.20-8.40 | From the flank, a little above the deck | (same) | Hit: negative frame, white flash, hit-stop, world 0.02 then 0.35; the target drops through the lip into the glow (9 units times k and power, 3 braced); pillars of light up the whole chasm, tallest round the target; rings, sparks, debris; an explosion in the deep on a kill. Badge 7.28-8.35 s. Comms (7.80): the verdict |
| 10 The slam | 8.40-8.80 | Wide and low from the flank, the whole length | (same) | The chasm shuts, leaving a cooling seam: dust rings and a short-lived wall of dust along the whole line (gone within 1.2 s, so it is off the target for the close), debris, a flash, a shake; the target is spat back up onto the deck |
| 11 The price | 8.80-9.80 | Over its shoulder, the dust settling along the scar | Wrenches the drill out and stands; the drill winds down and smokes | Grit and sparks at the bore; the letterbox opens over the last 0.3 s |

Verdicts: kill "Account closed.", braced "They haggled. Fine.", perfect "Paid in full.", good "That'll cover it.",
miss "Short. Send a bill."

Notes:
- The chasm is one strip mesh (`gash()` from auger.ts) whose shader looks into a trench 20 units deep: dark walls
  warming towards the bottom, a magenta floor, jagged hot lips. It replaced streaks lying along the deck, which stand up
  towards the camera and, with the light shafts, bloomed into a glowing band; both are gone. Do not bring back
  long-lived crack streaks here: with bloom they wash the frame pink.
- `fx.scorch` places its decal at a fixed height near 0 and so does not show on the showcase deck (about 2.2 units up);
  the scorch calls stay for the real field.
- Repeating emitters are paced in world time so they do not pile up in slow motion.
