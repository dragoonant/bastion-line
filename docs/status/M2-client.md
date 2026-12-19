# M2 client: status

The playable client. A full match against the AI can be played from the title screen, with a deck builder and a save.
Owner credit: evilgouki.

## What exists

| Area | Files | Notes |
| --- | --- | --- |
| Shell and flow | `src/App.tsx`, `src/client/store.ts`, `src/client/screens/*` | Title (Continue when a save exists, New game, Deck, Collection, Settings), commander name prompt on first run, starter pick (three starters as card-face grids, named confirm), launch orders (AI level, field, links switched on), match, after-action report (Rematch / Deck / Title). `src/client/rewards.ts` holds the `onMatchEnd(result)` seam for reward picking. |
| Match | `src/client/match/*` | `<Battlefield>` fills the window, HUD on top. 10 Hz sim on a timer with an accumulator (`src/client/sim.ts`), paused while the tab is hidden; the scene interpolates. Player is side A, the AI drives side B through `aiCommands` on its own RNG state. Every input is checked with `checkCommand` and a refusal is shown in words (`src/client/text.ts`). |
| Free placement | `src/client/launchApi.ts`, `match/FieldOverlay.tsx` | A unit can be placed at any point of the legal stretch of either lane. The stretch is lit; a ghost follows the pointer or the keyboard cursor and shows `query.launchPreview` results: flight time ("Lands in 3.1 s"), the enemies it will meet (those still in flight are marked), Bastion or Carrier gun cover, and the engage ring. Drag a card onto the field and release, or click a card (or press 1-5) and click a point. Dragging back to the rails, Esc or right-click cancels. Touch drags aim 64 px above the finger. Units in flight on both sides get a landing marker with a countdown; the enemy's is red and pulses. |
| HUD | `match/Hud.tsx`, `match/Hand.tsx` | Hand of five Sortie cards on the rails (ready / cannot afford / in flight and fielded as a control plate with hull bar, ability, Strike and relocate buttons / repairing with countdown), Supply tube with regen tick, shared Strike gauge segments, launch-window clock with Surge state, Carrier hull as deck lamps, Bastion bars, guard shields, Tactic slips (main and sub, with lane or point targeting), event feed, toasts, pause menu (Resume, Settings, Concede). |
| Strike and brace | `match/controller.ts` | Strike opens a timing ring (the field waits about 1.3 s); the press sets the `timing` sent with the command. When the AI Strikes, a brace ring runs for the length of the engine's hold; the press sends `brace { timing }`. The scene's cut-in plays from the events. |
| Inspect | `components/Inspect.tsx` | Press and hold (400 ms) or right-click any card, hand card or fielded unit: enlarges in place with `query.cardText` and live `query.sortieStats`. No native tooltips anywhere. |
| First-match coach | `match/controller.ts`, `match/Hud.tsx` | Eight dismissible prompts tied to state: launch, Supply, intercept (place slightly behind an inbound enemy), ability, Strike, brace, guard, Surge. "Stop the briefing" turns them off. |
| Deck builder | `screens/DeckBuilder.tsx`, `src/client/deckcode.ts` | Collection grid with filters (faction, role, class, rarity, cost, link, text, owned only), five rails (Rig + Operator, by drag onto a rail, drag onto a card of the other kind, or click then click), main and sub Tactic, live `deckErrors` in words, live links from `query.links` including "one more switches this on", signature marker, role count and cost curve (from a throwaway `createMatch` + `query.launchCost`), several named decks, copy, delete, export and import as a `BL1-...` code (versioned, checksum, unknown ids named). |
| Save | `src/client/save.ts` | localStorage `bl-save`, version 2 with a migration step, corrupt saves moved to `bl-save-corrupt` with a notice. Holds commander, decks, selected deck, settings, history and a mid-match snapshot (engine state + AI RNG, every 3 s and on pause): Continue resumes the match if the engine version matches. |
| Cards | `components/CardFace.tsx`, `ArtSlot.tsx`, `Icons.tsx`, `src/client/art.ts` | CSS/SVG frame: chamfered plate, faction bar, rarity as plate metal, cost drop, role and class glyphs, stats, lines for ability and Strike, links. `ArtSlot` is the single art component: chassis concept image when `art/concepts/<chassis>.png` exists, faction emblem otherwise, a neutral silhouette with callsign for Operators. Below 62% scale a card shows art, cost, glyph and name only. |
| Audio seam | `src/client/audio.ts` | Named cues and music states, no-ops until a backend is set with `setAudioBackend`. |
| Settings | `screens/Settings.tsx` | Quality tier (passed to the scene), master / music / effects volume, reduced motion, colour-safe side and faction markers. |
| Scene adapter | `src/client/sceneAdapter.ts` | Engine state and events to `SceneFrame` / `SceneEvent`, including placed launches (`pos` 0..1, `lat`, `eta` seconds) and each Sortie's `lat`. |

