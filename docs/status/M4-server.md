# M4 - local match server (live PvP)

**Status:** server, protocol, browser network client, bot, tests and soak are in. The online screens in the client (sign-in, queue, room, match on the network driver) are the client owner's and are listed under "Requests". Owner credit: evilgouki.

**This is a local-playtest build.** It speaks plain HTTP and WebSocket, with no TLS. It is meant for this PC and the home network. Do not forward its port to the internet.

## 1. Run a playtest

### Two windows on this PC
1. `npm run build` (the server serves `dist/`), then `npm run server`.
2. Open the address it prints (`http://localhost:5295/`) in two browser windows. Use two different browsers, or one normal and one private window: the session token lives in `localStorage` under `bl-net`, so two tabs of one profile are the same Commander, and a second sign-in closes the first.
3. In each window: sign in (a name and a passphrase of 8+ characters, or guest), pick a first deck, then either both press Ranked or Casual, or one makes a room and the other types its six-character code.
4. Stop the server with Ctrl+C in its terminal.

For development, `npm run dev:all` runs Vite (5290) and the server (5295) together; the page at `http://localhost:5290/` connects to `ws://localhost:5295/ws`. Extra arguments go to the server: `npm run dev:all -- --lan`.

### Two machines on the home network
1. On this PC: `npm run build`, then `npm run server -- --lan`. It prints one `home network: http://192.168.x.y:5295/` line per network address.
2. The first time, Windows shows a firewall prompt for Node.js. Allow it on **private** networks only. Nothing in this repo opens a port or changes a system setting; if no prompt appears and the other machine cannot connect, add an inbound rule for TCP 5295 on the private profile yourself.
3. On the other machine, open the printed address in a browser. On this PC, use `http://localhost:5295/`.
4. Both sign in and queue, or use a room code.

### Options
`--port N` (default 5295, or `BL_PORT`), `--lan`, `--data DIR` (default `server/data`, or `BL_DATA`), `--dist DIR`, `--reconnect MS` (default 30000), `--ai-fill MS` (default 20000), `--quiet`. Everything else is in `server/config.ts`.

`GET /health` answers `{ ok, protocol, engine, uptimeSeconds, matches, finished, online, queued, accounts }`. `GET /api/leaderboard` answers `{ rows }`.

### Without a browser
`npx tsx tools/server/bot.ts --url ws://localhost:5295/ws --mode ranked` is a headless player (guest, random starter, the engine's AI on its own view). Two of them play each other; one of them is an opponent for a browser window. `--fill-ai` asks for an AI opponent after the wait; `--room CODE` joins a room.

## 2. What the server does
- **Authority.** `server/match.ts` owns each match: `createMatch`, then `advance(state, commands)` once per tick (10 Hz from `tick.hz`). A client message can only add a command for its own seat's side; the side is never read from the message. Every command passes `checkCommand` on arrival (the reason goes back as `reject`) and again inside `advance`. Clients send no state.
- **What a player receives.** `matchStart` carries `view(state, side)` with `log` emptied and `rng` zeroed (the log would show a pending brace, the RNG would predict rolls). Each tick carries a structural delta against the previous view (`src/net/delta.ts`), that side's events, the tick number, and every 50 ticks a hash of the view; a client whose hash differs asks for a `snap`. A side's events are all events except the other side's `rejected` and the other side's `brace` (hidden until the `strike` event, ARCH-5).
- **Input delay.** A command waits for the next tick (at most 100 ms, 50 ms on average) and its result leaves in the same pass. After a Strike's timing is taken the next tick runs at once.
- **Reconnect.** A dropped player has `reconnectMs` (30 s) to come back; the match keeps running (there is no pause in PvP). Reconnecting with the session token puts the player back with a full snapshot (`matchStart { resumed: true }`); the opponent gets `opp { connected, graceMs }`. Past the window the absent player forfeits; if both are gone the match is abandoned as a draw with no rating change. `concede` ends the match at once.
- **Replays.** Every finished match is stored as `server/data/matches/<id>.json`: seed, environment, decks, the full tuning of that moment, the accepted command log, the final tick, the final state hash and the result. The card files are stored once per content hash under `server/data/cards/`. `npx tsx tools/server/verify-replays.ts` re-runs every stored match with `replay()` and compares hashes.
- **Persistence.** JSON files under `server/data/` (gitignored by `server/.gitignore`), written to a temporary file and renamed. An unreadable `accounts.json` is set aside as `accounts.json.corrupt` and reported at start.

## 3. Strike hold and brace over the network
The engine takes a Strike as one command, `strike { slot, timing }`, and then holds the match for `strike.windup` (2 s) while the defender may send `brace { timing }`. Neither timing may come from a client, so the server takes both through its own prompts:

1. The attacker sends `strikeIntent { slot }`. The server checks it with `checkCommand`. If legal it sends the attacker a `prompt { kind: 'strike', durationMs, ring }` and **stops calling `advance`** (both players get `freeze { on: true }`). `state.tick` counts `advance` calls, so the freeze does not exist in the log and `replay()` is unaffected.
2. The attacker presses: `promptAnswer { id }`, with no timing in it. The server judges the press on its own clock: arrival time minus the prompt's send time minus the connection's measured round trip (capped at 200 ms). Where that lands in the ring gives `perfect`, `good` or `miss`. No answer by the end of the ring plus 150 ms is a miss. The server then gives the engine `strike { slot, timing }`, lifts the freeze and runs the tick at once: the engine's hold begins.
3. The `hold` event opens a `prompt { kind: 'brace' }` for the defender whose ring runs exactly as long as the engine's hold. The answer is judged the same way and fed in as `brace { timing }`. The last tick of the hold waits for an open brace ring (at most the ring's grace), so a press near the end still counts. Late or missing: unbraced.
4. A Strike asked for during a hold gets its prompt too and queues in the engine as the spec says (STRIKE-5). An AI seat (fill with AI) sends its timings straight to the engine, as in the local game.

