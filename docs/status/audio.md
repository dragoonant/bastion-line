# Audio: final pass with ElevenLabs (D33)

Date: 2026-12-23. Owner: evilgouki. This replaces every placeholder from the local Audio Studio pass. **Nothing here has been judged by ear yet**: every file was checked by measurement only (length, loudness, peaks, crest, loop match). Listen on `/sounds.html` and mark keeps and redos there.

## What was generated

| kind | count | files | size |
|---|---|---|---|
| Effects | 80 cues (77 replaced, 3 new: `strike.joint`, `overdrive`, `lock.on`) | 188 takes | 3.2 MB |
| Music | 9 tracks: title, hangar (deck builder and collection), intro sting, battle_a, battle_b, surge, victory and defeat stingers, reward | 9 | 6.3 MB |
| Voice | 186 lines: 27 launch officer, 63 Operator (21 Operators, 3 each), 84 bridge officer (3 officers, 28 each), 12 enemy intercept | 186 | 3.4 MB |

383 files, 13.0 MB, all mp3 with no metadata tags. Every manifest entry now carries `source: elevenlabs`; no local placeholder is still in use. The placeholders are in git history (commit 8f9207b) and their prompts are still in `tools/audio/prompts.json` (`--provider local`).

Ids and file names did not change, so the client needs nothing new for the 77 old cues and the old voice lines. New ids: the three effect cues above, `vo.<operator>.launch|attack|skill` for 18 more Operators, and the 96 bridge and intercept line ids from `docs/audio-lines-announcers.md`.

## Credits

| | credits |
|---|---|
| Account before the pass | 40,000 (0 used) |
| First pass: measuring costs, 9 tracks, 186 lines, 193 effect takes, one redo of the intro | 11,746 |
| Second pass (fixes, below) | 3,177 |
| **Used in all** | **14,923** |
| Left | 25,077 |

Second pass in detail: hangar and reward regenerated as 110 s renders (2,750), five bridge lines, three other lines and four effects redone (about 240), speech-to-text check of every line (about 185).

Measured rates on this account: music 12.5 credits per second, speech about 0.4 per character, effects 10 per second, speech-to-text about 1 per short line. The tool prints an estimate with `--dry-run` and stops at `--max-credits`.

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
| title | 40.5 s | loop 16 bars at 96 bpm | 0.47 |
| hangar | 44.1 s | loop 16 bars at 88 bpm | 0.71 |
| intro | 3.2 s | sting | |
| battle_a | 62.2 s | loop 36 bars at 140 bpm | 0.29 |
| battle_b | 55.4 s | loop 32 bars at 140 bpm | 0.55 |
| surge | 41.6 s | loop 24 bars at 140 bpm | 0.56 |
| victory | 15.8 s | sting | |
| defeat | 14.6 s | sting | |
| reward | 58.1 s | loop 24 bars at 100 bpm | 0.62 |

Loops are cut on whole bars from a longer render with a crossfade at the join and 0.25 s of pre-roll and post-roll; battle_a, battle_b and surge are all 140 bpm in D minor so Surge enters on the beat. The cutter now tries several loop lengths (whole 4-bar phrases) and takes a shorter loop when its join matches clearly better ("loop match" is how alike the sound is on the two sides of the join, 1 is identical). Music is levelled to -16 LUFS integrated, effects to -16 LUFS (loudest moment), voice to -17; every file peaks under -1 dBTP.

Second-pass changes: the title join went from 0.15 to 0.47 by cutting a 16-bar loop from the same render (shorter: 40 s, was 60 s). Hangar and reward were regenerated as 110 s renders with a prompt that asks for one steady pattern, and their joins went from 0.10 and 0.16 to 0.71 and 0.62. battle_b and surge also got better joins from the same search. battle_a keeps its 36 bars (0.29, the lowest now). The intro sting is the last 3.2 s of its render: the end of the drum roll, the chord and its ring.

## Weak by measurement (my judgement, not by ear)

- **Loop lengths**: title, hangar and surge loops are 40 to 44 s, under the 60 s first aimed for; the better join was preferred. If they feel repetitive, a longer render of each (about 1,400 credits a track) gives the cutter more room.
- **battle_a join** (0.29) is the least alike of the loops. Use the Seam button on the review page.
- **lock.on** is two short electronic blip takes (0.30 and 0.35 s) and stays tonal after the redo, which is its nature. ui.hover, status.slow and brace.prompt were redone and now have a clear attack (crest 9 to 15; one klaxon take of brace.prompt is 4.3).
- **Other flat or tonal effects**, left as they were because they are meant as tones or swells: status.mark, barrier.up, strike.windup, overdrive, match.draw take 2.
- **Fewer usable takes than asked**: supply.tick lost two takes and hit.dodge one to the quality check.

## Speech check

`tools/audio/check-voice.mjs` sends every raw voice take to speech-to-text and compares the words with the script (record: `art/audio/voice-check.json`). All 186 lines match. One line was misread on the first pass and redone (`vo.officer.sortie_down`). In nine lines the only difference is the spelling the transcriber gave one of our own names, so how these names are said still needs an ear: Corvane ("Corvaim"), Ekdal ("Echtel"), Merrow ("Marrow"), Krall ("Crawl"), Hroch ("Croak"), Stahl ("Stall"), Lindt ("Lint") and Bastion ("Bastian", twice).

## Bridge lines

All 96 bridge and intercept clips are now 3.45 s or shorter. Five line texts were shortened in `src/client/data/announcer.json` and `docs/audio-lines-announcers.md` and re-recorded; thirteen clips are tightened in tempo by up to 15%.

## Changes outside the audio folders

- `src/client/data/audio.json`: `operatorVoices` now lists all 21 Operators (a test requires it to match the manifest).
- `src/client/audio.ts`: three names added to the `Cue` type (`strike.joint`, `overdrive`, `lock.on`). No call site was added: the match-sound mapping should call them on the joint Strike hold, the Overdrive event and a lock-on.
- `tests/client/matchAudio.test.ts`: bridge and intercept ids are not Operators; the launch test no longer assumes some Operators are silent.
- `tests/client/audio.test.ts`: bridge line ids come from `src/client/data/announcer.json`.
- `src/client/data/announcer.json`: five bridge line texts shortened to fit 3.5 s (second pass).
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
- Speech check: `node --env-file=.env.local tools/audio/check-voice.mjs` (only new or changed lines are sent)
- Raw downloads and the exact request for each are under `art/audio/raw/el/` (gitignored).

## Left to do

- The owner's listen on `/sounds.html`; redo what is marked.
- Call sites for `strike.joint`, `overdrive`, `lock.on` in the match-sound mapping.
- **Signature-film comms lines are not voiced.** They are not data: each chassis file in `src/scene/signature/` builds its lines in code (two lines, the shouted move name and one of five verdicts), and any of the 21 Operators can fly any of the 25 chassis, so one voice per Operator means about 4,200 clips and roughly 30,000 credits, more than the account has left. The scene also has no sound hook for them. A workable smaller version would be the shouted move name only, or lines voiced for the three hook Operators only; that needs a decision and a line table in data first.
- One battle theme per faction or environment was not made: the manifest has two battle variants that alternate, and that structure was kept.
