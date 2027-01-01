# Recovering the last complete edit

**H74 · JTBD-09 · Preserve memories for future generations**

An owner changes the soundtrack, the export fails, and the preview still plays the previous film. The owner can now open **Vista previa → Guardar una copia privada → Guardar copia de la versión 1** to rescue the displayed version, including the timeline and media needed to edit it again. The button names the actual film version. The ordinary project export still requires a finished current project.

## What goes into the copy

The local server compares the live run ID and revision with the owner's selection. It checks the displayed film's revision, output ID and SHA-256 against both the stopped project and the latest complete saved revision. A failed re-export or cancelled catalog refresh can reuse the same revision number. The inclusive lookup retrieves the successful checkpoint for that number. Missing or conflicting evidence stops the copy.

The normal portable archive contains the successful timeline, earlier complete edits, retained exports, music and editing masters, including unused takes and voices. The rescue uses edits-only settings. Imported originals, private notes, family contribution text and credits, captions, transcripts, pending edits, provider logs and TV permissions stay outside the backup. The local folder is unencrypted. Recovery under **Mis proyectos → Recuperar una copia** creates an independent project.

## Reproduce

- Run `pnpm exec vitest run tests/chapter-archive.test.ts -t 'attempt can only rescue' --maxWorkers=1`. An interrupted reimport with a missing edit and a cancelled same-revision catalog refresh each recover two complete revisions and a historical alternate film. The cases exercise stale requests, conflicting or missing saved receipts, absent or damaged current and historical MP4s, and absent or damaged editing masters. They inspect the archive and compare the source project before and after recovery.
- Run `pnpm exec playwright test tests/last-good-copy.spec.ts --workers=1`. The test drives Studio with the generated Prueba fixture. It creates a six-second project, chooses an unreadable test soundtrack for its next revision, opens the rescue panel at a 390-pixel viewport, and saves the displayed film. It recovers a fresh project from that folder, plays its MP4 in Chrome, moves a shot in Montaje, and exports a new revision from the restored materials. The failed project's database record stays identical. The screenshot in the test output shows the displayed version, inclusion notice and explicit backup action.

The two archive suites passed all 36 tests. The focused failure and cancellation cases passed again after adding the conflicting-saved-receipt check. The browser journey passed in 49.4 seconds using one worker on a single CPU. An earlier parallel trial lost its Chrome tab under shared host memory pressure. Type checking and the production build passed.

## Earlier exports after recovery

A separate regression used two different exports of revision 1 and the displayed export of revision 2. After a failed edit, Studio reported a verified copy but omitted the alternate whose only valid receipt was in the archived film list of the revision 1 checkpoint. After cancellation, a stale comparison entry with a bad checksum overrode the valid publication record and stopped the copy.

The exporter now reads earlier successful checkpoints' archived film lists and gives an edition's publication record precedence over comparison entries. The failure and cancellation tests recovered all three exports under a new project ID. They compared the full portable receipts and hashed each restored MP4 against the corresponding source digest. A publication stored under the wrong edition, or a digest conflicting with the displayed film, stopped the export before a backup folder appeared.

The two rescue cases and the existing isolated chapter-restore case passed together on Linux in 27.2 seconds. Type checking passed. These checks used generated media.

## Recorded media

One browser-created backup contained a 1,411,781-byte MP4 with SHA-256 `04d5af3374e34445f5e5844990baa21668486d6914ff066f98dd35b772889bb7`, identical to its saved output receipt. FFprobe reported six seconds, 180 H.264 frames at 1920×1080, and stereo 48 kHz AAC. Six sampled frames showed the red portrait source followed by the moving color pattern. FFmpeg measured a mean audio level of −16.2 dB and a maximum of −12.8 dB on the decoded synthetic track.

This trial exercises recovery on a local Linux filesystem. Family footage, subjective listening quality, removable-drive failure and physical TV playback were outside the trial. The MP4 download remains available separately. Editable recovery requires the matching complete edit and its media. Studio checks pinned film and soundtrack bytes against their receipts. It decodes editing masters and hashes the copies it makes. Older masters without an original master-byte digest have no independent byte-for-byte baseline.
