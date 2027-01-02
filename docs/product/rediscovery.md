# Private stories across years

## Acceptance contract · STORY-004 and STORY-010

**Question.** Can a parent notice a possible tradition without asking the editor to guess who is related, when a scan was taken or whether a date belongs to the original?

1. Inside an indexed project the owner can attach dated notes with supporting evidence to exact originals, by reviewing local camera dates, adding a note, or importing a local JSON copy. A bad date, repeated source, unknown file or conflicting import leaves every note unchanged.
2. A shared event label in two or more distinct, documented years produces a private chronological preview. Show the label, dates, original thumbnails, supporting notes and why the tradition is only a possibility. A shared subject can invite comparison. It cannot establish identity or kinship.
3. A camera date is a proposal for owner review. Never infer dates from the filesystem, scans, filenames, catalog descriptions or visual similarity. Approximate years stay visible for correction but do not support an automatic connection.
4. The owner can correct or remove a note. Recompute against the current catalog, including after restart. Drafts stay with their originals while switching photos or closing the notebook. A stale tab cannot overwrite a correction.
5. Home recommendations require a separate opt-in. Offer one explained connection without displaying private labels or evidence. Once opened it stays available in Clips and leaves Home. Dismissing an idea removes it from Clips and Home. **Restaurar ideas descartadas** makes the idea available again in Clips. A bookmark for an unavailable idea explains what happened and lets the owner choose another idea.
6. Discovery and comparison involve no model, agent, render, media change, public share or automatic backup. The owner can deliberately download a private JSON copy, restore it against the same bytes or clear notes and preferences.
7. Use a documented group of photos as a first film while choosing a story, or compare it with a verified export. Only explicit approval can queue an export. The previous film remains available for playback and its edit remains recoverable.

While comparing a pair, [look for a third documented year](../validation/another-year.md). Confirm each album’s permission separately. You can correct a date, go back to two photos or dismiss the starting pair without deleting any notes.

A [continuation from two albums](../validation/notebook-followup.md) needs an exported opening film, a later project in discovery and individual permissions in both. Choosing a photo film and adding it to the story are separate approvals. If a family member withdraws a supporting note before chapter approval, discard that preview and return to the later notebook.

The existing [first film](../validation/first-film.md) uses audio, visual and sequence evidence to make editing suggestions. Its order cannot date an event. These connections use a separate, optional source of evidence so a correction cannot change an approved film.

## Review local camera dates

In **Clips → Recuerdos entre años**, select **Buscar fechas en mis fotos**. The studio checks JPEGs in the project’s local import folder against the content fingerprints of indexed photos without notes. The review shows dated thumbnails with no selection. Photos taken on the same calendar day in different years appear together first. A calendar coincidence alone cannot identify an event, a person or a tradition.

For a place comparison, first select **Comparar un lugar entre años**, then **Buscar fechas en mis fotos**. Select only images where you recognize the named place, confirm its name and check the camera dates. The resulting notes credit the reviewer for the place and the camera for the date.

Check the dates against what you know, particularly for a scan or a camera with an incorrect clock. Select photos you recognize, enter their event once, and choose **Guardar … notas**. Each saved note attributes its date to the original JPEG’s EXIF `DateTimeOriginal` and its event to the reviewer. The ordinary note editor can correct or remove it. **Cerrar revisión** discards the current selection. Closing the notebook or reloading discards the proposals. Existing notes are skipped, and a conflicting save uses the existing notebook revision and import checks.

The reader accepts the original capture timestamp in the JPEG’s EXIF subdirectory and only returns its local civil year, month and day. It checks the full timestamp and Gregorian date. It never reads GPS fields, follows thumbnail directories or falls back to file dates, names, digitization timestamps or TIFF modification time. Compatible JPEGs can be renamed within the project folder. Missing or changed originals, videos, unsupported metadata and dates beyond the reader’s limits can still be documented by hand.

