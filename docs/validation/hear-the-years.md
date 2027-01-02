# Listen to a remembered phrase in different years

In **Mis proyectos**, open **Buscar recuerdos en mis proyectos**. Enter the words you remember, such as _te quiero_. Select **Escuchar la misma frase en distintos años** and press **Buscar**. This permits the local search to consult the notebook and display the confirmed year of a recording. The ordinary private-note search has a separate control. Both permissions start off when Finder opens.

Choose **Escuchar 1998**, for example, to hear the matching passage in the original recording. **Frase marcada por ti** identifies an owner selection. **Frase transcrita** identifies a saved transcript match. Choosing another year replaces the active player. Each excerpt has the existing bounded media, original source times and replay control. The transcript supplies line boundaries, so a fragment can contain words on either side of the phrase. Listening lets the owner check the transcription. Neither the search nor the year identifies a speaker.

## Which years appear

- At least two documented years must have different playable originals. The comparison shows one excerpt per year in chronological order, up to twelve years. It uses Finder’s existing selected-project scope, 48-project limit and 4,000-clip budget.
- The complete sequence of words must occur in a timed transcript or one owner mark. A matching mark on the same original takes precedence. Capitalization, punctuation and accents follow the existing phrase matcher. Adjacent transcribed lines can supply one phrase. A rejected line or long gap breaks the match. Text in a description, a date or event field, a bracketed stage direction or a detected sound alone cannot establish the words.
- Only a current original with a confirmed, non-excluded, non-approximate notebook year qualifies. Repeated originals within the search are dropped even when copies have different annotations. A likely interval, one qualifying year, missing media, failed indexing, a photo or simulated evidence cannot supply a comparison.
- Clips with reserved speech and matches in delicate exchanges are omitted. Ordinary Finder and Clips retain their review flow. No player opens or starts simply because the owner selected the option or submitted the search.

## Local data and verification

The search uses the existing owner-only POST with a private, non-cacheable response. A comparison returns the year, project, source number, interval, catalog fingerprint and existing display flags. Comparison responses omit the original digest and clip ID, which coincide in some catalogs. The client resolves the source number from its owner catalog. The response omits note and transcript text. Finder writes no history, edits or saved comparisons. Changing the clue, scope or permission cancels a pending search and clears its player. A notebook change from Studio’s editor invalidates an open comparison through the existing local change notification and requires another explicit search.

The three comparison unit regressions failed before implementation. They cover a cross-line phrase, reversed year order, one result per year, unchanged ordinary replies, response privacy, missing media, uncertain dates, duplicated originals, stage directions, protected exchanges and scan/result limits.

In Chromium at 375 × 814, a synthetic two-album test enables the option with Space and submits with Enter. It checks two years, zero autoplaying players, focus on each listening control and no horizontal overflow. FFprobe counts **25 pictures** in the first excerpt and **44** in the second. Both original identifiers and the note and transcript text are absent from the comparison response. The first player is paused and detached when the second opens. The project and notebook rows match their starting state after both auditions. Saving an exclusion in a second Studio tab clears the result list and player. The next search returns no pair. Closing and reopening resets permission and the phrase.

All 646 unit tests, the TypeScript check and the 17 Finder browser scenarios passed locally. The strengthened comparison scenario also passed separately using the notebook editor in a second tab.

These fixtures use generated test pictures and tones. They verify the selected media intervals and local workflow. They cannot verify the transcript against real spoken words, the historical accuracy of a note or how a family hears the change. The change notification covers Studio tabs in the same browser origin. Direct database manipulation outside Studio does not send it.

## When the words are missing

A parent remembers a few words more reliably than a transcription service. In **Clips → Recuerdos entre años**, save a confirmed year with a source. Under **Revisar notas** or **Añadir nota**, choose the original. Open **Marcar una frase que escuché** under the date form. Select 0.2–30 s, play the excerpt with sound, and write up to 140 characters. **Oír desde antes** and **Oír un poco más** add up to half a second at the corresponding edge and audition the new window. A change of times requires playback again. Studio rounds the interval to the nearest picture at 30 fps.

