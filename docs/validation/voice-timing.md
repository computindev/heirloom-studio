# Cue photos to a family recording

In **Una historia en voz propia**, the review starts with equal time for each photo. To follow a pause or a change of subject, choose **Elegir cuándo cambia cada foto**, start the recording, and press **Marcar entrada de la foto** when the next picture belongs on screen. A paused or scrubbed position works too. Each tap uses the player's playback position and rounds to the nearest video frame at 30 fps.

The reviewer sees the time for each photo and the available window for the next change. Each photo needs at least two seconds. The family can undo the latest mark and hear the preceding second, listen through the completed plan, or restore equal timing. Returning to file selection clears the marks. Changing the plan clears the permission checkbox. After creation, moving an assembled shot moves its part of the narration.

## Local media and timing

The review plays local object URLs. Pressing **Crear película local** submits the media to the local import route. It checks the decoded length before publishing anything. The optional multipart field `cuts` contains a JSON array of internal frame numbers, one per change. Each must be a whole number in order, leave 60 frames for each photo and fit inside the decoded recording. Invalid or incomplete marks return an error. The MOV and initial edit both use the same half-open ranges and a single continuous recording.

With the equal split, the Studio submits `reviewFrames` instead. If the browser's duration would place a photo differently from the local decoder, Studio returns the measured frame count, rewinds the review and asks for permission on the corrected plan. Imports from older clients without either field retain the equal split.

Compact and full archives retain manual timings in `voiceNote.cuts`. Both include the editable cut list and the approved film. Choosing originals also includes the standalone recording. Restoring a project checks the marks against the prepared source's frame count.

## Reproduce

```sh
pnpm exec vitest run tests/voice-timing.test.ts tests/voice-note.test.ts --maxWorkers=1
pnpm exec playwright test tests/voice-timing.spec.ts --workers=1
pnpm exec tsc --noEmit
```

The media contract uses a 9.041-second PCM sweep with deliberately unequal changes at frames 70 and 201. It checks the expected color of every frame in the exported 272-frame film, byte identity for the original and prepared audio, and correlation above 0.97 for interior 20 ms blocks through the transitions. It restores both archive types with the imports disconnected, then trims and renders a second revision from the full restore with the first workspace also offline.

The phone-sized Chromium scenario captures a change during playback, checks the allowed window, corrects marks with the keyboard, resets and reorders the photos, seeks to either side of a change, and verifies the approved marks in the resulting project. A second scenario adds a controlled duration discrepancy to the browser measurement and reviews the corrected equal split. These fixtures exercise timing and continuity. Assessing the choice of a pause in a particular family's delivery requires listening to that recording.
