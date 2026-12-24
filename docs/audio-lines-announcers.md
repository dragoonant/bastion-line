# Bridge announcer lines

For the audio pass. Source of truth: `src/client/data/announcer.json` (a test fails if this file and the data disagree). The client plays a line with `say(id)`; until a clip exists under that id in the audio manifest the line is shown as a caption only.

- File key = line id, for example `vo.bridge.concord.launch.1` or `vo.intercept.enemyStrike.2`.
- One friendly bridge officer per faction (the faction of the deck the Commander flies) and one enemy voice heard through an intercept.
- A line holds the channel for its length; a higher priority cuts in, a lower one is dropped. Keep every clip under 3.5 seconds.
- These officers take over from the generic `vo.officer.*` launch-officer lines where both cover the same moment (launch, Bastion lost, Carrier exposed, Surge, win, loss): the audio owner decides whether to retire those.
- Overdrive and Joint Strike lines are written now; the client plays them when the engine emits `overdrive` and `jointStrike` events.

## Voices

| key | speaker | direction |
|---|---|---|
| `concord` | Flight Controller Odile Marrin | Aurel Concord launch control. Woman, 30s. Calm, quick and exact; clipped naval-air cadence; warmth shows only when things go well. |
| `dominion` | Deck Master Tomas Brenk | Karst Dominion deck master. Man, 50s. Low, gravelly, unhurried; a fortress sergeant who has seen every siege; dry approval, never panic. |
| `league` | Dispatcher Nym Corso | Vesper League dispatcher. Woman, 40s. Wry, brisk, counts everything as profit and loss; amused under pressure. |
| `intercept` | Enemy channel (intercepted) | The opposing bridge, heard through a decoded intercept. Any adult voice, different from all three officers. Tense and terse; played with radio band-pass and light static. Never names a faction. |

## Events