If the import folder is inaccessible, reconnect its drive or return the folder to its original location, then select **Reintentar búsqueda**. Manual notes remain available while the originals are disconnected. A recovered project can review camera dates when its backup included the originals and their folder is accessible. A recovery without originals offers manual entry.

Each click checks up to 230 JPEGs, reads at most 64 MiB per file and 512 MiB in total, and retains a 256 KiB header window. **Buscar en más fotos** continues at the next JPEG, even after a batch with no dates. The count includes JPEGs with no usable date. Dates and selections from earlier batches stay available so you can compare years across batches. If the list of JPEGs changes between batches, restart the search.

The reader lists at most 4,096 directory entries per batch and sorts their JPEG names locally. Photos outside this directory limit or above the single-file size limit can be documented by hand. Only files whose complete byte stream matches a current project photo are parsed. A project still holds up to 230 confirmed notes. Proposals stay in memory in the owner’s uncached local session. Opening a project, enabling Home ideas, indexing, agent calls and provider analysis do not trigger the reader.

## Edit private notes

The note editor keeps one draft per original in the current Clips tab. Switch originals or close and reopen the notebook to resume. **Descartar borrador** resets that original to its saved note. Leaving Clips or reloading warns of unsaved drafts. Drafts live only in the tab’s memory. Sidecar downloads include the saved notes. Project backups include them only by explicit choice.

If another tab or a sidecar import changes the note behind an active draft, the editor preserves the draft and offers the current saved note for comparison. Discard the draft to use the saved note, or select **Seguir con mi borrador** and save explicitly after reviewing the newer version.

## Sidecar v1

Example with a fictional note and placeholder fingerprint. Replace the fingerprint with the lowercase SHA-256 of the indexed file's bytes.

```json
{
  "version": 1,
  "entries": [
    {
      "sourceHash": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      "year": 1998,
      "month": 5,
      "day": 12,
      "event": "Spring picnic",
      "subject": "Blue tablecloth",
      "evidence": "Handwritten date on the print, album B, page 24.",
      "approximate": false
    }
  ]
}
```

Use UTF-8 JSON. Supply a year from 1000 to 9999, a nonblank source attribution of up to 500 characters, and at least one of `event`, `subject` and `place` (up to 100 characters each). Month is optional. A day needs a month. Set `approximate` to `true` for an uncertain date. Omit unknown fields. Use the date of the recorded event or photograph. Keep digitization details in the evidence.

Use 1–230 entries per file and a maximum size of 1 MiB. The schema rejects unknown keys. A note with `exclude: true` remains in the owner's copy but cannot support a suggestion. Use this when two events have the same name and the dates are accurate. The setting can be reversed in the note editor. Both boolean fields default to false.

## Try it locally

1. In an indexed project, open **Clips → Recuerdos entre años**. Review the local camera dates above, or select **Añadir nota**, choose the original and enter a date, a label and a source. The original's SHA-256 is available under the thumbnail. A year alone is enough. The month and day are optional.
2. Repeat the label on an original from a different year. An alternative is **Importar notas**, which reads a v1 JSON file into the same private notebook. Identical notes may be re-imported. A different note on an existing source requires an explicit correction in the editor.
3. Review the possible connection and play the sequence. The year follows the active image. The preview uses project proxies, up to 3.6 seconds per still or 4.5 seconds per video. Video excerpts center on the indexed focus frame or midpoint. The existing project score can play. Camera audio stays muted. No draft is changed or queued for export.
4. Select **Corregir** to edit a note, exclude it from suggestions or remove it entirely. **Descartar esta idea** hides the entire suggested connection and keeps its sources. **Restaurar ideas descartadas** restores all dismissed labels for this project.
5. Enable **Sugerir en Inicio con fechas y miniaturas** to see one idea when returning to **Mis proyectos**. The card shows the project name, earliest and latest thumbnails, year range and reason. **Ver juntos** opens the preview and retires that card. A different set of years can bring an opened idea back. Dismissed labels remain hidden even after adding another year.

