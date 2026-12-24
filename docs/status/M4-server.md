# M4 - local match server (live PvP)

**Status:** server, protocol, browser network client, bot, tests and soak are in, and the client's online screens run against it. The server now sits on the engine's two-phase Strike, concede command and view (rules v0.4). Section 12 is the log of a real two-window run. Owner credit: evilgouki.

**This is a local-playtest build.** It speaks plain HTTP and WebSocket, with no TLS. It is meant for this PC and the home network. Do not forward its port to the internet.

## 1. Run a playtest

### Two windows on this PC
1. `npm run build` (the server serves `dist/`), then `npm run server`.
2. Open the address it prints (`http://localhost:5295/`) in two browser windows. Use two different browsers, or one normal and one private window: the session token lives in `localStorage` under `bl-net`, so two tabs of one profile are the same Commander, and a second sign-in closes the first.
3. In each window: sign in (a name and a passphrase of 8+ characters, or guest; Ranked needs the passphrase kind), pick a first deck, then either both press Ranked or Casual, or one makes a room and the other types its six-character code.
4. Stop the server with Ctrl+C in its terminal.

For development, `npm run dev:all` runs Vite (5290) and the server (5295) together; the page at `http://localhost:5290/` connects to `ws://localhost:5295/ws`. Extra arguments go to the server: `npm run dev:all -- --lan`.

### Two machines on the home network
1. On this PC: `npm run build`, then `npm run server -- --lan`. It prints one `home network: http://192.168.x.y:5295/` line per network address.
2. The first time, Windows shows a firewall prompt for Node.js. Allow it on **private** networks only. Nothing in this repo opens a port or changes a system setting; if no prompt appears and the other machine cannot connect, add an inbound rule for TCP 5295 on the private profile yourself.
3. On the other machine, open the printed address in a browser. On this PC, use `http://localhost:5295/`.
4. Both sign in and queue, or use a room code.

### Options
`--port N` (default 5295, or `BL_PORT`), `--lan`, `--data DIR` (default `server/data`, or `BL_DATA`), `--dist DIR`, `--reconnect MS` (default 30000), `--ai-fill MS` (default 20000), `--tick-ms MS` (a faster engine tick for tests; the timing rings shrink with it), `--allow-origin ORIGIN` (one more page origin that may connect, repeatable), `--quiet`. Everything else is in `server/config.ts`.

`GET /health` answers `{ ok, protocol, engine, uptimeSeconds, matches, finished, online, queued, accounts }`. `GET /api/leaderboard` answers `{ rows }`. Both carry `Access-Control-Allow-Origin` for the allowed origins (the served page, the localhost dev ports, `--allow-origin` values) and answer an `OPTIONS` preflight; other origins get no header.

