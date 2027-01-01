# Review a long proposal before exporting

Open **Montaje** with a pending proposal. Compare the saved and proposed columns, choose a **Momento para comparar** and select **Ir al momento**. The player opens on the version that contains the example. **Detalle de las tomas por acto** follows that version and shows the source name, entry frame, exclusive exit frame, duration and mix for each cut. Select a shot’s timecode to inspect it. Returning to the proposal restores the existing approval action.

## Yellowstone replay

The saved second version and the staged third version of the 230-file Yellowstone album both lasted three minutes. The proposal used 27 files absent from the saved edit and left out 31 of its files. The comparison counted each distinct file once, including photographs laid over recordings.

| Measure                          |   Saved | Proposed |
| -------------------------------- | ------: | -------: |
| Shots                            |      39 |       38 |
| Standalone photo / video shots   | 23 / 16 |   30 / 8 |
| Shots with original audio        |      16 |        7 |
| Time with original audio enabled |  88.1 s |   58.1 s |
| Continuous music pauses          |       1 |        2 |
| Time with music paused           |   2.4 s |   19.7 s |
| Photo overlays                   |       3 |        0 |

These audio totals measure edit settings. Audition the source to hear the contents. The proposed opening title, closing credit and quiet ending appeared alongside the totals.

In an isolated library, Chromium decoded all seven review targets. The saved recording first omitted from the proposal started at frame 433. The first difference in music pauses occurred at saved frame 120, fifteen frames before the proposed pause began. A saved overlay was visible at frame 138. The proposed original with music, title, credit and closing ramp opened at frames 2527, 0, 5270 and 5100 respectively. Playback advanced on the omitted recording and the saved pause. The saved-side buttons disabled approval throughout inspection. The stored project matched its initial state after the replay.

The subsequent finish-only proposal changed the music return. Its default cue opened at frame 469, one second before the score returned at 499. Shared pauses and unchanged original sound were labelled as examples below the change.

## Regression checks

The initial browser contract failed against the old paragraph view. The unit contracts cover repeated recordings, reordered or split source intervals, removed audio, overlays, adjacent pauses across acts, per-shot gain, default ducking, titles and finish-only changes. The phone fixture exercises a 39-shot, single-source edit, switches sides, checks exact seek frames and opens per-act details with the keyboard.

Run `pnpm exec vitest run tests/proposal-review.test.ts tests/agent-intent.test.ts tests/unit.test.ts` and `pnpm exec playwright test tests/proposal-review.spec.ts`. Both browser fixtures compile their saved and proposed cuts with Studio’s production bounds checks. A 320-pixel keyboard replay skipped a shared opening pause and cake photo, opened the added pause on proposed frame 180, showed the removed portrait on saved frame 292 with approval disabled, and opened the closing score at proposed frame 270 after its pause. The focused run passed 165 unit tests and both Chromium contracts. Visual checks at 1320, 375 and 320 pixels showed no horizontal page overflow.