## Use a connection for the first film or a later cut

1. While choosing a first story, select **Buscar recuerdos entre años**. For a saved film, open **Clips → Recuerdos entre años**. Review the sources. A connection with any video is available as a sketch only.
2. On an eligible group of photos, check the proposed duration. **Dar más tiempo a cada foto · 6 s** offers the longer interpretation when the masters and soundtrack support it.
3. For a first film select **Probar con música**. For another version open **Comparar cortes y sonido** and switch between **Versión guardada** and **Propuesta**. Both paths let you leave without saving. When a local Walzer score changes length, pressing Play creates the score for that duration on this device. The browser uses proxy images and the source score. Final levels, fades and mastering are part of export.
4. Resolve any pending proposal and save or discard drafts, including in other tabs. Choose **Aprobar y exportar** on the proposal. Follow **Ver la exportación**. The earlier film remains in **Comparar con otra exportación**. To revisit its edit open **Historial de edición** and compare before applying.

## Photo proposal contract

The proposal lives in the owner's open comparison. Closing or reloading drops it without a job or stored pending edit. The ordinary connection viewer is a sketch. The comparison shows the actual proposed duration, which can be shorter to fit an imported soundtrack. Equal holds are rounded down to tenths of a second, between 1 and 3.6 seconds per image by default. The optional longer version requires six seconds per photo. A compatible silent photo has a four-second proxy and a local lossless still. A separate six-second render file and a slower proxy clock preserve the original catalog and earlier edits. Old or unsupported formats keep their original limit. If even one second per image will not fit, the control explains the limitation. Built-in scores use existing local duration adaptation, with notice before approval.

For two images the opening shows the earlier photo. The development and ending use adjacent, non-overlapping intervals of the second photo with a direct cut and neutral finish. Larger groups split their chronological list across the three nonempty acts. No photo is skipped to fit a short recording. The dates people see over the private sketch are absent from the new film.

The loopback-only approval handler reads the notebook again, verifies both revisions, the current job, output, catalog, track, ordered clip IDs and total duration, then reconstructs the edit. It accepts no browser-supplied labels, text overlays, arbitrary cuts or provider settings. Approval checks the stored digests of the current movie (if any) and soundtrack, checks source availability and rechecks file identity at the write boundary. Only an unchosen first story may lack an output. The project save checks for concurrent work and, for a replacement, a restorable snapshot inside the write transaction. The owner's notes, idea ID and dates stay outside the stored command and project. The resulting ordinary edit reveals the approved selection and order. The local worker renders locked cuts, including on previously automatic projects. No new indexing, direction, transcription or remote permission is needed. A browser session can check only its own tab’s unsaved draft. Concurrent saved changes invalidate approval.

## How matching works

Only explicit notes on originals in the current catalog qualify. The same bytes can have different notes in separate projects. A rename or reordering leaves a note attached to the same source. Replacing the original with different bytes cannot transfer the association. A missing source no longer contributes, and its note can be removed under **Fechas y fuentes de los originales**.

Each note may support an event or subject group, and independently a confirmed place group. The event label takes priority over a subject when both are supplied. A subject or event named for a place stays in its original group until the owner fills in **Lugar confirmado**. Text comparison uses Unicode NFC normalization, collapsed whitespace and lowercase. It preserves accents. A shared event creates a possible tradition. A subject alone invites comparison without implying that people, places or relationships are the same. At least two distinct documented years must remain after excluding uncertain or opted-out notes. All ideas sort by kind (event, place, subject), then by the number of distinct years and supporting originals. Within a year, less precise dates sort before dates with a month or day. When dates overlap, Clips explains that they cannot establish which photo came first.

## Privacy and recovery

