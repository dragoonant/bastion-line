# Signature attacks: direction notes

A signature attack is the focal moment of the match: every chassis gets its own film for its Strike, 8 to 10
seconds long, played after the timing window closes. Every chassis in the card data has one. This page holds the
rules every signature follows, the list of machines, and how to add the next one; each machine's shot list is in
`docs/signatures/<chassis>.md`.

Films and contact sheets: `docs/status/scene/signatures/<chassis>.mp4` and `<chassis>-sheet.png`
(`node tools/scene/signature-video.mjs` records them all, `--only <chassis>` one; `--timing miss` or `--kill` writes
`<chassis>-miss.mp4` / `<chassis>-kill.mp4` next to the default perfect film). Record against the recording dev server
on port 5297: `npx vite --config tools/scene/vite.sig.config.ts --port 5297`, hot reload off so parallel recordings are
not reloaded. It does not see a newly added signature file until it is restarted (or `src/scene/signature/index.ts` is
touched); the build and the tests pick new files up on their own. Live: `battlefield.html?sig=<chassis>` (add `&timing=good`, `&brace=perfect`, `&kill=1`, `&loop=0`).

## The timing window comes first (the bug this fixes)

The wind-up used to cut from the attacker's close-up to the defender's shot at about 1.3 s, with a striped wipe
across the whole screen from 1.16 s. The ring's perfect mark is at 78% of its 1.9 s run, about 1.48 s. So the
wipe went over the screen and the rings moved, right as the player had to press. The fix:

- The timing window is **one steady shot** on the attacker. There is no cut to the defender and no second wipe
  (the opening wipe, under 0.4 s, stays). The rings are pinned where the shot leaves room for them, and they do
  not move until the player has pressed.
- The camera cuts only after the press, when the Strike resolves. That cut is the start of the signature.
- If the engine gets ahead of the ring (a stalled frame), the hold's last tick waits until the ring has finished
  closing on screen. The player always gets the whole ring.
- A Strike queued behind one that plays a signature opens its ring after the signature, with a fresh full window
  (the local clock is held while the signature plays).

## Rules for every signature

1. **Length 8 to 10 s**, hit seen at about 6.8 to 7.4 s. The signature is the focal moment of the match, so it takes its time.
2. **The power-up is the longest part** (about 2.5 to 4 s): the machine visibly gathers itself in stages (pulses,
   clunks, heat stages, thruster stages), each stage a beat with its own sound, flash and shake, getting bigger.
3. **The pilot calls it out**: a comms box with the Operator's portrait, name and the chassis tag slides in from a
   screen edge and types the line out. Four lines per film: one over the set-up, one over the power-up, the
   attack's name **shouted** (bigger type, a burst edge, a shake) right before the release, and a verdict after the
   hit that changes with how it went (kill, braced, perfect, good, miss). Keep spoken lines short (under about 25
   letters); the shout and the verdict are the ones that matter.
   **The lines play as a queue** (`src/scene/signature/comms.ts`): a line is typed at 30 letters a second, stays
   fully shown for at least 1 s (longer lines longer), fades over 0.2 s, and the next box waits 0.15 s after that.
   A line never replaces one still on screen. The shout is the one fixed beat; the lines before it must be done in
   time, and `tests/client/signatureComms.test.ts` fails if any line would be cut short, overlap the next, or run
   past the end, for every chassis and outcome. A signature lists its lines in `lines()`, with each `at` the
   earliest it may start.
4. **Slow motion into the hit**: the projectile or the blade covers most of its path at full speed, then the last
   stretch crawls (world time about 0.05, colour drained, two or three heartbeat thumps of speed lines and dimming,
   a ripple in the air and a last glint), then it snaps into the hit.
5. **The hit gets an impact frame**: one or two frames of photographic negative, then a white flash, a hit-stop
   (world time near 0 for about 0.07 s) and slow motion while the hit opens up.
