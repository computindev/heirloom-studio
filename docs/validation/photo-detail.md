# See what the storyteller is pointing at

H89 · 1 January 2027 · IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING

In [Dos Navidades](helsinki.md) the narrator asks us to notice Eugenie's flowers in the upper left of a portrait. On a phone that painting is tiny. A storyteller can choose one detail while listening, see the photograph before and after, and remove that choice later in Montaje. No inferred subject, animation or new soundtrack.

## Contract before implementation

- A local voice story still accepts three to five distinct photographs. No change to a project without this choice. Make the extra framing optional and try it before permission. Allow a correction or removal with a keyboard and on a narrow phone. Changing the pictures, timing or framing invalidates the previous approval.
- Start with one third of each dimension of the oriented picture. The visual trial below changed that to 40% with the same nine anchors. Pick one of nine positions. Use the same centered time as the existing photograph over a recording, at most four seconds. Play the whole picture on either side. If a corrected audio duration changes those boundaries, ask the teller to listen again.
- Keep the prepared recording and all supplied photos intact. Save the insert as a labeled local derivative in the same private batch. Bind it by digest. Apply it using the normal picture overlay so the voice is uninterrupted and the existing editor can remove or reinstate it. No new movie format or external request.
- Reject malformed choices, missing sources, stale approvals and mismatched replays. Check the compact and full archive. Play a licensed 845-frame example, examine the cut at both ends, compare the exported audio and inspect the result outside Studio. Try the choice that leaves out the flowers too.

## Result and revision

In **Nuevo proyecto** → **Crear con una nota de voz y fotos** use the five pictures and Spanish test narration for *Las flores en la pared* from [Helsinki](helsinki.md), with the default equal spacing. Open **Acercar un detalle de una foto**, choose picture three and try the lower right. Listen again with the upper left. The solid outline shows the framing, the dotted line the keyboard focus. A second chooser remains usable for narrow photographs. Correcting cues or replacing a picture clears approval. Check permission and create the local edition only after reviewing.

The browser sent nothing during rehearsal, including after the wrong selection, at 320 and 390 CSS pixels. A single local upload followed approval. A decoder correction affecting the detail requires review again. Invalid photos have no active region. The album digest, time choices, original voice and derived picture bind a command before its folder becomes visible. Concurrent identical approvals and a later retry returned the same project. Reusing the command with changed framing failed without publishing another folder. An interrupted reservation can be retried with the identical selection.

At 30 fps the portrait runs from frame 338 to 506 inclusive. Its detail runs from 380 to 463. The first field of view, one third in both directions, left the framed painting close to the lower edge. An independent visual review confirmed the issue. Widening the field to 40% kept the flowers large enough to recognize on a phone and showed space below their frame. The film returns to Inés before the next picture. My preference is the wider detail. We did not measure a family preference.

| Local FFmpeg 7 edition | MP4 SHA-256 |
| --- | --- |
| A · whole portrait | `71a2de652d7327fc633fa7c92cea538057432a600d32e2211a25b07b1438e143` |
| D · tight detail | `3cb1f259ff46c4c3062a789d8af0d213e5ca0035cf75e3739ef4e0d1882498be` |
| E · wider detail | `84fda6abca44b971c45a8f3e6466a7c1c0940bef02c0af95aad04d6f00427551` |

- All 845 frames decoded at 1920 × 1080. D and E differ in exactly the intended 84 frames. Compared with A, encoding around the insert also changes 51 adjacent frames, all inside the portrait. The same AAC, in ADTS form, has digest `ac02e8986ebb0e95a5ea781726ada3d1569ce546712f7961ecc65e14c5955706` across all three. E measured −14.01 LUFS and −2.82 dBTP. Full listen, both sides of each join and every decoded frame checked. The static pictures hold by design.
- Auditioned, removed, undid, redid and restored the detail. Saving without it produced A byte for byte. Reselecting **Detalle de la foto 3** and saving restored E byte for byte. The five sources and the original WAV were never overwritten. Check the opening of a restored compact project separately from the backup with originals.
- Chrome played E at normal speed in Studio and independently with the network disabled. The device emulator reported 8 and 15 display drops respectively during automated captures. Playback reached 28.167 s. The offline comparison *Las flores* uses one video clock and three side-by-side encodes with a single copy of the audio. Switching, seeking, captions, muting, portrait and landscape layouts passed. Each comparison view is 960 × 540. Review the full MP4 for sharpness.
- [Visible photographs](visible-photographs.md) exposed a separate normalization defect. The combined integration trial checks orange in the rotated crop and final delivery, invisible red composited to black, and mirrored half-opacity red. It covers full and compact recovery and rejects inconsistent manifests. It does not check every device decoder. Originals can contain hidden pixels. Keep the private backup private.

```sh
pnpm exec vitest run tests/voice-timing.test.ts tests/voice-note.test.ts tests/jobs.test.ts --maxWorkers=1
pnpm exec playwright test tests/voice-timing.spec.ts tests/first-film.spec.ts --workers=1
```

The editing decision remains a single centered, fixed crop in a narrated story. There is no invented movement, face detection or voice cloning. The shot can be removed like any other picture over a recording. Changing the initial region or its cue requires a new story from the originals.

### When the photo was loaded but the grid disappeared

The first two hosted browser jobs on Chrome 158 reached the right photograph and then stalled at different keyboard selections. Chrome 159 ran that same journey 12 times without error. On Chromium 156, 19 of 20 runs timed out. The failure trace and direct measurements showed a loaded image, an open selector and nine buttons in the DOM. Inside a 220 × 193 px photo frame, the image wrapper and all nine targets measured 0 × 0. Scrolling did not repair the geometry. The menu remained present.

Replacing the size-query container with a measured frame keeps the same image rectangle for the picture, the guidance marks and keyboard targets. The original unmodified keyboard journey then passed 20 of 20 runs on Chromium 156. Six further runs checked every target and required the image and grid to coincide within one CSS pixel on a switch and two resizes (320 → 1024 → 320). The keypress and no-upload assertions remain in place.

## Returning the same voice story to two tabs

H98 · A main-branch run after the feature landed returned HTTP 400 on one of two concurrent submissions. A focused repetition reached the unchanged-file check in family publishing. The temporary and published paths shared an inode. Deleting the first request's workspace changed the inode's status-change time as the second request checked it, although the contents were identical.

Private staging now owns each prepared movie, photo and detail before the batch becomes selectable. The original audio still goes to its separate private location. The unchanged-file check and full digest verification remain active. The regression observes the batch before cleanup, requires one name per file and still requires HTTP 200, the same project for both requests, rejection of a changed detail and successful restoration.

```sh
pnpm exec vitest run tests/voice-note.test.ts --maxWorkers=1
```

Before the fix the deterministic check saw five files with two links. Afterward it passed. Six additional pairs with different credits also passed locally. A separate rehearsal posted the five credited photographs and fictional Spanish recording for *Las flores en la pared* twice together, then once after export. All three returned the same project, revision and run. There was one album with eight single-link entries. The 845-frame FFmpeg render reproduced the approved movie, SHA-256 `84fda6abca44b971c45a8f3e6466a7c1c0940bef02c0af95aad04d6f00427551`. This was a local concurrent-request exercise. No user files or external provider were involved.
