# Whose voice is it?

1 January 2027 · H119 · STORY-002 and STORY-003 · JTBD-03 and JTBD-05

An editor may want to keep the whole exchange while changing the picture. The exact-shot pin includes the cover photograph and all the extra time around the words. A second choice protects a timed answer, the pause within it and any selected lead or tail. It leaves the pictures editable. We keep one protection at a time so it remains clear what the next version promises.

## Contract

- **Oír original** opens an excerpt of the selected source. Nothing plays on arrival. Choosing another interval closes the player. The full clip cannot start from this control.
- An eligible interval is a complete audible exchange in contiguous source order even across acts. Joined speech uses the existing limit of 48 frames between events. The owner can include up to 30 frames before and 27 after, bounded by available audio and adjacent exchanges. Fixture evidence, sensitive passages, failed analysis, gaps and missing microphones provide no new answer to pin.
- A saved answer records the source identity, half-open source interval, original cue and any changes in microphone attenuation or music pause within it. It stores no words. Reject a missing frame, reordered word, muted microphone or changed mix. The protected interval can move in the film. A centered photograph can change independently. Releasing the pin is a separate reversible decision.
- A title, alternate order, draft file, agent proposal, earlier edition or restored project must retain the current choice when applicable. **Proteger esta toma** still keeps the entire shot including the original cover photo. Old projects open with their existing semantics.

**Two regressions.** Independent measurement found that trimming to the exact word could still fade the first and last frames by 16.48 and 19.95 dB. Splitting out a silent pause also changed the score. The renderer now meters adjoining sections of the same protected recording and mix together and leaves its edge fades outside the protected interval. [Sample comparisons](answer-sound.md) cover one frame of context, no context, a level transition and a technical split at silence.

Chromium subsequently requested source frames [60, 91) for a pause between two words. Our audio render used [35, 110). A silent reading could raise the music in the editor. After the correction Montaje and the two comparison sides requested [35, 110) at the original movie frame 70. The cursor and picture remain on the cut the editor selected. The microphone and score use the recording boundaries. The monitor still uses proxies. Its playback is an estimate before final mix and mastering.

## Controlled trials

- A synthetic Spanish question occupies source frames [50, 70) and its reply occupies [88, 145). Two takes meet at frame 98 with different original recording levels and music settings. A new photo, a shorter edit and new technical splits all retain the mark. Moving the mix transition a single frame, losing one source frame, muting part, changing source hash or dropping the entire exchange fails the check. Optional context extends this example to [20, 172).
- A local-agent proposal changed a photo and shortened the second take. Its read-only project result reported the actual movie frames of the protected answer with no words or source digest. A simulated stale pending proposal silenced the first piece. Approval rejected it and retained the published version. A word-free archive round trip retained the mark and rejected a changed endpoint.
- On a 375-pixel Chromium viewport, a local FFmpeg test synthesized two spoken lines and imported a red recording, two colored photos and a steady calibration tone. Deterministic Spanish timings identified the question at [60, 124) and the reply at [139, 183). The owner protected both turns across acts, used the pin to seek to the exact first frame with playback paused, changed the selected photo, shortened the second take by five frames, saw a conflict on the next five-frame trim, undid it, reloaded the draft and exported.
- The export contained 240 decoded H.264 frames at 1920 × 1080 and 30 fps. Audio measured −14.5 LUFS and −2.1 dBTP. The original [60, 183) exchange starts at movie frame 50. All 49,200 mono samples at 12 kHz were compared at that position. Correlation with the stored recording was 0.9862 at zero lag. A decoded frame from the middle of the first take matched the replacement photo within ten levels per RGB channel. The previous exported file retained its bytes. The test uses synthetic voices and a phone-sized browser. Family listening and physical-device testing remain open.

A cover requires two seconds of recorded picture and a suitable still. The per-shot decision leaves whole-film finishing levels editable. Test timings identify the interval, and the owner decides whether it includes the intended words.

## A real reply with two pictures

