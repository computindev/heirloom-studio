# Compare the original recording before accepting an edit

In **Propuesta pendiente**, **Nivel del original por toma** lists each changed passage with its proposed shot number, source description and timecode. **Escuchar guardada** and **Escuchar propuesta** start the shared passage from its first source frame. The preview returns to the final shared frame when it finishes. Each button shows the local recording setting. The saved button also shows the saved shot number when the recording moved. **Momento para comparar** offers the same changes for paused inspection.

The numbers measure the per-shot microphone control in dB. A film-wide recording level, piano return or bridge has its own entry under **Acabado que cambia**. The preview uses each version’s mix. A measured change in the combined score and microphone can differ from the change in the microphone control.

## How a passage is paired

The comparison intersects the source intervals of cuts with the same clip ID, which identifies the selected stream. Both cuts must keep the recording, and their local levels must differ. Source frame boundaries distinguish repeated uses of one recording and survive inserted photos, reorders, trims, splits and changes of act. A shared source frame maps to a separate movie frame on each side. While inside that interval, the version buttons preserve the source frame.

The project reader used by the CLI and MCP returns the same intervals in `proposal.recordingLevelChanges`. Each has a clip ID and an inclusive source start and exclusive source end. Its saved and proposed positions give a one-based shot, a zero-based movie frame and the reduction as a nonnegative number of dB. The field requires no access to source descriptions or transcripts. Audio switches have their own review cues.

If an edit slips the entire shot past its previous range, there is no common sample to compare. **Niveles en fragmentos distintos** offers a paused inspection of each excerpt with its own setting. The CLI returns these entries under `proposal.separateRecordingLevels`. The list includes retained microphones with a local reduction and their potential alternatives in the same clip, without guessing correspondence. When a recording exists on just one side, only its adjusted shots appear. Unchanged levels in a shared interval stay out of both lists. When overlapping duplicate cuts make a frame’s occurrence ambiguous, the comparison omits that portion.

## A restored three-minute film

I prepared the I project from its verified edit index and the archive shared with F. I restored all 230 sources in a separate local library with no prior workspace and blocked requests to other hosts. The three revisions opened in manual mode. A browser download of revision 3 matched `5644226dcc56d9e7401ad1caba82c077776f37a68e9dc480f0436271c6db1f63`. No transcript export or live provider was needed.

I asked “Restaura el nivel original de la toma 16” and repeated the request for shot 29. The review listed both controls before export. At 390 px wide, the keyboard selected the crowd at movie frame 1962 (source frame 57) and the chorus frog at frame 3576 (source frame 185). The saved preview gains were 0.355 and 0.501. Both proposed gains were 1. All four unmuted previews advanced inside the requested interval. The saved side disabled approval. Discarding the proposal preserved the output, timeline, revision, mix and both older revisions.

The preview is for the owner and uses local media proxies. Use the verified export for playback with others. Switching away pauses a short audition and the media clock also checks the end if the browser slows animation. A busy browser can play beyond the intended instant before the next callback. In an isolated synthetic experiment a 1.6 s main thread block let roughly 0.8 s of a following tone play even with a native media fragment. The comparison control is unsuitable for redaction. The browser test simulates the visibility event. No operating system background guarantee or physical phone test is implied.

## Offline reproduction

- A synthetic 39-shot edit lowers shot 16 from 0 to −9 dB and shot 29 from 0 to −6 dB. Its music return and photo bridge keep their own stops. A separate insertion and reorder moves the second recording to proposed shot 2 and the first to proposed shot 18. An unchanged −6 dB cut produces no level cue.
- The 390-pixel Chromium fixture uses a generated test pattern and tone. In a staged historical edit, saved movie frame 70 and proposed frame 105 both seek to source frame 70. Keyboard playback advances unmuted. The browser’s recording volume is 1 before and approximately 0.355 after. The proposed audition stops at movie frame 184. Switching from proposed frame 112 to the saved version lands on frame 77. Another button plays a restore from −9 to 0 dB.
- The fixture checks approval while listening on both sides, the absence of horizontal page overflow and the exact stored project after listening. These checks establish browser behavior with the test tone. Assessing a particular recording’s intelligibility requires listening to that source.

All three proposal-review Chromium scenarios passed at widths of 320, 375 and 390 pixels, including the disjoint excerpts and the pause on a simulated hidden tab.

Run `pnpm exec vitest run tests/proposal-review.test.ts tests/agent-tools.test.ts tests/agent-intent.test.ts tests/unit.test.ts --maxWorkers=1` and `pnpm exec playwright test tests/proposal-review.spec.ts --workers=1`.