6. **Timing shows**: perfect adds an extra beat (Kestrel's third, gold cut; Barbican's bigger blast), a good or perfect
   brace shrinks the hit, shows the shield and has the target brace during the slow motion. The verdict badge and
   the damage number are always there.
7. **Title card**: the Strike's own name, in the chassis' style, over the set-up, gone before the power-up peaks.
8. **The machine ends where the field has it**: the sequence moves the attacker by hand and must bring it back
   before it hands back to the field camera.
9. **Presentation only**: the engine has resolved the Strike before the signature starts. The scene holds back the
   target's death, a fallen Bastion and the next Strike until the hit is seen. The local match holds its clock while
   the signature plays. Online matches keep the standard impact cut until the match server can wait for the film too.
10. **Tap to skip after the hit**: in a match, once the hit has landed and the held-back events have gone through
    (`hitAt + 0.45` s), a "TAP TO SKIP" hint shows on the bottom bar. A tap anywhere (but the pause button and menus),
    Space or Enter ends the film there: the film's `end` hook runs, the machine goes back where the field has it, and
    the clock starts again. A tap before that does nothing. A match won by the film starts its end sequence at once.
    The showcase and the film recorder never show the hint (`rt.sigSkip` is off there).
    `tests/e2e/signature-skip.spec.ts` checks all of it in a real match.
11. **Original**: every move, title, line and look is our own. No poses, beam shapes, calls or framing from any
    existing show.

## The machines

One shot list per chassis in [docs/signatures/](signatures/), one file per chassis in `src/scene/signature/`, one
film per chassis in `docs/status/scene/signatures/`.

