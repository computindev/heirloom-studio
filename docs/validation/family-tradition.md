# Two albums, two documented dates

H77 extends STORY-004 (JTBD-04). On H71, a notebook could suggest a possible tradition when its event appeared in two years. Two albums with one year each provided no comparison, even when their notes documented the same event.

## Try the comparison

1. In **Clips → Recuerdos entre años**, document an event on a photo in each of two projects. Use two distinct originals from different years. Review a camera date or enter the date and its source yourself.
2. In each notebook, open **Comparar un evento entre álbumes** and mark the individual note. The section lists saved, dated event notes in that album. The first matching pair shows both albums, originals, dates and sources. **Revisar nota** opens the corresponding original for correction. An edit clears that note’s permission. Mark the revised note if you want it to participate again.
3. **Descartar esta comparación** hides this event for that pair of albums from either direction and keeps both notes. Restore it with **Restaurar ideas descartadas** in the album where you dismissed it. Unmark an individual note to withdraw it from every cross-album comparison.

The owner’s Studio account can see this view. Home’s separate suggestion preference does not authorize cross-album use. The comparison reads saved notes against the active catalogs. Each card shows one supporting original per album, with one pair offered at a time. It displays the precision that the source supports. Matching retains accents and normalizes case and whitespace. The two originals must have different bytes and different confirmed years. An approximate date or an excluded note cannot support a pair. If both authorized notebooks assign conflicting dates to the same bytes, that original cannot support a comparison between them, even beside a second photo. The film, TV publication, portable note format and agent interfaces receive no cross-album comparison.

## Local evidence

- The initial storage contract failed on H71 because cross-album lookup was unavailable. The new checks cover independent permission, normalized event labels, revision-checked dismissal, a third album, withdrawn consent, disputed dates and a source removed from its catalog. Saved agent catalog responses, the project manifest and TV candidates stayed identical.
- The Chromium scenario used the original JPEGs’ capture dates and displayed both labeled images with source attribution. Correcting October 14 to October 15 in a second tab withdrew the earlier comparison. Separately authorizing the corrected note showed the new date and evidence. Dismissal survived reload, restoration worked from the acting album, and unmarking one note withdrew the comparison again.
- Desktop (1,280 px) and phone-width (375 px) Chromium screenshots showed both dates and evidence beneath their corresponding pictures. The peer’s review link initially blended into the body copy. The revised link is underlined. The browser test retains both screenshots in its output directory.
- The two private-year unit files passed 15 tests. The agent tool suite passed 21. The scoped archive round trip passed with an active comparison permission in the source notebook. Even the explicit private-note backup omitted that permission, and the restored notes started without it. The existing single-album browser journey also passed.

## Reproduce

```sh
pnpm exec vitest run tests/years.test.ts tests/year-capture.test.ts --maxWorkers=1
pnpm exec playwright test tests/album-traditions.spec.ts --workers=1
pnpm exec vitest run tests/archive.test.ts -t 'private notes require separate consent' --maxWorkers=1
```

The browser fixture generates two labeled JPEGs for each fictional album. Only the October 14 photo in each album is marked. The 1991 album is green and the 2005 album is blue. The 1991 correction to October 15 is an explicit test edit. The exercise measures source grounding, privacy choices and layout. No family reviewed the historical or emotional significance of the suggestion.
