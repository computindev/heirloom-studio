# Keeping a film without the service

31 December 2026 · STORY-006 and STORY-009 · local owner and archive reader

**Contract**. An owner should be able to play an approved cut from an ordinary file, open an older version with subtitles, then edit the same story without its original library, account, keys or a working Internet connection. A successful recovery must not replace any existing project. A missing, changed or partial copy must be rejected.

## Observed with the documentary

The [first-film trial](first-film.md) produced three 180-second revisions from 53 unique public sources. Revision C contains the alternate instrument. I saved a private copy from Preview with both optional checkboxes selected. The folders were on local Linux storage. The test included no personal collection or provider accounts.

| Step | Evidence |
| --- | --- |
| Save and verify | 114.079 s for 344 checksum entries, approximately 872 MiB, three edits, three MP4s, three SRT/WebVTT pairs, 53 imported files, media masters and the pinned recordings. The 177 byte-identical duplicate selections do not require extra originals. |
| Independent check | The CLI verified the directory. Linux `sha256sum -c SHA256SUMS` reported 344 matches. Both optional boxes had been unchecked by default. |
| Local recovery UI | A fresh empty library, 375 px mobile viewport, 11.169 s until the independent project was available. A distinct project ID, manual mode and three 1920 × 1080 H.264 movies. |
| CLI recovery | A second clean workspace was created. Stopped the app and worker, moved the first library, backup directory, staging inputs and recovered imports away. The app opened from this second workspace with empty imports. |
| Network boundary | Chromium allowed only loopback requests to the selected server. The test issued the browser offline event. A Node test preload rejected non-loopback network socket destinations and fetch calls. No such attempt or page error was recorded. This exercise did not physically disconnect the machine or filter traffic for every process on the OS. |
| Watch and edit | In both recoveries, the current preview and both comparison movies played past six seconds from a seek to 4.25 s, with increasing audio byte counts. Stored WebVTT responses for the two earlier cuts had the expected content type and spoken phrase. The editor opened and showed the filmstrip. These were recovery spot checks. Full independent playback is recorded separately. |

## Repeat and failure checks

Follow [the recovery guide](../portability.md) in an isolated local workspace. The UI uses the folder shown in Recovery. In another copy of the app, bring over the whole archive folder inside that location, refresh the list, check the project name and click **Recuperar como proyecto nuevo**. For the second route use the CLI with a fresh destination. Keep the existing library disconnected during the playback check. Run `pnpm exec vitest run tests/archive.test.ts --maxWorkers=1` to verify controlled loss, retry and re-editing independently.

- Synthetic calibration sources cover seven saved revisions including multiple outputs sharing one revision, distinct earlier captions, a full catalog refresh without transcription, and another verified backup. The files keep the same captions after refresh, even when today's formatter would generate different words.
- A compact copy omits transcript text in descriptions and transcripts. Reserved speech timings prevent automatic microphone activation or ambience attenuation. The media themselves still carry voices. A compact restore keeps the editing masters and refuses reimport without originals.
- A recovered project with renamed or changed originals keeps its approved edit. Replacing the damaged test fixture and retrying produced a third revision. A separate synthetic restoration accepted a previous edit and rendered a subsequent MP4 after removing its recovered originals.
- Corruption checks include a readable container with damaged compressed frames, an abnormally short master, altered film bytes and an incomplete checksum list. Other checks include insufficient space, an occupied destination and a symlinked parent such as a Mac temporary directory. The import selector skips an unfinished recovery.
- Same-plan re-encodes can have different bytes. The original cut remains independently readable under its old ID. Receipt checks and content fingerprints still apply to cache hits.

## Limits

Copies are plaintext. Preserve attribution and the source rights manifest alongside the project. The checksum list detects damage. An independent trusted copy is needed to establish provenance. A disk crash or power loss can leave an incomplete staging directory. The production packaging check is separate from physical Mac and external disk testing. A long-term preservation claim would also require repeated recovery with future versions and media migration. HUMAN_VALIDATION_PENDING.


## Repeated recovery and re-import

The extended synthetic trial now restores the seven-revision export twice with an intervening export. The entire set of revision, output ID and SHA-256 tuples must survive. This includes a second engine's output associated with revision 2 that shares bytes with revision 1. A publication table records each verified master independently of the five recent comparisons. Existing libraries can also recover associations retained in earlier snapshots. An old output whose last receipt was already lost cannot be reconstructed safely from a filename.

A renamed duplicate next to the recovered originals leaves proxy inodes and evidence unchanged. Originals belonging exclusively to prior edits do not count against the current intake limit. A browser regression exposed a test that could follow the library's previous play link before navigation and interrupt the first export. The recovery test now waits for the new project and its own first film before making a second edit.
