# An opening film and two photos from a later year

H101 covers STORY-004 and the living-story job in JTBD-10. On the starting revision, two independently authorized notebooks could show a possible recurring event inside Clips. Even with Home ideas enabled, an owner had to remember the older film, find the photos and assemble a continuation themselves.

## Try it in Studio

1. Open an exported film and go to **Clips → Recuerdos entre años**. Document the event and date on an original actually used in its current export.
2. In a different local project, select **Quiero elegir la historia** and finish discovery. Document the same event on two still photos from one later year. The album can also contain unrelated media.
3. In each notebook, enable **Sugerir en Inicio con fechas y miniaturas**. Under **Comparar un evento entre álbumes**, mark the individual notes to compare.
4. Open **Mis proyectos**. The card names the opening film and the newer album, shows both documented years, and asks whether they tell the same story. **Revisar las 2 fotos** opens the older supporting image and the exact proposed photos with their dates and citations. Opening the idea retires its Home card. To return without the bookmark, open the newer project's **Clips → Recuerdos entre años → Posibles continuaciones**. From each caption you can open the original note in another tab.
5. Use **Probar con música** to preview just the newer photos. **Aprobar y exportar** saves their film in the newer project. After export, **Preparar vista previa del capítulo** opens the ordinary chapter player for the reviewed editions. Watch them there before choosing **Aprobar capítulo** or **Descartar propuesta**.

Home’s **Descartar idea** and the review’s **Descartar esta idea** survive reload and can be reversed from **Restaurar ideas descartadas** in the newer album. Editing a note clears its cross-album permission. The open review rechecks the notebooks and resets its photo preview when the evidence changes.

## What the suggestion establishes

The matching key is a dated event label in both notebooks. It preserves accents and normalizes case and whitespace. The opening must have a completed editing checkpoint, a compatible publication receipt and a current cut containing the documented source, including a displayed cutaway photo. A note on an unused original cannot ground a sequel. The later photos must be distinct, individually authorized stills with no camera audio. The proposal omits originals already in the opening cut, uncertain dates, disputed dates on shared bytes, excluded notes and dismissed comparisons. A match establishes what was documented. The owner decides what it means.

Only the local Studio endpoints read the private notebooks. Home receives project names, years, thumbnail identities and a photo count. The label and citations are available in Clips. The film receives the reviewed source intervals and the project's music. Chapters receive ordinary project titles and verified edition identities. Dismissal data stays in the local private store. Existing explicit private-note backup and transfer controls still apply. Rejecting a current chapter preview suppresses that pair of editions while it remains the latest chapter decision. Closing an expired notebook preview keeps the pair off Home. The newer album’s Clips page and the existing bookmark can offer a fresh review once both notebooks and every supporting photo permit it again. A new export of the same cut has its own review.

## Reproduce

```sh
pnpm exec vitest run tests/notebook-followup.test.ts tests/years.test.ts tests/chapters.test.ts --maxWorkers=1
pnpm typecheck
pnpm exec playwright test tests/notebook-followup.spec.ts --workers=1
```

The store contract first failed on the starting revision because Home had no continuation query. Its isolated SQLite libraries use synthetic catalog entries and small byte fixtures to exercise publication identity, stale decisions, independent permissions, persistence and chapter state. The Chromium scenario generates five labeled JPEGs with fictional camera dates. It uses the local renderer and records screenshots and the continuation MP4 as Playwright attachments.

## Local evidence on January 1, 2027

- All 29 tests in the three suites above passed. With a private event active, the agent catalog response and TV candidate list matched their pre-notebook values. A damaged opening MP4 blocked the new film save. Withdrawing the opening note while that save was verifying files left the new project without an edit.
- The first repeated-edition trial resurfaced a pair immediately after the owner rejected a current chapter preview. The revised lookup honors that decision. Re-exporting the same photos to a new file permits a fresh review. A concurrent re-export of the opening invalidated the pending preparation. After a second, successful preparation, another export left the films in the final approved story pinned to the reviewed copies.
- The 375 px Chromium journey exercised discovery, persisted dismissal, restoration, an open photo preview losing permission from another tab, explicit reauthorization and export. The two thumbnails on Home kept their years. The initial evidence layout left empty space beside the older image. The revised layout places the older image and citation side by side, followed by the two later photos and their individual date sources.
- In the media rehearsal, the six-second opening had 180 frames. The 7.2-second continuation had 216 frames at 1920 × 1080 and 30 fps. Its receipt measured −14.65 LUFS and −1.48 dBTP. Decoded frames at one and five seconds visibly read **Papel** on red and **Faroles** on green. The unrelated blue **Paraguas** was absent from the approved edit. The original opening and rendered continuation both matched the approved chapter playback responses byte for byte. The continuation in this run had SHA-256 `65cd9834a5d6462cdf0b5f2eec575cdc22fbbdd9367814107b966e8267943e31`.

### Consent while a chapter is pending

