# Where did those words go?

H132 · Jobs 01, 03, 11 and 12 · 2 January 2027

IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING

An owner remembers one line, but the transcript missed the words. Requiring another recording of the same phrase made that memory unfindable. We tried letting the owner search the few words they wrote when marking just one recording, then ask where it landed in the current film.

## Try it

1. Restore [the two public projects and the selected phrase file](carry-words.md), or mark one short passage and confirm its year under **Clips → Recuerdos entre años**.
2. From **Mis proyectos**, open **Buscar recuerdos en mis proyectos**. Try the regular search, then opt in to **Buscar en mis frases marcadas**. Enter a short phrase. This local search uses the words on the mark. It requires neither another year nor a transcript. A separate option compares [two recordings](two-recordings.md).
3. Choose **Escuchar el original**. Check the paused start and play the recording. When present, **Ver en la película** opens the current verified film at the matching frame. A marked clip may have been shortened, moved, muted, reused or left out. The second action needs one unambiguous, complete, audible mapping in a valid published film.
4. Turn the choice off. The player, search and results clear. No phrase goes into a navigation URL, a caption, the movie itself or a suggestion. The necessary text travels in the local search request. The owner can remove or replace the mark.

## What I heard

In two simultaneous Chromium windows, one narrow and one wide, the regular search missed both public radio passages. The opt-in search retrieved them from the restored notebooks. I checked the source excerpt and played each matching film through the end with sound on. The screens showed accurate starts with no horizontal overflow. Both AAC comparisons used decoded audio at 48 kHz.

| Search words | Width | Source frames at 30 fps, end excluded | First movie frame | Audio correlation | Lag in samples |
| --- | ---: | --- | ---: | ---: | ---: |
| say again please | 320 | Apollo 13 [134, 209) | 134 · 4.4667 s | 0.999119 | 0 |
| The Eagle has landed | 1280 | Apollo 11 [15, 161) | 4 · 0.1333 s | 0.999891 | 0 |

The Apollo 11 cut begins at source frame 11. Using the raw mark as a movie time would start it eleven frames late. Starting from the retained material kept the small intake before the words. Two and one frames respectively dropped during concurrent playback. The runs detected no external request or query in a URL. All 23 local media hashes matched after the experiment. The [source credits](hear-the-years.md) describe the added listening slates.

## Recovery checks

- The synthetic trim case maps source frame 32 to movie frame 17. A failed edit can leave the preceding publication usable. Running and cancelled edits cannot supply a new target.
- A damaged movie leaves the original available if the passage still verifies. A different clip, withdrawn mark or replaced source cannot reuse an earlier listening decision. Compare both the WAV and the picture, even when the catalog has the old digest.
- The search is literal and local to this owner. It does not identify a speaker or translate a phrase. An external viewer cannot browse the notebook. Confirm usability with a family who knows the words.

```sh
pnpm exec vitest run tests/finder.test.ts tests/two-recordings.test.ts --maxWorkers=1
pnpm exec playwright test tests/finder.spec.ts -g 'frase marcada|misma frase|grabaciones marcadas|coincidencia caducada' --workers=1
```
