# M4 client: online play screens

Owner credit: evilgouki. The server, protocol and net client are documented in `docs/status/M4-server.md`; this note covers the client side only.

## What exists

- **Online entry (title).** On load the client looks for a match server (`GET /health`) at the manual address if one was set, then the page's own origin (the server serves the built game), then `localhost:5295`. Found: the "Online" switch opens the online screens. Not found (for example the GitHub Pages build): the switch is shown disabled with one line on how to start a server (`npm run server`). "Server address" sets a manual address (kept in `localStorage` key `bl-server`, not in the save). The probe runs in the background; offline play never waits on it.
- **Account.** Sign in, new Commander (name and passphrase) and guest, sign out. The passphrase lives in the form field only, is handed to the net client and cleared; it is not logged, not in any store and not in the save. The session token is held by the net client (`bl-net`).
- **First online deck / import.** A new online Commander picks one of the three starters (card faces, named confirm), or imports this device's Commander. The server's import rule is shown in full beside the button. The claim is the local save without the match in progress and the reward generator state; the local save is not changed.
- **Lobby.** Deck chooser (decks that are not legal with the server collection are listed but cannot be chosen, with the reason), a one-press copy of local decks that are legal online, Ranked (rating, tier and step, or "Unplaced"), Casual, private room (create a code, join by code), queue timer and leave, the fill-in AI offer after 8 s of waiting, latency bars, rank panel, leaderboard, recent online matches. A pending reward blocks the queues and shows the pick in their place.
- **Online match.** The same match screen on `OnlineDriver` (`src/client/online/onlineDriver.ts`), a `MatchDriver` over `NetMatch`. The local player is always presented as side A: when the server seats them on B, `online/mirror.ts` swaps the sides and turns every field position x into length - x for the state and the events, and turns command points back on the way out. So the HUD, camera, lane labels, launch range and own/enemy colours follow the local player with no change to the scene. No pause (the button reads "Menu" and the menu says the field is live), concede asks first and says it is a loss, opponent-disconnected banner with the countdown, reconnecting overlay with the forfeit countdown. Strike and brace use the server's rings: Strike asks the server, the ring opens on its `prompt` with its duration, the press is sent and the server's judgement is shown.
- **After the match.** Verdict and cause (including concede, forfeit, abandoned), rating before and after with tier, experience and level, the card granted for a loss or draw, the three faces for a win (the pick is sent with `claimReward`), "Rematch: open a new room" in rooms, back to the lobby (disabled until the card is picked).
- **Which profile.** Every online screen carries a green "Online profile" strip with the Commander's name, level, cards, Parts and rank, all from the server. Local screens are unchanged and show the local save.
- **Also in this pass.** `sceneAdapter.toFrame` reads `query.fieldLayout` and passes each Bastion's and the Carrier's fire range to the scene frame (`range`). `matchXp` reads the engine's `xp.win|draw|loss` tuning keys.

## How to try it

`npm run build`, then `npm run server` and open `http://localhost:5295` in two browser windows (or `npm run dev:all` and open the dev page: it finds the server on port 5295). Enter as a guest in both, make a room in one, join with the code in the other. `?autoplay=1` flies an online seat with the engine's AI (debug).

## Tests