| Faction | Chassis | Film | Length (s) | Hit (s) | The idea |
|---|---|---|---|---|---|
| Concord | [kestrel](signatures/kestrel.md) | Skyfall | 9.5 | 6.85 | Leaps into the sky, flips at the top and dives blade-first; crossed slashes, feathers fall. |
| Concord | [kestrel-zero](signatures/kestrel-zero.md) | Still Frame | 9.6 | 7.0 | Opens its blade binders, freezes the world, blinks across it leaving glass afterimages, fires point blank. |
| Concord | [mistral](signatures/mistral.md) | Wind Read | 9.7 | 7.1 | Reads the wind through a scope; an ice bolt rides a corkscrew curve into the target and bursts into spikes. |
| Concord | [tern](signatures/tern.md) | Long Patience | 9.9 | 7.1 | Radar sweeps and a three-step lens rack; a hair-thin needle threads five rings, then a column of light. |
| Concord | [zephyr](signatures/zephyr.md) | Halo Cage | 9.7 | 7.1 | Six drones form a halo, fly out and cage the target in light, then six beams and the rifle shot. |
| Concord | [gannet](signatures/gannet.md) | Seabird Plunge | 9.7 | 7.0 | Spirals up on light vanes, folds and corkscrews down; a crown of light splashes up round the target. |
| Concord | [harrier](signatures/harrier.md) | Strafing Run | 9.6 | 7.1 | Banks in low over the deck, walks a line of eruptions up to the target and goes through it with a fist. |
| Concord | [albatross](signatures/albatross.md) | Wing-Beat Wave | 9.8 | 7.2 | A sun climbs behind it, its shadow falls over the enemy; one downbeat sends a crescent wave of light across the deck. |
| Dominion | [barbican](signatures/barbican.md) | Siege Battery | 9.85 | 7.4 | Anchors, heats the barrel in three stages, fires; the camera rides the shell into a column of fire. |
| Dominion | [rampart](signatures/rampart.md) | Battering Ram | 9.6 | 7.05 | Three bars light across its shield, the burners build, it charges shield-first and tears a furrow down the lane. |
| Dominion | [redoubt](signatures/redoubt.md) | Lockstep | 9.6 | 7.05 | Eight footfalls faster each time, firing over the shield rim on every beat, then a shield bash. |
| Dominion | [tarn-wall](signatures/tarn-wall.md) | Falling Wall | 9.8 | 7.15 | Raises a wall of amber light course by course, then topples it onto the target. |
| Dominion | [granite](signatures/granite.md) | Tally | 9.5 | 7.0 | Fifteen tally marks tick on across its armour; one rocket punch pays every one of them back at once. |
| Dominion | [basalt](signatures/basalt.md) | Fault Line | 9.6 | 7.0 | Three blows split the ground; stone columns throw the target up, Basalt leaps after it and smashes it down. |
| Dominion | [flint](signatures/flint.md) | Spark Chain | 9.5 | 7.0 | Strikes sparks down the rifle, lays six burning points round the target and lights the fuse from afar. |
| Dominion | [scarp](signatures/scarp.md) | Bring It Down | 9.6 | 7.05 | Shoots the keystone out of an overhang and charges in under the rockfall, blade first. |
| League | [auger](signatures/auger.md) | The Burrow | 9.75 | 7.1 | Heats the drill white, dives into the deck, tunnels under the target and erupts up through it. |
| League | [deepbore](signatures/deepbore.md) | The Chasm | 9.8 | 7.2 | Grinds the drill into the deck until a glowing chasm rips open under the target and slams shut. |
| League | [gimlet](signatures/gimlet.md) | The Rail Pin | 9.4 | 6.9 | Arcs climb the lance in three colours; a rail slug tears through rings and pins the target to the deck. |
| League | [mattock](signatures/mattock.md) | The Hammer Spin | 9.6 | 7.1 | Spins the hammer up white-hot over three turns, whirls down the field and swings it through the target. |
| League | [jackal](signatures/jackal.md) | Night Pack | 9.7 | 7.05 | Puts the lights out; two hologram copies circle and dart in, the real one lands a crossed double slash. |
| League | [weasel](signatures/weasel.md) | Light Fingers | 9.7 | 7.2 | Cloaks, touches the target ten times in a montage, is home before it notices; every touch bursts at once. |
| League | [cutworm](signatures/cutworm.md) | Sixteen Tubes | 9.8 | 7.2 | Lights sixteen tubes in three stages, paints sixteen pips, and a braided salvo carpets the area. |
| League | [rivet](signatures/rivet.md) | Weld Line | 9.7 | 7.0 | Clamps the target in its claw, welds it in three stages and punches a line of glowing rivets down its front. |

The Strike's own name (the title card and the shout) comes from the card data; the film name is the direction label.

## Known weak shots (after the first polish pass)

The first polish pass (2026-12-21) fixed every shot that was listed here. What still reads below the rest:

- **kestrel-zero:** the time-freeze beat is a grey, drained frame by design; check it reads as a freeze, not a fault.
- **mistral:** the stage-3 crown is a radial burst of ice spikes (by design).
- **zephyr:** the contrails cross for the first 0.1 s of the formation; the cage collapse is bright for a frame or two.
- **gannet:** the machine is small inside the spinning light at 4.6-5.0 s.
- **albatross:** the wave is a big bright arc over much of the frame at 5.1-5.6 s.
- **flint:** the six fronts read as bars of flame light more than rolling fire.
- **redoubt:** stage one is shot from behind, so its first steps read less clearly than stage two's.
- **auger:** the first frame or two of the pop at 9.0 s are empty sky before the machine comes up.
- **deepbore, gimlet:** the target is pale and pink for about 0.15 to 0.4 s after the hit.
- **mattock:** the hammer's slow-motion smear washes over both machines; the bone positions run a frame behind, so the
  glow sometimes sits a little ahead of the block. No Operator card has Mattock (or Basalt) as its signature machine,
  so the showcase pairs it with a stand-in League pilot.