One phrase per original stays in the private notebook for this project. It can be changed or removed independently. Changing or removing the source note drops its phrase. **Borrar notas y preferencias** clears all of them. Neither a local recognition miss nor a gap in detected voice bars an owner mark. A reserved clip, a sensitive exchange or wording that trips the local sensitivity rules prevents a mark. This limited check cannot determine consent in every language. An owner mark records a listening judgment, separate from transcript, captions and automatic recommendations.

The owner-only notebook response contains saved marks for editing. Ordinary Finder, general year-note search, date JSON, agent catalog and movie do not gain the marked text. An archive with **Incluir notas** omits these marks. This limits portability deliberately. The underlying sound remains in the owner's media, including any exported films that use it.

## Two radio recordings

REAL_MEDIA_VERIFIED · AUDIO_VERIFIED · VISUALLY_INSPECTED · HUMAN_VALIDATION_PENDING

These are different missions and speakers. There is no claim of shared identity or a single conversation. Both radio items were reviewed individually on Wikimedia Commons as PD-USGov-NASA, US public domain. Acknowledge NASA and follow its [media guidance](https://www.nasa.gov/nasa-brand-center/images-and-media/). The editorial trial used no logos, endorsement, synthesized speech or music. Each input had a static title card and authentic audio. Original files stayed unchanged.

| Source and date in UTC | Original SHA-256 | Final passage at 30 fps |
| --- | --- | --- |
| [Apollo 11](https://commons.wikimedia.org/wiki/File:Apollo_11_Eagle_Has_Landed.mp3) · NASA, 20 July 1969 | `c2cf9c2754ec3c2f7315acd4fcdd7d892fb2027919c1a80adf90a49f63c0316c` | 15–161 exclusive · 146 frames |
| [Apollo 13](https://commons.wikimedia.org/wiki/File:Apollo13-wehaveaproblem.ogg) · NASA, 14 April 1970 | `fd0e3d47739d553bb0cf53fda782ddc3b410f1ae2b04323fb519a0d75a62308c` | 134–209 exclusive · 75 frames |

1. Use the first recording in full and the first 18 seconds of the second in two separate local projects. Enable local English transcription with the multilingual Whisper base model. Add the two source dates. The baseline search for *Houston* produced no pair. Both recordings contained the word and both transcripts missed it.
2. Play and mark each line. In 1970 the first attempt at frame 149 clipped “This is”. **Oír desde antes** reached 134. I heard the click of the radio, the full call sign and a request to repeat. On the earlier recording the pause before “Tranquility Base” mattered. I kept the rest of the sentence. Words and timing came from listening.
3. At 390 px the repeat search returned two marked years. The private, no-store search reply contained neither quote nor source note. Both note downloads omitted the marks. Each fragment was 854 × 480 H.264 at 30 fps with 48 kHz stereo AAC. No black intervals. Peaks were −3.0 and −6.4 dBFS respectively. An offline comparison used the same AAC packet bytes. At 320, 375 and 1280 CSS pixels the page fit. Keyboard start, stop, manual interruption and both endings worked without external requests.
4. In two isolated Chromium profiles, withdraw the 1970 mark and request the 1969 excerpt from the still-open result. Originally an old request succeeded. The regression recorded HTTP 200 where 404 was required. Each year now checks the same bounded catalog and notebook snapshot before and after encoding. The new request returned 404, the old list cleared, and searching again found no pair. The 1970 note stayed intact. Marking the passage again restored the match. An isolated test covers a same-revision notebook replacement. Already delivered media in a different profile cannot be recalled. A [background export](two-recordings.md#other-projects-finishing-during-review) can finish while the owner is listening. A changed notebook or a change to which dated sources fit within the scan can require a new search.

```sh
pnpm exec vitest run tests/finder.test.ts tests/years.test.ts --maxWorkers=1
pnpm exec vitest run tests/archive.test.ts -t "private notes require"
pnpm exec playwright test tests/finder.spec.ts --workers=1
```
