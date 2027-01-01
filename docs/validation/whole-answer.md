# Keep a whole spoken answer

H119 · 1 January 2027

In Montaje, select a take containing a complete, audible exchange and choose **Proteger respuesta completa**. The two time codes on each button identify its original source interval at 30 fps. An exchange can cross a shot or act boundary. If a shot contains several separate exchanges, each has its own button. The choice takes effect in the local draft. **Guardar y exportar** saves it.

The default includes the detected words and every intervening pause. **Incluir el contexto audible antes y después** adds up to 30 existing source frames before the first word and 27 after the last. It stops at a different exchange, a cut away from the recording or an inactive microphone. The button shows the resulting interval before the owner chooses it. A protected answer can move within the film. The pin seeks to its first frame on the movie clock, paused.

The owner can replace or remove a centered photo, move a technical split, or trim outside the marked range. Cutting a frame inside it, moving one of its mix changes, or removing the entire recording shows a warning and disables export. **Deshacer** restores the draft and the selection. The existing **Proteger esta toma** still keeps its exact boundaries, sound and picture. Choosing a different protection explicitly replaces the single current choice.

## What is checked

Earlier checks could report a partly cut conversation. They had no selected range to check if a cut removed the whole answer. The existing exact-shot lock also rejected a change of photo with the entire soundtrack intact.

The extended editing decision binds the original source hash and the selected half-open range. The answer stores its detected interval and each change in source level or music mute at its original source frame. Every retained piece must play continuously with the microphone on. Reordering other shots, splitting a piece with the same mix, or changing a cutaway leaves that condition intact. Proposals, approval, restore and export validate the same decision. A redacted archive retains the timed decision without transcript words. Old exact-shot marks keep their original meaning.

A picture change uses the editor's existing centered photo over a recording. Each supported cutaway needs at least two seconds of recorded picture and a suitable album photo. This release supports the source and music settings of individual takes. Film-wide finishing levels remain editable. Timed evidence locates a candidate exchange. A listener decides whether it contains the intended answer. The offered choices use already audible material and omit reserved passages.

## Checks

- A synthetic Spanish question occupies source frames [50, 70) and its reply occupies [88, 145). Two takes meet at frame 98 with different original recording levels and music settings. A new photo, a shorter edit and new technical splits all retain the mark. Moving the mix transition a single frame, losing one source frame, muting part, changing source hash or dropping the entire exchange fails the check. Optional context extends this example to [20, 172).
- A local-agent proposal changed a photo and shortened the second take. Its read-only project result reported the actual movie frames of the protected answer with no words or source digest. A simulated stale pending proposal silenced the first piece. Approval rejected it and retained the published version. A word-free archive round trip retained the mark and rejected a changed endpoint.
- On a 375-pixel Chromium viewport, a local FFmpeg test synthesized two spoken lines and imported a red recording, two colored photos and a steady calibration tone. Deterministic Spanish timings identified the question at [60, 124) and the reply at [139, 183). The owner protected both turns across acts, used the pin to seek to the exact first frame with playback paused, changed the selected photo, shortened the second take by five frames, saw a conflict on the next five-frame trim, undid it, reloaded the draft and exported.
- The export contained 240 decoded H.264 frames at 1920 × 1080 and 30 fps. Audio measured −14.5 LUFS and −2.1 dBTP. The original [60, 183) exchange starts at movie frame 50. All 49,200 mono samples at 12 kHz were compared at that position. Correlation with the stored recording was 0.9862 at zero lag. A decoded frame from the middle of the first take matched the replacement photo within ten levels per RGB channel. The previous exported file retained its bytes. The test uses synthetic voices and a phone-sized browser. Family listening and physical-device testing remain open.

Run the editor and command regressions with `pnpm exec vitest run tests/kept-moment.test.ts tests/versions.test.ts tests/draft-file.test.ts --maxWorkers=1`. Run the archive check with `pnpm exec vitest run tests/archive.test.ts -t 'a protected answer survives' --maxWorkers=1` and the two mobile editing journeys with `pnpm exec playwright test tests/whole-answer.spec.ts tests/kept-moment.spec.ts --workers=1`. The speech fixture uses FFmpeg with the flite filter and an isolated test library.
