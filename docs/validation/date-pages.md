# Camera dates in a large local folder

On base `3fda6cf`, the regression with 230 undated or unmatched JPEGs and two later dated photos failed at the first continuation. The reader stopped after its initial batch. The private review now offers **Buscar en más fotos** even when that batch returns zero dates.

## Local evidence

- Chromium opened a mixed folder with 461 synthetic JPEGs and one short video. Repeated color bars kept indexing small. The first 230 JPEGs supplied no camera dates. The owner found April 18, 1981 at position 231 and April 18, 1997 at position 461. A rename between batches required a fresh search and cleared the pending selection. With the folder stable, the earlier selection survived the next batch and the later photo appeared unchecked.
- The notebook contained zero notes until the owner selected the two photos, supplied an event and saved. The idea showed both dated originals in order and credited the camera and reviewer. Correcting 1997 to 1996 changed the evidence. Removing that note removed the idea. After reload, the removed photo could be reviewed again and Home suggestions were still off.
- Unit fixtures used 232 distinct indexed fingerprints, including changed and empty files. Another fixture used eight sparse 64 MiB files before a dated JPEG. The second request resumed at the first unread file after the 512 MiB limit. A continuation from another project sharing the same originals was rejected.
- Two scoped Vitest files passed 13 tests. The capture and film Playwright suites passed all five scenarios with one Chromium worker. These include manual confirmation before a first film or a subsequent version. TypeScript and Prettier checks passed.

## Reproduce

```sh
pnpm exec vitest run tests/year-capture.test.ts tests/years.test.ts --maxWorkers=1
pnpm exec playwright test tests/year-capture.spec.ts tests/year-film.spec.ts --workers=1
pnpm typecheck
```

The folder inventory considers 4,096 entries. Each request checks up to 230 JPEGs, hashes up to 512 MiB in total and skips files above 64 MiB. Capture dates must fit in the first 256 KiB of a matching original. The notebook holds up to 230 confirmed notes. Closing the review discards its date proposals and selections.
