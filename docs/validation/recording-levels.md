# Compare the original recording before accepting an edit

In **Propuesta pendiente**, **Nivel del original por toma** lists each changed passage with its proposed shot number, source description and timecode. **Escuchar guardada** and **Escuchar propuesta** play the shared passage from its first source frame and stop on its last frame. Each button shows the local recording setting. The saved button also shows the saved shot number when the recording moved. **Momento para comparar** offers the same changes for paused inspection.

The numbers measure the per-shot microphone control in dB. A film-wide recording level, piano return or bridge has its own entry under **Acabado que cambia**. The preview uses each version’s mix. A measured change in the combined score and microphone can differ from the change in the microphone control.

## How a passage is paired

The comparison intersects the source intervals of cuts with the same clip ID, which identifies the selected stream. Both cuts must keep the recording, and their local levels must differ. Source frame boundaries distinguish repeated uses of one recording and survive inserted photos, reorders, trims, splits and changes of act. A shared source frame maps to a separate movie frame on each side. While inside that interval, the version buttons preserve the source frame.

The project reader used by the CLI and MCP returns the same intervals in `proposal.recordingLevelChanges`. Each has a clip ID and an inclusive source start and exclusive source end. Its saved and proposed positions give a one-based shot, a zero-based movie frame and the reduction as a nonnegative number of dB. The field requires no access to source descriptions or transcripts. Audio switches have their own review cues. When overlapping duplicate cuts make a frame’s occurrence ambiguous, the comparison omits that portion.

## Offline reproduction

- A synthetic 39-shot edit lowers shot 16 from 0 to −9 dB and shot 29 from 0 to −6 dB. Its music return and photo bridge keep their own stops. A separate insertion and reorder moves the second recording to proposed shot 2 and the first to proposed shot 18. An unchanged −6 dB cut produces no level cue.
- The 390-pixel Chromium fixture uses a generated test pattern and tone. In a staged historical edit, saved movie frame 70 and proposed frame 105 both seek to source frame 70. Keyboard playback advances unmuted. The browser’s recording volume is 1 before and approximately 0.355 after. The proposed audition stops at movie frame 184. Switching from proposed frame 112 to the saved version lands on frame 77. Another button plays a restore from −9 to 0 dB.
- The fixture checks approval while listening on both sides, the absence of horizontal page overflow and the exact stored project after listening. These checks establish browser behavior with the test tone. Assessing a particular recording’s intelligibility requires listening to that source.

`pnpm typecheck` passed. The focused Vitest run passed 197 tests across proposal review, project tools, Director intent and general editing. All three proposal-review Chromium scenarios passed at widths of 320, 375 and 390 pixels.

Run `pnpm exec vitest run tests/proposal-review.test.ts tests/agent-tools.test.ts tests/agent-intent.test.ts tests/unit.test.ts --maxWorkers=1` and `pnpm exec playwright test tests/proposal-review.spec.ts --workers=1`.
