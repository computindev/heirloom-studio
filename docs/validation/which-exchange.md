# Which conversation should become the film?

1 January 2027 · H87 · JTBD-01, JTBD-02 and JTBD-03

A family remembers a conversation in a long video. Previously, asking Studio to discover stories returned only arrival order when local listening found two separated exchanges. The family can now hear alternatives before choosing which reply and pause to keep.

## Contract

- Given one recording longer than the proposed film, **Cuidar las voces** and **Quiero elegir la historia**, offer up to three source times alongside arrival order. A single unambiguous exchange keeps its former title, edit and audition.
- Each proposed film stays within the original, lasts exactly as long as requested, and contains exactly one whole detected exchange. Keep the microphone throughout and the music off over the exchange. When more than three disjoint windows qualify, show the first, middle and last in source order.
- Switch between bounded original excerpts and replay them before **Crear esta película**. Selecting a minute must play that source interval. Approval must export the corresponding edit. Labels use the timings without quoting speech or assigning identities.
- Withhold voice suggestions for invalid timing, reserved ranges, omission marks or a detected delicate passage anywhere in the recording. When both timing tracks are available, a transcript interval unsupported by detected voice blocks the new comparison. A contradictory interpretation within one exchange excludes that candidate. The arrival-order option keeps its microphone closed when the comparison requires an explicit choice. Turning listening off retains arrival order.

## What changed

[Discovery](../../src/server/editorial/discovery.ts) checks each centered film window against all neighboring exchanges, including cues too short to offer. It retains the prior duration and context limits and runs the existing original-audio gate on the whole window. Only mutually disjoint film windows make the list. Each keeps its edit-derived story ID.

[Story options](../../src/schemas/commands.ts) can carry an excerpt range and the source snapshot for a comparison. The [Spanish picker](../../src/story-picker.tsx) opens its [bounded source player](../../src/clip-explorer.tsx) only when the owner selects a minute. The player receives an MP4 trimmed on the server and releases the old excerpt when switching. The existing approval command validates the chosen ID and edit against the current catalog. Older story options still open in the montage player.

## Local trials

Three new discovery cases failed on the starting implementation because it returned no voice alternatives. The tests now exercise two and three choices, five eligible exchanges sampled across a twenty-minute timeline, short neighboring detections, contradictory readings and privacy gates. The single-cue test still requires the same three cuts and mix at 17:43. A fourth case checks that the default card cannot open a conflicting exchange at the beginning.

The media trials used FFmpeg 7.1.5, local Silero detection, two fictional voices synthesized with FFmpeg flite, color fields and the project's original Walzer score. No transcription or external provider was enabled. Both trials chose the third exchange and kept the original bytes.

| Chromium trial | Choices in the original | Chosen film, source frames at 30 fps | Chosen excerpt, source frames | Source/export audio correlation |
| --- | --- | --- | --- | --- |
| 40 s | 0:05, 0:18, 0:31 | [864, 1104) | [925, 1062) | 0.9940 |
| 10 min | 0:25, 5:01, 9:17 | [16645, 16885) | [16706, 16842) | 0.9941 |

At 390 px Chromium played the first bounded excerpt, paused it when switching to the third, stopped at the end and replayed the third excerpt. No edit or export existed before approval. The exported edit matched the third option. Independent decoding recovered the gold picture assigned to the last exchange. The table compares the spoken audio in the finished MP4 with the same region of the original at 12 kHz mono. Both correlations peaked at zero lag.

The ten-minute control changes the fixture's duration to 600 s and places the three exchanges at 25, 301 and 557 s. The detector recorded the second exchange as two neighboring spans and the picker offered it once. The eight-second export had 240 H.264 frames at 1920 × 1080, with sound measuring −14.45 LUFS and −2.99 dBTP. Reopening **Vista previa** played to the end with sound enabled and zero dropped frames in this run. Source SHA-256 was `f697ad3f99385dacde4ea3e918ce9c7bc8989786e15fcc70894166b19608e390`. Export SHA-256 was `624406096cd5831d8c157af2e001957af9e3764e25fbb8acd2528e50183a9384`.