I used edition J of the [restored 230-source project](keep-reply.md). Source 87 is National Park Service / Neal Herbert, [Old Faithful (initial eruption)](https://www.nps.gov/media/video/view.htm?id=C2A88982-A52B-4A64-8F23-68031E322E33). Source 89 is the same photographer’s [silhouette at Old Faithful](https://npgallery.nps.gov/AssetDetail/c61f8bf1-abc7-4d1c-81a5-dee0733b8fa3) from 17 June 2016. Both records indicate public domain. The film combines visits from different years. The identity of the speaker and their relationship to the photographer in the picture are unknown.

1. At 390 × 844, select shot 15 and listen to [361, 435) of source 87. The protected time is 2.467 seconds. Toggling context shows [331, 462), 4.367 seconds. The original audition stopped at 2.488 seconds on the browser's media clock.
2. Protect the shorter interval. Try two photographs, attempt to reduce the microphone, undo the conflict, undo the picture choice, redo the silhouette and download the draft. Reload and reopen it. The selection survives without an export.
3. Save as K. Of 40 shots only the cover of shot 15 changed. The score was already paused throughout that shot. The catalog and 1,186 media and prior movie files matched the previous edition. The FFmpeg render took 154.2 seconds.
4. Export a private project without transcript text, verify, recover in a separate library and reopen the same answer. The saved mark and all 1,187 files for editing and playback matched. The original audition stopped at 2.488 seconds again. No outside requests or automatic playback were observed.
5. Rebuild the private project offline from the owner pack and shared archive. Heirloom verified 1,189 entries across five revisions with zero private notes. File hashes and the project index matched the original export.

| Check | Observed |
| --- | --- |
| Independent playback | K decoded all 5,531 frames, 1920 × 1080 at 30 fps. Chromium played 184.367 seconds offline at normal speed with sound. It reported 71 dropped display frames under load. |
| Picture | The photograph matched exactly 65 frames, [1875, 1940), at minimum luma correlation 0.9999867. Inspected the joins, all 40 shots and the additional hold. The other 24 long holds match J. The hold screen looked for 21 consecutive frame differences below 0.1 gray levels on a 384 × 216 sample. A looser detector also flagged slow steam. |
| Sound | Listened through K. Stereo AAC at 48 kHz measured −14.56 LUFS and −1.85 dBTP. The whole AAC payload equaled J. The mono comparison of [1872, 1946) with source [361, 435) measured correlation 0.9999961 over 118,400 samples per channel and zero samples of lag. No black interval of 0.25 seconds or digital quiet below −55 dB for 0.45 seconds. |
| Comparison | Two offline 15-second excerpts switch at the current time or play in sequence. At eight seconds I compared both pictures and the Spanish cue. Eight cues per side. Checked widths 320, 390, 860 and 1366 px. Three and zero dropped display frames in the paired playback. |

**Editorial choice.** I would show J. K's silhouette gives the geyser scale, but putting a person on screen as the exclamation begins makes it easy to assume that person spoke. The unbroken view of the eruption carries the reaction more honestly. Wind and a visible time jump are still there in J. The comparison points to a practical question for a family screening. Ask who they thought was speaking before giving them the background.

## Reproduce

```sh
pnpm typecheck
pnpm exec vitest run tests/answer-sound.test.ts tests/kept-moment.test.ts tests/versions.test.ts tests/archive.test.ts --maxWorkers=1
env -u WHISPER_PATH -u WHISPER_MODEL pnpm exec playwright test tests/whole-answer.spec.ts tests/kept-moment.spec.ts tests/continue-tomorrow.spec.ts tests/quiet-return.spec.ts tests/music-bridge.spec.ts tests/proposal-review.spec.ts --workers=1
```

The [mobile export check](../../tests/whole-answer.spec.ts) uses a synthetic voice with Spanish test lines. It measures boundaries. Natural Spanish pronunciation requires a listening trial.

For the owner demonstration, open `Quien-mira.html` or extract `Quien-mira-Edicion.zip` (SHA-256 `89797c410ece497961c0dff07a0507a2c0f6d165369ffb27fc79642c5c9450ee`) and open `Yellowstone/Ver.html`. The pack includes the five MP4s, records, Spanish caption files for I through K, audition evidence and checksums. To edit, run `python3 Preparar.py K /path/to/Distintos-anos-Proyecto.zip /path/to/new-folder` in the extracted folder and follow `RECUPERAR.txt`. The version 4 draft belongs to J. Restore the full project for revision 5. The K MP4 has SHA-256 `b20d669248e441604545ded11e3322fd8555738158b2f0aa5f842b5b9a544729`.

**AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING.** Existing detections can miss words. This trial used local media on one development host. Listener preference, physical television and independent Mac recovery remain unverified.
