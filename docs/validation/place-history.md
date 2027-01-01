# Two summers at Old Faithful

**Job.** A parent asks how a familiar place has changed. Let them see dated photographs together, challenge a mistaken match and decide whether to make a film. Their working edit and private notes have different owners and lifetimes.

## Rehearse in Studio

1. Open a project with an approved cut. Start editing its title. In the Director ask “Show how this place has changed over the years.” The local response includes a link to the notebook. Try “Muéstrame cómo ha cambiado este lugar con los años.” from a Spanish keyboard. Keep the original tab open.
2. Follow the link. At 375 px, check focus on **Recuerdos entre años**, read the explanation and enter two supported dates, their sources and the same confirmed place. Try entering the place immediately after opening the editor, before the next animation frame. The year field must not reclaim focus. This step failed in rehearsal and is covered by a browser regression.
3. Put a different geyser in the same group, then correct its place. Keep an uncertain date approximate. Check the two surviving dates and preview the chronological order. Save just the notes and return to the first tab. Confirm its unsubmitted title survives and the approved file hasn't changed.
4. Review a new cut in the second tab, explicitly approve it and open the original tab again. The old draft can be recovered for review. It must never silently replace the new film.
5. Repeat with the CLI or MCP. Check the relative link, read-only flag and user confirmation in the [interface contract](../product/rediscovery.md). Confirm a private label, attribution and coordinates never become part of the answer. No provider, BYOK or edit permission is needed to ask.

## Four records, two dates

A local, offline-capable trial used these individually marked public-domain National Park Service photographs. The owner's note cites the source. Records list date of creation in month/day/year.

| Source | Evidence and decision |
| --- | --- |
| [Jim Peaco · spectators with Old Faithful Inn](https://npgallery.nps.gov/AssetDetail/50be8d93-e6eb-4968-8d79-ad458553055b) | 30 July 2014. Keep as the opening. |
| [Jim Peaco · Old Faithful eruption](https://npgallery.nps.gov/AssetDetail/49cd4134-e10d-4341-9a11-ebac98abe6c2) | 23 June 2015. Keep as the answer. |
| [Neal Herbert · spectators at Grand Geyser](https://npgallery.nps.gov/AssetDetail/e87a4cd1-af1c-4fe9-bb08-c70b0a005135) | 28 September 2014. Deliberately mislabeled, then corrected to Grand Geyser. Dropped from the Old Faithful comparison. |
| [Neal Herbert · Old Faithful](https://npgallery.nps.gov/AssetDetail/c61f8bf1-abc7-4d1c-81a5-dee0733b8fa3) | Creation date in June 2016, content date in March 2017. Retain for review with an approximate date. Exclude from the timeline. |

The different viewpoints show people waiting one summer and the water dominating the picture the next. The cut cannot establish that the geyser itself changed. We kept the juxtaposition short, with one quiet piano phrase from the local score.

## Results and limits

The initial 13-second cut contained four originals. The approved version held each remaining photo for 108 frames. The second image spans two continuous timeline segments. All 35 sampled frames, including both sides of each join, were inspected. Midpoint correlations with prepared sources were at least 0.99997. Neither decode had black frames or silence over 350 ms. The new tab opened without an external request. The first tab retained “La espera continúa” before approval and offered draft recovery afterward.

| Local MP4 at 1080p30, AAC 48 kHz | Frames | LUFS / dBTP | External playback at 1× | Chromium display drops |
| --- | ---: | ---: | ---: | ---: |
| Intake | 390 | −14.41 / −2.10 | 13.079 s | 6 of 386 |
| Corrected | 216 | −14.65 / −1.48 | 7.286 s | 5 of 212 |

External playback ran unmuted without network access. Display counters begin after the initial seek. Decoding verified the complete frame counts. The second MP4 has SHA-256 `48719f546822efd2cf5b029359c53378d09fc69f18ee7877d0842cb3dbdc9c85`. The private comparison kit contains both films, four photographic sources, attribution, the notes and inspection images. Use it for editorial testing only.

```sh
pnpm exec vitest run tests/years.test.ts tests/year-film.test.ts tests/agent-tools.test.ts tests/agent-intent.test.ts tests/agent-byok.test.ts tests/finder.test.ts tests/credits.test.ts tests/versions.test.ts --maxWorkers=1
pnpm exec playwright test tests/years.spec.ts tests/year-film.spec.ts tests/year-capture.spec.ts --workers=1
```

