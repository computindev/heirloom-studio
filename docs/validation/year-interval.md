# A probable filming interval

H90 addresses dating in incomplete collections. An owner cataloguing a digitized film may know a likely span of years and still have no evidence for a particular year within it.

## Archival case

The Chicago Academy of Sciences describes Benjamin T. Gault’s _Farming; Dancing in Square_ as dating from approximately 1900–1942, most likely 1925–1927. The locality may be Ireland. The MP4 contains a single video stream and carries a digital creation time of January 16, 2020. The institution’s CC0 source record supplies the historical dating. [Collection record](https://archive.org/details/mf0044.2crop10fpsa)

Open **Clips → Recuerdos entre años → Añadir nota**. Select **Intervalo probable de años** under **Precisión de la fecha**. Enter 1925 and 1927, add the event, and put the catalog attribution, broader window and tentative locality in the evidence field. Leave **Lugar confirmado** empty. After saving, the notebook reads **Probablemente entre 1925 y 1927**. To change the note to a single year later, supply the documented year yourself.

## Decision and recovery

The owner’s private note stores a probable interval as `"year": {"from": 1925, "to": 1927}`. Both bounds must be four-digit integers in increasing order. Months, days and the single-date approximation flag apply only to numeric years. Existing notes with a numeric `year` retain their meaning, including year-only dates, approximate dates and documented days. The notebook checks both kinds when importing v1 JSON.

An interval can be read, corrected, deleted, downloaded and reimported. An explicit private-notes backup carries the interval and its evidence through project recovery. Ordinary project exports omit private notes. A prior Studio version that requires a numeric year rejects notes containing intervals. Use an interval-aware version to import them.

Only confirmed, included dates can contribute to cross-year ideas, opted-in finder results, verified camera-day photo sequences and comparisons between albums. Changing a confirmed note to a range also withdraws permission to use that note in a cross-album comparison. The existing EXIF review reads JPEG capture dates. The notebook creates film notes from the owner’s input.

## Local acceptance

- On H88 (`ea90321`), the first acceptance check failed at `readSidecar`. A probable interval triggered “Revisa la nota 1” because the year had to be a single number. On H90 the same interval survived an explicit save, correction, deletion and reimport. Reversed and equal bounds, missing endpoints, noninteger years and conflicting precision were rejected.
- Chromium imported the 20.125-second archival MP4. Its year field started blank. Keyboard input reached both bounds and the source field, and a reversed interval produced a Spanish correction next to the final year. The complete saved interval remained legible at 320 px and 1280 px. Its separate wrapped label kept the final year readable on the narrow display. Reload, JSON download and reimport retained the evidence and an empty confirmed-location field. Switching to a single date required a new year.
- The 38 focused notebook, finder and camera-date tests passed. A range did not qualify an original for a finder match on either endpoint, the intervening year or the digital-file year. A JPEG date inside a saved interval could not authorize a camera-day sequence. A correction withdrew an existing cross-album comparison, and the headless catalog response stayed identical.
- The focused offline archive test passed with one numeric date and one probable interval. The ordinary export omitted private notes. The explicit copy recovered both dates and re-exported them after detaching the source library. The local backup service requires its destination outside the application and library directories. The rehearsal passed using the test suite’s normal temporary directory.

## Reproduce

```sh
pnpm exec vitest run tests/years.test.ts tests/year-capture.test.ts tests/finder.test.ts --maxWorkers=1
pnpm exec playwright test tests/year-interval.spec.ts --workers=1
pnpm exec vitest run tests/archive.test.ts -t 'private notes require separate consent' --maxWorkers=1
```

The browser test defaults to a small trackless MP4 with a synthetic 2020 container timestamp. Set `HS_DANCE_SCAN` to the locally available CC0 scan to repeat it with the archival source. The study copy has SHA-256 `6243154a7029e0521dee50bc4afaf7ddfbb7dc0714a65900993979ed5fcdd8c7`. The test uses the local project fixture’s calibration tone in the required track selector and stops before exporting a film.