| event | who | priority | cooldown | once a match | when |
|---|---|---|---|---|---|
| `matchStart` | officer | 3 | 0 s | yes | The match begins. |
| `launch` | officer | 1 | 22 s | no | The player launches a Sortie (routine, long cooldown). |
| `firstContact` | officer | 2 | 0 s | yes | The first hit of the match lands, on either side. |
| `bastionHit` | officer | 2 | 30 s | no | One of the player's Bastions takes damage (cooldown). |
| `bastionFallenOwn` | officer | 5 | 0 s | no | One of the player's Bastions falls. |
| `bastionFallenEnemy` | officer | 5 | 0 s | no | An enemy Bastion falls. |
| `carrierExposedOwn` | officer | 6 | 0 s | yes | The player's Carrier can be attacked for the first time. |
| `carrierExposedEnemy` | officer | 6 | 0 s | yes | The enemy Carrier can be attacked for the first time. |
| `surge` | officer | 5 | 0 s | yes | Surge begins. |
| `strikePerfect` | officer | 4 | 0 s | no | The player's Strike resolves with perfect timing. |
| `overdrive` | officer | 5 | 0 s | no | The player triggers Overdrive (the once-per-match team rush). Placeholder until the engine event exists. |
| `jointStrike` | officer | 6 | 0 s | no | The player's Joint Strike begins. Placeholder until the engine event exists. |
| `victory` | officer | 7 | 0 s | yes | The match ends in a win. |
| `defeat` | officer | 7 | 0 s | yes | The match ends in a loss. |
| `enemyStrike` | intercept | 4 | 0 s | no | The enemy declares a Strike (the brace prompt). |
| `enemyBastionLost` | intercept | 3 | 0 s | no | An enemy Bastion falls (their reaction; plays after the officer's line if the channel is free). |
| `enemyOverdrive` | intercept | 5 | 0 s | no | The enemy triggers Overdrive. Placeholder until the engine event exists. |
| `enemyJointStrike` | intercept | 6 | 0 s | no | The enemy's Joint Strike begins. Placeholder until the engine event exists. |
| `enemyCarrierExposed` | intercept | 4 | 0 s | yes | The enemy Carrier becomes exposed (their reaction). |
| `enemyDefeat` | intercept | 6 | 0 s | yes | The match ends in a win (the enemy's last transmission). |

## Scripts

### Flight Controller Odile Marrin (`concord`)

| id | event | line |
|---|---|---|
| `vo.bridge.concord.matchStart.1` | matchStart | Board is green, Commander. Rails are yours. |
| `vo.bridge.concord.matchStart.2` | matchStart | All stations report ready. Launch when you like. |
| `vo.bridge.concord.launch.1` | launch | Clean launch. Good hunting. |
| `vo.bridge.concord.launch.2` | launch | Away and climbing. |
| `vo.bridge.concord.firstContact.1` | firstContact | Contact. Weapons free. |
| `vo.bridge.concord.firstContact.2` | firstContact | First contact. Stay sharp. |
| `vo.bridge.concord.bastionHit.1` | bastionHit | Bastion taking fire. Get a guard on it. |
| `vo.bridge.concord.bastionHit.2` | bastionHit | Our Bastion is under attack. |
| `vo.bridge.concord.bastionFallenOwn.1` | bastionFallenOwn | Bastion down. Our Carrier is open on that lane. |
| `vo.bridge.concord.bastionFallenOwn.2` | bastionFallenOwn | We have lost a Bastion. Close the gap. |
| `vo.bridge.concord.bastionFallenEnemy.1` | bastionFallenEnemy | Enemy Bastion down. The lane is open, push through. |
| `vo.bridge.concord.bastionFallenEnemy.2` | bastionFallenEnemy | Bastion destroyed. Their Carrier is in reach. |
| `vo.bridge.concord.carrierExposedOwn.1` | carrierExposedOwn | They can reach the Carrier. Everything back to that lane. |
| `vo.bridge.concord.carrierExposedOwn.2` | carrierExposedOwn | Carrier exposed. Defend the deck. |
| `vo.bridge.concord.carrierExposedEnemy.1` | carrierExposedEnemy | Their Carrier is exposed. Take the shot. |
| `vo.bridge.concord.carrierExposedEnemy.2` | carrierExposedEnemy | We have a line on their Carrier. Press it. |
| `vo.bridge.concord.surge.1` | surge | Surge. All rails hot, Supply is flowing. |
| `vo.bridge.concord.surge.2` | surge | Surge is on. Launch everything. |
| `vo.bridge.concord.strikePerfect.1` | strikePerfect | Perfect timing. Textbook. |
| `vo.bridge.concord.strikePerfect.2` | strikePerfect | Dead on the mark. |
| `vo.bridge.concord.overdrive.1` | overdrive | Overdrive. All machines, full burn. |
| `vo.bridge.concord.overdrive.2` | overdrive | Limiters off. Go, go, go. |
| `vo.bridge.concord.jointStrike.1` | jointStrike | Joint Strike. Both machines, together. |
| `vo.bridge.concord.jointStrike.2` | jointStrike | Two on the mark. Fire as one. |
| `vo.bridge.concord.victory.1` | victory | Their Carrier is finished. Well flown, Commander. |
| `vo.bridge.concord.victory.2` | victory | Victory. Bring them home. |
| `vo.bridge.concord.defeat.1` | defeat | We have lost the deck. Get the crews out. |
| `vo.bridge.concord.defeat.2` | defeat | That is the match. We will fly again. |

### Deck Master Tomas Brenk (`dominion`)

| id | event | line |
|---|---|---|
| `vo.bridge.dominion.matchStart.1` | matchStart | Gates are shut and the rails are warm. Your word, Commander. |
| `vo.bridge.dominion.matchStart.2` | matchStart | Wall is manned. Send them out. |
| `vo.bridge.dominion.launch.1` | launch | Off the rail. Hold your line out there. |
| `vo.bridge.dominion.launch.2` | launch | Machine away. Steady. |
| `vo.bridge.dominion.firstContact.1` | firstContact | They have found us. Good. Hit back. |
| `vo.bridge.dominion.firstContact.2` | firstContact | Contact on the line. Stand to. |
| `vo.bridge.dominion.bastionHit.1` | bastionHit | They are at the wall. Put a Warden on it. |
| `vo.bridge.dominion.bastionHit.2` | bastionHit | Bastion is taking hits. It will hold a while. Not forever. |
| `vo.bridge.dominion.bastionFallenOwn.1` | bastionFallenOwn | The wall is breached. Fall back on the Carrier and hold. |
| `vo.bridge.dominion.bastionFallenOwn.2` | bastionFallenOwn | Bastion lost. They will pay for every stone. |
| `vo.bridge.dominion.bastionFallenEnemy.1` | bastionFallenEnemy | Their wall is down. Walk through it. |
| `vo.bridge.dominion.bastionFallenEnemy.2` | bastionFallenEnemy | Enemy Bastion broken. Forward. |
| `vo.bridge.dominion.carrierExposedOwn.1` | carrierExposedOwn | They are inside the wall. Defend the Carrier. |
| `vo.bridge.dominion.carrierExposedOwn.2` | carrierExposedOwn | Carrier is open to them. Nobody gets past. |
| `vo.bridge.dominion.carrierExposedEnemy.1` | carrierExposedEnemy | Their Carrier is open. Finish the siege. |
| `vo.bridge.dominion.carrierExposedEnemy.2` | carrierExposedEnemy | Nothing between us and their Carrier now. |
| `vo.bridge.dominion.surge.1` | surge | Surge. Empty the hangar. |
| `vo.bridge.dominion.surge.2` | surge | The reserves are released. Send them all. |
| `vo.bridge.dominion.strikePerfect.1` | strikePerfect | Right on the mark. That is how it is done. |
| `vo.bridge.dominion.strikePerfect.2` | strikePerfect | Perfect. They felt that in the keel. |
| `vo.bridge.dominion.overdrive.1` | overdrive | Overdrive. Every machine forward, now. |
| `vo.bridge.dominion.overdrive.2` | overdrive | Break the seals. All of them, at once. |
| `vo.bridge.dominion.jointStrike.1` | jointStrike | Joint Strike. Hammer and anvil. |
| `vo.bridge.dominion.jointStrike.2` | jointStrike | Both together. Break them. |
| `vo.bridge.dominion.victory.1` | victory | It is done. The wall stands, Commander. |
| `vo.bridge.dominion.victory.2` | victory | Victory. Stand the crews down. |
| `vo.bridge.dominion.defeat.1` | defeat | The wall is down. Pull them back. |
| `vo.bridge.dominion.defeat.2` | defeat | Lost. We rebuild. We always rebuild. |

### Dispatcher Nym Corso (`league`)

| id | event | line |
|---|---|---|
| `vo.bridge.league.matchStart.1` | matchStart | Meter is running, Commander. Let us make it pay. |
| `vo.bridge.league.matchStart.2` | matchStart | Rails are loaded. Every second costs, so spend them well. |
| `vo.bridge.league.launch.1` | launch | Off the books and on the field. |
| `vo.bridge.league.launch.2` | launch | Launched. Bring something back. |
| `vo.bridge.league.firstContact.1` | firstContact | First shots. The bill starts now. |
| `vo.bridge.league.firstContact.2` | firstContact | Contact. Somebody owes us for that paint. |
| `vo.bridge.league.bastionHit.1` | bastionHit | Someone is denting our Bastion. That comes out of our share. |
| `vo.bridge.league.bastionHit.2` | bastionHit | Bastion under fire. Protect the investment. |
| `vo.bridge.league.bastionFallenOwn.1` | bastionFallenOwn | Bastion written off. Guard the Carrier or we lose the lot. |
| `vo.bridge.league.bastionFallenOwn.2` | bastionFallenOwn | There goes a Bastion. Cut the losses, hold the lane. |
| `vo.bridge.league.bastionFallenEnemy.1` | bastionFallenEnemy | Enemy Bastion scrapped. Collect on that lane. |
| `vo.bridge.league.bastionFallenEnemy.2` | bastionFallenEnemy | That is one Bastion off their ledger. Keep going. |
| `vo.bridge.league.carrierExposedOwn.1` | carrierExposedOwn | They have a line on the Carrier. That is the whole account, Commander. |
| `vo.bridge.league.carrierExposedOwn.2` | carrierExposedOwn | Carrier exposed. Everything we own is on that deck. |
| `vo.bridge.league.carrierExposedEnemy.1` | carrierExposedEnemy | Their Carrier is open. Time to collect. |
| `vo.bridge.league.carrierExposedEnemy.2` | carrierExposedEnemy | We can reach their Carrier. Close the deal. |
| `vo.bridge.league.surge.1` | surge | Surge. Supply is cheap, spend it. |
| `vo.bridge.league.surge.2` | surge | Surge is running. Everything goes on the table. |
| `vo.bridge.league.strikePerfect.1` | strikePerfect | Perfect. Worth every segment. |
| `vo.bridge.league.strikePerfect.2` | strikePerfect | On the mark. Full value. |
| `vo.bridge.league.overdrive.1` | overdrive | Overdrive. We are all in, Commander. |
| `vo.bridge.league.overdrive.2` | overdrive | Burn the reserve. One push, everything. |
| `vo.bridge.league.jointStrike.1` | jointStrike | Joint Strike. Two for the price of one. |
| `vo.bridge.league.jointStrike.2` | jointStrike | Both machines on one target. Make it count. |
| `vo.bridge.league.victory.1` | victory | Paid in full. Good work, Commander. |
| `vo.bridge.league.victory.2` | victory | Victory. That one goes in the black. |
| `vo.bridge.league.defeat.1` | defeat | That is a loss on the books. Salvage what you can. |
| `vo.bridge.league.defeat.2` | defeat | We are out. Write it off and come back. |

### Enemy channel (intercepted) (`intercept`)

| id | event | line |
|---|---|---|
| `vo.intercept.enemyStrike.1` | enemyStrike | Strike authorised. Fire on my mark. |
| `vo.intercept.enemyStrike.2` | enemyStrike | All segments to the Strike. Now. |
| `vo.intercept.enemyBastionLost.1` | enemyBastionLost | We have lost a Bastion. Pull back to the Carrier. |
| `vo.intercept.enemyBastionLost.2` | enemyBastionLost | Bastion is gone. Cover the gap. |
| `vo.intercept.enemyOverdrive.1` | enemyOverdrive | All machines, Overdrive. Break their line. |
| `vo.intercept.enemyOverdrive.2` | enemyOverdrive | Everything forward. Now. |
| `vo.intercept.enemyJointStrike.1` | enemyJointStrike | Joint Strike. Both of you, on that target. |
| `vo.intercept.enemyJointStrike.2` | enemyJointStrike | Two machines, one mark. Fire. |
| `vo.intercept.enemyCarrierExposed.1` | enemyCarrierExposed | They can reach the Carrier. All units, fall back. |
| `vo.intercept.enemyCarrierExposed.2` | enemyCarrierExposed | Carrier is exposed. Defend it. |
| `vo.intercept.enemyDefeat.1` | enemyDefeat | Carrier is lost. All hands, abandon. |
| `vo.intercept.enemyDefeat.2` | enemyDefeat | We are finished. Break off. |

96 lines in all.

## Recorded (audio pass, 2026-12-23)

All 96 lines are recorded and in `public/audio/manifest.json` under their line ids (`public/audio/voice/bridge_<faction>_<event>_<n>.mp3`, `intercept_<event>_<n>.mp3`), so the client now speaks them instead of showing a caption only. Voices and their ids are listed in `docs/status/audio.md`.

- The three officers are played through a light intercom band-pass; the intercept through a narrow radio band with grit and static under it.
- Sixteen clips ran over 3.45 seconds as spoken and were tightened by up to 15% in tempo (pitch kept). Five are still over the 3.5 second limit: `bridge.dominion.matchStart.1` (3.70 s), `bridge.league.matchStart.2` (3.97 s), `bridge.dominion.bastionHit.2` (3.70 s), `bridge.league.bastionFallenOwn.1` (3.77 s) and `bridge.league.carrierExposedOwn.2` (3.67 s). Shorten those texts or accept the overrun, then regenerate with `node --env-file=.env.local tools/audio/gen-audio.mjs --only <line id> --force`.
- The generic `vo.officer.*` launch-officer lines are kept, re-recorded with one voice: the match-sound mapping still calls them for moments the bridge officers do not cover (inbound lanes, Strike ready, hull critical, one minute). Where both would speak at the same moment, the client decides which channel wins; nothing was retired.
- Not judged by ear yet: listen on `/sounds.html`.