## How to run

- `npm run dev` then open `http://localhost:5290/`.
- Tests: `npm test` (client suites in `tests/client`), `npm run e2e -- --trace off` (port from `PW_PORT`, default 5291).
- Screenshots: `SHOTS=1 npx playwright test client-shots --trace off` writes `docs/status/client/*.png` at 1600x900 (`SHOT_W` / `SHOT_H` change the size).

Keys: 1-5 arm a card or select a fielded unit, Q/E (or up/down) lane, left/right move the point (Shift for single steps), Space confirm / press the ring / brace, S Strike, A ability and R relocate for the selected unit, Z and X Tactics, Esc cancel or pause.

## Debug switches

| Switch | Effect |
| --- | --- |
| `?unlock=all` | Own every card. |
| `?autoplay=1` | Side A is played by `aiCommands` too. |
| `?speed=20` | Fast-forward (1-60); the scene only gets major events. |
| `?quality=low|medium|high` | Scene quality for this visit. |
| `?seed=N` | Fixed match seed. |
| `?coach=0` | No coach prompts. |
| `window.__blc` | `state()`, `advance(sec)`, `autopilot(on)`, plus `speed(n)`, `freeze(on)`, `screen()`, `ui()`, `cues()`. |

## Known gaps

- Reward picking, card art for the 15 chassis without a concept image, Operator portraits and all sound are later milestones (seams are in place).
- Placement is drawn by the client's own overlay (lit stretch, ghost, ring, arc, inbound markers). The scene's new `placement` prop and `onPlace` callback are not used yet; the swap is confined to the launch branch of `FieldOverlay` and `launchApi.ts`.
- The ghost's sideways position is sent as `lat`, but the client's lane half-width (`match/field.ts`) is its own constant; it should come from the scene once the field is re-proportioned.
- The picture is shifted up with `camera.setViewOffset` so the hand does not cover the near lane. The scene has no prop for this.
- The Strike ring is client-side: the sim waits while the player times the press, because the engine takes `timing` inside the command. Fine against the AI, not for PvP.
- Collection is a plain grid. Deck builder drag is pointer-based and works with touch, but has no keyboard path.
- At 1024x768 the hand cards drop their stat glyphs and the aim bar drops its key hints to fit.
- Under software rendering the scene's camera beats take many seconds (its frame step is capped), which only affects automated screenshots.

## Requests

Engine owner:
- A two-phase Strike (start the hold, then send the timing) so the ring can run inside the engine's hold.
- Balance: on Easy, an idle or autopilot side A regularly loses both Bastions within the first minute against the Vesper League starter, and Surge shows from about 3:15 left on a 4:00 clock. Worth a look for a first match.
- A deck preview query for incomplete decks (cost and hull per pair without `createMatch`).
- `query.guard` naming which Warden guards a structure, for a HUD line.

Scene owner:
- A prop to offset or inset the framed area (the client uses `setViewOffset` now), and a public field-to-screen / screen-to-field pair so the client stops reading the camera.
- Options to switch off the scene's own feed, end banner, Surge text, Strike rings and gauge (the client hides them with CSS).
- A reduced-motion switch (shake, cut-in length).
- Lane half-width and the pos-to-world function exported for the client overlay, or confirmation that `placement` + `onPlace` cover keyboard and touch-drag input so the overlay can be dropped.

## Update
The match screen now uses the scene placement ghost, view insets, HUD switches and entity anchors, and the reward loop (collection, card rewards, workshop, ladder, Commander level, save version 3) is built: see `M3-client.md`.