## Reproduce

```sh
pnpm typecheck
pnpm test --maxWorkers=1
env -u WHISPER_PATH -u WHISPER_MODEL pnpm exec playwright test tests/hidden-voice.spec.ts tests/which-exchange.spec.ts --workers=1
```

The [discovery tests](../../tests/discovery.test.ts) cover selection and rejection. The [browser trial](../../tests/which-exchange.spec.ts) creates its forty-second source, checks switching and replay, exports the approved story and compares decoded picture and sound. Local runs used temporary library roots, one browser worker and unshared ports. The full unit run passed 574 tests, and both first-film browser cases passed in 50 seconds.

The detector can miss speech or join turns incorrectly. Timing cannot establish a conversation's meaning, privacy or importance. Synthetic speech and color fields validate the decision path and timing. Emotional quality, noisy overlapping conversations and family preferences remain unmeasured.

## Independent checks

A listening review found that showing 556.87 seconds made the chosen 9:17 passage hard to recognize. The source range now reads **9:16,87 – 9:21,40**. Both endpoints share the clock when one crosses the first minute. Tests cover the boundary, centiseconds, an hour and established short-clip labels.

Two short replies lost their original sound when the extra audition card had too little room. One was only 34 frames long. The other started five frames into the recording. The initial edit now keeps the previous mix when the voice is safe and whole. In a separate case, two unrelated lines 25 seconds apart accidentally formed a privacy request. Interpret the words within one timed exchange and still withhold all voice suggestions if any exchange asks for privacy. Reject inconsistent evidence and keep reserved audio closed. These three regression cases failed on the first implementation. The corrected tests include a request spanning two lines within the same exchange and an explicit privacy annotation.

The short browser case now decodes the actual media received before approval and compares its waveform to the third source passage. It checks that replay advances with sound and verifies the corresponding exported samples independently. All 24 discovery cases and both recording journeys passed with the corrected selection.

## A Spanish question at 9:17

A separate ten-minute recording used original fictional dialogue with the two local Piper es_ES-sharvard-medium voices and 250 ms between turns. The first two questions led to a notebook and a lemon tree. The last was “¿Y la barquita de papel?” with the reply “Todavía la guardo en el cajón azul.” The voice model credits the Spanish Harvard Corpus, University of Edinburgh, CC BY 3.0, [data record](https://datashare.ed.ac.uk/handle/10283/574). No voice was attributed to a real person.

The list offered passages at 0:24, 5:00 and 9:16. The browser exercise switched from the first to the last, paused the previous player and repeated the selected passage with sound. The source passage `[16699,16849)` starts at 9:16.63 and lasts five seconds. The final film starts 54 frames earlier and ends at source frame 16885 exclusive. All three cuts remain continuous with music muted. Each yellow frame came from the third section. The 390 px chooser made no external request.

| Artifact | SHA-256 | Measured result |
| --- | --- | --- |
| barquita.mp4 | `756e1f2199e172063e9af887bdd1074308df39c5f92f3e468c944c8621a1ea36` | Unchanged ten-minute file |
| audicion.mp4 | `6e73bd4a21d3975ccd2aa2458ea6810d328c8dcfa68d0ea35af16059dc9b48c4` | 0.99978 source correlation |
| elegida.mp4 | `e8abbc77d8dde6104d094dbd89987e7e331f7ad1acf0cef0a9c737517656acdc` | 0.99785 source correlation, −14.73 LUFS, −2.10 dBTP |

The owner kit *La barquita* includes the chosen interval, the three clips, source credits, screenshot and a checker. The checker decodes 12 kHz mono from the same source clock without searching for a better offset. The complete export played outside Studio in a disconnected Chrome browser, 1920 × 1080, 240 frames at 30 fps. The player reported four drops during capture. A full listen to the audition and export confirmed the question, pause, complete answer and silence before the end. The longer lead-in on export is audible. With the color fields held throughout each section, this is a test of timing and sound. Visual and emotional quality remain unmeasured.