- **jackal:** the hit stays bright for about 0.2 s; the close-up eyes are small at phone size.
- **weasel:** the stage-3 "gone" moment is a wink over an empty deck.
- **cutworm:** the tube lights are a little small at phone size; the carpet streaks are plain.
- **rivet:** in the throw shot the rivet line is small and far away.
- **scarp (kill):** pieces from the target's death and its fire can show through the burial dust.

## Sound

A sequence calls `c.sound(cue)` on its beats (`strike.segment` for each power-up stage, `launch.whoosh`,
`launch.land`, `weapon.howitzer`, `strike.windup` as the slow motion starts). The match plays them through the
normal audio cues; the Strike's own hit sounds still land at `hitAt`.

## Adding the next chassis

1. Write the shot list first, in `docs/signatures/<chassis>.md` (the rules above: a long staged power-up, comms lines, slow motion into the hit).
   Plan the comms with their real on-screen times (rule 3) before fixing the beats: two short lines before the shout
   take about 4 s.
2. Add `src/scene/signature/<chassis>.ts` exporting a `SignatureDef` (picked up automatically; `lines()` returns its
   comms as data, checked by `tests/client/signatureComms.test.ts`).
   The sequence writes the camera, the look, the attacker's pose, the title and the comms box (`comms()` in `kit.ts`)
   every frame; `c.once` fires one-shot effects; `c.land` must be called once, at `hitAt`. Shot offsets go through
   `at()` and `orbit()`, which scale them to the machine.
3. The showcase stages a duel for any chassis from the card data (its signature Operator, a brawler of another
   faction as the target; `duel: { gap, target }` on the def overrides). Check it with `battlefield.html?sig=<chassis>`,
   record the film, review the frames, and add the machine to the list above.
4. Title card styles: Concord `sky`, Dominion `siege`, League `forge`.
5. If the film adds its own objects (holograms, walls, studs), add them to `c.fx.group` and drop them in `end(c)`:
   the runtime calls it once when the film ends or is cut off (a reset or a resumed snapshot), and hides anything
   still left in the group that the film added.

## Pitfalls the first 24 films hit

- **Set the world speed before drawing anything.** `c.look` resets to world speed 1 at the top of every frame. An
  effect drawn before the shot code sets the slow motion takes its life from world 1, then lives 20 to 50 times
  longer in the crawl and piles up into a white fog. Set `c.look.world` first, then draw.
- **Per-frame effects in slow motion:** a glow or streak drawn every frame needs its life scaled by the world speed,
  or the copies stack up. Billboards fade in over the first twelfth of their life, so lives under about 0.1 s barely
  show at all.
- **Flashes decay in world time:** a flash or chroma kick just before the crawl hangs over all of it. Keep them small
  there, or fire them after the snap.
- **Ground height:** the deck is at y = 0. `c.home.y` is the attacker's hover height, not the floor.
- **Holding a bone:** the mixer poses bones after the film runs; a held arm needs a hook after the mixer that removes
  itself when the film stops asking (`afterMixer` in `rig.ts`, the bone patches in `jackal.ts`). `rig.ts` also holds
  `aimArm`, `spinNode`, `groundCrack`, `clods` and `gash` (a trench torn in the deck, drawn with depth by one shader).
- **The field moves the target in the showcase:** the demo keeps steering the target during a film, so a film that
  needs it still pins it (`pin()` in the Concord marksmen's files). In a match the clock is held, so it does not move.
- **The field's explosion brings smoke:** `c.land()` and `fx.explosion` leave smoke that hangs through the slow
  release. Films that need a clean frame draw their own smokeless burst (`blast()`, `pop()`, `fireBurst()` in the
  chassis files).
- **Hiding the target:** a film that shows the target's end itself (Scarp buries it) sets `c.killShown = true`; the
  runtime then removes the machine when the film ends and no kill-cam frames the empty spot.
- **Spaced puffs read as blobs:** a smoke trail made of big puffs a few metres apart reads as a chain of grey balls at a
  distance. Close-spaced thin puffs merge into a trail (Cutworm's braids).
