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

## Gaps

- Rematch makes a new room and shows its code; the protocol has no rematch message, so the other player has to join again.
- Online deck building: the lobby can copy legal local decks to the online profile, but there is no online deck editor yet (the deck builder still edits the local save).
- The result screen shows the server's summary; the timeline and the per-side numbers of the local result screen are not shown online.
- The coach is not shown differently online; `?coach=0` hides it.
- A probe on a `https` page cannot see a plain `http` server on another host (the browser blocks it): the manual address only helps on pages served over `http`.

## Requests

- Server: answer `/health` with `Access-Control-Allow-Origin` (the dev page probes across origins and has to fall back to an opaque request); a rematch message for rooms; a `--tick-ms` option for test runs; an "accept the AI" message so a queued player keeps their place when they take the offer (now the client queues again with the flag); per-match stats in `matchEnd` for a fuller result screen.
- Scene: a view-side prop is not needed now (the client mirrors); keep the Strike cut-in plate inside `viewInsets`.
- Engine: none new.

## Screenshots (`docs/status/client/online/`, 1600x900, all opened)

Written by `SHOTS=1 npm run e2e -- tests/e2e/client-online.spec.ts --trace off` against the real server at real speed; `-a` is the room's owner (Vale, seat A), `-b` the joiner (Okoro, seat B, shown mirrored).

- `00` title with no server found (entry disabled, how to start one), `00b` the server address form with its error, `01` title with the server found.
- `02-a/b` sign in, `03-a/b` guest entry, `04-a/b` first online deck with the import rule, `05-a` lobby.
- `06-b` casual queue with the timer and the fill-in AI offer, `07-a` private room with its code, `08-b` join by code.
- `09-a` match menu (no pause), `10-a` and `11-b` the same match from both seats (each Commander on the left in green), `12-b` the server-timed Strike ring.
- `13-a` opponent disconnected with the countdown (a brace ring from the server is open at that moment), `14-b` reconnecting overlay.
- `15-a` loser's result with the granted card, `16-b` winner's result with three faces, `17` a face chosen, `18` after the pick, `19` lobby afterwards with the match in the history.

Seen in them and not mine to fix: the scene's Strike cut-in plate and hazard wipe cover the feed and the opponent banner while they play (13).
