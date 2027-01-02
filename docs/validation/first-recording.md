# From a missed call to a second edit

H131 · 2 January 2027 · IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING

A parent finds the right words in Clips after the first automatic selection kept only the picture. Asking them to discover and set every microphone switch would lose the value of that discovery. The owner can now listen to one continuous passage and decide whether to put it into the draft.

## Try it in Studio

1. Start from the [voice the first version missed](first-voice.md). Open the cue in Clips. Listen to the detected part and, where available, the earlier part of the same recording.
2. Choose **Probar el sonido en Montaje**. Check the original time range, which shots it covers and whether the film needs a little more time. Press **Escuchar la prueba** and start playback. The trial uses the indexed stereo recording with the matching images. There is no score over this passage.
3. **Usar en el borrador** becomes available after audible playback starts. Audibility here means unmuted media at nonzero player volume. A browser cannot tell whether a person heard it. Check the monitor, undo, redo, reload and choose **Recuperar borrador**. The first version remains playable. Only **Guardar y exportar** creates another edition.

## When to decline

Use a completed first local manual edit with voice detection, a verified edition and one unambiguous continuous run already pictured. The interval can cross technical act boundaries. It may grow at its outer edges by up to eight seconds total to finish an overlapping exchange. The trial is limited to 60 seconds and the edit must still fit the project. There is no automatic search for a different occurrence. A word at the edge of a transcription gap is insufficient evidence for a safe ending.

Disable this shortcut for conflicting proposals, private or reserved audio, unsupported gaps, missing evidence, existing protection or other independent decisions such as a partial music pause or a cutaway. A new request checks the edition, catalog and recording identifiers. The local POST verifies the actual picture and original sound before and after preparation and checks again before applying. A later choice cancels the earlier trial. Starting a competing player, leaving the page or hiding it must stop the audition.

## What changed in the recording

The public-domain NASA Apollo 13 call on 14 April 1970 uses a fixed listening card with the archive date. This exercise verifies original sound and timing. It does not measure the framing of live people. I used a proxy and an independently mastered Bloodshot 0.1.1 export. The source record and rights are in the Houston rehearsal manifest.

| Edit | Time at 30 fps | Integrated and true peak | SHA-256 |
| --- | ---: | --- | --- |
| Local piano | 420 frames · 14 s | −13.86 LUFS · −2.14 dBTP | `a5dd109b442af57e3be3bf41c53a7b2706915e4dd85da7e554ed001c4b813824` |
| Three shots with the radio | 540 frames · 18 s | −14.53 LUFS · −2.06 dBTP | `eb74c4a25f343e51d8870d2b6a63638b663e0d694ec07307fbef55210611a399` |

- In Chromium at 320 and 1280 px, the preview was ready in 882 and 839 ms. The trials were byte-identical and played with sound. The browser reported three and one dropped frames. Compared separately to each original channel at 48 kHz, correlations were 0.99963 and 0.99959 with no measured lag.
- The two 1920 × 1080 films have identical first 420 pictures when reduced to 160 × 90 grayscale. To compare the second film with the source, trim the decoded 864,256 samples per channel to the intended 864,000. The left and right correlations were 0.99631 and 0.99651 at zero delay. The passage at [134, 209) and the block straddling the earlier ending at [370, 470) each correlated above 0.999 on the left. The old cut would have stopped before the second acknowledgement finished.
- The owner can choose a shorter editorial finish in a different version. The [other Houston edit](carry-words.md) stops after the description of the electrical problem. I prefer retaining the reply here, even with the radio noise and the abrupt end of the source. There is no added closing line.
- The rehearsal retained all 31 source checks. The portable project restored both editions to a separate library. It includes the original and explicitly selected automatic transcripts, which contain mistakes.

```sh
pnpm exec vitest run tests/first-recording.test.ts tests/music-passage.test.ts
pnpm exec playwright test tests/first-recording.spec.ts tests/missing-voices.spec.ts tests/music-passage.spec.ts --workers=1
```

