# M4 hand playtest: one ranked match over the local server

Date: 2026-12-24. Build: main at 00cb6e5 (live on Pages). Server: `npm run server` on this PC, port 5295.

## Setup
- Two browser tabs on different origins (`localhost:5295` and `127.0.0.1:5295`), so each tab has its own save.
- Two test Commander accounts made through the game's own enlist form: Playtest Alpha and Playtest Bravo.
- Alpha flew Karst Dominion. That was the online deck saved on the server from an earlier guest claim, with Barbican and Thora Ekdal. Bravo flew the new Vesper League starter.
- **Limit:** the browser pane was hidden while I played, so both tabs rendered as background pages and animation was throttled. Film timing, letterboxing and the brace ring are marked *(verify)* below for that reason.

## Result
Alpha won by Carrier kill at 1:45 elapsed (1:15 left on the 3:00 clock). Alpha's rating went from 1000 to 1024, with +20 experience, missions advanced and a card picked.

| | Alpha | Bravo |
|---|---|---|
| Launches | 5 | 4 |
| Machines shot down | 3 | 3 |
| Bastions destroyed | 1 | 0 |
| Damage to structures | 10,472 | 648 |
| Strikes | 2 (1 good, 1 mistimed) | 0 |

## Worked
- **Matchmaking:** guest to Commander enlist, both players queued for ranked and paired at once.
- **Launches:** dragging a card or clicking the field, and from the keyboard (number key, Q/E for lane, Space). Landing markers with a countdown, catapult callouts and bridge lines all worked.
- **Strike:** arm, ring, Space. "GOOD" registered, and the defender got the "BRACE! … incoming" call.
- **Surge, Bastion and Carrier:** Surge started on time. A Bastion fell, the Carrier was marked exposed, then it was destroyed.
- **Victory and defeat:** both banners, the after-action sheet with identical numbers on both sides, the result timeline, the rating change, missions and the reward pick.
- **Structures:** the 3D Bastions and Carriers loaded, Dominion and League on the ground map.

## Findings (sent to the agents)
1. **Balance:** Barbican (Marksman, Mortar Shell) did 9,167 structure damage on its own. An enemy Bastion went from 6500 to fallen in about 70 s, and the exposed Carrier from 2,684 to 0 in about 10 s. Its two Strikes made up only 1,834 of that. Rampart, Auger and Gimlet died within 30 to 40 s of landing. This is one sample with a weak opponent, so the rules agent is checking per-card outliers in sims.
2. **(verify) Close-ups:** cinematic shots chain one after another, and the field was letterboxed for most of the first minute on both sides.
3. **(verify) Brace ring:** the online defender saw no brace ring during the attacker's film, and the Space press recorded 0 braces.
4. **Esc:** online, Esc opens the Match menu, so a stray Esc mid-play opens the menu and the next number key lands in Settings.
5. **Card pick:** after clicking a reward card, the "Pick your card first" button still looked disabled. To check.
6. **Structure stand-ins:** block stand-ins show for a second or two at match start before the 3D structures load.
7. **Duplicate starter pilots:** after the balance swap, several pilots appear in two starter decks: Ilya Varen (Concord and Dominion), Livia Corvane (Concord and League), and "Magpie" Renko Tal (Concord and League). The card "Ilya Varen, Test Operator" reads like a placeholder, though it is an intended story card.
8. **Stale online decks:** an account claimed before the starter change keeps its old starter, here Barbican with Thora Ekdal. That's expected, but worth knowing when comparing results.

## Still to do by a person
- A real two-person match on two machines on the home network (`npm run server -- --lan`; Windows will ask to allow the firewall).
- Strike and brace timing at full frame rate.