- `tests/client/online.test.ts` (22): the seat mirror (double mirror is the identity; side B's view equals mirrored side A; a command is legal on the mirrored view exactly when its mirror is legal for the real seat; events), the driver over a fake match, the store over a fake net client (probe, manual address, accounts, passphrase never kept, import claim, deck filter, queues, AI offer, rooms, match start, result, reward pick, drop and kick), and the screens rendered to markup.
- `tests/e2e/client-online.spec.ts`: starts the real server on port 5296 (`BL_ONLINE_PORT`) serving the build in `BL_DIST` (default `dist`), opens two browser contexts, both guests, private room, a click-to-arm launch from the seat that is mirrored or not, the match to its end, both result screens, the winner's reward pick, sign-in kept after a reload. `SHOTS=1` writes `docs/status/client/online/*.png` from both players.

## Second pass (seat view, Strike, deck editor, result, rematch)

- **Seat B's view.** Both seats get the same overview: own Carrier on the left, the enemy's on the right, lane 1 above lane 2. The earlier shot 11 was not the overview at all: it was taken during the scene's Carrier-exposed camera beat, which swings to the struck Carrier (shot 10 of the same run was mid-beat too). Nothing in the camera is keyed to the real side, so no scene prop is needed. The e2e now proves it: it projects four field points (`projectLane` for both sides and both lanes) on both pages and requires them within 6 px of each other, own side left of the enemy and lane 1 above lane 2, before shots 10 and 11 are taken.
- **Strike cut-in.** `strikeStart` carries the attacker's Operator name, portrait URL and wind-up kind; `hud.strikeRings` is off and the client's ring is drawn at the `onCutAnchors` point for its kind (strike or brace), sized from the anchor radius. While a cut-in plays, the Tactic slots, coach, unit tags and inbound marks step out of the way.
- **Online deck editor** (`OnlineDeck`, lobby button "Edit online decks"): the deck builder on a `DeckBook` over the server profile. A legal edit is sent with `saveDeck` (debounced), an unfinished deck stays a working copy and says why; delete uses `deleteDeck` when the net client has it.
- **Online result**: timeline and per-side table from `matchEnd.stats` (falling back to the client's own fold), turned to the reader's seat by `mirrorStats`.
- **Rematch**: "Rematch in this room" when the net client has `rematch` and `matchEnd.rematch` allows it (ask, be asked by name, accept or decline); otherwise the old new-room fallback.
- **https pages**: when the page is served over https and no server answers, the Online entry says a plain http server cannot be reached from there and that the game must be opened from the server's own address.

## Gaps

- The coach is not shown differently online; `?coach=0` hides it.
- An online deck that is not legal yet lives only in the page (it is lost on reload); the server stores legal decks only.
- The online ring is still timed by the server's prompt; the cut-in on a software renderer can lag the ring by a frame or two.

## Requests

- Scene: with `hud.strikeRings` off the cut-in still draws its own verdict word (STRIKE / GOOD ...) at the top left, over the HUD bars (shot 12 of the first pass); the defender wipe (0.58 of the hold, 0.3 s) crosses the screen at the ring's sweet spot (0.78 of a 2 s window), so the mark is pressed under stripes; keep the plate inside `viewInsets`.
- Server: none open (rematch, `/health` CORS, `--tick-ms`, stats in `matchEnd` have landed).
- Engine: none new.

## Screenshots (`docs/status/client/online/`, 1600x900, all opened)

Written by `SHOTS=1 npm run e2e -- tests/e2e/client-online.spec.ts --trace off` against the real server at real speed; `-a` is the room's owner (Vale, seat A), `-b` the joiner (Okoro, seat B, shown mirrored).

- `00` title with no server found, `00b` the server address form with its error, `01` title with the server found.
- `02-a/b` sign in, `03-a/b` guest entry, `04-a/b` first online deck with the import rule, `05-a` lobby, `20-a` the online deck editor after a rename was saved to the server.
- `06-b` casual queue with the timer and the fill-in AI offer, `07-a` private room with its code, `08-b` join by code.
- `09-a` match menu (no pause), `10-a` and `11-b` the same moment from both seats: same overview, each Commander's own Carrier on the left; `10b-a` and `11b-b` later in the match, between cut-ins; `12-a` the server-timed brace ring at the cut-in's anchor.
- `13-a` opponent disconnected with the countdown, `14-b` reconnecting overlay.
- `15-a` and `16-b` results with the timeline and the table in each reader's own terms, `17` a face chosen, `18` after the pick, `21` the rematch offer by name, `19` lobby afterwards.
