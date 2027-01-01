# A third year of the same event

IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · HUMAN_VALIDATION_PENDING

H114 extends STORY-004 and JTBD-04. A parent looking at a possible tradition in two albums can now look for a third documented year without dismissing either original note. Previously the notebook offered only its first matching pair.

## Try it offline

1. In each of three albums, open **Clips → Recuerdos entre años**. Save a note on a different original with the same event label, a different confirmed year and its source. Under **Comparar un evento entre álbumes**, mark the individual note.
2. Open a two-album comparison and choose **Buscar un tercer año**. The three originals appear in chronological order, each with its documented date, album and explanation. **Revisar nota** opens the corresponding original for correction. The common label comes from the notes. The comparison asks whether this could be a tradition and shows each date with its source. In a scan the camera timestamp can record digitization decades after the event.
3. With the comparison open, unmark the third note in the other tab. Its picture, date and evidence leave the review. A correction clears that note's permission. Mark it again to show the corrected information. If either of the original notebooks changed, return to the two-album view for a fresh comparison.
4. **Descartar solo la comparación de …** names the two years that opened the review. Dismissing them closes the three-source view and returns to the available pairs. The individual notes stay marked. **Volver a comparar dos álbumes** leaves the search without dismissing a pair. A pair dismissed from either album cannot reappear inside a three-album comparison.

The owner’s local request checks at most 12 other marked notebooks at a time. An empty batch with further albums offers **Buscar en más álbumes**. The search stops at its first eligible third year. All three presented notes must be authorized and refer to distinct originals and years. A disputed date on the same bytes in the three participating notebooks disqualifies that original. Approximate dates, excluded notes and different event labels cannot supply a year. The search runs only in the open comparison. It creates no film, new permission, Home card or portable record.

## Evidence

The storage contract failed on the starting revision because no third-year lookup existed. It now exercises permission, a changed citation, stale reviews after reauthorization, disputed dates, pair dismissal and a thirteenth album behind twelve ineligible candidates. The previous two-album and photo-sequel contracts also ran.

The Chromium journey imports six generated JPEGs in three local projects. Their colored labels and camera dates are fictional. The third search starts from the 1991 and 2005 photographs, with the earlier date already corrected to October 15. The 1998 photograph appears between them only after it is marked in a separate tab. Withdrawing it leaves the 1991 and 2005 photographs and removes its source attribution. On an explicit search, keyboard focus goes to a matching result heading, the empty-result message or the error. From the error, Tab reaches the retry button. The 375 px view stacks the images and citations. At 1280 px the dates sit below three adjoining photographs. Playwright attaches screenshots at both widths. It also checks that the browser made zero external requests.

In the keyboard rehearsal an initial check failed because an empty search focused the event title. The revised journey found the empty message, then deliberately interrupted one local lookup. Focus reached the error, Tab reached **Reintentar comparación**, and retry returned to the empty result. Twelve indexed notebooks contained an unrelated event. After the third note was marked, **Buscar en más álbumes** found its 1998 image on the next page and focused the heading. Dismissing the original 1991/2005 pair in that view immediately returned to a 1998/2005 comparison. The 1998 and 2005 notes remained marked.

At 375 px the citation included an unbroken 110-character archival reference. A second screenshot enlarged the comparison to 200% with CSS zoom. The dates, source text, review links and scoped dismissal wrapped within the page. The final Chromium run took 42.7 seconds. This is a desktop browser emulation. Physical touch, screen-reader speech and family comprehension remain unverified.

The [Helsinki collection](decade.md) documents two birthdays in 1934 and 1939. Those are two independent historical observations. The fictional third date in this technical rehearsal does not supply another birthday for that family. Historical significance and family reactions remain unmeasured.

## Three documented winters

In three fresh projects I imported six original scans from the same collection. I marked one photo in each, added the shared label **Salidas de invierno** and cited the museum’s catalogue year. The catalogue supplies years only. The shared description is an editorial choice. It supplies no evidence of an annual custom.

| Photograph | Documented year | SHA-256 of the imported JPEG |
| --- | ---: | --- |
| [Irma on a sled, Anni holding the rope · N353036](https://www.finna.fi/Record/hkm.212ee640-3466-4900-bac8-81445a47c9ad) | 1930 | `2afbbe41ee29a28e6a558fec227d1cf6ae92dcaebd225fcd55c5cca537021b30` |
| [Irma and her sled · N353045](https://www.finna.fi/Record/hkm.5e116a0e-80df-4fe2-b9fb-0eb724e52ae7) | 1931 | `ef28f076b96c50a38cc727213555fc8fb6f35f8ebe0b22a1f634d1b9dd14ac89` |
| [Anni, Irma and Matti on skis · N353037](https://www.finna.fi/Record/hkm.39d997bd-9775-435c-96e8-48764a22b005) | 1938 | `03db342265ba8128fd3e068430a1a6a1a9277e69bb6c0965c2dedce8dd284ff4` |

All three photographs by Ilmari Hellström, Helsinki City Museum via Finna, [Public Domain Mark 1.0](https://creativecommons.org/publicdomain/mark/1.0/). Keep the item records with the downloaded files.

The first request returned the two endpoints. The unmarked middle photograph never appeared. After authorizing that photo in its own tab, a keyboard search placed 1931 in the middle. I inspected the result at 390 and 1280 pixels. The tall photograph retains the sled at the bottom. Withdrawing its permission removed the middle photo and citation in the other tab in 92 ms in this same-browser run. Reauthorizing it brought the three pictures back. I left the middle permission off, rechecked the six JPEG digests and found zero external browser requests. Home suggestions remained off throughout. That timing does not establish a bound between browser profiles or devices.

```sh
pnpm exec vitest run tests/years.test.ts tests/year-capture.test.ts tests/notebook-followup.test.ts --maxWorkers=1
pnpm exec playwright test tests/album-traditions.spec.ts --workers=1
pnpm typecheck
```
