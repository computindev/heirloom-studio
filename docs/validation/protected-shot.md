# A voice that survives a different cut

31 December 2026 · Local trial with public-domain NPS material. A researcher explains why the park needs seismic stations. The owner wants to hear the complete explanation under the chosen picture without the piano. This is an editorial trial with an illustrative photograph. The person in the insert is not identified as the speaker.

## Acceptance

1. In a 180 s film, protect shot 2 with original sound on, music off and the instrument picture selected. Refuse a mix change, undo it, reload the draft and recover. Releasing and undoing the release must restore the same source interval. A new draft cannot silently release an existing choice.
2. Try both local arrangements and jump to the marked shot. Keep source frames [0, 242) intact while allowing a new position. Save the original order, ask for another proposal, compare the sound at the protected moment and discard.
3. Verify the same selection from an agent, after a portable recovery and during a new proposal. A historical version with another picture or an agent asking to cut a protected frame must leave the current film alone.

## Observed

| Cut | Start in the movie at 30 fps | Observation |
| --- | --- | --- |
| E, saved as F with protection | 00:04:00 | Original audio, no score, picture retained |
| Cerca, preview | 02:51:28 | Shot 36 with the same audio decisions |
| En movimiento, preview | 00:00:00 | Shot 1 with the same audio decisions |

The repeated comparison worked at 390 px with no external browser requests. The film and approved agent response both retained source clip 2 at movie frames [120, 362). Two older versions changed the picture. The browser blocked both before submission and the agent reported the same two conflicts. Versions 3–5 remained available for proposals.

F decoded to 5,400 frames. Separate compressed H.264 and AAC stream hashes matched E. Container hashes differed. An unmuted standalone browser finished in 180.099 s with 16 dropped frames out of 5,396 counted by the browser. The verified file contained all frames. The portable export correctly refused to include originals absent from the restored editing library. Recovery with the editing media and captions in a fresh directory preserved the selection and all six approved file digests (299 files in the export).

Independent testing exposed the history issue and an automatic-mode proposal that could not express the exact pause and centered photograph. With protection, a recut reorders the current passages locally even for automatic projects. A disconnected automatic fixture verified an unchanged publication, usage and selection while producing a new order. It did not exercise a live provider.

## Repeat

Run `pnpm exec vitest run tests/versions.test.ts tests/moment-film.test.ts tests/kept-moment.test.ts --maxWorkers=1` and `pnpm exec playwright test tests/kept-moment.spec.ts --workers=1`. Tests use synthetic sources. The licensed exercise is separate. Use the [owner instructions](../director.md#proteger-una-toma) with the fifth cut and the local [agent commands](../agentes-cli.md#tomas-protegidas).

Protection covers one interval, its microphone and music choices and any centered photograph. It permits film-wide grading, titles and level changes. It leaves the entire camera file available to its owner. The test establishes continuity of the chosen take. Its emotional importance remains a decision for a family.