Limits of this mapping: the attacker's ring is outside the engine's hold, so a Strike costs 1.3 s of frozen time before the 2 s hold; a freeze is bounded because every prompt commits the Strike and spends its segments. Timing fairness depends on the measured round trip, which a modified client can inflate by delaying its `ack` (worth up to the 200 ms cap).

## 4. Accounts, collection, rewards
- **Accounts.** A Commander name (3-24 letters, digits, spaces) and a passphrase (8-128 characters) hashed with scrypt (N 16384, per-account 16-byte salt), or a guest (no passphrase; it lives as long as its token). Session tokens are 32 random bytes, stored only as SHA-256 hashes, valid 7 days, at most 8 per account. Passphrases and tokens are never logged or echoed. Five failed sign-ins per name or per address lock sign-in for five minutes; new accounts are limited to 40 per address per five minutes. One live connection per account: a new sign-in closes the old one (`kicked`).
- **Collection on the server.** The account owns its collection, Parts, decks, XP and level, pending reward, rating and match history. The reward generator's state never leaves the server.
- **First deck.** A new Commander picks a starter (`chooseStarter`): its cards are the whole collection, as in the local game.
- **Import rule** (`importSave`, once, only into a Commander with no first deck and no matches). The browser's `bl-save` is a claim, so the server grants: the cards of the save's starter deck; at most 10 other claimed cards, one copy each, only of rarity `line` or `veteran`; Parts up to 200; XP up to Commander level 5; saved decks that are legal with the granted cards. Pending rewards, campaign ladder progress and the save's generator state are not taken.
- **Decks.** A deck submitted for a queue or a room is checked with `deckErrors` and against owned cards; so is `saveDeck`.
- **Rewards.** The server uses the client's own rules by importing `src/client/progress.ts` and its data files read-only (`rollOffer`, `grantCard`, `xpFor`, `levelInfo`, `craftCard`), so a PvP match pays what a local one does: XP by outcome and one card per match; a win rolls `winChoices` faces and the winner picks one with `claimReward`; a copy over `copyCap` becomes Parts. A match that ends by concession, forfeit or abandonment before `concedeMinSeconds` gives neither player a card (so quick concessions cannot be farmed). A Commander with an unpicked card cannot queue. Matches against the fill-in AI pay rewards and never change rating.

## 5. Matchmaking and ranked
- **Casual queue:** first come, first paired; no rating.
- **Ranked queue:** Elo from 1000, K 48 for the first five matches and 32 after. Pairing takes the closest rating inside a gap of 100 that widens by 40 per second waited; two players alone in the queue are paired at once. The visible rank is six tiers of five steps (Deckhand, Picket, Vanguard, Bulwark, Citadel, Paragon; 200 points a tier from 800) and a top tier (Line Sovereign); it reads Unplaced until the first ranked match. From PROG-4: no rating loss in the two lowest tiers, +5 from the third win in a row.
- **Private room:** `roomCreate` gives a six-character code; `roomJoin` starts an unrated match. A room closes after ten minutes or when its host leaves.
- **Fill with AI:** `queue { fillAi: true }` starts a match against the engine's `normal` AI on a starter deck after `aiFillMs`.
- **Leaderboard:** the message `leaderboard` or `GET /api/leaderboard`; top 50 by rating among Commanders with at least one ranked match.
- Sides are assigned by coin flip.

## 6. Protocol summary (`src/net/protocol.ts`, version 1)
One JSON object per WebSocket text message at `/ws`, tagged by `t`. The first message is `hello { v, token? }`.

