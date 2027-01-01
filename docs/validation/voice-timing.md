# Cue photos to a family recording

In **Una historia en voz propia**, the review starts with equal time for each photo. To follow a pause or a change of subject, choose **Elegir cuándo cambia cada foto**, start the recording, and press **Marcar entrada de la foto** when the next picture belongs on screen. A paused or scrubbed position works too. Each tap uses the player's playback position and rounds to the nearest video frame at 30 fps.

The reviewer sees the time for each photo and the available window for the next change. Each photo needs at least two seconds. The family can undo the latest mark and hear the preceding second, listen through the completed plan, or restore equal timing. Returning to file selection clears the marks. Changing the plan clears the permission checkbox. After creation, moving an assembled shot moves its part of the narration.

## Local media and timing

The review plays local object URLs. Pressing **Crear película local** submits the media to the local import route. It checks the decoded length before publishing anything. The optional multipart field `cuts` contains a JSON array of internal frame numbers, one per change. Each must be a whole number in order, leave 60 frames for each photo and fit inside the decoded recording. Invalid or incomplete marks return an error. The MOV and initial edit both use the same half-open ranges and a single continuous recording.

Studio includes `reviewFrames` for both modes. The local decoder checks the plan a person actually reviewed. If a different duration moves an automatic change or leaves too little time after a reviewed mark, it returns HTTP 409 with the measured frame count. No project is created. Studio keeps any safe prefix, rewinds the review and requires fresh permission. An invalid plan still fails as a validation error. Older clients that omit both fields keep the equal split. A measured length belongs to the recording and stays in effect when adding, moving or removing photos.

When only one frame can satisfy the next change, the button names and applies that exact time. This matters for a six-second note with three photos. Review seeks bring the picture into view and move keyboard focus to the audio controls.

Compact and full archives retain manual timings in `voiceNote.cuts`. Both include the editable cut list and the approved film. Choosing originals also includes the standalone recording. Restoring a project checks the marks against the prepared source's frame count.

## Reproduce

```sh
pnpm exec vitest run tests/voice-timing.test.ts tests/voice-note.test.ts --maxWorkers=1
pnpm exec playwright test tests/voice-timing.spec.ts --workers=1
pnpm exec tsc --noEmit
```

The media contract uses a 9.041-second PCM sweep with deliberately unequal changes at frames 70 and 201. It checks the expected color of every frame in the exported 272-frame film, byte identity for the original and prepared audio, and correlation above 0.97 for interior 20 ms blocks through the transitions. It restores both archive types with the imports disconnected, then trims and renders a second revision from the full restore with the first workspace also offline.

The phone-sized Chromium scenario captures a change during playback, checks the allowed window, corrects marks with the keyboard, resets and reorders the photos, seeks to either side of a change, and verifies the approved marks in the resulting project. Four more scenarios cover changed browser duration, adding another photo after correction, preserving valid earlier changes in a manual plan and using the keyboard at an exact endpoint. These fixtures exercise timing and continuity. Assessing the choice of a pause in a particular family's delivery requires listening to that recording.

## Two recordings on a small screen

At 320 × 568, Chromium reported 8.169473 seconds for a variable-bit-rate MP3. Decoding yielded 7.920 seconds or 238 video frames. The old review accepted four pictures after a duration correction and could crash. At three pictures it also offered a last change at 6.20 seconds, too late for the recording. Both cases failed first. The corrected flow declined a fourth picture, required another look at the manual plan and accepted changes at frames 96 and 167. The finished film played to the end offline in 7.933 seconds, with measured −14.07 LUFS and −2.09 dBTP.

At 375 px we chose four changes for [a Spanish narration over five archival photographs](helsinki.md). A late tap, undo, replay and approval produced the 851-frame film. Compare the shared images in the first and third versions and listen to how much time each gives the final reveal.
