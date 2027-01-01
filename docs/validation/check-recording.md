# Check one camera recording

Montaje and the local Director can flag one camera recording for a listen. The card names the film, shot and movie time. Its player uses the current verified stereo export. It waits for the requested movie position before playing and requests a stop after the following join. Browser timers and media fragments can overshoot when the main thread stalls. The player uses only material already in the owner’s completed film. It cannot isolate a sample-accurate excerpt or reveal omitted source material. The editor can open the existing per-take level control, select the same shot in the Director, or dismiss the card for this review. The headless project tool and the local browser agent receive the shot number and four movie-frame coordinates. The cue remains local when a provider is connected.

## Selection

The local source envelope represents three frames per hexadecimal digit at 30 fps. Each step is approximately 3.6 dB, starting at −54 dBFS. The check validates the whole envelope length and alphabet, then uses complete bins inside the audible cut. Ingest already aligns the envelope to video. The stored audio offset needs no second correction.

The reference is the highest 75th percentile among eligible recording-only pauses and kept moments. Each reference needs eight bins centered inside detected speech or timed transcript lines, with a percentile above the envelope floor. Levels include the current microphone bus and per-take gain. A recording qualifies when nine of twelve consecutive bins reach both −25.2 dBFS and 10.8 dB above the reference. At least 60% of the whole cut must reach the absolute threshold. The strongest qualifying window wins, with film order breaking ties.

The candidate must have a scanned microphone, an audible original and two eligible neighbors. Existing per-take reductions, protected intervals, recognized speech, reactions, private exchanges and reservations exclude a candidate. A complete detector-only voice interval may still qualify. The audition includes up to one second from each immediate neighbor. The check applies the dialogue guard in source coordinates to exactly that context. An unsafe join, absent reference, stale export or pending proposal can leave the review empty. Ordinary manual controls stay available. The edit format omits a per-take level of 0 dB, so a saved return to 0 can qualify again on a later review.

## Field checks

These checks used eight saved National Park Service test edits. Field G and H use the same crowd recording at different shot numbers. Film times are seconds at 30 fps, rounded here to two decimals.

| Saved edit | Suggested shot | Cut | Audition |
| --- | --- | --- | --- |
| Field G | 14 | 65.40–71.37 | 64.40–72.37 |
| Field H | 16 | 65.40–71.37 | 64.40–72.37 |
| Field I | None | The editor had already reduced the crowd and frog recordings. | |
| Expedition A and B | 15 | 55.27–60.50 | 54.27–61.50 |
| Expedition C, E and F | None | C had no strong candidate. E and F lacked a usable reference after the restore. | |

An isolated Chromium run at 390 px played the actual 180-second H export. Its play event occurred at 64.400000 s and its stop at 72.366666 s. Keyboard review focused the level control for shot 16. The saved project record was byte-for-byte identical after the audition and selection. After integration with the comparison controls, the same H excerpt ran from 64.40 s to 72.366666 s. A 9 dB draft reduction hid the cue. Undo brought it back. Chat selected shot 16 and dismissal removed the suggestion from both surfaces. The final run made zero external requests and received no HTTP errors.

The coarse mono envelope missed the chorus frogs in these edits. It omits the frequency weighting, stereo image, score and final mastering. This cue can direct someone to a recording worth hearing. It cannot establish whether voices are masked, how comfortable the final mix sounds, or which gain the family will prefer.

## Regression checks

- `pnpm exec vitest run tests/recording-check.test.ts --maxWorkers=1` covers evidence boundaries, ranking, shot coordinates, calibration, privacy, explicit choices and the numeric-only local tool result.
- `pnpm exec playwright test tests/recording-check.spec.ts --workers=1` covers a 390 px editor, a missing export and retry, keyboard playback through both joins, exact cut focus, draft undo, shared dismissal and the saved project record.