| Client sends | Server answers |
|---|---|
| `hello { v, token? }` | `welcome { v, now, info, profile or null, inMatch }`, then `matchStart` if a match is running |
| `register { name, pass }`, `login { name, pass }`, `guest { name? }` | `auth { token, expires, profile }` |
| `logout` | `loggedOut` |
| `getProfile`, `chooseStarter { id }`, `importSave { save }`, `saveDeck { deck, select? }`, `deleteDeck { id }`, `claimReward { id }`, `craft { id }` | `profile { profile }` |
| `queue { mode, deck, fillAi? }`, `queueCancel` | `queued`, `queueLeft`, later `matchStart` |
| `roomCreate { deck }`, `roomJoin { code, deck }`, `roomLeave` | `room { code }`, `roomClosed`, `matchStart` |
| `leaderboard` | `leaderboard { rows }` |
| `cmd { seq, c }` (launch, ability, tactic, relocate) | nothing when accepted; `reject { seq, reason }` |
| `strikeIntent { seq, slot }` | `prompt` and `freeze`, or `reject` |
| `promptAnswer { id }` | `promptResult { id, kind, timing, late }` |
| `concede`, `resync` | `matchEnd`, `snap` |
| `ping { c }`, `ack { n }` | `pong { c, now, n }` |

Server pushes during a match: `tick { tick, d, ev, h? }`, `prompt`, `freeze { on, side, slot, ms }`, `opp { connected, graceMs }`, `matchEnd { result, outcome, hash, rating, reward, profile }`. Any failure is `error { code, msg, re }` with `re` naming the message it answers.

