# Recovering the last complete edit

**H74 · JTBD-09 · Preserve memories for future generations**

After a soundtrack change fails or an export is cancelled, open **Vista previa → Guardar una copia privada**. The panel identifies the project film by its version and ten-character **Copia** code. When comparing two exports, A is the project film. B and the chapter player have their own download actions. The button in the backup panel keeps targeting the named project film.

## What goes into the copy

- **Con el historial de ediciones** is the default. It needs the saved complete edits through the indicated version, their retained exports and all their editing materials. A missing historical file stops this request.
- **Solo esta exportación y su montaje** saves the named film and its complete edit. It includes the soundtrack and the entire catalog for that edit, including unused takes and voices. Other timelines, other exports of the same or an earlier version, and material used only by those timelines are omitted. The family can choose this option after a history backup fails.

At the start of each rescue the local server checks the live stopped run ID and revision, then matches the selected version, output ID and SHA-256 against the latest successful editing checkpoint. A re-export can replace that checkpoint within a single revision. The single-edition option additionally requires the film's matching publication ledger entry. A missing or conflicting record blocks this option. Older libraries with incomplete ledgers can still use the history workflow when their saved checkpoints and files support it.

Both choices create unencrypted local folders. Imported originals, private notes, family contribution text and credits, captions, transcripts, pending edits, provider logs and TV permissions stay outside these copies. Recovery under **Mis proyectos → Recuperar una copia** creates an independent project.

## Reproduce

- Run `pnpm exec vitest run tests/chapter-archive.test.ts -t 'attempt can only rescue' --maxWorkers=1`. An interrupted reimport with a missing edit and a cancelled same-revision catalog refresh each recover two complete revisions and a historical alternate film. The cases exercise stale requests, conflicting or missing saved receipts, absent or damaged current and historical MP4s, and absent or damaged editing masters. They inspect the archive and compare the source project before and after recovery.
- Run `pnpm exec vitest run tests/chapter-archive.test.ts -t 'rescue only the latest' --maxWorkers=1`. The archive exercise reimports two generated photos in place of the original photo, publishes a second MP4 of the same revision, then cancels the next export. It removes the earlier film, the earlier photo master and the alternate MP4 from the latest revision. The full copy fails. The single-edition manifest retains both photos and just the last film. The recovered project exports an edited timeline.
- Run `pnpm exec playwright test tests/last-good-copy.spec.ts --workers=1`. The generated six-second Prueba project gets an unreadable soundtrack. The two journeys use the full-history and single-edition controls at a 390-pixel viewport. The latter starts the older film in player B, removes its MP4 and confirms that the failed history action leaves the history option selected. Each restored project plays in Chromium and exports an edited timeline. The single-edition journey trims a shot, then checks the new frame count and film digest. Both scenarios compare the stopped project's database record before and after recovery.
- Run `pnpm exec playwright test tests/compare-exports.spec.ts -g 'same-version comparison keeps' --workers=1`. A and B have different bytes at the same version number. The visible B download names B's copy code. The rescue panel names A's code. Its submitted request carries A's full output ID and SHA-256. This comparison fixture lacks an editing checkpoint, so the server refuses the copy.

In the original full-history rehearsal, the two archive suites passed all 36 tests. The focused failure and cancellation cases passed again after adding the conflicting-saved-receipt check. The browser journey passed in 49.4 seconds using one worker on a single CPU. An earlier parallel trial lost its Chrome tab under shared host memory pressure. Type checking and the production build passed.

## Single-edition recovery with a missing older MP4

Before the change, a request for just the latest edition failed when historical material was missing. The full-history request still refused the incomplete set in the new trial. Choosing the single-edition action produced a folder with one timeline and one film. The recovery guide and review named its scope and edition.

In the six-second browser fixture the older export played in B before its file was removed. A had a shorter cut and a different checksum. The latest-only backup contained A's 1,401,513-byte MP4. Its SHA-256 matched the completed checkpoint and the MP4 in the recovered project. These checksums identify this run.