### Without a browser
`npx tsx tools/server/bot.ts --url ws://localhost:5295/ws --mode ranked` is a headless player (a throwaway passphrase account for ranked, a guest otherwise; random starter, the engine's AI on its own view). `--films watch` or `--films skip` makes it ask for Strike films and answer them. Two of them play each other; one of them is an opponent for a browser window. `--fill-ai` asks for an AI opponent after the wait; `--room CODE` joins a room.

## 2. What the server does
- **Authority.** `server/match.ts` owns each match: `createMatch`, then `advance(state, commands)` once per tick (10 Hz from `tick.hz`). A client message can only add a command for its own seat's side; the side is never read from the message. Every command passes `checkCommand` on arrival (the reason goes back as `reject`) and again inside `advance`. Clients send no state.
- **What a player receives.** `matchStart` carries the engine's `view(state, side)` (VIEW-1: `log` and `rng` are empty, the opponent's pending brace is hidden, the opponent's pending Strike timing shows only as set or not set). Each tick carries a structural delta against the previous view (`src/net/delta.ts`), that side's events, the tick number, and every 50 ticks a hash of the view; a client whose hash differs asks for a `snap`. A side's events are all events except the other side's `rejected`, `brace` and `strikeTiming` (both timings are public in the `strike` event when it lands).
- **Input delay.** A command waits for the next tick (at most 100 ms, 50 ms on average) and its result leaves in the same pass.
- **Reconnect.** A dropped player has `reconnectMs` (30 s) to come back; the match keeps running (there is no pause in PvP). Reconnecting with the session token puts the player back with a full snapshot (`matchStart { resumed: true }`); the opponent gets `opp { connected, graceMs }`. Past the window the absent player forfeits; if both are gone the match is abandoned as a draw with no rating change. `concede` ends the match at once. Concede and forfeit are the engine's `concede` command (CONCEDE-1) for that seat, so the stored log replays to an ended state; the result's reason reads `concede` or `forfeit`.
- **Replays.** Every finished match is stored as `server/data/matches/<id>.json`: seed, environment, decks, the full tuning of that moment, the accepted command log, the final tick, the final state hash and the result. The card files are stored once per content hash under `server/data/cards/`. `npx tsx tools/server/verify-replays.ts` re-runs every stored match with `replay()` and compares hashes; `npx tsx tools/server/strike-report.ts` lists every Strike of every stored match with the tick its timing and brace arrived.
- **Persistence.** JSON files under `server/data/` (gitignored by `server/.gitignore`), written to a temporary file and renamed. An unreadable `accounts.json` is set aside as `accounts.json.corrupt` and reported at start.

## 3. Strike hold and brace over the network
The engine's two-phase Strike (STRIKE-10) carries both rings inside one hold, so the server no longer stops the clock itself. Neither timing may come from a client:

1. The attacker sends `strikeIntent { slot }`. The server checks `strike { slot }` with `checkCommand` and gives it to the engine on the next tick, with no timing. The engine opens its hold for `strike.windup` (20 ticks, 2 s) and emits `hold { twoPhase: true, timing: null }`.
2. On that event the server sends the attacker `prompt { kind: 'strike' }` (1300 ms, the local game's ring, or the whole window when that is shorter) and the defender `prompt { kind: 'brace' }` (the whole window). Both go out in the same pass as the tick.
3. A press is `promptAnswer { id }` with no timing in it. The server judges it on its own clock: arrival time, minus the prompt's send time, minus the round trip **the server measured itself** for that connection (its own `pong`/`ack` pairs, smoothed), capped at 200 ms. Where that lands in the ring gives `perfect`, `good` or `miss`, and the server feeds the engine `strikeTiming { timing }` or `brace { timing }` for that seat.
4. The engine resolves the Strike on the tick after both inputs are in, or when its window ends. A press that arrives after its ring (ring length + 150 ms grace + the measured round trip) is no input at all: the engine then resolves a missing timing as a miss and a missing brace as unbraced. The last tick of a hold waits for a ring that is still open, by at most that grace, so a press near the end of the window still lands; nothing else delays `advance`.
5. A Strike asked for during a hold queues in the engine (STRIKE-5) and gets its rings when its own hold opens. An AI seat sends `strike`, `strikeTiming` and `brace` straight to the engine. A player who reconnects during a ring gets it again in `matchStart.prompt` with the time that is left and the mark where it was.

Latency compensation, stated honestly: it only ever subtracts the server-measured round trip, never a number the client names, and never more than 200 ms. A modified client can delay its `ack` to look slower and gain up to that cap on each press; it cannot gain more, and it cannot name a timing. `freeze` is no longer sent.

### Joint Strike and Overdrive
- **Joint Strike (JOINT-1/2):** `strikeIntent { seq, slot, partner }` (`match.strike(slot, partner)`, or `match.submit({ type: 'jointStrike', a, b })`). The server builds `jointStrike { a: slot, b: partner }` with no timing, so it is two-phase like a Strike: one attacker ring, one defender ring, the same judging. A `jointStrike` inside a plain `cmd` is refused as malformed, since its timing would then be the client's word. A Sortie already named in a pending Strike or joint Strike cannot be asked again. `film.partner` names the second Sortie.
- **Overdrive (OVERDRIVE-1):** an ordinary command, `cmd { c: { type: 'overdrive' } }` (`match.submit({ type: 'overdrive' })`), checked by the engine for the seat's side.
- The bot plays both when its AI asks for them.

### Strike films (D31)
When a Strike lands, the players' screens play that chassis's film, and the server holds the match for both while it runs:
1. A client that plays films says so once: `hello { films: true }` (`new NetClient({ films: true })`).
2. On the tick in which a `strike` event lands, the server sends that tick as usual, then `film { id, side, slot, maxMs, skipAfterMs }` to both players, and **stops calling `advance`**. No tick is sent, no timer of the match runs, and a Strike queued behind this one gets its timing rings only when the film is over. Commands sent meanwhile are checked and wait for the next tick.
3. Each client answers `filmDone { id, skip }`: `skip: false` when the film has finished on its screen (at once, if it shows none: reduced motion), `skip: true` when its player tapped past it after the hit.
4. The server resumes, with `filmEnd { id, why, by? }` to both, at the first of:
   - `done`: every seat that is waited for has answered. A seat is not waited for when it is the AI, has dropped, came back mid-film, or never sent `films: true`.
   - `skip`: either player skipped (`by` is their side). A skip sent in the first `filmSkipAfterMs` (1 s) takes effect then, so nobody can deny the other the hit.
   - `cap`: `filmMaxMs` (12 s) after it began, whatever the clients say. A stalled or silent client costs the other player at most that per Strike.
   - `ended`: a concession or a forfeit ended the match. The reconnect and forfeit clock keeps running during a film.
5. If no player in the match plays films, nothing is paused and no `film` is sent (bots, an old client). If one does and the other does not, both are still paused (D31 says both) and only the first is waited for.

Determinism: the pause is the server not stepping. `state.tick` counts `advance` calls and the stored log holds commands by tick, so a match with films stores and replays exactly like one without (`tests/server/films.test.ts` checks the hash). The server does not know the films' lengths (they live in `src/scene`); the client's own "after the hit" rule decides when a skip is offered, and the server's 1 s floor and 12 s cap bound it. The server's log line per match: `Strike films: N played, N skipped, N ended by the cap`.

## 4. Accounts, collection, rewards
- **Guests and ranked.** A guest cannot queue ranked (`error { code: 'auth' }`): a guest costs nothing to make, so a rating could be reset at will. Casual, rooms and the AI stay open to guests. `upgrade { name, pass }` turns the signed-in guest into a Commander with that name and passphrase and keeps its cards, decks, Parts, XP and history (`guestRanked` in `server/config.ts` turns the rule off; the tests that use guests in ranked set it).
- **Accounts.** A Commander name (3-24 letters, digits, spaces) and a passphrase (8-128 characters) hashed with scrypt (N 16384, per-account 16-byte salt), or a guest (no passphrase; it lives as long as its token). Session tokens are 32 random bytes, stored only as SHA-256 hashes, valid 7 days, at most 8 per account. Passphrases and tokens are never logged or echoed. Five failed sign-ins per name or per address lock sign-in for five minutes; new accounts are limited to 40 per address per five minutes. One live connection per account: a new sign-in closes the old one (`kicked`).
- **Collection on the server.** The account owns its collection, Parts, decks, XP and level, pending reward, rating and match history. The reward generator's state never leaves the server.
- **First deck.** A new Commander picks a starter (`chooseStarter`): its cards are the whole collection, as in the local game.
- **Import rule** (`importSave`, once, only into a Commander with no first deck and no matches). The browser's `bl-save` is a claim, so the server grants: the cards of the save's starter deck; at most 10 other claimed cards, one copy each, only of rarity `line` or `veteran`; Parts up to 200; XP up to Commander level 5; saved decks that are legal with the granted cards. Pending rewards, campaign ladder progress and the save's generator state are not taken.
- **Decks.** A deck submitted for a queue or a room is checked with `deckErrors` and against owned cards; so is `saveDeck`. For a deck editor: `saveDeck { deck: { id, name, deck }, select? }` creates a deck or replaces the one with that id (an edit or a rename), `selectDeck { id }` makes it the lobby's deck, `deleteDeck { id }` removes it; at most 12 decks; a refused save changes nothing and answers `error { code: 'deck' }` with the reasons.
- **Missions (PROG-5).** The client's own module (`src/client/missions.ts` with `data/missions.json`, imported read-only) runs on the server for online accounts. After every finished match the server counts it for both players from **its own** statistics of the match (`Match.stats`), the outcome and the deck that was flown; a match cut short before `concedeMinSeconds` counts for nothing, as in the local game. `matchEnd.missions` lists the missions that moved (`Progressed[]`), `Profile.missions` is the stored `MissionsState` already rolled to the server's week (show it with `board(profile.missions, serverNow)`), and `claimMission { id }` pays a finished mission once: `missionPaid { id, title, reward, card, converted }`, then `profile`. A card reward is rolled from the account's reward generator on the server. No client message carries progress. Mission progress in an imported local save is not taken. Ladder missions (`ladderWins`) cannot move online: there is no ladder there.
- **Rewards.** The server uses the client's own rules by importing `src/client/progress.ts` and its data files read-only (`rollOffer`, `grantCard`, `xpFor`, `levelInfo`, `craftCard`), so a PvP match pays what a local one does: XP by outcome and one card per match; a win rolls `winChoices` faces and the winner picks one with `claimReward`; a copy over `copyCap` becomes Parts. A match that ends by concession, forfeit or abandonment before `concedeMinSeconds` gives neither player a card (so quick concessions cannot be farmed). A Commander with an unpicked card cannot queue. Matches against the fill-in AI pay rewards and never change rating.

## 5. Matchmaking and ranked
- **Casual queue:** first come, first paired; no rating.
- **Ranked queue:** Elo from 1000, K 48 for the first five matches and 32 after. Pairing takes the closest rating inside a gap of 100 that widens by 40 per second waited; two players alone in the queue are paired at once. The visible rank is six tiers of five steps (Deckhand, Picket, Vanguard, Bulwark, Citadel, Paragon; 200 points a tier from 800) and a top tier (Line Sovereign); it reads Unplaced until the first ranked match. From PROG-4: no rating loss in the two lowest tiers, +5 from the third win in a row.
- **Private room:** `roomCreate` gives a six-character code; `roomJoin` starts an unrated match. A room closes after ten minutes or when its host leaves.
- **Rematch:** after a room match both players stay paired (`matchEnd.rematch` is true). `rematch { accept: true }` asks: the asker gets `rematch { state: 'waiting' }`, the other `rematch { state: 'offered', by }`. When the other also sends `accept: true` a new room match starts with the same decks and a fresh coin flip. `accept: false` from either ends it for both (`declined`). Queueing, making or joining a room, signing out, disconnecting, or ten minutes end it too (`expired`). A won card must be picked before asking.
- **Fill with AI:** `queue { fillAi: true }` starts a match against the engine's AI on a starter deck after `aiFillMs`. A player who queued without it is sent `fillOffer { mode, waitedMs }` after the same wait and answers `fillAnswer { accept }`: true starts the AI match at once, false keeps waiting and the offer comes again after another `aiFillMs`. AI matches never change rating. Queueing again in the same queue keeps the time already waited, and `queue { fillAi: true }` sent once the wait is over (the offer was made) starts the AI match at once: the client accepts the offer this way. Before this fix that second `queue` counted as a new wait, so the match began `aiFillMs` after the click.
- **Tactics gate (PROG-2):** the server does what the local game does and reads the same flag. While `tacticsUnlock.enforced` in `src/client/data/progression.json` is true, a Commander below the unlock level launches with the Tactics taken out of the deck for that match. The flag is false today (the starter decks ship with Tactics and the client owns that file), so nothing changes until it is turned on there; the test flips it in memory both ways.
- **PROG-4 in fill matches:** a Commander who is unplaced or in the lowest ladder tier (Deckhand) meets only the lowest AI level (`easy`); above that the AI is `aiDifficulty` (`normal`). The Tactics level gate stays off, as the client's `tacticsUnlock.enforced` flag is false.
- **Leaderboard:** the message `leaderboard` or `GET /api/leaderboard`; top 50 by rating among Commanders with at least one ranked match.
- Sides are assigned by coin flip.

## 6. Protocol summary (`src/net/protocol.ts`, version 1)
One JSON object per WebSocket text message at `/ws`, tagged by `t`. The first message is `hello { v, token? }`.

| Client sends | Server answers |
|---|---|
| `hello { v, token?, films? }` | `welcome { v, now, info, profile or null, inMatch }`, then `matchStart` if a match is running |
| `register { name, pass }`, `login { name, pass }`, `guest { name? }` | `auth { token, expires, profile }` |
| `upgrade { name, pass }` (a guest) | `profile { profile }` |
| `claimMission { id }` | `missionPaid { ... }`, then `profile` |
| `filmDone { id, skip }` | nothing; `filmEnd` when the film is over for both |
| `logout` | `loggedOut` |
| `getProfile`, `chooseStarter { id }`, `importSave { save }`, `saveDeck { deck, select? }`, `selectDeck { id }`, `deleteDeck { id }`, `claimReward { id }`, `craft { id }` | `profile { profile }` |
| `queue { mode, deck, fillAi? }`, `queueCancel` | `queued`, `queueLeft`, later `fillOffer { mode, waitedMs }` or `matchStart` |
| `fillAnswer { accept }` | `matchStart` (mode `ai`) when accepted; nothing when declined |
| `roomCreate { deck }`, `roomJoin { code, deck }`, `roomLeave` | `room { code }`, `roomClosed`, `matchStart` |
| `rematch { accept }` | `rematch { state, by }` to both, `matchStart` when both accepted |
| `leaderboard` | `leaderboard { rows }` |
| `cmd { seq, c }` (launch, ability, tactic, relocate) | nothing when accepted; `reject { seq, reason }` |
| `strikeIntent { seq, slot }` | `reject`, or on the next tick the `hold` event and a `prompt` for each side |
| `promptAnswer { id }` | `promptResult { id, kind, timing, late }` |
| `concede`, `resync` | `matchEnd`, `snap` |
| `ping { c }`, `ack { n }` | `pong { c, now, n }` |

Server pushes during a match: `tick { tick, d, ev, h? }`, `prompt`, `promptResult`, `opp { connected, graceMs }`, `film`, `filmEnd`, `matchEnd { result, outcome, hash, rating, reward, profile, stats, rematch, missions }`. `stats` is the client's own `MatchStats` (`src/client/stats.ts`: per-side counts, `moments` as the timeline, `bigHit`), folded by the server from every event of the match, so the online result screen can show what the offline one does even after a reconnect. The protocol version is still 1: every change here adds messages or fields (`freeze` and `matchStart.frozen` remain in the types and are never sent or true). Any failure is `error { code, msg, re }` with `re` naming the message it answers.

## 7. The browser network client (`src/net/client.ts`), for the client owner
No React. `new NetClient({ url: defaultServerUrl(location), storage: localStorage })`, then:
- `connect()` resolves after `welcome` (a stored session is resumed by then: check `client.profile`). `status` is `idle | connecting | online | offline`; `on('status', fn)`. A dropped connection is retried after 0.5, 1, 2 ... 8 s. `latencyMs` is the smoothed round trip. `closedWhy` is set when the server closed this client for good (signed in elsewhere, wrong protocol version).
- Accounts and collection, each returning the new `Profile` or throwing `NetError { code, message }`: `register`, `login`, `guest`, `logout`, `chooseStarter`, `importSave(save)`, `saveDeck`, `selectDeck`, `deleteDeck`, `claimReward`, `craft`, `refreshProfile`, `leaderboard`.
- Finding a match: `queue(mode, deck, fillAi)`, `cancelQueue()`, `createRoom(deck)` (returns the code), `joinRoom(code, deck)`, `leaveRoom()`; `client.queued`, `client.roomCode`; `client.fillOffer` and `answerFill(accept)` (also `on('fillOffer', fn)`); `client.rematchState` (`available` after a room match, then the server's states) and `rematch(accept)` (also `on('rematch', fn)`); `nextMatch()` resolves with the `NetMatch`, also `on('matchStart', fn)` and `client.match`.
- **`NetMatch` satisfies `MatchDriver`** (`src/client/driver.ts`; a type-level check is in `tests/net/net.test.ts`): `side`, `state` (the last view), `stats`, `hz`, `ended`, `onTick(state, events, prev)`, `check(c)`, `submit(c)`, `run()` (does nothing: the server runs the clock), `canHold = false`, `snapshot() = null`, `dispose()`. Beyond the driver: `tick`, `tickAt` and `alpha()` for interpolation between ticks, `held` (a Strike holds the match: `state.hold !== null`), `stats` (replaced by the server's at `matchEnd`), `prompts`, `opponent`, `you`, `mode`, `opponentConnected`, `opponentGraceMs`, `end` (the `matchEnd` message with rating and reward), `concede()`, and the callbacks `onPrompt`, `onPromptResult`, `onFreeze`, `onReject`, `onOpponent`, `onEnd`.
- **Strike and brace.** Preferred: on the Strike button call `match.strike(slot)`, draw the ring from `onPrompt` (`durationMs` and `ring` come from the server and equal the local ring's numbers), call `match.press()` on the input, show `onPromptResult`. For a brace, draw the ring from the `brace` prompt and call `match.press('brace')`. The existing controller path also works unchanged: `submit({ type: 'brace', timing })` presses the open brace ring at that moment, and `submit({ type: 'strike', slot, timing })` with no ring open asks for the Strike and presses the server's ring at the moment that earns that timing (the wind-up is then shown once locally and waited once more inside the hold). `submit({ type: 'strikeTiming' })` presses the open Strike ring and `submit({ type: 'concede' })` concedes.

## 8. Security limits, plainly
- Plain HTTP and WebSocket: anyone on the same network who can capture traffic can read passphrases and session tokens in transit. Use a passphrase you use nowhere else. Not for the internet.
- `--lan` accepts connections from the whole local network; without it the server listens on 127.0.0.1 and ::1 only.
- Browser origin check: the WebSocket upgrade is refused unless `Origin` is the page this server serves, a localhost dev port (5290, 5173, 4173) or an origin given with `--allow-origin`. The same list decides the CORS header on `/health` and `/api/*`. A missing `Origin` (the bot, any non-browser program) is accepted; the origin check stops other websites, it is not authentication.
- Input: 256 KiB frame cap at the transport (larger closes that socket), 16 KiB for every message except `importSave`, a schema check that rebuilds each message from known fields, 40 messages a second per connection with a burst of 80 (a client that keeps flooding is closed).
- Ranked is closed to guests, but a passphrase account is also free to make (40 per address per five minutes), so a rating can still be restarted by making a new account. Sign-up throttling is per address only.
- Timing judgement subtracts the server-measured round trip, up to 200 ms (section 3); a client that delays its `ack` gains at most that. A bot can press on the mark every time; the server cannot tell a bot from a person.
- All match information except the pending Strike inputs (the brace, and the attacker's timing) is open by rule (ARCH-5, VIEW-1), so there is no fog to leak; the opponent's deck is visible from the first view.
- Accounts are one JSON file with no encryption at rest. scrypt hashes resist offline guessing only as far as the passphrase is strong.
- No admin interface, no bans, no chat, no audit log beyond the server's console lines and the stored matches.

## 9. Tests and soak
`npm test` runs these against a real server on an ephemeral port with its data in a temporary directory (a 2 ms tick, so a 240 s match takes a few seconds).

- `tests/server/ranked.test.ts`: `two bots complete a ranked match and ratings change`; `rewards are granted and persisted: one card per player, the winner picks one of three`; `replay hash matches: the stored setup and command log re-run to the stored final state hash`; `a client cannot obtain the opponent hidden data from any message`; `Strike hold and brace over the network: two-phase holds, server-timed prompts for both sides, the judged timings reach the engine and the clock is never stopped by the server`.
- `tests/server/security.test.ts`: `a private room pairs two players by code ...`; `an illegal command and a command for the other side are rejected`; `... the brace stays hidden until the Strike lands`; `a two-phase Strike keeps the attacker timing from the defender until it lands (VIEW-1 through the server pieces)`; `reconnect mid-match works ...`; `concede ends the match for both; pause does not exist`; `forfeit on timeout ...`; `a deck with unowned cards is refused, and so is an illegal deck`; `fill with AI ...`; `casual queue pairs two players ...`; `malformed and oversized messages do not crash the server`; `a browser page from another site cannot open the socket ...`; `accounts: passphrases are hashed, sessions resume by token, failed sign-ins are throttled`; `import of a local save grants the starter and a capped part of the rest, once`; `health and the page ...`.
- `tests/server/lobby.test.ts`: `/health carries the CORS header for an allowed origin only, and answers a preflight`; `fill offer: a lone player who did not ask is offered the AI, may decline and is asked again, and accepts with fillAnswer`; `PROG-4: a placed Commander above the lowest tier meets the configured AI level`; `rematch: both stay paired after a room match, one asks, the other agrees, and a new match starts with the same decks`; `rematch: a player who leaves or queues elsewhere ends the offer for the other`; `deck edits: save, rename by saving the same id, select and delete are checked against deckErrors and ownership`; `--tick-ms and --allow-origin are read from the command line`.
- also in `tests/server/lobby.test.ts`: `fillAnswer accept: matchStart arrives within about one tick, not after another wait`; `queueing again with fillAi after the offer (what the client sends on "accept") starts at once and does not restart the wait`; `queueing again with fillAi before the wait is over keeps the time already waited`.
- `tests/server/films.test.ts`: `a landed Strike holds the clock for both until both screens report the film done; no tick is skipped and the replay still verifies`; `either player can skip: the film ends for both, not before filmSkipAfterMs, and names who skipped`; `a client that never answers cannot freeze the match: the hard cap resumes it`; `a player who drops during a film is not waited for, and the forfeit clock still runs`; `clients that do not play films are never paused, and one that does is not held by one that does not`.
- `tests/server/accounts.test.ts`: `a guest cannot queue ranked ...`; `a guest takes a name and a passphrase, keeps its cards and decks, and may then play ranked; the passphrase signs in`; `PROG-2 Tactics gate follows the data flag ...`; `stored matches are pruned to matchesKeep, oldest first`; `matchStart after a reconnect carries the open ring with the time left and its mark where it was`.
- `tests/server/missions.test.ts`: `a match conceded too early to give a card moves no mission`; `a finished match counts for both players; a finished mission is paid once, by the server`; `no client message can set mission progress ...`.
- `tests/net/net.test.ts`: delta round trips, a whole AI match streamed as deltas with equal hashes, the message schema, timing judgement, and the browser client against a real server (sign-in, token, latency, reconnect with backoff back into its match).

Soak: `npx tsx tools/server/soak.ts --matches 20` (20 concurrent bot-versus-bot matches at the real 10 Hz, 40 bots in the same process as the server). Result of the last run:

| Measure | Value |
|---|---|
| Matches | 20 concurrent, all finished (13 by gauge, 7 by Carrier), 273.8 s wall |
| Engine ticks | 47,944 |
| Step time (advance + two views + two deltas + send) | mean 0.27 ms, worst 44.3 ms |
| Server loop, worst gap between passes | 218 ms (once; the bots and their AI share the server's process and core in this script) |
| Bot round trip | median 1.3 ms |
| Tick message | 698 bytes mean per player per tick (about 7 kB/s per player) |
| Memory | RSS 89 MB at start, 218 MB peak; heap 15 MB to 83 MB peak |
| View hash mismatches | 0 |
| Stored matches that do not replay to their hash | 0 of 20 |

At 0.27 ms a step, 20 matches use about 5% of one core's 100 ms tick budget. The real-time table above is from before the two-phase Strike. After it, the same soak at a 5 ms tick (`--tick-ms 5`) finished 20 matches in 16.3 s: 49,839 ticks, mean step 0.16 ms (worst 75.7 ms), 716 bytes per player per tick, RSS peak 260 MB, 0 view hash mismatches, 20 of 20 stored matches replay to their hash. The real-time soak was not run again.

## 10. Known gaps
- **The client does not play Strike films online yet.** The server side is done and tested with bots; the pause only happens for a client that sends `hello { films: true }` and answers `filmDone` (section 11, request 1). Until then an online match in two windows runs with the standard cut and no pause.
- The client does not yet show that ranked is closed to guests (the server's refusal appears as the lobby's error line) and has no screen for `upgrade` or for online missions.
- Docker is not installed on the development PC: the `Dockerfile` and compose file were not built or run (section 13 and `docs/deploy.md`).
- The attacker's ring is 1300 ms inside a 2000 ms hold, and the Strike resolves as soon as both inputs are in, so a defender who waits for their own mark is never cut short, but one who has not pressed when the window ends is unbraced.
- PROG-4 is applied to fill matches only (lowest tier meets the `easy` AI). Its "the lowest tier plays AI only" is not applied to the queues: with two people on a home network it would stop them meeting. Seasons, spectating, missions and card mastery (PROG-3, PROG-5) are not on the server.
- The Tactics level gate (TAC-3) is off on purpose, matching the client's data flag; ownership is enforced.
- Fill-in AI opponents use a random starter deck. HANDI-1 (per-side handicap) is not used.
- One process, one core: no horizontal scaling, and all account data is held in memory.
- Only the newest 2000 stored matches are kept (`matchesKeep`); older files are deleted as new ones are written.

## 11. Requests to other owners
**Engine:** none open. Joint Strike and Overdrive are carried (section 3, "Joint Strike and Overdrive"). Any further command type needs one line in `cleanCommand` (`src/net/protocol.ts`), which rebuilds every command from known fields and drops the rest. The two-phase Strike, the concede command, the view stripping and the handicap all landed (rules v0.4) and the server uses the first three.

**Client**
1. **Strike films online (D31).** Three hooks, all in `src/net`:
   - make the client with `new NetClient({ ..., films: true })`;
   - `match.onFilm = (f) => ...` (`f.side`, `f.slot`: whose Strike; `f.maxMs`, `f.skipAfterMs`): turn the scene's signatures on for network play, play that Strike's film, and treat the match as held (`match.film` is non-null, `alpha()` is 0);
   - call `match.filmDone()` when the film hands back (at once when no film is shown) and `match.filmDone(true)` when the player skips after the hit. `match.onFilmEnd` (`why`: `done`, `skip`, `cap`, `ended`; `by`) is the moment to cut a film short because the other player skipped or the cap passed. After a reconnect `matchStart.film` says a film is still holding the clock.
   `OnlineDriver` needs to pass these through (`NetMatchLike` has no film members yet).
2. Ranked for guests: disable Ranked when `profile.guest` and offer `client.upgrade(name, pass)` (it answers the new `Profile`; errors are `name`, `pass`, `auth`).
3. Online missions: `client.profile.missions` with `board()`, `matchEnd.missions` for the debrief, `client.claimMission(id)` (answers what was paid). Keep `src/client/missions.ts` free of DOM and React imports: the server imports it.
4. `fillOffer` / `answerFill`, `rematch`, `selectDeck`, `matchEnd.stats`: as before (sections 4 and 5), where not already used.
5. `server/config.ts` repeats the ring numbers of `src/client/match/controller.ts` (`RING`: sweet 0.78, perfect 0.07, good 0.17, 1300 ms). If the ring's feel changes, change both, or move `RING` to a shared file.
6. The server imports `src/client/progress.ts`, `data.ts`, `save.ts` (for `migrate`), `stats.ts` and `missions.ts` read-only.

## 12. Playtest run log (two windows, real browsers)
Run on the build of this commit with `tools/server/playtest.ts`, which clicks through the client's own screens in two separate Chromium contexts (two windows that share nothing) against `npm run server` serving `dist/`. Both seats were flown by the client's debug autopilot (`?autoplay=1`), in real time at 10 Hz. The server's data went to a scratch folder with `--data`, not `server/data/`. To repeat it: `npm run build`, `npm run server -- --data <scratch>/data`, then `npx tsx tools/server/playtest.ts play --url http://localhost:5295 --work <scratch>`, restart the server, then the same with `verify`.

What was done and seen, in order:
1. `npm run build`, `npm run server`. It printed `http://localhost:5295/` and listened on 127.0.0.1 and ::1; `/health` answered `accounts: 0`.
2. Window 1 opened the page, went Online, made a new account with a name and a generated passphrase, picked the Concord starter and reached the lobby: 12 cards, Unplaced, 1000.
3. Window 2 did the same as a guest with the Dominion starter (the server gave the guest name a suffix).
4. Both pressed Ranked. With two players online they were paired at once: window 1 on side A, window 2 on side B; `/health` showed `matches: 1, online: 2`.
5. About 36 s in (tick 359) window 2's tab was closed. Window 1 showed "Opponent disconnected. The match goes on. They forfeit in 30 s unless they return." and the match kept running. Four seconds later a new tab in the same window opened the page and went Online: it was put straight back into the same match on side B (tick 435) and the banner left window 1. The server logged `disconnected` then `rejoined match`.
6. The match ran to the end of the clock: `A by gauge after 240 s`, 2606 ticks. Window 1: Victory, "Time ran out. Hull left: you 46.5%, ... 20.8%", rating 1000 to 1024 (+24), Picket 1, +20 XP. Window 2: Defeat, rating 1000 to 1000 (+0: no loss in the two lowest tiers), Picket 1, +10 XP.
7. Reward: window 1 was offered three cards, picked one, and its collection went from 12 to 13 copies. Window 2 had no pick and already held its one card (13 copies). Both went back to the lobby, which showed the new rank.
8. The server was stopped by its process id and started again on the same data. `/health` answered `accounts: 2`. Both windows, reopened with their stored sessions, were the same Commanders with the same cards, rating, rank and decks. A browser that had never been there signed in with the name and passphrase and got the same account; the same name with a wrong passphrase was refused.
9. `tools/server/verify-replays.ts` on that data: the stored match reproduces its hash. Its log holds 89 accepted commands: 40 launches, 15 abilities, 4 Tactics, 3 relocations, 11 `strike`, 7 `strikeTiming`, 9 `brace`. The passphrase appears nowhere in `accounts.json` or the server's output. `/health` with `Origin: http://localhost:5290` carried `access-control-allow-origin`. No page errors in any window.
10. The second server was stopped by its process id; nothing was left listening on 5295.

Strikes without a timing, explained: in that run 4 of the 11 Strikes got no timing and 2 no brace. It is the scripted browser pilot, not the server or the protocol. Evidence:
- `tools/server/strike-report.ts` on the stored match: one missing brace is the Strike that opened one tick after window 2's tab was closed; the rest are single late or absent inputs, the attacker's more often than the defender's.
- The same server, protocol and `NetMatch` with headless bots in real time (`tools/server/soak.ts --matches 4`): 44 Strikes landed, 0 without a timing, 0 without a brace.
- A second browser run with the server now logging its rings and the script measuring each page's timers: `timing rings: 22 sent, 17 pressed in time, 3 pressed late (by 4232, 443, 614 ms), 2 not pressed` (the two are the closed tab). The presses did arrive, after their rings had closed. Each page's 50 ms timer ran more than 300 ms late 12 to 14 times in the match: the pages render the 3D scene in software in headless Chromium, and the autopilot presses from a browser timer.
- Why the attacker's ring suffers more: it is 1300 ms with the mark at 1014 ms, so a press can be 286 ms late (plus 150 ms grace) before it misses; the defender's ring is the whole 2000 ms hold with the mark at 1560 ms, which leaves 440 ms.
Nothing was changed in the timing rules. The server now writes that `timing rings` line for every match, so a hand playtest shows at once whether a person's presses land. If they do not on a real GPU, the first thing to try is a longer attacker ring (`strikeMs` in `server/config.ts`, up to the 2000 ms hold).

Not exercised in this run: the two-machine `--lan` path (it needs the Windows firewall prompt answered by the owner), rooms, rematch and the AI fill offer (covered by `tests/server/lobby.test.ts` only, since the client does not use the new messages yet).

## 13. Deploy-ready (D35)
`Dockerfile`, `docker-compose.yml`, `.dockerignore` and `docs/deploy.md` (settings, a local container run, three kinds of host, what to know before it faces the internet). New for it:
- `npm run build:server` bundles the server into one file (`server/build/server.mjs`, gitignored) that plain Node runs without `node_modules`.
- Environment settings: `BL_PORT` or `PORT`, `BL_HOST`, `BL_DATA`, `BL_DIST`, `BL_ALLOW_ORIGINS`, `BL_TRUST_PROXY`, `BL_QUIET` (`server/config.ts`; the command line wins).
- A page served on a default port (behind a host's HTTPS) now opens its socket on the same address (`wss://host/ws`), not on port 5295.

**Docker is not installed on the development PC, so the image was not built and the container was not run.** What its runtime stage holds was run in its place: a folder outside the repo with only `server.mjs` and the built `dist/`, started with `node server.mjs` and the image's environment variables. Against that process:
- `/health` answered, `/` served the game, and an origin named in `BL_ALLOW_ORIGINS` got its CORS header;
- two bots that play films flew a full real-time casual match: 180 s of match time, 14 Strike films played and ended by both reporting done, 28 timing rings sent and 28 pressed in time, replay stored;
- the two-window browser run of section 12 (`tools/server/playtest.ts play`, two passphrase accounts, ranked, real time) passed against it: the tab of window 2 closed and came back into the same match, time ran out at 48.1% to 35.1% hull, the winner went 1000 to 1024 and picked one of three cards (12 to 13 copies), the loser stayed at 1000 and got a card, no page errors. The browsers did not pause for films: the client does not ask for them yet (section 11, request 1).

A fast soak after these changes (`tools/server/soak.ts --matches 20 --tick-ms 5`): 20 of 20 matches finished, step time mean 0.14 ms, 0 view-hash mismatches, 0 replays that fail to reproduce their hash, with the AI's joint Strikes and Overdrive in play.