The Studio's loopback boundary and operating system account are the trust boundary. Anyone able to use the local Studio can read these notes. Keep the workspace outside any publicly served directory. The private SQLite file is unencrypted and created on the first write with owner-only permissions. It lives directly under the workspace root as `private-years.sqlite`, separate from the job database, project folders, catalogs, agent tools and render artifacts. Local server functions send private responses with caching disabled. Each write checks the notebook revision under a SQLite transaction. A stale write prompts the editor to fetch the current notes.

**Descargar notas** asks for confirmation before writing the unencrypted file `heirloom-notas-privadas.json`. Protect this copy separately. It contains the notes, including their individual exclusions, and omits Home preferences and dismissal state. To recover, index the same originals in a new project and select **Importar notas**. Verify all source fingerprints before correcting a rejected import. A copy containing missing originals requires those originals to be indexed or the affected entries to be removed from a working copy of the JSON.

The [portable project](../portability.md) also offers a separate, unchecked option to include saved notes for originals in the archived revisions. These are plaintext inside `project.json`. The restored notebook keeps per-note exclusions and starts with Home disabled and no dismissed or opened ideas. Only sources present in the active catalog can support suggestions.

The studio retains notes until deletion. Under **Archivos JSON y privacidad**, **Borrar notas y preferencias** clears the project’s notes, dismissal keys and Home settings. A revision number remains to prevent old tabs restoring deleted notes. SQLite secure deletion is enabled on writes. Portable archives, independent downloads, operating system backups and storage snapshots require separate deletion. There is no guarantee of forensic erasure.

## Verification

The private film contract uses two generated grid images and fictional 1934 and 1939 dates. It disconnects the imports and renders from a previously indexed project marked automatic with network access blocked. It checks every decoded frame for source order, compares the two sides of the final act boundary at 160 × 90, verifies the earlier film’s SHA-256 and reopens the earlier edit through history. The browser scenario compares the versions, closes without approval, protects a pending tab draft and approves a 216-frame export. These technical checks establish neither historical accuracy nor an emotional judgment.

Run `pnpm exec vitest run tests/years.test.ts tests/year-capture.test.ts tests/year-film.test.ts --maxWorkers=1` and `pnpm exec playwright test tests/years.spec.ts tests/year-capture.spec.ts tests/year-film.spec.ts`. The capture-date scenario uses synthetic JPEGs and tests camera-date review, dismissal, selective confirmation, a same-day comparison, mobile layout and reload. Its unit suite checks both TIFF byte orders, invalid dates, wrong tags, stale or missing originals, byte limits and isolation from the project, agent, manifest and private notebook. The original years scenario generates two color-bar photos and uses a synthetic recording. Its dates and festival are fictional. It covers a rejected import, chronological evidence, local playback, a draft during a privacy toggle, exclusion without losing provenance, deletion, private download, recovery and dismissal after reload. The storage tests additionally check prior agent output, unchanged manifests, duplicate sources, invalid dates, stale writes and an interrupted first database initialization.

A desktop and 375-pixel Chromium review found that the explanation fell below the player on a phone, and a privacy toggle erased an unsaved note. The explanation now precedes the player on narrow screens, the active year stays visible, and changing Home preferences leaves the draft intact. No test establishes that a proposed tradition is historically accurate or emotionally meaningful. Matching is confined to an indexed project with owner-supplied context. Cross-project identity and family feedback remain outside this validation.

**31 December 2026 · Local candidate.** Type checking, the production build and formatting checks passed. The private note, discovery and agent suites passed 24 tests in total. The final isolated Chromium scenario took 46.7 seconds including startup. A separate synthetic 230-entry import exercise returned five groups of 46 originals spanning 23 distinct years each. These checks establish local behavior on controlled inputs. A separate [archival trial](../validation/decade.md) uses documented years from a real collection. We have no family reactions.

