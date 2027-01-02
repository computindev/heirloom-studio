# What should we see when the recording ends?

## Choose the photograph · H135

When I watch a film, I want to try another expression in the last shot and hear exactly the same recording. I need to be able to close the comparison without changing my cut.

In **Montaje**, select an unprotected, standalone still and open **Comparar fotos**. The current and proposed images must be legible without leaving the playhead. Wait for the full image before confirming. Close with Escape and the same cut retains focus. Choose **Usar en esta toma** to change the draft. Undo, redo and reload before deciding whether to save. A held image split across acts, an insert over a voice, an overlapping protected moment or an already used source must not become an independent alternative.

```sh
pnpm exec vitest run tests/draft-photo.test.ts
pnpm exec playwright test tests/choose-ending.spec.ts tests/first-film.spec.ts --workers=1
```

The independent check found that the large photo could still be loading when a keyboard user pressed Enter. Approval waits for the selected image. The test now waits on the real readiness signal. It also checks dismissal, screen reader descriptions and a catalog entry changed in another window. The original [first choice](favorite-expression.md) remains available before export.

## The field test

The source is a ten-second film from National Park Service material. The opening is photograph 96.10 by Janine Waller. The herd recording v48 and the closing expressions taken from frames 216 and 352 of v116 are by Neal Herbert. The later two images come from one video. No claim of a continuous encounter or a relationship between animals is implied. Keep the four edit sources, the original v116 and individual credit and rights records.

1. Start with **Tal como llegó**. Protect the middle recording and include its original sound without music. Watch edition 2. The three spans are 100, 81 and 119 frames. The middle 81 use source frames 273 through 353 inclusive.
2. At frame 198 try photo 4 instead of 3. Cancel at 320 px. Apply on the wider layout, undo, redo and reopen the draft. The comparison fit both 284 px and 852 px of available viewing width. Save edition 3 and watch again.
3. The picture changes at frame 181. Compare all 300 frames as 192 × 108 grayscale samples. Before the cut the maximum frame mean absolute difference is 0.098 on a 0–255 scale. After it, the minimum exceeds 13. The closing frame correlations against the intended source pictures are 0.99982 and 0.99974.
4. Both 1080p Bloodshot exports have the same AAC digest when copied to ADTS, `eb3577f80b456aa00fd3789c12e16c8351c950b04dd4e29ea17bea21e845acd2`. The decoded channels matched including encoder padding. The live interval is 129,600 samples per channel with a correlation of 0.993 against the field recording at zero lag.
5. Verify a three-version archive with originals and restore it into a different library. The backup verified 31 files. The browser reached the end of both films unmuted with no external requests. It reported 11 and 5 dropped frames during concurrent work. All 300 frames were present in each file.

The picture change is easy to see. The return of the music attracts more attention than the change of expression. Listen across 6.03 s before deciding that the last photograph is the problem. Human preference and playback on physical phones remain unverified.

## Ask the director for the same change · H136

After seeing the ending I want to say “Termina con la foto 3” without moving the playhead, naming a video frame or finding a replacement tool. The album number identifies the photo. The shot number identifies its destination. Check the existing and proposed images together before accepting.

```sh
pnpm exec vitest run tests/draft-photo.test.ts tests/agent-byok.test.ts tests/agent-tools.test.ts
pnpm exec playwright test tests/direct-photo.spec.ts tests/choose-ending.spec.ts --workers=1
```

A suggestion must preserve the source times, microphone, picture position and all other shots. Cover an already used image, an absent number, a protected shot, an insert, a repeated request and a return to the original. An independent test found that a return to the original could still look like a real change. Now the director also checks the net change against the active film. A locked photo cannot be replaced by a second instruction. A stale proposal cannot modify the film.

The local director read edition 3 from the restored archive. The CLI read-only request included the current revision, catalog hash and the sentence above. It returned a candidate for review. A separate proposal-only command staged it. The owner opened the proposed review at 320 and 1240 px, compared the actual images, accepted at 390 px and watched to the end. No horizontal overflow, external request or browser error was recorded. The browser reported two dropped frames. Reopening the old link no longer offered approval.

This trial diverges at edition 3. Its fourth export is distinct from the fourth export in the five-edition listening project. FFmpeg restored the expression from edition 2. The AAC matched edition 2 byte for byte. The mean picture difference against that Bloodshot master was 0.205 on a scale of 255 at 192 × 108, with a maximum frame mean of 0.395. Both routes carry the same timing and sound. The evidence includes an actual local CLI-to-browser flow and a controlled MCP contract. No external model or paid account was used.

## Listen beyond the last cut · H137

While choosing between two expressions I kept hearing the change in sound at 6.03 seconds. What if the photograph kept the sound of the field? This is a choice for the owner. A voice detector can miss someone speaking.

Use the photographs and recording from the field test. Keep the original sound on the penultimate shot, turn off music there, and finish on a silent still lasting 15–180 frames. Require continuous unused source time, checked editing media, a completed voice scan and no detected words, laughter or marked events. Preserve all pictures, protected ranges and the total length. A protected full answer cannot be extended this way.

```sh
pnpm exec vitest run tests/closing-sound.test.ts
pnpm exec playwright test tests/closing-sound.spec.ts --workers=1
```

In **Sonido de la última foto**, audition the current ending and the alternative, close the panel and try again. Only the second preview enables **Usar en el borrador**. The server checks the source, picture, time span, mix and audition receipt before using it. A background download does not establish that a human listened. Changing those inputs requires a new decision. Try an edited receipt, an unreviewed proposal, a saved draft from another session, a missing WAV, reindexing and removal. The agent cannot authorize this on the family's behalf.

### What changed in the film

Versions 4 and 5 of the five-edition archive share a 300-frame 1080p H.264 stream. In version 4 the piano returns under the last photograph. Version 5 keeps recording v48 from source frames [354,473) on the photograph at movie frames [181,300). The last 190,400 stereo sample frames are additional sound at 48 kHz. They have zero measured lag and 0.99931 correlation with the source. Correlation over that interval in version 4 was 0.01083. Version 5 measured −14.22 LUFS and −2.04 dBTP. The protected recording at [100,181) retained its timing.

At 360 px, both trials started with audio and played the final 164 frames. I heard the field continue under the still. The piano had made the cut feel like the end of the visit. Keeping the field let the expression last longer for me. That remains a listening judgment. The two trials reported zero and four dropped frames. I undid the change, restored it, reloaded at 1320 px and exported. The result played unmuted with two dropped frames. Both offline films also played at 320 and 1280 px without contacting Studio.

### Restore and take the decision back

Open the five-edition archive in a second library. At 320 px remove the continuation, reload, undo and redo. A sixth export restored the decoded audio of version 4 exactly. The container and picture bytes differed. The reopened trial reported nine and seventeen dropped frames on the two runs. History initially labeled the recording as a silent still and returned 404 during its preview. The fix binds playback to the current history proposal. Both 3.97-second history requests then returned 200 and played unmuted. Keep the original archive unchanged and verify all 31 checksums.

**Evidence** · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING. These observations cover a Linux browser, the exported files and an independent recovered library. Physical living-room equipment remains untested.
