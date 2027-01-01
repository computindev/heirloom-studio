# Keep an earlier edition for the next chapter

In **Vista previa → Abrir capítulos**, select the opening export. Under **Nuevo capítulo**, choose the other project and its **Exportación del capítulo**. When several exports exist, choose one explicitly. Two copies of the same revision have separate copy codes. Match the code in **Vista previa del capítulo**, play the film, then approve or dismiss it. The current project export remains available separately.

## What the rehearsal found

On the starting revision `dda1da3`, the menu offered only the current continuation. A direct request for the earlier export, with its verified receipt and file present, failed with “Una película cambió o tiene trabajo pendiente”. Once that choice worked, a second regression surfaced. The editable backup omitted a selected alternate held only in a completed revision’s legacy archive inventory. Verification stopped the export with “La película no corresponde al capítulo aprobado”.

The owner’s review now identifies the ordered publications, titles, credits and story version. The server verifies the receipts and files before preview and approval. The compact backup takes the chosen publication’s validated receipt alongside the project’s editable history.

## Results on 1 January 2027

- At a 375 px viewport in Chromium, the second project offered two different revision 1 exports and a current revision 2. The selected film was a two-second green clip with a generated tone. The entire preview response matched its bytes and differed from the other two movies. Removing the selected MP4 blocked approval. After dismissal, its preview URL returned 404.
- When revision 4 of the opening project arrived during the second review, the chapter panel initially closed and the approval button disappeared. Keeping that panel attached to its project across exports preserved the review. With revision 4 of the opening and revision 3 of the continuation current, the visible proposal and approved download both returned the selected earlier film.
- In the isolated archive exercise, the continuation’s older alternate survived only in a completed checkpoint’s archive inventory. Its source project also held a newer revision 2. Backup verification and recovery in a fresh library preserved the ordered titles, credits, and both complete SHA-256 values under new project identifiers. The newer revision was also available in the recovered project.

| Restored film         | Edition |  Bytes | SHA-256                                                            |
| --------------------- | ------- | -----: | ------------------------------------------------------------------ |
| Opening               | 1       | 64,820 | `5aa86fb73d39f0c897110be88e277f0b391e84353734e3cb932513d71338bc87` |
| Selected continuation | 1       | 58,194 | `85ae68b677605694e08931d4bc8718beb07311349d80b78f5cb6284d29e9359e` |

The continuation’s newer export had SHA-256 `238a29e4f8d2d51e70faa478ec99fad163cdb060eb0577fcd6bfba97ed023b17`. These values identify this synthetic run. Studio stores the full movie identity and checksum. The copy code is a short display label.

The three Vitest suites passed all 47 checks, including changed receipts and files, expired decisions, dismissal, archive recovery and interrupted writes.

## An export finishes while the picker is open

A second export of the opening's version 3 changed the project download while the open **Exportación de apertura** menu still showed the earlier copy code as **Actual**. After the opening refreshed correctly, a second trial found the same stale label on the selected continuation when only that other project changed.

The open picker refreshes when Studio sees the library's publications or their eligibility change. Studio also watches the selected continuation for changes in another window while the opening is idle. An untouched opening selection follows the new current export. An explicit choice keeps its film and version. When a continuation that had only one film gains a second, the picker asks the owner to choose an edition. **Actualizar películas** refreshes the available projects during selection.

The 375 px Chromium exercise checked the new opening code and the owner's unfinished title. It then selected one version 1 continuation, published another version 2 copy in the background and checked that only the new copy became **Actual** while the earlier choice remained selected. During a later pending review, new outputs for both projects kept the same mounted player and preview URL. Approval returned the bytes originally reviewed. The expanded chapter journey passed in 41.9 seconds with one browser worker, including the change from one available continuation to two. Type checking passed.

## Reproduce

```sh
pnpm exec vitest run tests/chapters.test.ts tests/chapter-archive.test.ts tests/archive.test.ts --maxWorkers=1
pnpm exec playwright test tests/chapters.spec.ts --workers=1
pnpm typecheck
```

An open review created by a Studio version using the previous review identity must be dismissed and prepared again. Approved stories keep their existing records. The editable backup still requires the editing assets and a completed project snapshot. The exercise used generated images, video and tones on one Linux host. Family footage, physical storage transfer and long-term retention were outside the rehearsal.

## Two cuts from Yellowstone

The follow-up used public-domain NPS material. Janine Waller photographed visitors looking across the prairie. Neal Herbert filmed the herd and the calf. The shots come from separate records. Their association is editorial. No shared event or relationship is inferred.

In Chromium at 390 × 844, **Hora de dormir** offered four ten-second exports. The project was on version 4. I chose version 3, copy `8b325353f8`, for **La última mirada**. The preview response matched the v3 file. After approval, playback started from **Cerca de la manada**, advanced to the chosen continuation and ended there. The player returned these SHA-256 digests in order.

1. `98594ea500e47831a6550ce2ee641a166d49285c0b511f267aca2089cb096f27`
2. `54fc7727fce29d1da2fbbc5d5d4660b0347d533a8d6a835c47077de56065c44d`

A fifth edit failed. In the isolated test library I put the first of those four continuation exports aside and [recovered the last good edit](last-good-copy.md). After editing the recovered project I reopened the original story at **Vista previa → Historia aprobada**. Both response hashes still matched. The continuation played to the end while its source project still showed that failed fifth attempt. The two browser sessions issued zero requests outside loopback. The test covers a single computer.
