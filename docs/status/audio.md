# Audio: final pass with ElevenLabs (D33)

Date: 2026-12-23. Owner: evilgouki. This replaces every placeholder from the local Audio Studio pass. **Nothing here has been judged by ear yet**: every file was checked by measurement only (length, loudness, peaks, crest, loop match). Listen on `/sounds.html` and mark keeps and redos there.

## What was generated

| kind | count | files | size |
|---|---|---|---|
| Effects | 80 cues (77 replaced, 3 new: `strike.joint`, `overdrive`, `lock.on`) | 189 takes | 3.2 MB |
| Music | 9 tracks: title, hangar (deck builder and collection), intro sting, battle_a, battle_b, surge, victory and defeat stingers, reward | 9 | 7.0 MB |
| Voice | 186 lines: 27 launch officer, 63 Operator (21 Operators, 3 each), 84 bridge officer (3 officers, 28 each), 12 enemy intercept | 186 | 3.4 MB |

384 files, 13.7 MB, all mp3 with no metadata tags. Every manifest entry now carries `source: elevenlabs`; no local placeholder is still in use. The placeholders are in git history (commit 8f9207b) and their prompts are still in `tools/audio/prompts.json` (`--provider local`).

Ids and file names did not change, so the client needs nothing new for the 77 old cues and the old voice lines. New ids: the three effect cues above, `vo.<operator>.launch|attack|skill` for 18 more Operators, and the 96 bridge and intercept line ids from `docs/audio-lines-announcers.md`.

## Credits

| | credits |
|---|---|
| Account before the pass | 40,000 (0 used) |
| Measuring costs (one sting, one line, three effects) and one header check | about 250 |
| Music (9 tracks, 564 s, plus one redo of the intro) | about 6,300 |
| Voice (186 lines, 6,353 characters) | about 2,500 |
| Effects (193 takes) | about 2,900 |
| **Used in all** | **11,746** |
| Left | 28,254 |

Measured rates on this account: music 12.5 credits per second, speech about 0.4 per character, effects 10 per second. The estimate before the batch was about 11,900, so the full pass fitted and nothing was held back. The tool prints an estimate with `--dry-run` and stops at `--max-credits`.

## Voice assignments

One voice per character, chosen from the voices this account can use (stock voices by first name, plus voices already saved in the account, listed by their description). None imitates a real person or a known character. Model for all speech: the current expressive speech model, stability 0.5, similarity 0.75. Operators are played through a helmet-radio band-pass, officers through an intercom band-pass, the intercept through a narrow band with static.