The camera-date addition passed the type check, production build, formatting check and 26 tests across the year notes, date reader, agent tools and discovery suites. Both Chromium stories passed using generated media. The final camera-date scenario also passed separately at desktop and 375-pixel widths. A JPEG independently generated with Pillow contained three different timestamps for original capture, digitization and modification. The reader returned only the original capture day.

## A named place across years · H34 acceptance contract

- The owner can confirm a place and its source on an original, including one already documented for an event or subject. Two distinct documented years at that named place open a chronological comparison. A different place, an uncertain year, an excluded note or a missing original cannot support it.
- From Clips or a Director shortcut, the owner can see the dated images, read the evidence, correct a mistaken connection, dismiss it or restore it. The comparison invites the viewer to look for change without claiming a building, landscape or relationship changed.
- The notebook keeps place labels local. Home requires its existing opt-in. A private note download includes the place. A film uses the existing preview and explicit approval path.

Open **Clips → Recuerdos entre años → Comparar un lugar entre años**. **Añadir nota** or **Revisar notas** lets you enter a place and explain what confirms both the location and the date. When two years qualify, compare the first and last dated images together, select an individual source for a closer look, or play the sequence. Correcting or clearing a place recomputes the comparison immediately. The other fields on that original remain editable. Approximate dates, shared subjects, similar images and GPS do not establish a place connection.

The local bookmark is `/projects/<projectId>/catalog#lugares`. It contains no label, source attribution or location data. The **Ver todas las ideas** link returns to events and subjects alongside places. Local Home search can match a place name only when the owner includes private notes (a matching public description can surface independently).

### Director shortcut acceptance contract

- “Show how this place has changed over the years.” and “Muéstrame cómo ha cambiado este lugar con los años.” offer a local link to compare dates, images and sources. The answer leaves the question of physical change to the viewer.
- Submitting the question reads no private notes, sends nothing to the selected provider and creates no editing proposal. Selecting the clearly labeled link opens the place notebook in a new tab so the current draft and conversation remain available.
- CLI and MCP return a structured local Studio link in read-only mode. The response carries only the project route and user confirmation metadata.

In the Director, submit either question and select **Comparar lugares entre años (abre en otra pestaña)** or its English equivalent. Focus moves to **Recuerdos entre años** in the new tab. If a confirmed place is available, its dated comparison appears there. Otherwise the notebook explains how to add the supporting notes. Return to the original tab to continue editing.

For CLI and MCP, use the project's current revision and catalog hash with the `director` request. A match returns a `nextStep` of kind `open_place_history` with a relative `href`, `requiresConfirmation: true` and `readOnly: true`. Show the link to the person for confirmation in their local Studio. Following it opens the existing notebook. Any edits to notes still require the notebook's save controls.

See the [two summers rehearsal](../validation/place-history.md) for the four public-domain records, correction, review in a second tab and playback results.

## Two recordings with the same words

From a [private phrase search](../validation/hear-the-years.md), mark the part you want heard on each original. **Ver juntos** offers a [short film in chronological order](../validation/two-recordings.md) with a silent card between the two voices. Review both recordings before keeping the MP4. A shared phrase gives the owner a reason to listen. It cannot establish who is speaking. Each year and mark needs its own source. Withdrawing a mark stops a new Studio download. A browser that already received the preview can still hold a copy.

### Carrying selected phrases between computers

A [separate owner-reviewed file](../validation/carry-words.md) can accompany a private project backup. Recover the confirmed years and authorized recordings first. The phrase file identifies its source project. A new Studio recovery can accept the immediate source’s file after checking each actual recording. Ordinary notebook exports, project archives and family viewing copies continue to omit the phrase marks. Keep the files private. The optional download contains readable text.

### Find one passage before comparing years

The [private marked-phrase search](../validation/find-a-line.md) finds a single owner-written line even if a transcript missed it. You can listen at its original bounds and check the corresponding frame of a verified current movie. The separate cross-year search still requires a shared phrase.