## 7. The browser network client (`src/net/client.ts`), for the client owner
No React. `new NetClient({ url: defaultServerUrl(location), storage: localStorage })`, then:
- `connect()` resolves after `welcome` (a stored session is resumed by then: check `client.profile`). `status` is `idle | connecting | online | offline`; `on('status', fn)`. A dropped connection is retried after 0.5, 1, 2 ... 8 s. `latencyMs` is the smoothed round trip. `closedWhy` is set when the server closed this client for good (signed in elsewhere, wrong protocol version).
- Accounts and collection, each returning the new `Profile` or throwing `NetError { code, message }`: `register`, `login`, `guest`, `logout`, `chooseStarter`, `importSave(save)`, `saveDeck`, `deleteDeck`, `claimReward`, `craft`, `refreshProfile`, `leaderboard`.
- Finding a match: `queue(mode, deck, fillAi)`, `cancelQueue()`, `createRoom(deck)` (returns the code), `joinRoom(code, deck)`, `leaveRoom()`; `client.queued`, `client.roomCode`; `nextMatch()` resolves with the `NetMatch`, also `on('matchStart', fn)` and `client.match`.
- **`NetMatch` satisfies `MatchDriver`** (`src/client/driver.ts`; a type-level check is in `tests/net/net.test.ts`): `side`, `state` (the last view), `stats`, `hz`, `ended`, `onTick(state, events, prev)`, `check(c)`, `submit(c)`, `run()` (does nothing: the server runs the clock), `canHold = false`, `snapshot() = null`, `dispose()`. Beyond the driver: `tick`, `tickAt` and `alpha()` for interpolation between ticks, `held` (the server froze the clock), `prompts`, `opponent`, `you`, `mode`, `opponentConnected`, `opponentGraceMs`, `end` (the `matchEnd` message with rating and reward), `concede()`, and the callbacks `onPrompt`, `onPromptResult`, `onFreeze`, `onReject`, `onOpponent`, `onEnd`.
- **Strike and brace.** Preferred: on the Strike button call `match.strike(slot)`, draw the ring from `onPrompt` (`durationMs` and `ring` come from the server and equal the local ring's numbers), call `match.press()` on the input, show `onPromptResult`. For a brace, draw the ring from the `brace` prompt and call `match.press('brace')`. The existing controller path also works unchanged: `submit({ type: 'brace', timing })` presses the open brace ring at that moment, and `submit({ type: 'strike', slot, timing })` with no ring open asks for the Strike and presses the server's ring at the moment that earns that timing (the wind-up is then shown once locally, unfrozen, and waited once more on the server).

## 8. Security limits, plainly
- Plain HTTP and WebSocket: anyone on the same network who can capture traffic can read passphrases and session tokens in transit. Use a passphrase you use nowhere else. Not for the internet.
- `--lan` accepts connections from the whole local network; without it the server listens on 127.0.0.1 and ::1 only.
- Browser origin check: the WebSocket upgrade is refused unless `Origin` is the page this server serves or a localhost dev port (5290, 5173, 4173). A missing `Origin` (the bot, any non-browser program) is accepted; the origin check stops other websites, it is not authentication.
- Input: 256 KiB frame cap at the transport (larger closes that socket), 16 KiB for every message except `importSave`, a schema check that rebuilds each message from known fields, 40 messages a second per connection with a burst of 80 (a client that keeps flooding is closed).
- Guests are free to create, so a rating can be reset by making a new guest, and sign-up throttling is per address only.
- Timing judgement trusts the measured round trip up to 200 ms (section 3). A bot can press on the mark every time; the server cannot tell a bot from a person.
- All match information except a pending brace is open by rule (ARCH-5), so there is no fog to leak; the opponent's deck is visible from the first view.
- Accounts are one JSON file with no encryption at rest. scrypt hashes resist offline guessing only as far as the passphrase is strong.
- No admin interface, no bans, no chat, no audit log beyond the server's console lines and the stored matches.

## 9. Tests and soak
`npm test` runs these against a real server on an ephemeral port with its data in a temporary directory (a 2 ms tick, so a 240 s match takes a few seconds).

- `tests/server/ranked.test.ts`: `two bots complete a ranked match and ratings change`; `rewards are granted and persisted: one card per player, the winner picks one of three`; `replay hash matches: the stored setup and command log re-run to the stored final state hash`; `a client cannot obtain the opponent hidden data from any message`; `Strike hold and brace over the network: server-timed prompts, a freeze while the attacker aims, the judged timing reaches the engine`.
- `tests/server/security.test.ts`: `a private room pairs two players by code ...`; `an illegal command and a command for the other side are rejected`; `... the brace stays hidden until the Strike lands`; `reconnect mid-match works ...`; `concede ends the match for both; pause does not exist`; `forfeit on timeout ...`; `a deck with unowned cards is refused, and so is an illegal deck`; `fill with AI ...`; `casual queue pairs two players ...`; `malformed and oversized messages do not crash the server`; `a browser page from another site cannot open the socket ...`; `accounts: passphrases are hashed, sessions resume by token, failed sign-ins are throttled`; `import of a local save grants the starter and a capped part of the rest, once`; `health and the page ...`.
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

At 0.27 ms a step, 20 matches use about 5% of one core's 100 ms tick budget. The same soak at a 5 ms tick (`--tick-ms 5`) finished 20 matches in 14 s with a mean step of 0.14 ms.

## 10. Known gaps
- **The client has no online screens yet,** and its match screen assumes the player is side A (`state.sides.A`, `hold.side === 'B'`). In PvP one player is side B, whose forward is decreasing x. See the requests below.
- The attacker's timing ring is taken in a server freeze before the engine's hold, not inside it (section 3).
- A player who reconnects during their own Strike ring loses that ring (it resolves as a miss); a brace ring is not re-sent after a reconnect either.
- PROG-4's "the lowest tier plays AI only" is not applied: with two people on a home network it would stop them meeting. Seasons, spectating, missions and card mastery (PROG-3, PROG-5) are not on the server.
- TAC-3's "Tactics unlock at Commander level 5" is not enforced on the server; ownership is.
- Fill-in AI opponents use a random starter deck at `normal`.
- One process, one core: no horizontal scaling, and all account data is held in memory.
- Stored matches are never pruned.

## 11. Requests to other owners
**Engine**
1. A two-phase Strike: `strike { slot }` begins the hold with no timing, then `strikeTiming { timing }` from the attacker and `brace { timing }` from the defender are accepted during it, each once; missing ones resolve as `miss` / none. The server could then drop its freeze and both rings would run inside one 2 s hold.
2. `view(state, side)` could itself return an empty `log` and a zeroed `rng`; the server does that today in `netView`.
3. A concede or forfeit result in the engine (`ended.reason`), so the stored final state is an ended state.
4. Nothing reads `lat`; noted only because the server passes it through unchanged.

**Client**
1. Online screens: sign-in (name and passphrase, or guest), first-deck pick or `importSave(bl-save)` for a new Commander, Casual / Ranked / room code / fill with AI, the queue wait, rank and leaderboard, the result with rating change and the server's reward (`matchEnd.reward`; `claimReward(id)` for a win's pick). In online mode the collection, decks and Parts come from `client.profile`, not from `bl-save`.
2. Run the match screen on `NetMatch` (it is a `MatchDriver`) and **stop assuming side A**: read `driver.side` for "mine" and "theirs", and present side B mirrored (x to `100 - x`) or with the camera turned.
3. Use the server's prompts for the timing rings (section 7), show `held` as the Strike wind-up, hide Pause when `canHold` is false, show `opponentConnected` / `opponentGraceMs`, and show `status` when the connection drops.
4. `server/config.ts` repeats the ring numbers of `src/client/match/controller.ts` (`RING`: sweet 0.78, perfect 0.07, good 0.17, 1300 ms). If the ring's feel changes, change both, or move `RING` to a shared file.
5. The server imports `src/client/progress.ts`, `src/client/data.ts`, `src/client/save.ts` (for `migrate`) and `src/client/stats.ts` read-only. Keep them free of DOM and React imports.
