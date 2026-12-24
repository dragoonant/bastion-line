# Client: named Strikes, missions, after action, bridge announcers (D29, D30)

## What exists

- **Named Strikes (D30).** The Strike button on a fielded machine carries the Rig's own Strike name, with its shape (glyph and a word: Single, Line, Cone, Blast, Burst), its power and its segment cost against the gauge. The card face and the ready hand card show name, shape glyph, power and cost on one line; the inspect view has a full sentence (`strikeLine`) and the card's rules text. The power shown is the card's own figure (`strike.power`); links and timing change what lands, and the inspect view's live numbers stay the engine's.
- **Missions (PROG-5).** `src/client/data/missions.json`: nine beginner missions (launching, doctrine, guarding, Strikes, links, the ladder) and a pool of thirteen weekly missions, seven on the board each UTC week (the same seven for everyone, Monday to Sunday). `src/client/missions.ts` is pure (time is passed in): `factsOf(result)` turns a finished match into counts, `applyMatch` moves the board, `claim` pays a finished mission once. Rewards are Parts or one rolled card (the reward generator of the save, so a reload cannot reroll). Save version 4 adds `missions` (migration from 3; stored progress is read defensively). Screens: **Mission board** (title menu and debrief), a **Missions** block on the debrief listing what the match moved. A match conceded too early to give a card moves nothing.
- **After action.** A new sheet between the match and the debrief (offline: screen `afterAction`; online: the first sheet of the result screen): per side damage to machines and to structures, machines shot down and lost, Bastions destroyed, launches, Supply spent on launches, Strike damage; each side's machine of the match; Strike timing (perfect, good, mistimed) and braces; and a line of when each Bastion fell, with Surge and the end marked. All of it is counted in `stats.ts` from the engine's event log (`hit`, `structureHit`, `launch.cost`, `downed.by`, `strike.timing`). The debrief with XP, missions and the card follows.
- **Bridge announcers (D29).** `src/client/announcer.ts` (pure) maps the events of each tick to at most one line: a priority per event, a cooldown per event, once-a-match lines, one channel that a line holds while it is spoken, and one waiting slot (the enemy's reaction after the officer's line). One friendly bridge officer per faction, chosen by the deck flown, and an enemy voice heard through an intercept. `src/client/components/Bridge.tsx` listens through `eventTap` (a second listener beside the match screen's own, so the match controller is untouched), calls `say(id)` and shows the line as a caption under the clock. 96 lines; ids and scripts are in `docs/audio-lines-announcers.md` (a test keeps it in step with `src/client/data/announcer.json`). Until clips exist the caption is all there is.

- **Strike films online (D31).** The net client is made with `films: true`. `RemoteHooks.films` (`src/client/driver.ts`) carries the server's film through `OnlineDriver`; the match controller turns the scene's signature films on for network play, reports `filmDone()` when a film hands back (at once for a Strike with no film on this screen), `filmDone(true)` on a tap-to-skip after the hit, and ends its own film when the server says the other player skipped or the cap passed. The two-window e2e samples each page: both are shown films, and the tick stands still for each film of a second or more.
- **Ranked for guests.** The Ranked button is closed to a guest with the reason on it, and "Become a Commander to fly Ranked" opens a name and passphrase form (`client.upgrade`); the passphrase lives in the form until it is sent and is never stored. Everything the guest has stays. A server that sends `info.guestRanked: true` keeps Ranked open for guests.
- **Sound.** `strike.joint` on a joint Strike landing, `overdrive` on Overdrive starting, `lock.on` when one of the player's units takes a new target (at most once per `lockOnGapTicks` in `src/client/data/audio.json`). The 96 announcer ids match the `bridge` preload group in `public/audio/manifest.json` one for one.
- **Painted card frames.** `CardFace` wears `public/art/frames/<rarity>.png` with the art, text and faction-bar windows of the frame manifest (`src/client/data/frames.json` is a copy; a test keeps it equal). The text window holds name, class line (dropped for a long name), stats, ability, Strike and links; the inspector has the full text. Below 0.63 scale a card shows art, cost, glyph and name only. The hand's unit cards take the same image as an edge (nine-slice) with the faction colour in the bar, except while armed, selected or followed, when the state colours the plate. If a frame image fails to load, that rarity falls back to the code-drawn plate everywhere.

## Joint Strike and Overdrive (JOINT-1, OVERDRIVE-1)

- **Joint Strike panel** (`src/client/match/Orders.tsx`, right side above the Strike gauge, key **J**). It appears when two fielded machines form a pair: every pair in `query.jointStrikes` gets a lit row with both machines' pictures and rail numbers, the lead's Strike name and shape, the segment cost, the damage on the first target for a perfect, good and missed press (`query.jointPreview`, one call per timing), the target and the shared link names. A linked pair in one lane that is only short of something (segments, a target, too far apart, already Striking, stunned, recovering) gets a dim row with the engine's reason in words; pressing it says the same in a toast. At most two rows, legal ones first.
- **Its ring** is the Strike ring: the press sends `jointStrike { a, b }`, the engine's `hold` (with `joint` and `partner`) opens the ring titled "Joint Strike" with both names, and the press sends `strikeTiming`. Online the request goes out as the server's Strike request with a partner (`remote.strike(a, b)`) and the server's ring is titled the same way.
- **Overdrive plate** (left column under the two Tactics, key **O**), all from `query.overdrive`: "Unlocks at Surge", "Need N Supply", "Ready: press to call" (pulsing), "Running: N s" with a draining bar, then "Spent". It always shows the cost and what the rush does (speed and fire-rate multipliers and seconds). Pressing it when it cannot be called says why. The enemy's Overdrive shows as a red tag with its countdown.
- **Around them:** feed callouts ("Joint Strike: <name>", "Overdrive: every machine at full burn", enemy versions); the bridge lines `jointStrike`, `overdrive`, `enemyJointStrike`, `enemyOverdrive` fire from the real events; sound cues `strike.joint` and `overdrive`; statistics count `jointStrikes` and `overdrives` per side; four new missions (`b-joint`, `b-overdrive`, `w-joint-3`, `w-overdrive-3`) on two new metrics, which the server picks up through `missions.ts`; the online autopilot now sends the AI's Joint Strikes and Overdrive too.
- **Field length:** nothing in the client assumes a length. Launch stretches, the landing preview and countdown, targeting clamps, the scene frame (`fieldLength`) and the seat-B mirror all read `field.length` / `query.fieldLayout` (tested in `tests/client/orders.test.ts` at the current 130).
- **Debug hook:** `__blc.orders()` returns the panel's rows and the Overdrive query.
- **Three fixes found on the way:** (1) a signature film's safety release ran on the wall clock (film length plus two seconds), so on a slow renderer it gave the match clock back while the film was still playing and a tap could no longer skip it (`signature-skip.spec.ts` failed about half the time); the release now follows the film's own time, and the hold is also taken from the scene's `onSignature(true)`. (2) The left column's container swallowed taps in the gaps between and below its plates; only the plates take input now, and the Overdrive plate steps aside while a launch is being placed. (3) At 720 pixels high a fielded card's two role icons covered its name and the stat row lost its last figure under the painted frame; the icons sit side by side there and the row is tighter.
- **Follow test:** the three-second wait in `client-follow.spec.ts` covered for a tap on a moving card. A fielded card lifts with a CSS transition; under the slow test renderer (frames a few hundred milliseconds apart after a fast-forward) the tap point was worked out mid-lift and landed a few pixels low, on the ability button just under the card's middle, which is not a follow tap. The test now waits until no card is animating and taps the card's picture.

## Playtest fixes (hand-played ranked match, M4 playtest report)

Checked in headless Chromium at 1600x900, where rendering is not throttled (a visible, headed Chromium cannot be started from this workspace: the launch is refused). Two throwaway probes sampled the match screen every 40 to 100 ms; the numbers below are theirs.

1. **Close-ups chained: real.** Before the change a local match had a kill-cam, cut-in or film on screen for 95% of its first two minutes, with three kill-cams back to back. The scene now asks the game before each automatic close-up (`rt.closeUpGate`, the one scene line this needed) and `src/client/match/closeups.ts` holds the rule: none with the setting off, none while a ring is open or waiting, a Strike holds, or another shot, cut-in or film has the camera; a kill-cam also not while a card or order is being aimed, not within 20 s of the last shot, and never in a network match (the server clock cannot wait, so a kill-cam there only hid a live field). A falling Bastion keeps its shot. Same probe afterwards: one kill-cam taken, four turned down. **Settings: "Automatic close-ups"** (on by default, saved as `settings.closeUps`) switches all of them off. On a slow renderer a single kill-cam or Strike film still lasts far longer than on a real GPU because the scene counts their length in drawn time (see Requests).
2. **Online brace ring: partly real.** The ring was drawn and on top in every sample, and a press on it was judged (`good`). Two real faults made a press go missing: Space was offered to "skip the film" before the open ring, and a kill-cam could have the screen when the ring opened (the page was then too slow to take the press in time). Now an open ring always takes Space first, and a network match has no kill-cam. The online e2e watches every brace ring on the hand-played seat from inside the page (drawn inside the window, the element under the pointer, no kill-cam) and answers with Space; at least one press must reach the server.
3. **Esc.** Order: Settings sheet, menu, armed card or order, followed machine, selected card. The menu opens only with nothing armed and never while a timing ring is open (the Menu button still works then). Esc also closes Settings from a focused slider. In a network match a play key (1-5, Q, E, S, A, Z, X, J, O, Space) pressed with the menu up closes the menu and does its job. The key list in the menu says "cancel what is armed; with nothing armed, this menu".
4. **Reward pick: the pick did register.** The disabled button in the screenshot was the sheet's "Back to the lobby" button, which waited for the separate "Keep <card>" button under the faces. Now the chosen face is marked (`aria-pressed`), and the sheet's main button reads "Choose a card above first" (disabled), then "Keep <card> and go to the lobby" (enabled: it claims the card and opens the lobby).
5. **Stand-ins at match start: real.** The loading veil now also waits for both sides' Carrier and Bastion models (`loadStructures` in `match/models.ts`, capped at 20 s; a missing file leaves the scene's stand-in). The local e2e checks that all six structures wear a model when the veil lifts.
6. **`Prompt.partner`.** The server's ring message names the second machine of a Joint Strike (`src/net/protocol.ts`, `server/match.ts`), also on the ring re-sent after a reconnect; the client titles both the attacker's and the defender's ring from it and keeps the old guess only for an older server.

