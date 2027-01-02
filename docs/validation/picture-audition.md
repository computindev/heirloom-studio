# Which picture belongs under this reply?

H130 · 2 January 2027 · IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING

A viewer has marked a voice everyone wants to keep. A photograph covers part of the answer. The editor needs to compare the two pictures without losing the sound, the moment in the reply or the existing cut.

## Try it on the owner’s computer

1. Follow [the private response](returned-marks.md) in a finished, current version with no other draft or outstanding proposal. Choose a **Conservar** mark where a photo covers the protected answer.
2. Select **Comparar imágenes**. Preparation opens a paused player on the marked frame. Select **Oír la respuesta**. Use **Con la foto** or **Solo cámara**, or the left and right arrows on those buttons. **Pausar en la marca** returns to the same frame.
3. Switch while listening or while paused. Check the sound and the clock. The edit is unchanged. Decide whether seeing the original view feels more truthful. Under **Solo cámara**, try **Probar sin la foto**, undo and redo. Only the owner can save the new version. Closing the comparison leaves the family feedback available on this edition.

## Boundaries

- The window contains the entire photo and protected answer in their first verified occurrence. It includes up to a second of context on each side inside the two boundary shots. At 30 fps the limit is 450 frames. Longer windows keep the ordinary draft action. The owner cannot request an arbitrary range of private footage.
- Studio sends only the project, run, revision, movie ID, digest and shot index on a local POST. The recipient's time and preference stay in the owner browser. The server reconstructs the interval and validates the current publication, its viewing copy and the original editing files. It checks again after preparing the comparison and releases scratch files.
- One bounded MP4 contains both views and a single stereo soundtrack from the approved movie. The browser shows one half at a time. The second view replaces only the overlay frames with the graded camera recording. Other frames come from the delivered movie. This is an inspection copy with a maximum of 12 MiB. Its audio has been re-encoded. The export below preserves the exact original AAC across the picture change.
- Cancel a delayed request or close the panel. Late responses must remain closed. A preparation failure keeps the marks available to retry. A damaged take blocks the draft action. A replaced edition clears obsolete marks. The server handles one comparison at a time, refuses concurrent work and never caches the resulting movie.

## A real editorial choice

I took the response recorded at 62.973165 s in [the fifth Yellowstone version](returned-marks.md). An earlier version first refused it. On the matched edition the pause landed at 1.575 s inside the comparison, on frame 1889 of the film. The photograph covers [1875, 1940). The resulting 131-frame passage covers [1842, 1973) and lasts 4.367 s.

| Browser width | Prepare | Moving switch, before → after | Reported drops to end |
| --- | --- | --- | --- |
| 320 px | 2.186 s | 1.200 → 1.213 s | 2 |
| 1280 px | 1.744 s | 1.221 → 1.241 s | 0 |

The voice flowed across the change. A silhouette can imply a speaker that the recording never identifies. For this passage I chose the camera. Undo and redo kept the answer intact and changed only shot 15. The sixth export matched the earlier camera edit. No real relative supplied feedback.

- Four preparations produced the same 835,036 bytes. SHA-256 was `58b7393f127a7ee207a53e37bb54d53cfc9042ce5ae932e76d2788d4861fa004`.
- I decoded all frames in both views and compared them with the corresponding exports after area reduction to 160 × 90 gray. Worst mean absolute differences on a 0–255 scale were 0.498 for the photo edition and 0.506 for the camera edition.
- Decoded at 48 kHz over the 209,600 planned samples per channel, both channels matched the published track at lag zero with correlation above 0.99989. The switch did not load another stream. The source and previous films retained their digests.
- Neither network observation showed an external request. This was a local Chromium session. Real-device playback and how a family interprets the two pictures remain open.

## Repeat

```sh
pnpm exec vitest run tests/picture-audition.test.ts tests/screening-copy.test.ts
pnpm exec playwright test tests/whole-answer.spec.ts --workers=1
```

The FFmpeg 6.1 and 7 fixtures include portrait and landscape, distinct stereo, and a short tail. An earlier overlay could lose the last camera frame at the end of a take. Building the prefix, camera span and suffix on integer frame boundaries fixed that case. Browser coverage includes a delayed cancellation, the current edition changing and recovering from errors while keeping keyboard focus.