The photo film and chapter are separate decisions. For a pending chapter prepared from a notebook, Studio checks the private notebook snapshot again on every new playback request and at approval. Changing either participating notebook’s revision, including withdrawing one note in another tab, expires this review, removes its player and offers **Descartar propuesta**. Reauthorizing a note requires a new review. The chapter store keeps an opaque equality check tied to the exact pending editions. It drops that check on approval or dismissal. Ordinary chapter proposals and already approved films continue independently.

The regression first approved a stale chapter when a note was withdrawn during verification. The corrected approval holds a notebook read transaction through the final chapter commit. The test checks both pending movie URLs, an approval retry after withdrawal from an already approved story, and continuation access through the ordinary chapter screen. In the final Chromium run, withdrawing a photo’s permission removed the pending player and approval button. Its old preview URL returned HTTP 404. After dismissal, the ordinary manual chapter picker approved the same independently published films with that permission still off. The continuation journey took 50.4 seconds and the existing two-album comparison took 27.7 seconds on the same browser run. A browser may already have received media before withdrawal. New requests to the pending URL must pass the current check.

### Returning after an expired review

Before this correction, dismissing an expired preview and then marking the withdrawn photo again left **Posibles continuaciones** empty. The chapter store now records whether the latest dismissal closed an expired notebook review. **Volver al cuaderno de fotos** returns the owner to the newer album. While permission is withdrawn, the continuation remains unavailable. Once the owner restores permission, the ordinary Clips entry and the saved bookmark resolve current evidence again. Preparing the chapter creates a new preview ID and still requires a separate approval. The earlier preview URL and approval stay expired.

The isolated Chromium rehearsal took 56.6 seconds. It checked the empty notebook after withdrawal, the returning Clips link after reauthorization, and a new pending film from the original bookmark. The new preview returned the expected bytes and the old URL still returned HTTP 404.

Dismissing a current preview keeps the same editions out of both Clips and Home, including after the owner toggles a photo’s permission. Older dismissal records have no recorded reason and retain this behavior. The distinction adds one local status flag. It contains no note text, source identity or permission.

The scope is one documented opening and one later year at a time. Projects without independently marked event notes need an owner to supply that context. Historical significance and emotional value await family review.
## A real family in the museum collection

I used five public-domain photographs by Ilmari Hellström from Helsinki City Museum. The individual Finna records support the descriptions and years. The notebook phrase **Paseos de Irma con su madre** is my editorial choice. It describes a theme. The photographs do not establish that the family repeated a specific outing.

| Film | Originals at the museum | Owner's decision |
| --- | --- | --- |
| El trineo de Irma | [Anni with the rope, 1930](https://www.finna.fi/Record/hkm.212ee640-3466-4900-bac8-81445a47c9ad), [Irma behind the sled, 1931](https://www.finna.fi/Record/hkm.5e116a0e-80df-4fe2-b9fb-0eb724e52ae7) | Mark only the first picture for comparison. The film contains both. |
| Junto al agua | [Kiosk](https://www.finna.fi/Record/hkm.83dec507-abf5-425d-a505-914f42148dc4) and [pool](https://www.finna.fi/Record/hkm.c9ffaafe-c7cb-4de2-be20-27b2864dedc8), both from 1932 | Mark both. The [1934 photo](https://www.finna.fi/Record/hkm.f62528c1-818a-489e-8b7c-1ef204b2524e) remained outside the proposal. |

At 390 px Home showed one earlier year and the count of later pictures. The event text appeared only on review. I went back through Clips at 375 px, checked all three sources, tried 7.2 s, 12 s and 7.2 s again and chose the short one. The longer hold gave me time to read the kiosk sign but made the return to the water feel late. The link I would keep is the change in what the mother is holding. First the rope, then the child.

With the proposal playing, withdrawing the pool picture from a second tab stopped the review. Its old URL returned 404. After discarding and marking it again, Home stayed quiet. The notebook reopened the review. A fresh preview had a different identifier and the earlier one stayed expired. I played both films before approval.

| Bloodshot master | Pictures change at frame | Duration | Integrated level | True peak | SHA-256 |
| --- | ---: | ---: | ---: | ---: | --- |
| El trineo de Irma | 120 | 240 frames · 8 s | −14.79 LUFS | −2.13 dBTP | `966095ed46d12a87140c6563c0eee72236e95a5bc67c4c860df26655bf40cb67` |
| Junto al agua | 108 | 216 frames · 7.2 s | −14.65 LUFS | −1.48 dBTP | `c2fb55726aed07e7c9e7db060ff8daa45afc03064b830ff4182fa85d4929c6de` |

Both films use the included piano. There is no historic audio. The first export exposed the [short score defect](piano-headroom.md). After the fix I checked the two real picture changes, matched the four pictures to their source frames at 320 × 180 with correlation above 0.996, listened through both endings and decoded all 456 frames. The chapter archive verified and restored to a new library, with identical masters, no grants and no private notebook. The owner kit keeps the five source images, two private note files, source records and separate Spanish descriptions alongside the archive. The viewing ZIP contains neither the notes nor the original scans.

**Verified** · Real media, visual review, audio review, Chromium mobile layout and an independent restore on the same host. No living-room device or family interview.
