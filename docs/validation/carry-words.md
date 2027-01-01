# Carry two remembered phrases to another library

H125 · JTBD-01, JTBD-03 and JTBD-09

IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING

The owner who corrected a phrase after listening wants to keep that work when moving to another computer. The recorded voice, the date and the phrase are three separate things to preserve. Keep the choices private. The viewing copy remains suitable for the existing audience.

## The owner’s route

1. In **Clips → Recuerdos entre años**, review the dates of the originals. For the [Houston trial](hear-the-years.md), I used the two dated NASA radio recordings. I listened to the full source before selecting the words. A phrase is a private note. It does not correct the transcript or captions.
2. In **Copiar o recuperar frases marcadas**, select the words you want to carry. Select **Revisar copia**. Check the recording, range and year. The separate download is unencrypted. Anyone with the file can read the words. The owner must confirm that before downloading.
3. Save the finished project with its date notes. A transcribed clip needs to be audible in at least one saved edition and the owner must explicitly include transcripts. That option carries the full transcript of the selected recordings. If you do not want that text on the other device, keep those phrases on the first computer. The original audio and video can themselves identify people. Protect these copies accordingly.
4. In a new library use **Mis proyectos → Recuperar una copia** and restore each project as a separate local copy. The year comes back. The words and Home permission stay out. Restore the separate phrase file from **Abrir archivo de frases** in Clips. Check the destination name and short ID, year, words and exact time before confirming. A reviewed copy of an identical mark says **Ya guardada**. If a phrase conflicts, review the existing note first. One conflict blocks the entire file.
5. Ask Finder to [hear the phrase across years](hear-the-years.md). Listen to the recordings separately before trying [Ver juntos](two-recordings.md). Neither the restoration nor a matching phrase says that the speakers knew or answered each other.

## Why an extra file

The ordinary notebook and each archive keep the existing omission rule, even with date notes included. The owner might be lending the project to an editor. The new file contains the selected words, source and playback identifiers and hashes, year and exact frame interval. It carries neither the rest of the notebook nor media or grants. A checksum detects accidental changes. It cannot attest to who supplied the file. A received file still needs a trusted origin and the owner’s review.

The current project ID must match or a newly recovered Studio copy must have its immediate source project’s local fingerprint. The ordinary backup of a copy does not propagate that link. Reopen the source backup to create a new copy if a recovery predates this link. Command-line recovery into a new library keeps its project ID. On both paths, an eligible original, a matching playback file, unambiguous timing, the same confirmed year and a current review remain mandatory. Recheck them on approval. A reserved recording, a private line, a changed proxy or an inexact date never gains permission through the file.

## Trial with two calls

- **First transfer.** The 1969 file contained one mark and 648 bytes. The 1970 one contained one and 625 bytes. I used separate browser downloads, at 390 px and 320 px. The preview responses were private and non-cacheable. The first byte check of a backup with dates but no transcripts found no marked words in either project. Both recordings had reserved spans.
- **A real refusal.** The local transcripts missed *Houston* twice. The 1970 transcript also flagged an omission. Automatic discovery kept the microphone off. Even with the transcript option selected, a project whose only edition used none of that recording’s sound had no eligible transcript to carry. The 1969 phrase came back and the 1970 one was refused. The review now explains that dependency before downloading. Keeping the microphone private remains possible.
- **A deliberate edit.** I listened to the original 1970 recording, including the calls after the marked passage. The local edit retained [0,368) in three contiguous takes, microphone on and score off. The recording ends after the description of the problem. The earlier piano version stayed intact. The new master measured −14.02 LUFS and −2.21 dBTP. Its SHA-256 is `b3d891c261e93ac5ca44aac779c1a07bf962f5365c5bda0ba6058e5a022cedef`.
- **Second transfer.** Two verified local archives with date notes and transcripts had 12 inventoried files apiece. I recovered them through the UI into an empty library with no originals, with new project IDs. Both dates came back, zero phrase marks and no Home selection. The wrong packet was refused twice. Correctly assigned packets waited for consent. After confirmation each project had exactly one mark, unchanged date evidence and a duplicate warning on reopening. Both phrase controls fit at the tested widths.
- **Playback.** A new search found both calls. The receiving browser played the pair unmuted, passed the 45-frame separator and finished 8.866667 seconds with zero reported video drops. The reviewed and downloaded MP4 matched the previous delivery byte for byte. SHA-256 `c2705c78395ebedce303c6a17341412240453700898572829e2dfcbe6686bd37`. Chromium logged zero external web requests during these operations. The rehearsal kit contains 37 files, including both archives, separate phrase files and the two public-source records. Automatic transcripts in this exercise contain known errors.

## Repeat

```sh
pnpm exec vitest run tests/phrase-transfer.test.ts tests/years.test.ts tests/finder.test.ts
pnpm exec vitest run tests/archive.test.ts -t "private notes require"
pnpm exec playwright test tests/phrase-transfer.spec.ts --workers=1
```

Tests cover a changed year, a stale review after editing, duplicate approval, a source with different playback bytes, excerpts with reserved audio, individually selected phrases and a real project recovery. The real listening trial used approved public-domain material. No family has assessed the wording or granted access to their own files for this check.

