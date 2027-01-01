# Listen to a remembered phrase in different years

In **Mis proyectos**, open **Buscar recuerdos en mis proyectos**. Enter the words you remember, such as _te quiero_. Select **Escuchar la misma frase en distintos años** and press **Buscar**. This permits the local search to consult the notebook and display the confirmed year of a recording. The ordinary private-note search has a separate control. Both permissions start off when Finder opens.

Choose **Escuchar 1998**, for example, to hear the matching transcript lines in their original recording. Choosing another year replaces the active player. Each excerpt has the existing bounded media, original source times and replay control. The transcript supplies line boundaries, so a fragment can contain words on either side of the phrase. Listening lets the owner check the transcription. Neither the search nor the year identifies a speaker.

## Which years appear

- At least two documented years must have different playable originals. The comparison shows one excerpt per year in chronological order, up to twelve years. It uses Finder’s existing selected-project scope, 48-project limit and 4,000-clip budget.
- The complete sequence of words must occur in saved timed speech. Capitalization, punctuation and accents follow the existing phrase matcher. Adjacent transcribed lines can supply one phrase. A rejected line or long gap breaks the match. Text in a description, a note, a bracketed stage direction or a detected sound alone cannot establish the words.
- Only a current original with a confirmed, non-excluded, non-approximate notebook year qualifies. Repeated originals within the search are dropped even when copies have different annotations. A likely interval, one qualifying year, missing media, failed indexing, a photo or simulated evidence cannot supply a comparison.
- Clips with reserved speech and matches in delicate exchanges are omitted. Ordinary Finder and Clips retain their review flow. No player opens or starts simply because the owner selected the option or submitted the search.

## Local data and verification

The search uses the existing owner-only POST with a private, non-cacheable response. A comparison returns the year, project, source number, interval, catalog fingerprint and existing display flags. Comparison responses omit the original digest and clip ID, which coincide in some catalogs. The client resolves the source number from its owner catalog. No note text, transcript, query history, project edit or saved comparison is needed. Changing the clue, scope or permission cancels a pending search and clears its player. A notebook change from Studio’s editor invalidates an open comparison through the existing local change notification and requires another explicit search.

The three comparison unit regressions failed before implementation. They cover a cross-line phrase, reversed year order, one result per year, unchanged ordinary replies, response privacy, missing media, uncertain dates, duplicated originals, stage directions, protected exchanges and scan/result limits.

In Chromium at 375 × 814, a synthetic two-album test enables the option with Space and submits with Enter. It checks two years, zero autoplaying players, focus on each listening control and no horizontal overflow. FFprobe counts **25 pictures** in the first excerpt and **44** in the second. Both original identifiers and the note and transcript text are absent from the comparison response. The first player is paused and detached when the second opens. The project and notebook rows match their starting state after both auditions. Saving an exclusion in a second Studio tab clears the result list and player. The next search returns no pair. Closing and reopening resets permission and the phrase.

All 646 unit tests, the TypeScript check and the 17 Finder browser scenarios passed locally. The strengthened comparison scenario also passed separately using the notebook editor in a second tab.

These fixtures use generated test pictures and tones. They verify the selected media intervals and local workflow. They cannot verify the transcript against real spoken words, the historical accuracy of a note or how a family hears the change. The change notification covers Studio tabs in the same browser origin. Direct database manipulation outside Studio does not send it.