| who | cues | voice | voice id | treatment |
|---|---|---|---|---|
| Launch officer | `vo.officer.*` | River | `SAz9YHcvj6GT2YYXdXww` | intercom |
| ilya-varen | `vo.varen.*` | designed voice (young man, warm quick tenor) | `be8rIXK1kZq8Wl6AyWxY` | radio |
| odalys-brandt | `vo.brandt.*` | designed voice (woman in her forties, husky, blunt) | `IcjC7ajPLTbTt8goPK3f` | radio |
| renko-tal | `vo.magpie.*` | Lily | `pFZP5JQG7iQjIQuC4Bku` | radio |
| maren-solvik | `vo.solvik.*` | designed voice (woman in her thirties, dry level alto) | `MnUww8gvYDIK07LZOpF8` | radio |
| livia-corvane | `vo.corvane.*` | Bella | `hpp4J3VqNfWAUOO0d1Us` | radio |
| thora-ekdal | `vo.ekdal.*` | Laura | `FGY2WhTYpPnrIDTdsKH5` | radio |
| caius-merrow | `vo.merrow.*` | Chris | `iP95p4xoKVk53GoZ742B` | radio |
| orrin-halvard | `vo.halvard.*` | George | `JBFqnCBsd6RMkjVDRZzb` | radio |
| selene-arkos | `vo.arkos.*` | Sarah | `EXAVITQu4vr4xnSDxMaL` | radio |
| bohdan-krall | `vo.krall.*` | Harry | `SOYHLrjzK2X1ezoPC6cr` | radio |
| katarina-voss | `vo.voss.*` | library voice (young woman, low register, serious) | `xbiBdmKZawukYRB1IuEc` | radio |
| wenzel-hroch | `vo.hroch.*` | Brian | `nPczCjzI2devNBz1zQrb` | radio |
| mirek-stahl | `vo.stahl.*` | library voice (middle-aged man, bleak and articulate) | `0c14Fsfhfnl8M9pCB5pf` | radio |
| gerda-lindt | `vo.lindt.*` | Jessica | `cgSgspJ2msm6clMCkdW9` | radio |
| dagmar-ostrow | `vo.ostrow.*` | Matilda | `XrExE9yKIg1WjnnlVkGX` | radio |
| joss-harrow | `vo.sprat.*` | Liam | `TX3LPaxmHKxFdv7VOQHJ` | radio |
| vey-marrick | `vo.cinder.*` | library voice (middle-aged man, slightly rough, purposeful) | `GttLHvAanVsdyJN0LBjc` | radio |
| hask-brennan | `vo.tinker.*` | Bill | `pqHfZKP75CvOlQylNhV4` | radio |
| dura-quill | `vo.fuse.*` | designed voice (young woman, light and brisk) | `OzdWuUzuDhbiyUzlFXP1` | radio |
| pim-ottoway | `vo.rook.*` | designed voice (flat, measured, no warmth) | `5p4E1QCcFH5jMGiv8x5V` | radio |
| nan-sable | `vo.lantern.*` | Charlie | `IKne3meq5aSn9XLyUdCD` | radio |
| bridge.concord | `vo.bridge.concord.*` | Alice | `Xb7hH8MSUJpSbSDYk0k2` | intercom |
| bridge.dominion | `vo.bridge.dominion.*` | designed voice (man in his fifties, low gravelly baritone) | `OgtzKBp1vkxno913pKKz` | intercom |
| bridge.league | `vo.bridge.league.*` | Arabella | `Z3R5wn05IrDiVCyEkUrK` | intercom |
| intercept | `vo.intercept.*` | Adam | `pNInz6obpgDQGcFmaJgB` | intercept |

The alternate portraits (Varen, Brandt, Tal) are the same characters and use the same voices. Katarina Voss, Mirek Stahl and Vey Marrick use library voices saved in the account; if those are ever removed from the account, pick replacements in `tools/audio/prompts.json` and regenerate those nine lines.

Operator lines for the 18 Operators who had none were written for this pass from each card's flavor line and portrait brief (`tools/audio/prompts.json`, `lines`). They are our own wording.

## Music

| track | length | form | loop match |
|---|---|---|---|
| title | 60.5 s | loop 24 bars at 96 bpm | 0.151 |
| hangar | 55.12 s | loop 20 bars at 87.88 bpm | 0.097 |
| intro | 8 s | sting |  |
| battle_a | 62.21 s | loop 36 bars at 140 bpm | 0.285 |
| battle_b | 62.21 s | loop 36 bars at 140 bpm | 0.39 |
| surge | 48.5 s | loop 28 bars at 140 bpm | 0.525 |
| victory | 15.82 s | sting |  |
| defeat | 14.61 s | sting |  |
| reward | 48.84 s | loop 20 bars at 99.3 bpm | 0.163 |

Loops are cut on whole bars from a longer render with a crossfade at the join and 0.25 s of pre-roll and post-roll, as before; battle_a, battle_b and surge are all 140 bpm in D minor so Surge enters on the beat. Music is levelled to -16 LUFS integrated, effects to -16 LUFS (loudest moment), voice to -17; every file peaks under -1 dBTP.

## Weak by measurement (my judgement, not by ear)

- **Loop joins**: title (0.15), hangar (0.10) and reward (0.16) have a low match across the join, which is normal for slow pieces with no steady drum pattern but is where a bump would be. Use the Seam button on the review page. The battle and surge joins score higher (0.29 to 0.53).
- **Intro sting**: the first render was six seconds of silence and one chord, so it was redone with a clearer prompt; the second is 8 s (roll into a chord). It is longer than the old 3 s sting: check that it sits well before the battle loop.
- **Bridge lines over 3.5 s**: five remain over the limit after tightening (listed in `docs/audio-lines-announcers.md`).
- **Flat or tonal effects** (low crest, so they may read as a tone, not a hit): ui.hover takes 2 and 3, lock.on (both), status.slow, status.mark, barrier.up, strike.windup, brace.prompt, overdrive, match.draw take 2. Several of these are meant to be tones or swells.
- **Fewer usable takes than asked**: supply.tick lost two takes and hit.dodge one to the quality check (too quiet or empty after trimming).
- **Words**: no speech-to-text check was run, so a misread word in a voice line would only be caught by ear.

