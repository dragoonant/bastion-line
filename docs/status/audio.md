# Audio: first full pass (M3)

Date: 2026-12-19. Decision D15: generated on the local Audio Studio now; a commercial voice and music service replaces the weak parts later, once the owner has set it up.

**Nothing here has been verified by ear.** No person has listened to any of these files. Every judgement below comes from measurements (duration, loudness, peak, crest factor, loop correlation), not from listening. The owner judges on `/sounds.html`.

## What exists

| Kind | Cues | Files | Size | Model | Notes |
|---|---|---|---|---|---|
| Effects (UI) | 11 | 27 | (in effects) | Stable Audio Open 1.0 | mono, 2 to 4 takes each |
| Effects (match, rewards) | 66 | 169 | 4.0 MB for all 196 effect files | Stable Audio Open 1.0 | stereo, 2 to 4 takes each; one looping bed (`move.thruster`) |
| Music | 9 tracks | 9 | 10.2 MB | ACE-Step 1.5 | 6 loops, 3 stings |
| Voice | 36 lines | 36 | 0.6 MB | Qwen3-TTS (voice design, then clone of that designed voice) | 27 launch-officer lines, 3 each for Varen, Brandt and Magpie |
| **Total** | **113 cues + 9 tracks** | **241** | **14.1 MB** (budget 40 MB) | | mp3, no metadata tags |

- Format: mp3 (LAME VBR; about 165 kbit/s for music, 130 for stereo effects, mono for UI and voice). mp3 was chosen over Ogg Opus because every browser's Web Audio decodes it.
- Levels: effects are set to -16 LUFS (loudest 400 ms), music to -18 LUFS integrated, voice to -17 LUFS; every file measures at or under -1 dBTP after encoding. Short, spiky sounds (clicks, ticks) sit lower in LUFS because their peak reaches the ceiling first.
- Leading and trailing silence is trimmed; each effect is cut to a maximum length with a fade.
- Music loops: the tool measures the real beat length, picks a loop of whole bars whose surroundings match best, crossfades the join, and writes the loop with a quarter second of pre- and post-roll. `loopStart` and `loopEnd` in the manifest point inside the file, so mp3 padding cannot open a gap.
- Battle A, Battle B and Surge share tempo (140 bpm measured on all three) and key (D minor), and the director brings Surge in on a beat.
- Voices are synthetic and original: each voice was designed from a text description (in `tools/audio/prompts.json`), and its lines were cloned from that designed sample so the character stays the same. No real person's voice was recorded or copied. Launch-officer lines pass through a mild intercom band; Operator lines through a narrower radio band.
- Licences of the models: ACE-Step 1.5 Apache-2.0; Qwen3-TTS Apache-2.0; Stable Audio Open 1.0 is under the Stability community licence, which has a revenue limit for commercial use. Check it before a commercial release. The studio's foley model (non-commercial) and Chatterbox (watermarked output) were not used.

## Files

| Path | What |
|---|---|
| `public/audio/{sfx,music,voice}/` | shipped mp3 files |
| `public/audio/manifest.json` | cue -> takes, volume, category, preload group, rate limit, linked cues; track -> loop points, beat, state; the prompt for each |
| `public/sounds.html` | review page (open `/sounds.html` on the dev server or the live site) |
| `tools/audio/prompts.json` | every prompt, seed and parameter |
| `tools/audio/gen-audio.mjs` | generator, leveller, loop builder, manifest writer. `--only <cue>`, `--kind`, `--force`, `--reroll n`, `--process-only`, `--dry-run` |
| `art/audio/report.json` | measurements per file and the list of studio jobs |
| `art/audio/raw/` | studio output (FLAC and WAV, all takes); gitignored |
| `src/client/audio.ts` | the seam: `cue`, `say`, `music`, `duck`, `loop`, `setVolumes`, `setMuted` |
| `src/client/audio/{webAudio,musicDirector,manifest}.ts` | the Web Audio player behind the seam |
| `tests/client/audio.test.ts` | 11 tests |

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

