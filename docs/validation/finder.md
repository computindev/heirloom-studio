# Find a memory across projects

**FIND-01 · JTBD-11.** A family member remembers a phrase or an event and wants to hear that moment without remembering the project or filename. Clips already found timed occurrences within one project. Home now makes that same evidence searchable across the owner's saved local catalogs.

Open **Buscar recuerdos en mis proyectos** in **Mis proyectos** and submit a clue such as `risas en el lago`. A result names its project, source number and evidence type. Timed results show the source timestamp and open the saved excerpt in Clips. When the clue only identifies the whole clip, the result opens it from the beginning.

## Decision

Reuse the saved catalog and existing clip search so the owner can look up evidence locally without reprocessing the library. Words ignore accents and capitalization and match within one description, transcript segment or eligible note. A fully quoted clue finds that phrase. Recognized cues for laughter, possible voice, smiles and hugs require saved timing evidence. A topic and a cue can refer to the same clip at different times. The finder can locate recordings that mention a person and cannot establish an identity or verify the subject of a detector result. A bare year can match written text. With the optional notebook enabled, the year can also use the explicit date attached to that original.

**Incluir notas privadas de año en esta búsqueda** starts unchecked every time the finder opens. It consults the saved year, subject and event of notes attached to current originals. It skips approximate and excluded notes and never matches their provenance text. Unindexed or simulated evidence, reserved intervals and unavailable previews cannot become a playable search result. Search never triggers new analysis.

The typed POST uses the Studio's existing loopback owner boundary. It returns private, non-cacheable results after explicit submission. Search replies contain result coordinates and evidence labels. Query text, transcript excerpts, source descriptions and note contents stay out of the reply. The route stores no search payload and the cue passes once in memory. Closing the finder clears its text, opt-in and results. A reload opens ordinary Clips.

Search considers at most 48 of the most recently updated projects with catalogs and 4,000 current clips. It returns up to 12 results, preferring observed times, then clip descriptions and lastly note-only clues. A partial scan, result limit or unavailable material is stated in the results. Better recall for paraphrases, language variants and recordings with sparse indexing would require more evidence or separately evaluated retrieval.

## Verification

- `pnpm exec vitest run tests/finder.test.ts tests/clip-search.test.ts --maxWorkers=1` checks accent and literal matching, multiple timed occurrences, truthful evidence, cross-project matches, reserved/simulated/pending clips, opt-in and unavailable notes, unavailable media, and scan and result bounds.
- `pnpm exec playwright test tests/finder.spec.ts` runs the browser contract. An isolated Chromium run on ports 3861–3863 blocked browser traffic beyond loopback and used an empty temporary workspace, two fictional projects, one synthetic note and a generated video with a sine-wave track. It checked no request on typing, POST with `no-store`, a rejected foreign-origin request, disclosure and opt-in reset, text-free results and navigation, the 375-pixel layout, and unmuted playback at the saved 2.40–3.20 s interval. The HTML report retains screenshots of the mobile results and playback.
- All 294 regular Vitest tests passed. The TypeScript and formatting checks passed.
- Confirmed technical playback with synthetic sound. Family usability, search relevance across a personal archive and physical listening remain unmeasured.
