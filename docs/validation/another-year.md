# A third year of the same event

H114 extends STORY-004 and JTBD-04. A parent looking at a possible tradition in two albums can now look for a third documented year without dismissing either original note. Previously the notebook offered only its first matching pair.

## Try it offline

1. In each of three albums, open **Clips → Recuerdos entre años**. Save a note on a different original with the same event label, a different confirmed year and its source. Under **Comparar un evento entre álbumes**, mark the individual note.
2. Open a two-album comparison and choose **Buscar un tercer año**. The three originals appear in chronological order, each with its documented date, album and explanation. **Revisar nota** opens the corresponding original for correction. The common label comes from the notes. The comparison asks whether this could be a tradition and shows each date with its source. In a scan the camera timestamp can record digitization decades after the event.
3. With the comparison open, unmark the third note in the other tab. Its picture, date and evidence leave the review. A correction clears that note's permission. Mark it again to show the corrected information. If either of the original notebooks changed, return to the two-album view for a fresh comparison.
4. **Descartar solo la comparación de …** names the two years that opened the review. Dismissing them closes the three-source view and returns to the available pairs. The individual notes stay marked. **Volver a comparar dos álbumes** leaves the search without dismissing a pair. A pair dismissed from either album cannot reappear inside a three-album comparison.

The owner’s local request checks at most 12 other marked notebooks at a time. An empty batch with further albums offers **Buscar en más álbumes**. The search stops at its first eligible third year. All three presented notes must be authorized and refer to distinct originals and years. A disputed date on the same bytes in the three participating notebooks disqualifies that original. Approximate dates, excluded notes and different event labels cannot supply a year. The search runs only in the open comparison. It creates no film, new permission, Home card or portable record.

## Evidence

The storage contract failed on the starting revision because no third-year lookup existed. It now exercises permission, a changed citation, stale reviews after reauthorization, disputed dates, pair dismissal and a thirteenth album behind twelve ineligible candidates. The previous two-album and photo-sequel contracts also ran.

The Chromium journey imports six generated JPEGs in three local projects. Their colored labels and camera dates are fictional. The third search starts from the 1991 and 2005 photographs, with the earlier date already corrected to October 15. The 1998 photograph appears between them only after it is marked in a separate tab. Withdrawing it leaves the 1991 and 2005 photographs and removes its source attribution. On an explicit search, keyboard focus goes to a matching result heading, the empty-result message or the error. From the error, Tab reaches the retry button. The 375 px view stacks the images and citations; at 1280 px the dates sit below three adjoining photographs. Playwright attaches screenshots at both widths. It also checks that the browser made zero external requests.

In the keyboard rehearsal an initial check failed because an empty search focused the event title. The revised journey found the empty message, then deliberately interrupted one local lookup. Focus reached the error, Tab reached **Reintentar comparación**, and retry returned to the empty result. Twelve indexed notebooks contained an unrelated event. After the third note was marked, **Buscar en más álbumes** found its 1998 image on the next page and focused the heading. Dismissing the original 1991/2005 pair in that view immediately returned to a 1998/2005 comparison. The 1998 and 2005 notes remained marked.

At 375 px the citation included an unbroken 110-character archival reference. A second screenshot enlarged the comparison to 200% with CSS zoom. The dates, source text, review links and scoped dismissal wrapped within the page. The final Chromium run took 42.7 seconds. This is a desktop browser emulation. Physical touch, screen-reader speech and family comprehension remain unverified.

The [Helsinki collection](decade.md) documents two birthdays in 1934 and 1939. Those are two independent historical observations. The fictional third date in this technical rehearsal does not supply another birthday for that family. Historical significance and family reactions remain unmeasured.

```sh
pnpm exec vitest run tests/years.test.ts tests/year-capture.test.ts tests/notebook-followup.test.ts --maxWorkers=1
pnpm exec playwright test tests/album-traditions.spec.ts --workers=1
pnpm typecheck
```