## Teaching a new player how to win

Four pieces, all in `src/client`, all reading their numbers from `query.*`, the state, the events or `tn` (no rules maths in the screen).

1. **How to Play** (`screens/HowTo.tsx`, numbers in `howto.ts`): on the title menu and in the match menu (the match stays held behind it; Esc steps back to the menu). Seven drawn sections: the three jobs with the role multipliers from `query.roleEdge`, one Warden per lane (the guard figure from `query.guard`, "a second Warden adds nothing"), how to take a Bastion in three pictures (Hunter clears or baits the Warden, two Breachers together just outside the guns, a Breacher's Strike to finish), Supply, placing and landing markers, Strikes and bracing, Surge. Inside a match the page quotes that match's numbers. There is no landing shield and the page does not mention one.
2. **Rung briefings**: every rung in `data/ladder.json` has `counter`, two or three lines of "How to beat it" written from that Commander's deck and plan, shown under "Their plan" on the launch-orders screen. `tests/client/progress.test.ts` checks the lines against the doctrines the engine gives each deck ("fields no Warden", "is her only Breacher", "only Warden"), so a deck change that makes a line untrue fails the test. Rewrite the lines when a rung's deck changes.
3. **Coach hints** (`match/hints.ts`): a dismissible strip above the hand in matches against the AI. At most one tip in 20 s, each tip at most twice a match, never while a ring, a film or a kill-cam has the screen, never online, never in the guided match. Settings has "Coach hints" (on by default). Triggers: two or more Wardens fielded; a Breacher launched alone into a lane whose Bastion is guarded (judged 3 s after the launch, so a pair counts as a pair); a Breacher downed within 6 s of landing; Supply at 90% of the cap for 4 s with a card ready; the enemy Warden off its post while still on the field; the Strike gauge full for 6 s with a machine on the field; Surge.
4. **Guided first match** (`tutorial/script.ts`, `tutorial/sim.ts`, `tutorial/Tutor.tsx`): on the title menu, marked for a first visit with a "Not now" beside it. Six steps on the real engine: post a Warden, clear their Warden with a Hunter, two Breachers together outside the guns, Strike the Bastion, brace an enemy Strike, bring the Bastion down. The clock waits at each step until the Commander acts (the pair of Breachers goes in on the same tick); the marked card is lit with an arrow, the landing spot or stretch is drawn on the field, and a command the step does not ask for is turned down in words. Nothing is awarded and nothing is written to the match history; the save only remembers `tutorial: 'done' | 'skipped' | null`.
   - No engine rule was changed. The lesson is a setup: a fixed seed, two starter decks picked by the doctrines they field (no card ids in the code), a handicap (`A.supplyRate` 2, `B.hullMult` 0.6) and tuning overrides passed in `Setup.tuning` (no opening shield, a 900 s clock, no field event, a Strike gauge that starts at 2).
   - `MatchSim` gained two optional hooks, both null in every other match: `opponent` (side B's commands come from it instead of `aiCommands`) and `gate` (while true, only a tick that carries a player command runs). `TutorialSim` extends `MatchSim` with the script and filters `check` and `submit`.
   - The scripted opponent launches one Warden to its post at the start and, for the brace step, one Hunter that Strikes (twice at most). It never attacks a Bastion.
   - If a step goes wrong the script recovers: a lost Hunter is asked for again, a lost pair of Breachers is asked for again once repaired, a Bastion that falls early skips the Strike step, and an unbraced Strike gets one more try.

Tests: `tests/client/hints.test.ts` (11), `howto.test.ts` (2), `tutorial.test.ts` (6: the lesson flown to the end with and without bracing, the waiting clock, the same-tick pair, the save field, an ordinary match untouched), the briefing check in `progress.test.ts`; e2e in `tests/e2e/client.spec.ts` (How to Play from both places plus the briefing; a coach hint appears, is dismissed, and the setting stops them) and `tests/e2e/client-tutorial.spec.ts` (the lesson played through the screen with real clicks and key presses to a fallen Bastion; "Not now" and "Leave").

Known gaps: the How to Play drawings are diagrams, not screenshots of the field; in the guided match the Breachers shoot from the far end of the lane, small in the commander view (the lesson does not move the camera); the lesson's enemy Strike is braced or missed in real time, and a miss gets a single retry.

## Display checks (every screen, every window)

`tests/e2e/layout.spec.ts` walks the whole game (name prompt, title on a first visit and with a save, the server-address
sheet, starter pick, launch orders in both modes, deck builder, collection, missions, settings, How to play, the match at
its start, mid-fight and with the menu up, after-action, result, and the online account, guest, first-deck and lobby
screens) at 1920x1080, 1366x768, 1280x720, 1180x820, 1024x768, 768x1024 and on a touch-emulated tablet at 1000x700.
It is part of `npm run e2e`. The rules live in `tests/e2e/layout.ts` (`layoutProblems(page, case)`):

- `page-scroll`: the page never scrolls; only the scroll containers a screen names may.
- `outside` / `cut-top`: no control or text reaches outside the window; nothing starts above its top.
- `clipped`: nothing is cut by a box that hides its overflow.
- `text-cut`: no text is wider or taller than its box unless the box ends it with an ellipsis.
- `overlap`: no two controls that take a press lie over one another (measured on the part of each that is drawn).
- `apart`: the HUD panels a screen names do not lie over one another (they take no presses, so `overlap` cannot see them).
- `primary`: the screen's main button is whole, inside the window, and is what a press at its centre reaches.
- `small-text` / `small-target`: no text under 12 px as drawn (a scaled card face counts at its drawn size), no control under 40 px.

A new screen is one more `at(page, vps, 'name', { primary, scrolls })` line in the journey. A deliberate exception is
`data-layout="skip"` in the markup or an `ignore` selector on the case; none is in use. With `LAYOUT_SHOTS=1` (or
`SHOTS=1`) every screen at every window is written to `docs/status/client/layout/<screen>-<window>.jpg`. The online
screens need the match server: the spec starts its own on `BL_LAYOUT_PORT` (default `BL_ONLINE_PORT` + 1, else 5297).
`LAYOUT_LOG=1` prints each finding on one line.

What the first run found (931 findings) and what was changed:

- **Title**: nine rows ran off the top of a tablet window, hiding Continue. Now at most five rows (Continue or New
  game, the guided match on a first visit, Online, Deck | Collection, Missions) and one strip of small switches (How to
  play, Guided match, New game, Settings, Server). Every note is one line, ended with an ellipsis if it does not fit.
  Online shows a one-line status ("Needs a match server · see how"); the https explanation is in the server-address sheet.
- **Starter pick** and **launch orders**: the decks' faces were a fixed size and ran out of their plates (the deck plate
  scrolled and hid "Open the deck builder"). Faces are now sized to the room they have (`components/useBox.ts`, `fitBlocks`).
- **Result**: Rematch and the other ways on were below the fold of the scrolling sheet on four windows. They are now a
  foot bar that stays in view.
- **Online first deck**: the confirm button was below the fold; it now sits under the scrolling list. **Lobby** at
  narrow widths: three plates each scrolled inside a scrolling grid; now the lobby alone scrolls.
- **Match HUD, upright tablet (768x1024)**: the Supply meter and the Strike gauge were pushed off both sides. The hand
  takes the width and the gauges stand above its ends. The camera buttons were 30 to 32 px tall, now 40.
- **Callout feed** ran under the Joint Strike panel on three windows: it now shows as many callouts as fit above
  whatever stands below it.
- **Deck builder**: the remove buttons on the rails were 32 px wide (now 40), and on a narrow panel names were cut
  mid-word; the Rig and Operator of a rail now sit one over the other there.
- **Card faces**: the full face's small print is 14 px, so under scale 0.86 it was drawn under 12 px (deck grid at
  0.72, rewards at 0.64 to 0.74), and the short face's lines were under 12 px below about half size (starter, launch
  orders, lobby). The full face is now used from 0.86 up (deck grid on wide windows), the short face below that, and a
  thumbnail tier under 0.56 keeps art, cost, glyph and name at a fixed drawn size. Hold or right-click still opens the full card.