## Weak by measurement (my judgement, not by ear)

| What | Why |
|---|---|
| `weapon.autocannon`, `weapon.howitzer`, `weapon.howitzer.impact`, `downed`, `strike.impact.medium`, `strike.impact.large` | Crest factor 3.3 to 4.9 on the best take. Real shots and blasts measure 8 to 20, so these will probably sound soft and noisy instead of punchy. Candidates for a layered transient or the later service. |
| `launch.own`, `weapon.drill`, `weapon.blade.swing`, `move.steps`, `ability`, `hit.crit` takes 2 to 4 | Crest about 3 to 4.5: dense noise with little attack. |
| `carrier.hit` take 1, `strike.miss` take 1, `brace.good` both takes | One very short spike and little else (crest 22 to 50, -21 to -26 LUFS): likely a click instead of the described sound. |
| `ui.click`, `ui.hover`, `ui.arm` takes 2 and 3 | 30 to 90 ms after isolating the first event: may read as bare ticks. |
| `supply.tick` | 3 usable takes of the 4 wanted. |
| Most effects | Stable Audio Open fills its whole window, so most takes run to their length cap and end on a fade; tails may feel cut. |
| `title` (loop match 0.68), `hangar` (0.65) | The loop joins match their surroundings less well than the others (battle A 0.86, battle B 0.94, reward 0.92, surge 0.78): listen to Seam first. Their measured tempo is 95.0 and 88.5 bpm against 96 and 88 asked. |
| `surge` | The first seed looped poorly (0.55); the shipped take is the second seed (3107). |
| Voice | The words were not checked (no speech recogniser on this PC). `vo.officer.inbound_lane1` (2.5 s), `vo.officer.brace` (2.6 s) and `vo.officer.carrier_exposed` (1.9 s) run longer than their text suggests, so listen for extra or repeated words. `vo.officer.own_carrier_exposed` is about 3 dB quieter than the rest. A cloned voice can drift between lines. |
| All music | Generated in one pass with no listening; melody, mix and endings are unknown. |

## Not wired yet

The client calls 27 of the 77 effect cues, and `match.start` plays by itself on entering a match. These 49 exist in the manifest and the `Cue` type but have no call site (the match controller and screens belong to other work in progress): `ui.back`, `ui.hover`, `ui.drop`, `ui.save`, `supply.tick`, `supply.ready`, `launch.whoosh`, `launch.land`, `move.steps`, `move.thruster` (loop), the eleven `weapon.*` cues, `hit.dodge`, `hit.flinch`, the six `status.*` cues, `barrier.up`, `barrier.down`, `summon.deploy`, `repair.done`, `bastion.hit`, `carrier.hit`, `carrier.alarm`, `carrier.destroyed`, `strike.segment`, the three `strike.impact.*` sizes, the five `reward.*` tiers (line, veteran, elite, ace, legend) and `progress.levelup`, `progress.parts`, `progress.craft`. Most announcer lines (lane and side specific ones) and all Operator lines also wait for a `say('vo...')` call. The Settings screen still says sound is silent in this build.

## Run

- Studio: only the Audio Studio was started (`remote/studios.ps1 start -Only audio`), other studio ports were down and the GPU idle beforehand. 133 jobs, one at a time: 82 effect jobs (440 s), 11 music jobs (112 s), 40 voice jobs (464 s); about 17 minutes of GPU work in a 32 minute session.
- One job failed (the first `hangar` render: a file permission error inside the studio's output folder) and succeeded on the second try.
- The studio process and the ComfyUI process it had started were stopped by process id afterwards; ports 7890 and 8188 are down. The studio repository was not modified.

## Regenerate

```
node tools/audio/gen-audio.mjs --only weapon.howitzer --force --reroll 1   # another take of one cue
node tools/audio/gen-audio.mjs --kind music --only surge --force           # "surge" is both an effect and a track
node tools/audio/gen-audio.mjs --process-only                              # re-level from art/audio/raw, no GPU
```

Start the Audio Studio first (KB `local-ai-studios.md`), and stop it afterwards.