## Changes outside the audio folders

- `src/client/data/audio.json`: `operatorVoices` now lists all 21 Operators (a test requires it to match the manifest).
- `src/client/audio.ts`: three names added to the `Cue` type (`strike.joint`, `overdrive`, `lock.on`). No call site was added: the match-sound mapping should call them on the joint Strike hold, the Overdrive event and a lock-on.
- `tests/client/matchAudio.test.ts`: bridge and intercept ids are not Operators; the launch test no longer assumes some Operators are silent.
- `tests/client/audio.test.ts`: bridge line ids come from `src/client/data/announcer.json`.
- `package.json`: `@elevenlabs/elevenlabs-js` as a devDependency (tools only; nothing in the browser bundle imports it).
- The manifest format gained one optional field, `source`; the player ignores it.

## The player

- One AudioContext, created on the first pointerup, touchend, click or keydown (listeners stay for the session); suspended while the tab is hidden.
- Volumes come from the settings store through `setVolumes` (master, music, effects). A `voice` level and a `muted` flag are accepted when the settings gain them; until then voice follows effects, and `setMuted` is available.
- Takes are picked at random and never repeat back to back; match effects get a 3 percent pitch spread.
- Each cue has a minimum gap and a voice cap in the manifest, so a salvo cannot stack.
- Voice lines play one at a time (two can queue for up to four seconds) and duck the music; `duck(true)` (the Strike hold) ducks it too.
- Music director states: title, deck, match, surge, result, silent. Crossfade 1.2 s; the match opens with the intro sting, alternates the two battle loops every two passes, Surge enters on the beat, and result plays the victory or defeat sting before the reward loop.
- Each screen preloads its own groups; a sound whose file arrives more than 250 ms late is dropped; a missing file or manifest is a silent no-op.
- Linked cues in the manifest give the announcer a voice without new call sites: `surge` also says "Surge. All rails hot.", `bastion.fallen` "Bastion down.", `carrier.exposed` "Carrier exposed.", the result cues the victory, defeat and draw lines, and entering a match plays `match.start` with "All rails, stand by."
- Checked in the running client (dev server, browser): the context unlocked on the first click, the title loop started, effects and a voice line fired, and the director walked match, surge, result and back to title with no console errors. `window.__bastionAudio.debug()` shows the state.

## Review page

`/sounds.html` lists all 124 entries: 9 tracks (Loop and Seam buttons; Seam starts six seconds before the join), two "battle to Surge" transition tests, 77 effects with a button per take and a Rapid fire button for cues with three or more takes, and 36 voice lines with their text. Each entry shows the prompt, has Keep and Redo marks and a note field (saved in the browser), and "Show my marks as text" gives JSON to paste back.

## Regenerate

The key stays in the gitignored `.env.local`; the SDK reads it from the environment and the tool never prints or stores it.

- Account and voices: `node --env-file=.env.local tools/audio/el-status.mjs --voices`
- Cost of a run without spending: `node tools/audio/gen-audio.mjs --dry-run --force --only <cue>`
- One cue again: `node --env-file=.env.local tools/audio/gen-audio.mjs --only <cue> --force` (`surge` is both an effect and a track: add `--kind sfx` or `--kind music`)
- Re-level and rebuild the manifest from the raw files: `node tools/audio/gen-audio.mjs --process-only`
- Raw downloads and the exact request for each are under `art/audio/raw/el/` (gitignored).

## Left to do

- The owner's listen on `/sounds.html`; redo what is marked.
- Call sites for `strike.joint`, `overdrive`, `lock.on` in the match-sound mapping.
- The signature-film comms lines (text in `src/scene/signature/`) are not voiced.
- One battle theme per faction or environment was not made: the manifest has two battle variants that alternate, and that structure was kept.