| Film                                   | Frames | SHA-256                                                            |
| -------------------------------------- | -----: | ------------------------------------------------------------------ |
| Earlier export removed from the source |    180 | `9b7be4e5245aa72512b9ba4441ef922d6a9dcaa5318248f7025a6bf0dcc6b73d` |
| Rescued version 2, copy `d0966d1d0e`   |    165 | `a5867ad58545dc4c3993f1441c32f04448e03e1b1b81d34406a83b7c627f51bf` |
| New edit from the recovered project    |    150 | `60cc23dc947b7d67d76e27e8e27db9e318e62c734fc92ab71ea37c02c0c0ebde` |

The four focused archive cases passed together in 30.67 seconds. Five one-worker browser cases covering recovery, comparisons and chapter selection passed together in 1.4 minutes. Type checking passed.

## Earlier exports after recovery

A separate regression used two different exports of revision 1 and the displayed export of revision 2. After a failed edit, Studio reported a verified copy but omitted the alternate whose only valid receipt was in the archived film list of the revision 1 checkpoint. After cancellation, a stale comparison entry with a bad checksum overrode the valid publication record and stopped the copy.

The exporter now reads earlier successful checkpoints' archived film lists and gives an edition's publication record precedence over comparison entries. The failure and cancellation tests recovered all three exports under a new project ID. They compared the full portable receipts and hashed each restored MP4 against the corresponding source digest. A publication stored under the wrong edition, or a digest conflicting with the displayed film, stopped the export before a backup folder appeared.

The two rescue cases and the existing isolated chapter-restore case passed together on Linux in 27.2 seconds. Type checking passed. These checks used generated media.

## Recorded media

One browser-created backup contained a 1,411,781-byte MP4 with SHA-256 `04d5af3374e34445f5e5844990baa21668486d6914ff066f98dd35b772889bb7`, identical to its saved output receipt. FFprobe reported six seconds, 180 H.264 frames at 1920×1080, and stereo 48 kHz AAC. Six sampled frames showed the red portrait source followed by the moving color pattern. FFmpeg measured a mean audio level of −16.2 dB and a maximum of −12.8 dB on the decoded synthetic track.

This trial exercises recovery on a local Linux filesystem. Family footage, subjective listening quality, removable-drive failure and physical TV playback were outside the trial. The MP4 download remains available separately. Editable recovery requires the matching complete edit and its media. Studio checks pinned film and soundtrack bytes against their receipts. It decodes editing masters and hashes the copies it makes. Older masters without an original master-byte digest have no independent byte-for-byte baseline.

## A second trial with a real field recording

From an isolated copy of **Hora de dormir**, I selected a deliberately unreadable soundtrack in Studio. Attempt 5 failed. The 390 × 844 preview still offered **Versión 4 · Copia 712999d299**. This ten-second Bloodshot export includes wind and birdsong from an NPS recording. [An approved story](keep-edition.md) used version 3.

| Owner action | Observed result |
| --- | --- |
| Leave the history option selected and verify | Four films, 28 checksummed entries, 37,859,542 bytes on disk across all files. Opening the copy created a new project at revision 4 with three earlier edits. |
| Move the first export out of the test library, ask for history again | A visible warning stopped the backup. It explained the separate choice available for one edition. No smaller backup was selected automatically. |
| Choose **Solo esta exportación y su montaje** and verify | One film, 25 checksummed entries, 27,885,182 bytes across all files. A second new project opened at revision 4, with no earlier edits. |

Both copies passed an independent check of every entry in `SHA256SUMS`. In both projects the film played through, with SHA-256 `211c46d7c485fbd8dad21328cf16f47bc7f58490b4e929a2d21866d92226c485`. The earlier project remained in its failed state. The separate approved story and its earlier edition continued to play. The browser issued no off-device requests. All four input files retained their preparation hashes. These runs used a local test volume. A disconnected external drive and review with a family remain open.

## Reach the first choice

I opened **Guardar una copia privada** with Enter when it was the last visible line. The newly available choices were below the window. This reproduced on the version that already handled a width change. Studio now reveals the first choice on open if it would fall below the window and keeps keyboard focus on the disclosure. The two backup journeys passed twice in Chromium with FFmpeg 6.1. One starts at the bottom by keyboard and the other uses a pointer. Both exercise changes in viewport width.