## React error 185 in matches (fixed)

"Maximum update depth exceeded" on the match screen was not a render loop. React 19 counts commits that end with an
at-once update still waiting and throws at fifty in a row. The match store commits at once on every tick and event;
redraw timers (field overlay, banners, the tutor's arrows) and the toast timers set state as ordinary deferred
updates, which a steady stream of store commits kept waiting. On a busy machine the count reached fifty; online it was
reached fastest because the debug autopilot re-sent each command every tick until the server answered, and each repeat
came back as a rejection toast. Fix: timed redraws go through `match/useTicker.ts` (commits at once with `flushSync`),
the toasts set no state from an effect body, and the online autopilot does not repeat a command for a second.
`tests/client/ticker.test.ts` keeps bare timers off the match screen; `tests/client/online.test.ts` covers the autopilot.

## Debug hooks

`?hints=1` shows coach hints even with `?coach=0`. `window.__blc.hints()` (tips shown this match and the one on screen), `.tutorial()` (the guided match's step, whether the clock waits, what it points at).


`window.__blc.result()` (the last match result), `.films()` (Strike films of a network match: announced, done, skipped, playing), `.bridge()` (ids of the lines spoken this match), `.bridgeSticky(on)` (keep a caption up, for screenshots). `.closeUps()` (automatic close-ups of this match: taken, and turned down).

## Missions on accounts

`src/client/missions.ts` and `src/client/data/missions.json` import nothing from the DOM, like `progress.ts`, and the server uses them as they are: the profile carries `missions`, a finished online match moves them (`matchEnd.missions` lists what moved), and `claimMission(id)` pays a finished mission and answers with what was paid. The client side: a **Missions** button in the online lobby (with the count of rewards ready), the same board fed from the profile (`OnlineMissions.tsx`), and a line on the online result naming the missions the match moved. Online matches do not move the local save's missions (the local save is untouched by online play, as before). Keep the exported names of `missions.ts` stable: the server imports `applyMatch`, `claim`, `cleanMissions`, `emptyMissions`, `factsOf` and `rollWeek`.

## Requests

- **Engine:** (a) `ability` and `tactic` events carry no Supply cost, so the sheet says "Supply spent on launches" and leaves out abilities, Tactics and relocation; a `cost` on those events (or a running `supplySpent` per side in state or `query`) would make it the whole figure. (b) With fractional field positions (the scaled field), a range check at the exact edge differs by float dust between a seat and its mirror (`|point - x| > range`); a small epsilon in the range checks would make seat B identical at the edge. (c) Overdrive and Joint Strike: the announcer reads the `overdrive` event and a `hold` event with `joint: true`; both carry `side`, so nothing more is needed for the lines. The buttons for them are not built yet.
- **Audio:** the announcer ids are `vo.bridge.<faction>.<event>.<n>` and `vo.intercept.<event>.<n>`; they overlap the generic `vo.officer.*` lines on launch, Bastion lost, Carrier exposed, Surge, win and loss.
- **Server:** `ServerInfo` does not say whether guests may fly Ranked (`guestRanked` in `server/config.ts`); the client closes Ranked to every guest unless `info.guestRanked` is true, so send that field if the setting is ever switched on.
- **Server (Joint Strike):** done here (`Prompt.partner`), see the playtest fixes above. `server/build/server.mjs` is not tracked: rebuild it with `npm run build:server` before the next deployment.
- **Scene (close-ups):** `src/scene/runtime.ts` gained `closeUpGate` (asked in `startKillCam` and before the Bastion shot); nothing else in the scene changed. Still open for the scene owner: a kill-cam and a Strike film count their length in drawn time, so at one or two frames a second (software rendering, a hidden tab) one shot lasts 25 to 60 s; a cap in wall-clock time would bound that.
- **Scene:** none. The Joint Strike and Overdrive lines in `src/client/sceneAdapter.ts` came with the scene commit `81dc04d`.
- **Scene / match view:** none. Files under `src/client/match/` changed here: `Hand.tsx` (Strike button, Strike line, frame edge), `matchAudio.ts` (three cues), `controller.ts` (online films: about twenty lines, one in `attach`, the film hooks beside the other remote hooks, one line each in `onSignature` and `skipSignature`).

## Screenshots (`docs/status/client/`, 1600x900)

`04b-inspect` (the Strike sentence), `06b-bridge-line`, `07-mid-match` and `08-strike-timing` (named Strike buttons), `10b-after-action`, `11-result` (missions block), `11b-missions`, `11c-mission-collected`, `12b-after-action-win`, and online `15a-after-action-a`, `22-guest-becomes-commander`, `23-lobby-commander-ranked-open`. Frames: `22-frames-starter-pick`, `23-frames-binder-<rarity>` (five), `24-frames-inspect-legend`, `25-frames-hand`, `25b-frames-hand-close`.

Teaching: `34-coach-hint`, `35-how-to-play`, `35b-how-to-play-lower`, `36-rung-briefing`, `37-tutorial-offer`, `38-tutorial-warden`, `38-tutorial-hunter`, `38-tutorial-breachers`, `39-tutorial-strike`, `40-tutorial-ring`, `41-tutorial-done`.

Joint Strike and Overdrive: `26-joint-strike-short` (a pair short of segments, with the reason), `27-joint-strike-ready` (plus `-1280` and `-1024`), `28-joint-strike-ring`, `29-overdrive-locked`, `30-overdrive-ready`, `31-overdrive-running`, `32-overdrive-spent`.

Playtest fixes: `33-settings-close-ups` (the new switch), `05-match-start` (Carriers and Bastions wear their models in the first frame), online `17-reward-pick-winner` (the chosen face and both buttons that keep it), online `12-server-timed-ring-a` (the defender's brace ring during the attacker's cut-in).
