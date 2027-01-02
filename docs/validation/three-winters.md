# Three winters, one new film

H115 · JTBD-03, JTBD-04 and JTBD-09

IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING

A family has dated three photographs in separate albums. Let them decide whether the photographs belong together and how long each should stay on screen. They can watch before committing, keep both interpretations and take a new edit to a different computer. No source project changes.

## Rehearse it offline

1. Repeat the [three-year search](another-year.md#three-documented-winters) with one confirmed event in each album. Authorize each original separately. A year or relationship inferred by the editor cannot substitute for those notes.
2. Open **Ver las tres fotos con música**. Play all three. Check the private dates and original framing. Select **Dar más tiempo a cada foto · 6 s** and play again. The short version runs for 10.8 seconds, the second for 18. Leave without saving if either date or subject is wrong.
3. Use **Crear película independiente** on the preferred interpretation. Try closing and reopening the comparison during the save. Open the resulting project from the confirmation. The local worker exports it. A repeat of the same approval returns the existing project. The other pace can become a separate film.
4. Download a private project backup, verify it and restore in an [empty library](../portability.md). Keep the original albums separately. The new film contains editing copies of the three photographs and its own music. Album names, labels, evidence text and dates stay in the source notebooks. Withdrawing permission closes the selection and blocks a new save. An already approved film remains independent.

## The edit

I used the [Hellström scans and credits](another-year.md#three-documented-winters) from Helsinki City Museum. The individual catalog years are 1930, 1931 and 1938. “Salidas de invierno” was my label. The three photos establish three outings. How often they took place is unknown.

My preference is the 18-second version. In the first frame there is enough time to follow the rope from Anni's hand to the sled. The next photograph puts the child and sled together. The skis change the scale of the last picture. At 3.6 seconds a photograph, I was still tracing the rope when the second picture arrived. I kept all the original frames, hard cuts and the locally generated **Ternura** score. The change of pace also changes the performance of the score. A person who knows this family may want a different interpretation.

| Pace | First frame of each still at 30 fps | Measured LUFS / dBTP | Download SHA-256 |
| --- | --- | --- | --- |
| 3.6 s | 0, 108, 216 | −14.68 / −1.90 | `df703960bd9f6c41b992cbf1f78981da045b3da8ba7042b77477c212cd875aca` |
| 6 s | 0, 180, 360 | −14.36 / −2.07 | `bf3ae64134c206d7a94a16ded9f85d4ba06e4fd2c3f336f0178017665d6c8c51` |

- Both Bloodshot exports decoded to the exact 324 and 540 frames at 1920 × 1080. I compared each frame at 144 × 81 against the three reference stills. All 864 selected the approved photograph. The largest mean absolute luminance difference was 0.507 on an 8-bit scale. The closest competing picture was over 70 units away. Each preview's score WAV matched its export input. Final mastering and AAC encoding happen at export.
- In foreground Chromium the image changed at 3.608 and 7.207 seconds, then at 6.007 and 12.020 seconds. Background scheduling delayed a previous run by about 0.21 seconds. Judge exact timing from the MP4. In the separate viewing page I used the keyboard, paused on a picture, switched pace and replayed both films without an external request. At widths of 320, 390 and 1280 CSS pixels the controls fit. On one run Chromium reported two dropped display frames for the short film and zero for the longer film.
- Both backups verified with 19 files and zero notebook entries. I reopened a copy of the longer restore, downloaded the unchanged first version, added **Tres inviernos** as a lower title, exported and played the entire second version with volume up. The 540-frame result had SHA-256 `ae409b74baf6a0edd8e0688c90136b35b83c97aab20276b5da2f9a4e51c65dc5`. The first export remained in history. The AAC payload digest of both films was `2b88f59437b4d74e9a2784cfadd65694e622ad6861df87533620afc9eccff3e6`. Five display frames dropped in that browser run. The lower title covers part of the rope, so I kept the untitled version for viewing.

## Save contract and interruption limits

The server derives the order and duration from the three confirmed sources and the pace. It checks all 15 editing files against the catalog pins, checks the notebooks before playback and rechecks the authorization and file identities at publication. It creates an editing-only project and a receipt under the same database transaction. Browser cancellation, a changed poster, permission withdrawal during copying, simultaneous approvals and a delayed response are exercised separately. Opening the player requires three eligible stills. Video and mixed selections remain available for review only.

An independent synthetic worker was killed immediately before writing the recovery marker. Restart reclaimed all 15 unregistered files and preserved an unrelated owner note. A second run was killed after the marker reached disk but before its journal record and transaction committed. This leaves a deliberately ambiguous state. Recovery preserved the 15 files rather than risking removal of the backing files of a previously registered edit after database recovery. Retrying produced one registered film with 15 files and one approval. **A hard stop in that narrow window can cost disk space.** Keep these files until the contents and history have been reconciled. No automatic deletion of ambiguous copies is safe.

```sh
pnpm exec vitest run tests/three-winters.test.ts tests/years.test.ts --maxWorkers=1
pnpm exec playwright test tests/album-traditions.spec.ts --workers=1
pnpm typecheck
pnpm build
```

No family has evaluated the pacing. The browser checks do not establish physical TV or assistive technology behavior.
