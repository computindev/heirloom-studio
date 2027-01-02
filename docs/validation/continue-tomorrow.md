# Continue an unfinished edit tomorrow

H78 serves a family editor who wants to close Studio tonight, return to a cut they trust, and undo their last change before exporting. It follows JTBD‑05 and JTBD‑09. The existing undo stack lived in memory. The editor recovered a title after a reload in the same tab, but its checkpoint was absent from a fresh Web Storage session.

## Try it in owner Studio

1. Open **Montaje**, change a title, then change the color. Expand **Continuar otro día** below the undo controls.
2. Select **Incluir el paso anterior** if you want to undo that last decision tomorrow. Choose **Descargar copia del borrador** and keep the JSON file in a private folder.
3. Close the browser. Open the same project and choose the file under **Continuar otro día**. Read the proposed changes and use **Comparar cortes y sonido** to audition either version. **Cerrar sin usar** dismisses the review.
4. Choose **Usar como borrador**, then **Deshacer**. The title remains and the color returns to its previous value. **Volver al original** returns directly to the project's saved edit. **Guardar y exportar** remains a separate owner action.

## Scope of the copy

The file contains the project ID, catalog fingerprint, revision, selected shot, cut intervals, mix, source-bound protected shot, titles and credits. It is readable by anyone who has the file. The ordinary download contains only the current edit. The separate, initially unchecked history option includes one prior edit, which can disclose a removed title or a dropped source choice. Each download clears that option. The editor keeps its existing per-tab recovery point and does not register downloaded drafts in the library, local storage, agent tools, television, project archives or exported films.

A browser-owned download keeps the owner in control of file location and deletion. A persistent browser shelf would leave private decisions on a shared profile. The owner can delete the file in their file manager. Download synchronization, backups, or copies made outside Studio remain under their control. Reopening requires a live local Studio project at the same revision and with the same catalog. A draft file is not an archive of originals or an independent film.

## Executable checks

- `pnpm exec vitest run tests/draft-file.test.ts tests/kept-moment.test.ts tests/proposal-review.test.ts tests/unit.test.ts --maxWorkers=1` covers the file boundary, source ranges, withdrawn protection, optional history, malformed files, size limits, and exact project, revision and catalog matching.
- `pnpm exec playwright test tests/continue-tomorrow.spec.ts --workers=1` exercises a Chromium restart using the same profile and a 390 × 844 viewport. The fixture generates a still image, its video proxy and a pre-existing movie with FFmpeg. The checks compare stored project JSON and movie bytes, inspect both versions, and assert that private titles stay out of requests.
- The negative browser scenario closes a pending file read, rejects another project's copy, protects a newer open edit, rejects a changed persisted subject at application time, and exercises the existing reload, discard and unavailable-storage paths. The owner endpoint re-reads the project row and checks the actual catalog fingerprint. Only the project ID is sent.

## Observed in Studio

Chromium closed and relaunched with the same profile. A fresh tab opened on the saved project with Undo unavailable. The owner opened the downloaded file, compared its title against the original, played the photo sequence and applied the file to the tab. Undo restored the withdrawn title and its selected shot. Redo returned to the downloaded version, and returning to the original cleared tab recovery. The pending agent proposal stayed pending. Its approval button was disabled throughout file review. The library row and pre-existing MP4 digest remained identical.

The 390 × 844 view fit the viewport. The earlier visual pass with the bundled lake photograph called a photo a shot and reported microphone levels for an all-photo sequence. The final preview identifies it as **Foto 1 de 3** and shows its title on the image. [Phone review capture](./continue-tomorrow-phone.webp)

After integration the focused run passed 142 unit checks and five Chromium scenarios. These covered restarting the browser, restoring the original shot after one decision, rejecting stale files, reviewing a long proposal and comparing recording levels with the keyboard. The unit cases include an extended archival cut with no music track. TypeScript and Prettier passed. The browser scenarios ran with one worker and generated local media. Validation covered Chromium on Linux. Physical phone behavior and a family editor's assessment remain open.

The optional history represents one existing Workbench undo step. Ordinary tab recovery still warns about unexported changes when leaving. Downloading a draft does not confirm that the user kept the file.
## Three minutes from a real archive

Restored edition I from the [230-source Yellowstone collection](distinct-album.md) into a clean local library. Version 3 has 39 shots, a quiet return, a music bridge and crossfades. I changed the title from **Cerca del vapor** to **Después de la nieve**, selecting shots 3 and 14. The ordinary download occupied 5,650 bytes and omitted the superseded title. With the previous decision explicitly included it occupied 11,113 bytes. The checkbox reset after the download.

I closed Chromium completely, started a fresh profile at 390 × 844, and reopened the second file. The saved title stayed blank while I played and paused the draft comparison. On applying the file, the title and shot 14 returned. Undo restored the earlier title and shot 3. Redo restored the later title. Returning to the original cleared the draft. Neither title appeared in request URLs or bodies, and there were no external requests, uncaught page errors or document overflow. The SQLite project record, source WAV, proxy and exported film had identical checksums before and after. The JSON is a local, readable draft for this project and revision. A copy of the film and its source files must be kept separately.

Independent review also reproduced a shorter decision that kept all three acts but failed the same-revision duration check. The old tab recovery fallback could call that a change in another session. A 115-frame copy now opens on the original 120-frame project, carries its 120-frame undo when chosen and still fails against a 114-frame score. The ordinary rolling trim control redistributes time to the next shot. It preserves total duration.

## A title entered during review

Two Linux browser runs on GitHub (main after PR 93 and the initial PR 94 build) retained only “Una decisión poster” after replacing a title with “Una decisión posterior”. The merge stayed on hold. A controlled test paused a local file read, selected the current title and released the read. On the earlier code the new review then took focus, interrupting the selection. Studio now focuses the review heading when it mounts only if the file input still has focus. The same test reached the end of the title, rejected a stale copy, reloaded and recovered that title. A separate check still reached the review heading from the file input. The delayed-read experiment demonstrates the focus bug. It cannot reconstruct the exact scheduling of the two earlier CI runs.
